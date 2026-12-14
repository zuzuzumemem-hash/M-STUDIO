-- ============================================================================
--  M Studio — Supabase schema
--  ---------------------------------------------------------------------------
--  Run this file in the Supabase SQL editor (or `supabase db push`) on a fresh
--  project. It creates the tables, row-level security policies, and the two
--  SECURITY DEFINER functions the site calls for device authorization.
--
--  Security model
--    • Auth is handled entirely by Supabase Auth (Google OAuth + email/password).
--    • The browser only ever holds the anon key. It can read its own profile,
--      subscription, devices, codes and orders. It cannot write plans or orders.
--    • Plan changes, device approval and receipts are written by the Cloudflare
--      Worker with the service-role key (see worker/src/index.js). The service
--      role bypasses RLS, which is why the anon key alone cannot grant PRO.
--    • The two RPCs below run as the caller's auth.uid(), so a user can only
--      create or redeem a code for their own account.
-- ============================================================================

create extension if not exists "pgcrypto";

-- ----------------------------------------------------------------------------
--  1. Tables
-- ----------------------------------------------------------------------------

create table if not exists public.profiles (
  id          uuid primary key references auth.users (id) on delete cascade,
  email       text not null,
  full_name   text,
  provider    text not null default 'email',
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

comment on table public.profiles is 'Public-facing user profile, one row per auth.users row.';

create table if not exists public.subscriptions (
  user_id               uuid primary key references auth.users (id) on delete cascade,
  plan                  text not null default 'FREE' check (plan in ('FREE', 'PRO')),
  tier                  text not null default 'free'
                          check (tier in ('free', 'trial', 'monthly', 'annual', 'lifetime')),
  status                text not null default 'active'
                          check (status in ('active', 'trialing', 'past_due', 'canceled')),
  source                text not null default 'signup'
                          check (source in ('signup', 'trial', 'checkout', 'demo-switch', 'stripe')),
  started_at            timestamptz not null default now(),
  renews_at             timestamptz,
  stripe_customer_id    text,
  stripe_subscription_id text,
  updated_at            timestamptz not null default now()
);

comment on table public.subscriptions is 'One current plan per user. Only the service role may write here.';

create table if not exists public.devices (
  id             uuid primary key default gen_random_uuid(),
  user_id        uuid not null references auth.users (id) on delete cascade,
  name           text not null,
  host           text not null default 'Premiere Pro 2025',
  os             text not null default 'Desktop',
  authorized_at  timestamptz not null default now(),
  last_active_at timestamptz not null default now(),
  current        boolean not null default false,
  revoked_at     timestamptz
);

create index if not exists devices_user_active_idx
  on public.devices (user_id) where revoked_at is null;

comment on table public.devices is 'Activated NLE installs. Revoked rows are kept for audit, not deleted.';

create table if not exists public.device_codes (
  code         text primary key,
  user_id      uuid not null references auth.users (id) on delete cascade,
  status       text not null default 'pending'
                 check (status in ('pending', 'approved', 'expired', 'canceled')),
  created_at   timestamptz not null default now(),
  expires_at   timestamptz not null default now() + interval '10 minutes',
  approved_at  timestamptz,
  device_id    uuid references public.devices (id) on delete set null,
  constraint device_codes_format check (code ~ '^[A-HJ-KM-NP-Z2-9]{4}-[A-HJ-KM-NP-Z2-9]{4}$')
);

create index if not exists device_codes_user_idx on public.device_codes (user_id, status);

comment on table public.device_codes is
  'Short-lived pairing codes (XXXX-XXXX, ambiguous glyphs removed). Codes are single-use.';

create table if not exists public.orders (
  id            uuid primary key default gen_random_uuid(),
  user_id       uuid not null references auth.users (id) on delete cascade,
  plan          text not null check (plan in ('monthly', 'annual', 'lifetime')),
  amount_cents  integer not null check (amount_cents >= 0),
  currency      text not null default 'usd',
  method        text not null default 'card',
  status        text not null default 'pending'
                  check (status in ('pending', 'paid', 'failed', 'refunded')),
  provider      text not null default 'stripe',
  provider_ref  text,
  created_at    timestamptz not null default now(),
  paid_at       timestamptz
);

create index if not exists orders_user_idx on public.orders (user_id, created_at desc);

-- ----------------------------------------------------------------------------
--  2. updated_at helper + new-user bootstrap
-- ----------------------------------------------------------------------------

create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

drop trigger if exists subscriptions_touch_updated_at on public.subscriptions;
create trigger subscriptions_touch_updated_at
  before update on public.subscriptions
  for each row execute function public.touch_updated_at();

-- Every new auth user gets a profile and a FREE subscription in the same
-- transaction as the auth.users insert, so the dashboard never sees a hole.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, email, full_name, provider)
  values (
    new.id,
    new.email,
    coalesce(
      new.raw_user_meta_data ->> 'full_name',
      new.raw_user_meta_data ->> 'name',
      split_part(new.email, '@', 1)
    ),
    coalesce(new.app_metadata ->> 'provider', 'email')
  )
  on conflict (id) do nothing;

  insert into public.subscriptions (user_id, plan, tier, status, source)
  values (new.id, 'FREE', 'free', 'active', 'signup')
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ----------------------------------------------------------------------------
--  3. Plan rules
-- ----------------------------------------------------------------------------

-- FREE = 1 active device, PRO (active or trialing) = 2.
create or replace function public.device_limit(p_user uuid)
returns integer
language sql
stable
security definer
set search_path = public
as $$
  select case
    when exists (
      select 1
      from public.subscriptions s
      where s.user_id = p_user
        and s.plan = 'PRO'
        and s.status in ('active', 'trialing')
    ) then 2
    else 1
  end;
$$;

-- A PRO plan is only valid until renews_at for monthly / annual tiers.
create or replace function public.is_pro(p_user uuid)
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.subscriptions s
    where s.user_id = p_user
      and s.plan = 'PRO'
      and s.status in ('active', 'trialing')
      and (s.renews_at is null or s.renews_at > now())
  );
$$;

-- ----------------------------------------------------------------------------
--  4. Device authorization RPCs (called from the site / extension)
-- ----------------------------------------------------------------------------

create or replace function public.create_device_code()
returns table (code text, expires_at timestamptz)
language plpgsql
security definer
set search_path = public
as $$
#variable_conflict use_column
declare
  alphabet constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  v_user   uuid := auth.uid();
  v_count  integer;
  v_limit  integer;
  v_raw    text;
  v_code   text;
  i        integer;
  attempt  integer;
begin
  if v_user is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select count(*) into v_count
  from public.devices d
  where d.user_id = v_user and d.revoked_at is null;

  v_limit := public.device_limit(v_user);
  if v_count >= v_limit then
    raise exception 'DEVICE_LIMIT';
  end if;

  -- Retire anything the user left hanging.
  update public.device_codes
  set status = 'expired'
  where user_id = v_user and status = 'pending' and expires_at < now();

  for attempt in 1..20 loop
    v_raw := '';
    for i in 1..8 loop
      v_raw := v_raw || substr(alphabet, 1 + floor(random() * length(alphabet))::integer, 1);
    end loop;
    v_code := substr(v_raw, 1, 4) || '-' || substr(v_raw, 5, 4);

    begin
      insert into public.device_codes (code, user_id, expires_at)
      values (v_code, v_user, now() + interval '10 minutes');

      return query select v_code, now() + interval '10 minutes';
      return;
    exception when unique_violation then
      -- Collision on a 31^8 keyspace is effectively impossible; try again.
    end;
  end loop;

  raise exception 'CODE_GENERATION_FAILED';
end;
$$;

create or replace function public.redeem_device_code(
  p_code text,
  p_name text default 'NLE workstation',
  p_host text default 'Premiere Pro 2025',
  p_os   text default 'Desktop'
)
returns public.devices
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user   uuid := auth.uid();
  v_code   public.device_codes;
  v_device public.devices;
  v_count  integer;
begin
  if v_user is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  select * into v_code
  from public.device_codes c
  where c.code = upper(trim(p_code))
  for update;

  if not found then
    raise exception 'CODE_NOT_FOUND';
  end if;
  if v_code.user_id <> v_user then
    raise exception 'FORBIDDEN';
  end if;
  if v_code.status <> 'pending' then
    raise exception 'CODE_EXPIRED';
  end if;
  if v_code.expires_at < now() then
    update public.device_codes set status = 'expired' where code = v_code.code;
    raise exception 'CODE_EXPIRED';
  end if;

  select count(*) into v_count
  from public.devices d
  where d.user_id = v_user and d.revoked_at is null;

  if v_count >= public.device_limit(v_user) then
    raise exception 'DEVICE_LIMIT';
  end if;

  insert into public.devices (user_id, name, host, os)
  values (
    v_user,
    coalesce(nullif(trim(p_name), ''), 'NLE workstation'),
    coalesce(nullif(trim(p_host), ''), 'Premiere Pro 2025'),
    coalesce(nullif(trim(p_os), ''), 'Desktop')
  )
  returning * into v_device;

  update public.device_codes
  set status = 'approved', approved_at = now(), device_id = v_device.id
  where code = v_code.code;

  return v_device;
end;
$$;

create or replace function public.revoke_device(p_device_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  v_user uuid := auth.uid();
begin
  if v_user is null then
    raise exception 'AUTH_REQUIRED' using errcode = '28000';
  end if;

  update public.devices
  set revoked_at = now(), current = false
  where id = p_device_id and user_id = v_user and revoked_at is null;

  return found;
end;
$$;

-- ----------------------------------------------------------------------------
--  5. Row-level security
-- ----------------------------------------------------------------------------

alter table public.profiles       enable row level security;
alter table public.subscriptions  enable row level security;
alter table public.devices        enable row level security;
alter table public.device_codes   enable row level security;
alter table public.orders         enable row level security;

-- profiles: read + update your own row (email / plan are not editable here)
drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update using (auth.uid() = id) with check (auth.uid() = id);

-- subscriptions: read-only for the owner. Writes come from the service role.
drop policy if exists "subscriptions_select_own" on public.subscriptions;
create policy "subscriptions_select_own" on public.subscriptions
  for select using (auth.uid() = user_id);

-- devices: read your own; deletion is done through revoke_device() / Worker so
-- the audit row survives.
drop policy if exists "devices_select_own" on public.devices;
create policy "devices_select_own" on public.devices
  for select using (auth.uid() = user_id);

-- device_codes: you can watch your own pending code. Creation happens through
-- create_device_code(), which checks the device limit atomically.
drop policy if exists "device_codes_select_own" on public.device_codes;
create policy "device_codes_select_own" on public.device_codes
  for select using (auth.uid() = user_id);

-- orders: receipts only.
drop policy if exists "orders_select_own" on public.orders;
create policy "orders_select_own" on public.orders
  for select using (auth.uid() = user_id);

-- ----------------------------------------------------------------------------
--  6. Privileges
-- ----------------------------------------------------------------------------

revoke all on function public.create_device_code() from public, anon;
revoke all on function public.redeem_device_code(text, text, text, text) from public, anon;
revoke all on function public.revoke_device(uuid) from public, anon;

grant execute on function public.create_device_code() to authenticated;
grant execute on function public.redeem_device_code(text, text, text, text) to authenticated;
grant execute on function public.revoke_device(uuid) to authenticated;

grant execute on function public.device_limit(uuid) to authenticated, service_role;
grant execute on function public.is_pro(uuid) to authenticated, service_role;

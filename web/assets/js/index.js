/* ============================================================================
 *  M Studio — Cloudflare Worker API
 *  ---------------------------------------------------------------------------
 *  One Worker in front of Supabase (Postgres + Auth), Stripe and R2. It is the
 *  only place that holds the service-role key, so plan changes, device
 *  approvals and receipts can never be forged by the browser.
 *
 *  Routes (all JSON, CORS-limited to ALLOWED_ORIGINS)
 *    GET    /api/health
 *    GET    /api/me
 *    GET    /api/devices
 *    DELETE /api/devices/:id
 *    POST   /api/devices/code                 create a 10-minute pairing code
 *    GET    /api/devices/code/:code           poll pairing status
 *    DELETE /api/devices/code/:code           cancel a pending code
 *    POST   /api/devices/code/:code/approve   extension side: redeem the code
 *    POST   /api/checkout/session             Stripe Checkout / local rail
 *    POST   /api/billing/portal               Stripe customer portal
 *    POST   /api/webhooks/stripe              activates / downgrades plans
 *    GET    /api/download/:platform           R2 installer download
 *
 *  Required secrets (wrangler secret put …)
 *    SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY, SUPABASE_ANON_KEY,
 *    SUPABASE_JWT_SECRET (legacy HS256 projects) or JWKS verification (ES256),
 *    STRIPE_SECRET_KEY, STRIPE_WEBHOOK_SECRET, STRIPE_PRICE_* (optional)
 *
 *  Required vars
 *    APP_URL, ALLOWED_ORIGINS, LOCAL_CHECKOUT_URL (optional)
 * ========================================================================== */

const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; // no 0/O/1/I/L
const CODE_TTL_MS = 10 * 60 * 1000;
const FREE_DEVICE_LIMIT = 1;
const PRO_DEVICE_LIMIT = 2;

const PLANS = {
  monthly: { amountCents: 1900, interval: 'month', label: 'Pro Monthly' },
  annual: { amountCents: 12900, interval: 'year', label: 'Pro Annual' },
  lifetime: { amountCents: 29900, interval: null, label: 'Pro Lifetime' }
};

/* ---------------------------------------------------------------------------
 *  Small utilities
 * ------------------------------------------------------------------------- */

class ApiError extends Error {
  constructor(code, message, status = 400) {
    super(message);
    this.code = code;
    this.status = status;
  }
}

function json(data, status, extra) {
  return new Response(JSON.stringify(data), {
    status: status || 200,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...(extra || {}) }
  });
}

function corsHeaders(request, env) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const permit = allowed.includes('*') || (origin && allowed.includes(origin));
  if (!permit) return { Vary: 'Origin' };
  return {
    'Access-Control-Allow-Origin': origin || '*',
    'Access-Control-Allow-Methods': 'GET,POST,DELETE,OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type,Authorization,apikey',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin'
  };
}

function b64urlToBytes(value) {
  const pad = value.length % 4 === 0 ? '' : '='.repeat(4 - (value.length % 4));
  const binary = atob(value.replace(/-/g, '+').replace(/_/g, '/') + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) out[i] = binary.charCodeAt(i);
  return out;
}

function b64urlToString(value) {
  return new TextDecoder().decode(b64urlToBytes(value));
}

function timingSafeEqual(a, b) {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

function generateCode() {
  const bytes = new Uint8Array(8);
  const limit = 256 - (256 % CODE_ALPHABET.length);
  // Rejection sampling keeps every symbol equally likely.
  for (let i = 0; i < bytes.length; i += 1) {
    let b;
    do { crypto.getRandomValues(bytes.subarray(i, i + 1)); b = bytes[i]; } while (b >= limit);
  }
  let raw = '';
  for (let i = 0; i < 8; i += 1) raw += CODE_ALPHABET[bytes[i] % CODE_ALPHABET.length];
  return raw.slice(0, 4) + '-' + raw.slice(4);
}

/* ---------------------------------------------------------------------------
 *  Supabase Auth — verify access tokens (HS256 secret or ES256/RS256 via JWKS)
 * ------------------------------------------------------------------------- */

let jwksCache = { url: '', keys: null, fetchedAt: 0 };

async function getJwks(env) {
  const url = `${env.SUPABASE_URL.replace(/\/$/, '')}/auth/v1/.well-known/jwks.json`;
  if (jwksCache.url === url && jwksCache.keys && Date.now() - jwksCache.fetchedAt < 60 * 60 * 1000) {
    return jwksCache.keys;
  }
  const res = await fetch(url, { headers: { apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY } });
  if (!res.ok) throw new ApiError('AUTH_UNAVAILABLE', 'Could not verify your session right now. Try again in a moment.', 503);
  const body = await res.json();
  jwksCache = { url, keys: body.keys || [], fetchedAt: Date.now() };
  return jwksCache.keys;
}

async function verifyJwt(token, env) {
  const parts = String(token || '').split('.');
  if (parts.length !== 3) throw new ApiError('AUTH_REQUIRED', 'Sign in to continue.', 401);

  let header;
  let payload;
  try {
    header = JSON.parse(b64urlToString(parts[0]));
    payload = JSON.parse(b64urlToString(parts[1]));
  } catch (err) {
    throw new ApiError('AUTH_INVALID', 'Your session is not valid. Sign in again.', 401);
  }

  if (payload.exp && Date.now() / 1000 > payload.exp + 30) {
    throw new ApiError('AUTH_EXPIRED', 'Your session expired. Sign in again.', 401);
  }

  const signedData = `${parts[0]}.${parts[1]}`;
  const signature = b64urlToBytes(parts[2]);
  const data = new TextEncoder().encode(signedData);
  let valid = false;

  try {
    if (header.alg === 'HS256') {
      if (!env.SUPABASE_JWT_SECRET) {
        throw new ApiError('AUTH_NOT_CONFIGURED', 'JWT verification is not configured on the API.', 500);
      }
      const key = await crypto.subtle.importKey(
        'raw', new TextEncoder().encode(env.SUPABASE_JWT_SECRET),
        { name: 'HMAC', hash: 'SHA-256' }, false, ['verify']
      );
      valid = await crypto.subtle.verify('HMAC', key, signature, data);
    } else if (header.alg === 'ES256' || header.alg === 'RS256') {
      const keys = await getJwks(env);
      const jwk = keys.find((k) => k.kid === header.kid) || keys[0];
      if (!jwk) throw new ApiError('AUTH_UNAVAILABLE', 'No signing key found for this token.', 503);
      const algorithm = header.alg === 'ES256'
        ? { name: 'ECDSA', namedCurve: 'P-256' }
        : { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' };
      const key = await crypto.subtle.importKey('jwk', jwk, algorithm, false, ['verify']);
      valid = await crypto.subtle.verify(
        header.alg === 'ES256' ? { name: 'ECDSA', hash: 'SHA-256' } : 'RSASSA-PKCS1-v1_5',
        key, signature, data
      );
    } else {
      throw new ApiError('AUTH_INVALID', 'Unsupported token algorithm.', 401);
    }
  } catch (err) {
    if (err instanceof ApiError) throw err;
    throw new ApiError('AUTH_INVALID', 'Your session is not valid. Sign in again.', 401);
  }

  if (!valid) throw new ApiError('AUTH_INVALID', 'Your session is not valid. Sign in again.', 401);
  return payload;
}

async function requireUser(request, env) {
  const auth = request.headers.get('Authorization') || '';
  const match = auth.match(/^Bearer\s+(.+)$/i);
  if (!match) throw new ApiError('AUTH_REQUIRED', 'Sign in to continue.', 401);
  const payload = await verifyJwt(match[1], env);
  if (!payload.sub) throw new ApiError('AUTH_INVALID', 'Your session is not valid. Sign in again.', 401);
  return { id: payload.sub, email: payload.email || '', token: match[1] };
}

/* ---------------------------------------------------------------------------
 *  PostgREST helpers
 * ------------------------------------------------------------------------- */

function serviceHeaders(env, extra) {
  return {
    apikey: env.SUPABASE_SERVICE_ROLE_KEY,
    Authorization: `Bearer ${env.SUPABASE_SERVICE_ROLE_KEY}`,
    'Content-Type': 'application/json',
    ...(extra || {})
  };
}

async function sb(env, path, init) {
  const options = { ...(init || {}), headers: serviceHeaders(env, init && init.headers) };
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`, options);
  if (!res.ok) {
    const text = await res.text().catch(() => '');
    console.error('[M Studio API] Supabase error', res.status, path, text.slice(0, 400));
    throw new ApiError('DB_ERROR', 'The account service is unavailable. Try again shortly.', 500);
  }
  if (res.status === 204) return null;
  const text = await res.text();
  return text ? JSON.parse(text) : null;
}

/* Same request, but authenticated as the end user so auth.uid() resolves. */
async function sbAsUser(env, token, path, init) {
  const options = {
    ...(init || {}),
    headers: {
      apikey: env.SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      ...(init && init.headers)
    }
  };
  const res = await fetch(`${env.SUPABASE_URL.replace(/\/$/, '')}/rest/v1/${path}`, options);
  const text = await res.text();
  if (!res.ok) {
    let code = 'REQUEST_FAILED';
    let message = 'The request could not be completed.';
    try {
      const body = JSON.parse(text);
      code = body.code || code;
      message = body.message || message;
    } catch (err) { /* plain text error */ }
    const status = code === 'AUTH_REQUIRED' ? 401 : code === 'DEVICE_LIMIT' ? 409 : code === 'CODE_EXPIRED' || code === 'CODE_NOT_FOUND' ? 410 : 400;
    throw new ApiError(code, friendlyRpcMessage(code, message), status);
  }
  return text ? JSON.parse(text) : null;
}

function friendlyRpcMessage(code, fallback) {
  switch (code) {
    case 'DEVICE_LIMIT': return 'Your plan’s device limit is already in use.';
    case 'CODE_EXPIRED': return 'This code has expired. Generate a new one.';
    case 'CODE_NOT_FOUND': return 'That code doesn’t match an active request.';
    case 'AUTH_REQUIRED': return 'Sign in to continue.';
    case 'FORBIDDEN': return 'That code belongs to a different account.';
    default: return fallback;
  }
}

/* ---------------------------------------------------------------------------
 *  Domain helpers
 * ------------------------------------------------------------------------- */

function isPro(sub) {
  return Boolean(sub && sub.plan === 'PRO' && ['active', 'trialing'].includes(sub.status) && (!sub.renews_at || new Date(sub.renews_at) > new Date()));
}

function deviceLimitFor(sub) {
  return isPro(sub) ? PRO_DEVICE_LIMIT : FREE_DEVICE_LIMIT;
}

function mapDevice(row) {
  return {
    id: row.id,
    name: row.name,
    host: row.host,
    os: row.os,
    authorizedAt: row.authorized_at,
    lastActiveAt: row.last_active_at,
    current: Boolean(row.current)
  };
}

async function getSubscription(env, userId) {
  const rows = await sb(env, `subscriptions?user_id=eq.${encodeURIComponent(userId)}&select=*`);
  return (rows && rows[0]) || null;
}

async function listDevices(env, userId) {
  return sb(env, `devices?user_id=eq.${encodeURIComponent(userId)}&revoked_at=is.null&select=*&order=authorized_at.desc`);
}

/* ---------------------------------------------------------------------------
 *  Route handlers
 * ------------------------------------------------------------------------- */

async function handleCreateCode(env, user) {
  const [devices, sub] = await Promise.all([listDevices(env, user.id), getSubscription(env, user.id)]);
  if (devices.length >= deviceLimitFor(sub)) {
    throw new ApiError('DEVICE_LIMIT', 'Your plan’s device limit is already in use.', 409);
  }

  // Retire abandoned codes before issuing a new one.
  await sb(env, `device_codes?user_id=eq.${encodeURIComponent(user.id)}&status=eq.pending&expires_at=lt.${new Date().toISOString()}`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'expired' })
  });

  let code = '';
  for (let attempt = 0; attempt < 8; attempt += 1) {
    const candidate = generateCode();
    const clash = await sb(env, `device_codes?code=eq.${encodeURIComponent(candidate)}&select=code`);
    if (!clash || clash.length === 0) { code = candidate; break; }
  }
  if (!code) throw new ApiError('CODE_GENERATION_FAILED', 'Could not generate a code. Try again.', 500);

  const expiresAt = new Date(Date.now() + CODE_TTL_MS).toISOString();
  await sb(env, 'device_codes', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ code, user_id: user.id, expires_at: expiresAt })
  });

  return json({ code, expiresAt }, 201);
}

async function handleGetCode(env, user, code) {
  const rows = await sb(env, `device_codes?code=eq.${encodeURIComponent(code)}&user_id=eq.${encodeURIComponent(user.id)}&select=*`);
  const row = rows && rows[0];
  if (!row) throw new ApiError('CODE_NOT_FOUND', 'That code doesn’t match an active request.', 404);

  if (row.status === 'pending' && new Date(row.expires_at) < new Date()) {
    await sb(env, `device_codes?code=eq.${encodeURIComponent(code)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ status: 'expired' })
    });
    return json({ status: 'expired', expiresAt: row.expires_at });
  }

  let device = null;
  if (row.device_id) {
    const devices = await sb(env, `devices?id=eq.${encodeURIComponent(row.device_id)}&select=*`);
    device = devices && devices[0] ? mapDevice(devices[0]) : null;
  }
  return json({ status: row.status, expiresAt: row.expires_at, device });
}

async function handleCancelCode(env, user, code) {
  await sb(env, `device_codes?code=eq.${encodeURIComponent(code)}&user_id=eq.${encodeURIComponent(user.id)}&status=eq.pending`, {
    method: 'PATCH',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({ status: 'canceled' })
  });
  return json({ ok: true });
}

async function handleApproveCode(env, user, code, body) {
  // The SQL function locks the code row, re-checks the limit, inserts the
  // device and flips the code to approved in one transaction.
  const payload = {
    p_code: code,
    p_name: body.name || 'NLE workstation',
    p_host: body.host || 'Premiere Pro 2025',
    p_os: body.os || 'Desktop'
  };
  const device = await sbAsUser(env, user.token, 'rpc/redeem_device_code', {
    method: 'POST',
    body: JSON.stringify(payload)
  });
  return json({ status: 'approved', device: mapDevice(device) }, 201);
}

async function handleCheckout(env, user, body) {
  const planId = String(body.plan || '');
  const plan = PLANS[planId];
  if (!plan) throw new ApiError('UNKNOWN_PLAN', 'That plan is not available.', 400);

  const method = String(body.method || 'card');
  const appUrl = String(env.APP_URL || '').replace(/\/$/, '');
  const orderId = crypto.randomUUID();

  if (!env.STRIPE_SECRET_KEY) {
    // Local / regional rail: hand the user a hosted checkout link that your
    // payment partner calls back into /api/webhooks/stripe or your own webhook.
    if (env.LOCAL_CHECKOUT_URL) {
      const url = new URL(env.LOCAL_CHECKOUT_URL);
      url.searchParams.set('plan', planId);
      url.searchParams.set('ref', orderId);
      url.searchParams.set('email', user.email);
      await sb(env, 'orders', {
        method: 'POST',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          id: orderId, user_id: user.id, plan: planId, amount_cents: plan.amountCents,
          method, status: 'pending', provider: 'local'
        })
      });
      return json({ url: url.toString(), orderId });
    }
    throw new ApiError('PAYMENTS_NOT_CONFIGURED', 'Payments are not configured yet. Email support@mstudio.app and we will activate your plan manually.', 503);
  }

  const params = new URLSearchParams();
  params.set('mode', plan.interval ? 'subscription' : 'payment');
  params.set('success_url', `${appUrl}/?checkout=success&plan=${planId}`);
  params.set('cancel_url', `${appUrl}/?checkout=cancel`);
  params.set('customer_email', user.email);
  params.set('client_reference_id', orderId);
  params.set('line_items[0][quantity]', '1');
  params.set('line_items[0][price_data][currency]', 'usd');
  params.set('line_items[0][price_data][unit_amount]', String(plan.amountCents));
  params.set('line_items[0][price_data][product_data][name]', `M Studio PRO — ${plan.label}`);
  params.set('line_items[0][price_data][product_data][description]', 'All 10 tools, 2 devices, editable timeline layers');
  if (plan.interval) {
    params.set('line_items[0][price_data][recurring][interval]', plan.interval);
    params.set('subscription_data[metadata][user_id]', user.id);
    params.set('subscription_data[metadata][plan]', planId);
  }
  params.set('metadata[user_id]', user.id);
  params.set('metadata[plan]', planId);
  params.set('metadata[order_id]', orderId);

  const res = await fetch('https://api.stripe.com/v1/checkout/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params.toString()
  });
  const session = await res.json();
  if (!res.ok) {
    console.error('[M Studio API] Stripe session failed', session);
    throw new ApiError('CHECKOUT_FAILED', (session.error && session.error.message) || 'Could not start checkout. Try again.', 502);
  }

  await sb(env, 'orders', {
    method: 'POST',
    headers: { Prefer: 'return=minimal' },
    body: JSON.stringify({
      id: orderId, user_id: user.id, plan: planId, amount_cents: plan.amountCents,
      method, status: 'pending', provider: 'stripe', provider_ref: session.id
    })
  });

  return json({ url: session.url, orderId });
}

async function handlePortal(env, user) {
  const sub = await getSubscription(env, user.id);
  if (!sub || !sub.stripe_customer_id) {
    throw new ApiError('NO_CUSTOMER', 'No paid subscription is attached to this account yet.', 400);
  }
  if (!env.STRIPE_SECRET_KEY) {
    throw new ApiError('PAYMENTS_NOT_CONFIGURED', 'The billing portal is not configured yet.', 503);
  }
  const params = new URLSearchParams({
    customer: sub.stripe_customer_id,
    return_url: `${String(env.APP_URL || '').replace(/\/$/, '')}/#pricing`
  });
  const res = await fetch('https://api.stripe.com/v1/billing_portal/sessions', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${env.STRIPE_SECRET_KEY}`,
      'Content-Type': 'application/x-www-form-urlencoded'
    },
    body: params.toString()
  });
  const session = await res.json();
  if (!res.ok) throw new ApiError('PORTAL_FAILED', 'Could not open the billing portal. Try again.', 502);
  return json({ url: session.url });
}

/* ---------------------------------------------------------------------------
 *  Stripe webhook — signature check with Web Crypto
 * ------------------------------------------------------------------------- */

async function verifyStripeSignature(payload, header, secret) {
  if (!header || !secret) return false;
  const parts = {};
  header.split(',').forEach((chunk) => {
    const [k, v] = chunk.split('=');
    if (!k || !v) return;
    if (!parts[k]) parts[k] = [];
    parts[k].push(v);
  });
  const timestamp = parts.t && parts.t[0];
  if (!timestamp) return false;
  if (Math.abs(Date.now() / 1000 - Number(timestamp)) > 300) return false;

  const key = await crypto.subtle.importKey(
    'raw', new TextEncoder().encode(secret),
    { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']
  );
  const mac = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${timestamp}.${payload}`));
  const expected = Array.from(new Uint8Array(mac)).map((b) => b.toString(16).padStart(2, '0')).join('');
  return (parts.v1 || []).some((sig) => timingSafeEqual(sig, expected));
}

function renewalDate(tier) {
  const d = new Date();
  if (tier === 'monthly') d.setMonth(d.getMonth() + 1);
  else if (tier === 'annual') d.setFullYear(d.getFullYear() + 1);
  else return null;
  return d.toISOString();
}

async function activateSubscription(env, { userId, planId, customerId, subscriptionId }) {
  const plan = PLANS[planId] || PLANS.monthly;
  await sb(env, 'subscriptions?on_conflict=user_id', {
    method: 'POST',
    headers: { Prefer: 'resolution=merge-duplicates,return=minimal' },
    body: JSON.stringify({
      user_id: userId,
      plan: 'PRO',
      tier: planId,
      status: 'active',
      source: 'stripe',
      started_at: new Date().toISOString(),
      renews_at: renewalDate(planId),
      stripe_customer_id: customerId || null,
      stripe_subscription_id: subscriptionId || null
    })
  });
}

async function handleStripeWebhook(request, env) {
  if (!env.STRIPE_WEBHOOK_SECRET) throw new ApiError('WEBHOOK_NOT_CONFIGURED', 'Webhook secret missing.', 503);
  const payload = await request.text();
  const ok = await verifyStripeSignature(payload, request.headers.get('stripe-signature'), env.STRIPE_WEBHOOK_SECRET);
  if (!ok) return json({ error: 'invalid_signature' }, 400, {});

  let event;
  try { event = JSON.parse(payload); } catch (err) { return json({ error: 'invalid_payload' }, 400, {}); }

  const object = event.data && event.data.object ? event.data.object : {};

  if (event.type === 'checkout.session.completed') {
    const userId = object.metadata && object.metadata.user_id;
    const planId = (object.metadata && object.metadata.plan) || 'monthly';
    if (userId) {
      await activateSubscription(env, {
        userId,
        planId,
        customerId: object.customer,
        subscriptionId: object.subscription
      });
      if (object.id) {
        await sb(env, `orders?provider_ref=eq.${encodeURIComponent(object.id)}`, {
          method: 'PATCH',
          headers: { Prefer: 'return=minimal' },
          body: JSON.stringify({ status: 'paid', paid_at: new Date().toISOString() })
        });
      }
    }
  } else if (event.type === 'customer.subscription.deleted') {
    const userId = object.metadata && object.metadata.user_id;
    if (userId) {
      await sb(env, `subscriptions?user_id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({ plan: 'FREE', tier: 'free', status: 'canceled', renews_at: null })
      });
    }
  } else if (event.type === 'customer.subscription.updated') {
    const userId = object.metadata && object.metadata.user_id;
    if (userId) {
      const active = ['active', 'trialing'].includes(object.status);
      await sb(env, `subscriptions?user_id=eq.${encodeURIComponent(userId)}`, {
        method: 'PATCH',
        headers: { Prefer: 'return=minimal' },
        body: JSON.stringify({
          plan: active ? 'PRO' : 'FREE',
          status: active ? object.status : 'canceled',
          renews_at: object.current_period_end ? new Date(object.current_period_end * 1000).toISOString() : null
        })
      });
    }
  }

  return json({ received: true }, 200, {});
}

/* ---------------------------------------------------------------------------
 *  Installer downloads (R2 binding, or redirect to public URLs)
 * ------------------------------------------------------------------------- */

async function handleDownload(env, platform) {
  const key = platform === 'mac' || platform === 'macos' ? 'mac' : platform === 'win' || platform === 'windows' ? 'win' : null;
  if (!key) throw new ApiError('UNKNOWN_PLATFORM', 'Unknown download platform.', 404);

  if (env.DOWNLOADS) {
    const filename = key === 'mac' ? 'MStudio-1.8.0-macOS-universal.pkg' : 'MStudio-1.8.0-Windows-x64.exe';
    const object = await env.DOWNLOADS.get(filename);
    if (!object) throw new ApiError('NOT_FOUND', 'That installer is not in the release bucket yet.', 404);
    const headers = new Headers();
    object.writeHttpMetadata(headers);
    headers.set('Content-Disposition', `attachment; filename="${filename}"`);
    headers.set('Cache-Control', 'public, max-age=300');
    return new Response(object.body, { headers });
  }

  const url = key === 'mac' ? env.MAC_DOWNLOAD_URL : env.WIN_DOWNLOAD_URL;
  if (!url) throw new ApiError('NOT_FOUND', 'Installer downloads are not configured yet.', 404);
  return Response.redirect(url, 302);
}

/* ---------------------------------------------------------------------------
 *  Router
 * ------------------------------------------------------------------------- */

async function route(request, env, path) {
  if (path === '/api/health' && request.method === 'GET') {
    return json({ ok: true, service: 'mstudio-api', time: new Date().toISOString() }, 200);
  }

  if (path === '/api/webhooks/stripe' && request.method === 'POST') {
    return await handleStripeWebhook(request, env);
  }

  if (path.startsWith('/api/download/') && request.method === 'GET') {
    return await handleDownload(env, path.split('/').pop());
  }

  if (path === '/api/me' && request.method === 'GET') {
    const user = await requireUser(request, env);
    const [profiles, sub, devices] = await Promise.all([
      sb(env, `profiles?id=eq.${encodeURIComponent(user.id)}&select=*`),
      getSubscription(env, user.id),
      listDevices(env, user.id)
    ]);
    return json({
      user: { id: user.id, email: user.email },
      profile: (profiles && profiles[0]) || null,
      subscription: sub,
      deviceCount: devices.length,
      deviceLimit: deviceLimitFor(sub)
    }, 200);
  }

  if (path === '/api/devices' && request.method === 'GET') {
    const user = await requireUser(request, env);
    const devices = await listDevices(env, user.id);
    return json({ devices: devices.map(mapDevice) }, 200);
  }

  const deviceMatch = path.match(/^\/api\/devices\/([0-9a-f-]{36})$/i);
  if (deviceMatch && request.method === 'DELETE') {
    const user = await requireUser(request, env);
    await sb(env, `devices?id=eq.${encodeURIComponent(deviceMatch[1])}&user_id=eq.${encodeURIComponent(user.id)}`, {
      method: 'PATCH',
      headers: { Prefer: 'return=minimal' },
      body: JSON.stringify({ revoked_at: new Date().toISOString(), current: false })
    });
    return json({ ok: true }, 200);
  }

  if (path === '/api/devices/code' && request.method === 'POST') {
    const user = await requireUser(request, env);
    return await handleCreateCode(env, user);
  }

  const approveMatch = path.match(/^\/api\/devices\/code\/([A-Z0-9-]{9})\/approve$/i);
  if (approveMatch && request.method === 'POST') {
    const user = await requireUser(request, env);
    const body = await request.json().catch(() => ({}));
    return await handleApproveCode(env, user, approveMatch[1].toUpperCase(), body);
  }

  const codeMatch = path.match(/^\/api\/devices\/code\/([A-Z0-9-]{9})$/i);
  if (codeMatch) {
    const user = await requireUser(request, env);
    const code = codeMatch[1].toUpperCase();
    if (request.method === 'GET') return await handleGetCode(env, user, code);
    if (request.method === 'DELETE') return await handleCancelCode(env, user, code);
  }

  if (path === '/api/checkout/session' && request.method === 'POST') {
    const user = await requireUser(request, env);
    const body = await request.json().catch(() => ({}));
    return await handleCheckout(env, user, body);
  }

  if (path === '/api/billing/portal' && request.method === 'POST') {
    const user = await requireUser(request, env);
    return await handlePortal(env, user);
  }

  return json({ code: 'NOT_FOUND', message: 'Unknown endpoint.' }, 404);
}

export default {
  async fetch(request, env) {
    const url = new URL(request.url);
    const cors = corsHeaders(request, env);

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: cors });

    let response;
    try {
      response = await route(request, env, url.pathname.replace(/\/+$/, '') || '/');
    } catch (err) {
      if (err instanceof ApiError) {
        response = json({ code: err.code, message: err.message }, err.status);
      } else {
        console.error('[M Studio API] Unhandled error', err);
        response = json({ code: 'INTERNAL', message: 'Something went wrong on our side. Try again in a moment.' }, 500);
      }
    }

    // Every response — JSON, redirect or R2 stream — gets the same CORS policy.
    const headers = new Headers(response.headers);
    Object.entries(cors).forEach(([key, value]) => headers.set(key, value));
    return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
  }
};

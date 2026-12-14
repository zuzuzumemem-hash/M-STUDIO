/* ==========================================================================
   M Studio — client state store
   --------------------------------------------------------------------------
   Persists everything account-scoped under one localStorage key. Accounts are
   keyed by lower-cased email so signing out and back in as another demo user
   keeps plans, devices, and receipts separate.

   Shape:
   {
     version: 1,
     currentEmail: string | null,
     accounts: {
       [email]: {
         profile: { id, name, email, provider, createdAt },
         plan: 'FREE' | 'PRO',
         planDetail: { tier, status, startedAt, renewsAt, source },
         devices: [{ id, name, host, os, authorizedAt, lastActiveAt, current }],
         billing: [{ id, date, description, amount, status, method }],
         issuedCodes: [string],
         pendingDevice: { code, createdAt, expiresAt } | null
       }
     }
   }
   ========================================================================== */
(function () {
  'use strict';

  const STORAGE_KEY = 'mstudio:v1';
  const listeners = new Set();
  let memoryOnly = false;

  function nowIso() { return new Date().toISOString(); }

  function addDays(days) {
    const d = new Date();
    d.setDate(d.getDate() + days);
    return d.toISOString();
  }

  function addMonths(months) {
    const d = new Date();
    d.setMonth(d.getMonth() + months);
    return d.toISOString();
  }

  function uid(prefix) {
    const bytes = new Uint8Array(8);
    if (window.crypto && window.crypto.getRandomValues) {
      window.crypto.getRandomValues(bytes);
    } else {
      for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
    }
    let out = '';
    for (let i = 0; i < bytes.length; i += 1) out += bytes[i].toString(16).padStart(2, '0');
    return prefix + '_' + out;
  }

  function defaultState() {
    return { version: 1, currentEmail: null, accounts: {} };
  }

  function loadState() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      if (!raw) return defaultState();
      const parsed = JSON.parse(raw);
      if (!parsed || typeof parsed !== 'object' || !parsed.accounts) return defaultState();
      return {
        version: 1,
        currentEmail: typeof parsed.currentEmail === 'string' ? parsed.currentEmail : null,
        accounts: parsed.accounts
      };
    } catch (err) {
      memoryOnly = true;
      return defaultState();
    }
  }

  let state = loadState();

  function persist() {
    if (memoryOnly) return;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (err) {
      memoryOnly = true;
    }
  }

  function emit() {
    persist();
    const user = getUser();
    const account = getAccount();
    listeners.forEach(function (fn) {
      try { fn(user, account); } catch (err) { console.error('[MStudio store] listener failed', err); }
    });
  }

  function currentKey() {
    return state.currentEmail ? state.currentEmail.toLowerCase() : null;
  }

  function getAccount() {
    const key = currentKey();
    if (!key) return null;
    return state.accounts[key] || null;
  }

  function getUser() {
    const account = getAccount();
    return account ? account.profile : null;
  }

  function detectDevice() {
    const ua = navigator.userAgent || '';
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    const isMac = /Mac/i.test(platform) || /Mac OS X/i.test(ua);
    const isWin = /Win/i.test(platform) || /Windows/i.test(ua);
    if (isMac) return { model: 'MacBook Pro', os: 'macOS' };
    if (isWin) return { model: 'Windows workstation', os: 'Windows 11' };
    return { model: 'Editing workstation', os: 'Desktop' };
  }

  function createAccount(profile) {
    const email = profile.email.trim();
    const key = email.toLowerCase();
    const name = (profile.name || email.split('@')[0]).trim();
    const firstName = name.split(/\s+/)[0] || 'Editor';
    const device = detectDevice();
    const now = nowIso();
    const account = {
      profile: {
        id: profile.id || uid('usr'),
        name: name,
        email: email,
        provider: profile.provider || 'email',
        createdAt: now
      },
      plan: 'FREE',
      planDetail: { tier: 'free', status: 'active', startedAt: now, renewsAt: null, source: 'signup' },
      devices: [
        {
          id: uid('dev'),
          name: firstName + '’s ' + device.model,
          host: 'Premiere Pro 2025',
          os: device.os,
          authorizedAt: now,
          lastActiveAt: now,
          current: true
        }
      ],
      billing: [],
      issuedCodes: [],
      pendingDevice: null
    };
    state.accounts[key] = account;
    return account;
  }

  const Store = {
    /* ---------- auth ---------- */
    signIn: function (profile) {
      const email = String(profile.email || '').trim();
      if (!email) throw new Error('An email address is required.');
      const key = email.toLowerCase();
      let account = state.accounts[key];
      if (!account) {
        account = createAccount(profile);
      } else {
        // Keep the user's chosen display name; only refresh auth metadata.
        account.profile.provider = profile.provider || account.profile.provider;
        if (profile.id) account.profile.id = profile.id;
        if (!account.profile.name) account.profile.name = profile.name || email.split('@')[0];
      }
      state.currentEmail = key;
      emit();
      return account;
    },

    signOut: function () {
      state.currentEmail = null;
      emit();
    },

    /* ---------- reads ---------- */
    getUser: getUser,
    getAccount: getAccount,
    isSignedIn: function () { return Boolean(getAccount()); },
    isPro: function () {
      const account = getAccount();
      if (!account || account.plan !== 'PRO') return false;
      const d = account.planDetail || {};
      if (d.status === 'past_due') return false;
      // A canceled plan stays PRO until the period the user already paid for ends.
      if (d.status === 'canceled' && d.renewsAt && new Date(d.renewsAt).getTime() <= Date.now()) return false;
      return true;
    },
    deviceLimit: function () {
      return Store.isPro() ? 2 : 1;
    },
    subscribe: function (fn) {
      listeners.add(fn);
      return function () { listeners.delete(fn); };
    },

    /* ---------- profile ---------- */
    updateProfileName: function (name) {
      const clean = String(name || '').trim().slice(0, 60);
      if (clean.length < 2) throw new Error('Enter at least 2 characters for your name.');
      const account = getAccount();
      if (!account) throw new Error('You are not signed in.');
      account.profile.name = clean;
      emit();
      return account.profile;
    },

    /* ---------- plans ---------- */
    setPlanDemo: function (plan) {
      const account = getAccount();
      if (!account) return null;
      const now = nowIso();
      if (plan === 'PRO') {
        account.plan = 'PRO';
        account.planDetail = {
          tier: 'monthly',
          status: 'active',
          startedAt: now,
          renewsAt: addMonths(1),
          source: 'demo-switch'
        };
      } else {
        account.plan = 'FREE';
        account.planDetail = { tier: 'free', status: 'active', startedAt: now, renewsAt: null, source: 'demo-switch' };
      }
      emit();
      return account;
    },

    // Cancels auto-renewal but keeps PRO until renewsAt, matching the billing copy.
    cancelRenewal: function () {
      const account = getAccount();
      if (!account) throw new Error('You are not signed in.');
      const d = account.planDetail || {};
      if (account.plan !== 'PRO' || d.tier === 'free') throw new Error('There is no paid plan to cancel.');
      if (d.tier === 'lifetime') throw new Error('Lifetime plans have no renewal to cancel.');
      if (d.tier === 'trial') throw new Error('The trial ends on its own — there is nothing to cancel.');
      if (d.status === 'canceled') return account;

      const now = nowIso();
      account.planDetail = {
        tier: d.tier,
        status: 'canceled',
        startedAt: d.startedAt,
        renewsAt: d.renewsAt,
        source: d.source,
        canceledAt: now
      };
      account.billing.push({
        id: uid('rcpt'),
        date: now,
        description: 'Renewal canceled — access continues until ' + Store.formatDate(d.renewsAt),
        amount: 0,
        status: 'Canceled',
        method: 'Dashboard'
      });
      emit();
      return account;
    },

    startTrial: function () {
      const account = getAccount();
      if (!account) throw new Error('Sign in to start your trial.');
      if (account.plan === 'PRO') return account;
      const now = nowIso();
      account.plan = 'PRO';
      account.planDetail = {
        tier: 'trial',
        status: 'trialing',
        startedAt: now,
        renewsAt: addDays(7),
        source: 'trial'
      };
      account.billing.push({
        id: uid('rcpt'),
        date: now,
        description: '7-day free trial — started',
        amount: 0,
        status: 'Trial',
        method: 'No card required'
      });
      emit();
      return account;
    },

    activatePlan: function (planId, methodLabel, amount, orderId) {
      const account = getAccount();
      if (!account) throw new Error('Sign in to activate a plan.');
      const now = nowIso();
      const tiers = {
        monthly: { label: 'Pro Monthly', renewsAt: addMonths(1), note: 'Billed monthly · cancel anytime' },
        annual: { label: 'Pro Annual', renewsAt: addMonths(12), note: 'Billed yearly · cancel anytime' },
        lifetime: { label: 'Pro Lifetime', renewsAt: null, note: 'One-time payment · no renewal' }
      };
      const tier = tiers[planId];
      if (!tier) throw new Error('Unknown plan.');
      account.plan = 'PRO';
      account.planDetail = {
        tier: planId,
        status: 'active',
        startedAt: now,
        renewsAt: tier.renewsAt,
        source: 'checkout'
      };
      const entry = {
        id: orderId || uid('ord'),
        date: now,
        description: tier.label + ' — ' + tier.note,
        amount: Number(amount) || 0,
        status: 'Paid',
        method: methodLabel || 'Card'
      };
      account.billing.push(entry);
      emit();
      return { account: account, entry: entry };
    },

    /* ---------- devices ---------- */
    addDevice: function (device) {
      const account = getAccount();
      if (!account) throw new Error('You are not signed in.');
      account.devices.push(device);
      account.pendingDevice = null;
      emit();
      return device;
    },
    removeDevice: function (id) {
      const account = getAccount();
      if (!account) return;
      account.devices = account.devices.filter(function (d) { return d.id !== id; });
      emit();
    },
    setDevices: function (devices) {
      const account = getAccount();
      if (!account) return;
      account.devices = Array.isArray(devices) ? devices : [];
      emit();
    },
    setPendingDevice: function (pending) {
      const account = getAccount();
      if (!account) return;
      account.pendingDevice = pending;
      emit();
    },
    rememberCode: function (code) {
      const account = getAccount();
      if (!account) return;
      account.issuedCodes = (account.issuedCodes || []).concat([code]).slice(-100);
    },

    /* ---------- helpers / formatting ---------- */
    uid: uid,
    newId: uid,
    formatDate: function (iso, opts) {
      if (!iso) return '—';
      const d = new Date(iso);
      if (isNaN(d.getTime())) return '—';
      return new Intl.DateTimeFormat('en-US', opts || { month: 'short', day: 'numeric', year: 'numeric' }).format(d);
    },
    formatMoney: function (amount) {
      return '$' + Number(amount || 0).toFixed(2);
    },
    daysLeft: function (iso) {
      if (!iso) return 0;
      const ms = new Date(iso).getTime() - Date.now();
      return Math.max(0, Math.ceil(ms / 86400000));
    },
    timeAgo: function (iso) {
      if (!iso) return 'recently';
      const diff = Math.max(0, Date.now() - new Date(iso).getTime());
      const mins = Math.floor(diff / 60000);
      if (mins < 1) return 'just now';
      if (mins < 60) return mins + 'm ago';
      const hours = Math.floor(mins / 60);
      if (hours < 24) return hours + 'h ago';
      const days = Math.floor(hours / 24);
      if (days < 14) return days + 'd ago';
      return Store.formatDate(iso);
    },
    resetMemoryFlag: function () { memoryOnly = false; }
  };

  window.MStudioStore = Store;
})();

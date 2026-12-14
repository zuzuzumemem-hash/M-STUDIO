/* ==========================================================================
   M Studio — API client (Cloudflare Worker + demo adapter)
   --------------------------------------------------------------------------
   Every network-shaped operation goes through this module so UI code never
   needs to know whether it is talking to a live backend or the sandbox.

   Live endpoints (worker/src/index.js):
     POST   /api/devices/code                 → { code, expiresAt }
     GET    /api/devices/code/:code           → { status, expiresAt, device? }
     DELETE /api/devices/code/:code           → { ok }   (cancel pending code)
     GET    /api/devices                      → { devices: [...] }
     DELETE /api/devices/:id                  → { ok }
     POST   /api/checkout/session             → { url }  (Stripe / local rail)
     POST   /api/billing/portal               → { url }  (Stripe billing portal)

   All live calls send `Authorization: Bearer <Supabase access token>`.
   Demo mode reproduces the same delays, error codes, and state transitions.
   ========================================================================== */
(function () {
  'use strict';

  const CONFIG = window.MSTUDIO_CONFIG || {};
  const Store = window.MStudioStore;
  const Auth = window.MStudioAuth;

  // Ambiguous glyphs removed: 0/O, 1/I/L. 31 symbols, 8 positions → ~8.5e11 codes.
  const CODE_ALPHABET = 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';

  const DEMO_DEVICES = [
    { name: 'Edit Bay 02', host: 'After Effects 2025', os: 'Windows 11' },
    { name: 'Mac mini · Suite B', host: 'Premiere Pro 2025', os: 'macOS 15.2' },
    { name: 'Travel laptop', host: 'Premiere Pro 2025', os: 'Windows 11' },
    { name: 'Home studio', host: 'After Effects 2025', os: 'macOS 15.2' }
  ];

  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function apiError(code, message) {
    const err = new Error(message);
    err.code = code;
    return err;
  }

  function randomChar() {
    // Rejection sampling keeps the distribution uniform across the 31 symbols.
    const limit = 256 - (256 % CODE_ALPHABET.length);
    const buf = new Uint8Array(1);
    for (;;) {
      if (window.crypto && window.crypto.getRandomValues) {
        window.crypto.getRandomValues(buf);
      } else {
        buf[0] = Math.floor(Math.random() * 256);
      }
      if (buf[0] < limit) return CODE_ALPHABET[buf[0] % CODE_ALPHABET.length];
    }
  }

  function generateDeviceCode(existingCodes) {
    const taken = Array.isArray(existingCodes) ? existingCodes : [];
    for (let attempt = 0; attempt < 40; attempt += 1) {
      let raw = '';
      for (let i = 0; i < 8; i += 1) raw += randomChar();
      const code = raw.slice(0, 4) + '-' + raw.slice(4);
      if (taken.indexOf(code) === -1) return code;
    }
    throw apiError('CODE_GENERATION_FAILED', 'Could not generate a unique code. Please try again.');
  }

  function pickDemoDevice(account) {
    const used = {};
    (account.devices || []).forEach(function (d) { used[d.name] = true; });
    for (let i = 0; i < DEMO_DEVICES.length; i += 1) {
      if (!used[DEMO_DEVICES[i].name]) {
        const base = DEMO_DEVICES[i];
        return {
          id: Store.newId('dev'),
          name: base.name,
          host: base.host,
          os: base.os,
          authorizedAt: new Date().toISOString(),
          lastActiveAt: new Date().toISOString(),
          current: false
        };
      }
    }
    return {
      id: Store.newId('dev'),
      name: 'NLE workstation ' + ((account.devices || []).length + 1),
      host: 'Premiere Pro 2025',
      os: 'Desktop',
      authorizedAt: new Date().toISOString(),
      lastActiveAt: new Date().toISOString(),
      current: false
    };
  }

  const API = {
    isLive: function () {
      const base = CONFIG.apiBaseUrl || '';
      return Boolean(base && !/YOUR[-_]/i.test(base) && !/example\.com/i.test(base));
    },

    request: async function (path, options) {
      const opts = options || {};
      const headers = { Accept: 'application/json' };
      if (opts.body !== undefined) headers['Content-Type'] = 'application/json';
      const token = Auth && Auth.getAccessToken ? await Auth.getAccessToken() : null;
      if (token) headers.Authorization = 'Bearer ' + token;

      let response;
      try {
        response = await fetch((CONFIG.apiBaseUrl || '').replace(/\/$/, '') + path, {
          method: opts.method || 'GET',
          headers: headers,
          body: opts.body !== undefined ? JSON.stringify(opts.body) : undefined
        });
      } catch (err) {
        throw apiError('NETWORK', 'We could not reach the M Studio service. Check your connection and try again.');
      }

      let payload = null;
      try { payload = await response.json(); } catch (err) { payload = null; }
      if (!response.ok) {
        const code = (payload && payload.code) || 'REQUEST_FAILED';
        const message = (payload && (payload.message || payload.error)) || 'The request could not be completed (' + response.status + ').';
        throw apiError(code, message);
      }
      return payload || {};
    },

    /* ---------- Device authorization code flow ---------- */
    createDeviceCode: async function () {
      if (this.isLive()) {
        const result = await this.request('/api/devices/code', { method: 'POST' });
        return { code: result.code, expiresAt: result.expiresAt };
      }
      await wait(650);
      const account = Store.getAccount();
      if (!account) throw apiError('AUTH_REQUIRED', 'Sign in before linking a device.');
      if (account.devices.length >= Store.deviceLimit()) {
        throw apiError('DEVICE_LIMIT', 'Your plan’s device limit is already in use.');
      }
      const code = generateDeviceCode(account.issuedCodes || []);
      const now = Date.now();
      const pending = {
        code: code,
        createdAt: new Date(now).toISOString(),
        expiresAt: new Date(now + 10 * 60 * 1000).toISOString()
      };
      Store.setPendingDevice(pending);
      Store.rememberCode(code);
      return { code: code, expiresAt: pending.expiresAt };
    },

    getDeviceCode: async function (code) {
      if (this.isLive()) {
        return this.request('/api/devices/code/' + encodeURIComponent(code));
      }
      const account = Store.getAccount();
      const pending = account && account.pendingDevice;
      if (!pending || pending.code !== code) return { status: 'expired' };
      if (Date.now() > new Date(pending.expiresAt).getTime()) return { status: 'expired' };
      return { status: 'pending', expiresAt: pending.expiresAt };
    },

    /* Demo-only: plays the part of the extension approving the code. */
    approveDeviceCodeDemo: async function (code) {
      await wait(950);
      const account = Store.getAccount();
      if (!account) throw apiError('AUTH_REQUIRED', 'Sign in before linking a device.');
      const pending = account.pendingDevice;
      if (!pending || pending.code !== code) {
        throw apiError('CODE_EXPIRED', 'This code is no longer valid. Generate a new one.');
      }
      if (Date.now() > new Date(pending.expiresAt).getTime()) {
        throw apiError('CODE_EXPIRED', 'This code expired after 10 minutes. Generate a new one.');
      }
      if (account.devices.length >= Store.deviceLimit()) {
        throw apiError('DEVICE_LIMIT', 'Your plan’s device limit is already in use.');
      }
      const device = pickDemoDevice(account);
      Store.addDevice(device);
      return { status: 'approved', device: device };
    },

    cancelDeviceCode: async function (code) {
      if (!code) return;
      if (this.isLive()) {
        try { await this.request('/api/devices/code/' + encodeURIComponent(code), { method: 'DELETE' }); } catch (err) { /* best-effort cleanup */ }
        return;
      }
      const account = Store.getAccount();
      if (account && account.pendingDevice && account.pendingDevice.code === code) {
        Store.setPendingDevice(null);
      }
    },

    /* ---------- Devices ---------- */
    listDevices: async function () {
      if (this.isLive()) {
        const result = await this.request('/api/devices');
        return Array.isArray(result.devices) ? result.devices : [];
      }
      const account = Store.getAccount();
      return account ? account.devices.slice() : [];
    },

    revokeDevice: async function (id) {
      if (this.isLive()) {
        await this.request('/api/devices/' + encodeURIComponent(id), { method: 'DELETE' });
        Store.removeDevice(id);
        return { ok: true };
      }
      await wait(450);
      Store.removeDevice(id);
      return { ok: true };
    },

    /* ---------- Checkout & billing ---------- */
    createCheckoutSession: async function (planId, method) {
      if (this.isLive()) {
        return this.request('/api/checkout/session', { method: 'POST', body: { plan: planId, method: method } });
      }
      await wait(280);
      return { demo: true };
    },

    openBillingPortal: async function () {
      if (this.isLive()) {
        return this.request('/api/billing/portal', { method: 'POST' });
      }
      await wait(200);
      return { demo: true };
    },

    /* Exposed for tests / documentation */
    _codeAlphabet: CODE_ALPHABET,
    _generateDeviceCode: generateDeviceCode
  };

  window.MStudioAPI = API;
})();

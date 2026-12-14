/* ==========================================================================
   M Studio — authentication adapter
   --------------------------------------------------------------------------
   Live mode  : Supabase Auth (Google OAuth + email/password + password reset).
                The Supabase JS client is loaded on demand from the CDN so the
                demo build stays dependency-free and works from file://.
   Demo mode  : no credentials configured → deterministic local adapter that
                mirrors the same async API, loading states, and errors.

   Supabase calls used:
     supabase.auth.signInWithOAuth({ provider: 'google', options: { redirectTo } })
     supabase.auth.signInWithPassword({ email, password })
     supabase.auth.signUp({ email, password, options: { data: { full_name } } })
     supabase.auth.resetPasswordForEmail(email, { redirectTo })
     supabase.auth.signOut()
     supabase.auth.getSession() / onAuthStateChange()
   ========================================================================== */
(function () {
  'use strict';

  const CONFIG = window.MSTUDIO_CONFIG || {};
  const Store = window.MStudioStore;

  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  function nameFromEmail(email) {
    const local = String(email || '').split('@')[0].replace(/[._-]+/g, ' ').trim();
    if (!local) return 'Editor';
    if (local.toLowerCase() === 'demo') return 'Maya Chen';
    return local.split(/\s+/).map(function (w) {
      return w.charAt(0).toUpperCase() + w.slice(1);
    }).join(' ').slice(0, 48);
  }

  function configLooksReal(value) {
    return Boolean(value && !/YOUR[-_]/i.test(value) && !/example\.com/i.test(value));
  }

  const Auth = {
    client: null,
    mode: 'demo',
    initialized: false,
    initPromise: null,
    urlError: '',

    isLive: function () {
      return this.mode === 'supabase' && Boolean(this.client);
    },

    /* Called once at boot. Restores an existing Supabase session and listens
       for sign-in / sign-out / token refresh events. */
    init: function () {
      if (this.initPromise) return this.initPromise;
      const self = this;
      this.initPromise = (async function () {
        // Surface OAuth errors that Supabase appends to the redirect URL.
        // (The Supabase client handles removing the auth fragment/code itself.)
        try {
          const hash = new URLSearchParams((window.location.hash || '').replace(/^#/, ''));
          const query = new URLSearchParams(window.location.search || '');
          const desc = hash.get('error_description') || query.get('error_description');
          if (desc) self.urlError = desc.replace(/\+/g, ' ');
        } catch (err) { /* URL parsing is best-effort only */ }

        const cfg = CONFIG.supabase || {};
        if (!configLooksReal(cfg.url) || !configLooksReal(cfg.anonKey)) {
          self.mode = 'demo';
          self.initialized = true;
          return self.mode;
        }

        try {
          // Live Supabase client (ESM build). Only fetched when credentials exist.
          const mod = await import('https://cdn.jsdelivr.net/npm/@supabase/supabase-js@2/+esm');
          self.client = mod.createClient(cfg.url, cfg.anonKey, {
            auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true }
          });
          self.mode = 'supabase';

          const sessionResult = await self.client.auth.getSession();
          if (sessionResult && sessionResult.data && sessionResult.data.session && sessionResult.data.session.user) {
            Store.signIn(self.profileFromUser(sessionResult.data.session.user));
          }

          self.client.auth.onAuthStateChange(function (event, session) {
            // Keep local state in sync with token refreshes / sign-outs / OAuth returns.
            if (event === 'SIGNED_OUT') {
              if (Store.isSignedIn()) Store.signOut();
            } else if (session && session.user && (event === 'SIGNED_IN' || event === 'INITIAL_SESSION' || event === 'USER_UPDATED')) {
              Store.signIn(self.profileFromUser(session.user));
            }
          });
        } catch (err) {
          console.warn('[M Studio] Supabase could not be initialised — falling back to demo auth.', err);
          self.client = null;
          self.mode = 'demo';
        }
        self.initialized = true;
        return self.mode;
      })();
      return this.initPromise;
    },

    profileFromUser: function (user) {
      const meta = user.user_metadata || {};
      const email = user.email || '';
      return {
        id: user.id,
        email: email,
        name: meta.full_name || meta.name || nameFromEmail(email),
        provider: (user.app_metadata && user.app_metadata.provider) || 'email'
      };
    },

    syncUser: function (user) {
      if (!user) return;
      Store.signIn(this.profileFromUser(user));
    },

    /* ---------- Google OAuth ---------- */
    signInWithGoogle: async function () {
      if (this.isLive()) {
        const redirectTo = window.location.origin + window.location.pathname;
        const result = await this.client.auth.signInWithOAuth({
          provider: 'google',
          options: { redirectTo: redirectTo, queryParams: { prompt: 'select_account' } }
        });
        if (result.error) throw result.error;
        return { redirecting: true };
      }
      await wait(950);
      Store.signIn({ name: 'Maya Chen', email: 'maya.chen@gmail.com', provider: 'google' });
      return { user: Store.getUser() };
    },

    /* ---------- Email + password ---------- */
    signInWithPassword: async function (email, password) {
      const cleanEmail = String(email || '').trim();
      if (this.isLive()) {
        const result = await this.client.auth.signInWithPassword({ email: cleanEmail, password: password });
        if (result.error) throw result.error;
        this.syncUser(result.data.user);
        return { user: Store.getUser() };
      }
      await wait(850);
      if (cleanEmail.toLowerCase() === 'fail@mstudio.test') {
        throw new Error("We couldn't reach the sign-in service. Check your connection and try again.");
      }
      if (String(password || '').length < 8) {
        throw new Error('Incorrect email or password. Passwords are at least 8 characters.');
      }
      Store.signIn({ name: nameFromEmail(cleanEmail), email: cleanEmail, provider: 'email' });
      return { user: Store.getUser() };
    },

    signUp: async function (payload) {
      const name = String(payload.name || '').trim();
      const email = String(payload.email || '').trim();
      const password = String(payload.password || '');
      if (this.isLive()) {
        const result = await this.client.auth.signUp({
          email: email,
          password: password,
          options: {
            data: { full_name: name },
            emailRedirectTo: window.location.origin + window.location.pathname
          }
        });
        if (result.error) throw result.error;
        // If email confirmation is enabled in Supabase, there is no session yet.
        if (!result.data.session) return { needsConfirmation: true, email: email };
        this.syncUser(result.data.user);
        return { user: Store.getUser() };
      }
      await wait(1000);
      if (email.toLowerCase() === 'fail@mstudio.test') {
        throw new Error("We couldn't create your account right now. Check your connection and try again.");
      }
      if (password.length < 8) {
        throw new Error('Choose a password with at least 8 characters.');
      }
      Store.signIn({ name: name || nameFromEmail(email), email: email, provider: 'email' });
      return { user: Store.getUser() };
    },

    /* ---------- Password reset ---------- */
    resetPassword: async function (email) {
      const cleanEmail = String(email || '').trim();
      if (this.isLive()) {
        const result = await this.client.auth.resetPasswordForEmail(cleanEmail, {
          redirectTo: window.location.origin + window.location.pathname
        });
        if (result.error) throw result.error;
        return { sent: true };
      }
      await wait(700);
      return { sent: true, demo: true };
    },

    signOut: async function () {
      if (this.isLive()) {
        try { await this.client.auth.signOut(); } catch (err) { console.warn('[M Studio] signOut failed', err); }
      }
      Store.signOut();
    },

    getAccessToken: async function () {
      if (!this.isLive()) return null;
      try {
        const result = await this.client.auth.getSession();
        return (result.data && result.data.session && result.data.session.access_token) || null;
      } catch (err) {
        return null;
      }
    }
  };

  window.MStudioAuth = Auth;
})();

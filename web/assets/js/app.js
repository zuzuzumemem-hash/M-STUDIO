/* ==========================================================================
   M Studio — application controller
   --------------------------------------------------------------------------
   Sections in this file:
     1.  Utilities + toast + overlay manager (focus trap, Escape, scroll lock)
     2.  Header / account UI
     3.  Auth modal (Google + email/password, validation, loading, errors)
     4.  Pricing cards + comparison table
     5.  Tools explorer (tabs, Pro gating, library strip)
     6.  Anatomy + FAQ + info sheets
     7.  Checkout drawer (card / wallet / local rails) + payment methods
     8.  Download dialog
     9.  Account dashboard (plan switcher, devices, billing, profile)
     10. Device authorization code flow (XXXX-XXXX, countdown, approval)
     11. Boot + scroll/reveal/nav behaviour
   ========================================================================== */
(function () {
  'use strict';

  const DATA = window.MSTUDIO_DATA;
  const Store = window.MStudioStore;
  const Auth = window.MStudioAuth;
  const API = window.MStudioAPI;
  const CONFIG = window.MSTUDIO_CONFIG || {};
  const Preview = window.MStudioPreview;
  const reduceMotion = Boolean(window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches);

  const $ = function (sel, root) { return (root || document).querySelector(sel); };
  const $$ = function (sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); };

  const overlayStack = [];
  const overlayMeta = new Map();

  const ui = {
    authMode: 'signin',
    authBusy: null,
    pendingAuth: null,
    toolsActive: 'auto',
    confirmRevokeId: null,
    editingProfile: false,
    billingConfirm: false,
    checkout: null,
    device: null,
    download: null,
    accountMenuOpen: false
  };

  /* ======================================================================
     1. Utilities, toast, overlay manager
     ====================================================================== */
  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch];
    });
  }
  function wait(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }
  function icon(name, cls) {
    return '<svg class="icon' + (cls ? ' ' + cls : '') + '" aria-hidden="true"><use href="#icon-' + name + '"></use></svg>';
  }
  function pad(n) { return String(n).padStart(2, '0'); }
  function planById(id) {
    for (let i = 0; i < DATA.plans.length; i += 1) if (DATA.plans[i].id === id) return DATA.plans[i];
    return null;
  }
  function initialsOf(name, email) {
    const parts = String(name || '').trim().split(/\s+/).filter(Boolean);
    if (parts.length >= 2) return (parts[0].charAt(0) + parts[parts.length - 1].charAt(0)).toUpperCase();
    if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
    return String(email || 'M').slice(0, 2).toUpperCase();
  }
  function providerLabel(provider) {
    return provider === 'google' ? 'Google' : 'Email & password';
  }
  function planSummary(account) {
    if (!account) return '';
    if (account.plan !== 'PRO') return 'Free plan';
    const tier = account.planDetail && account.planDetail.tier;
    if (tier === 'trial') return 'Pro Trial · 7 days';
    if (tier === 'annual') return 'Pro Annual';
    if (tier === 'lifetime') return 'Pro Lifetime';
    return 'Pro Monthly';
  }
  function planIsCurrent(account, planId) {
    if (!account) return false;
    if (planId === 'trial') return account.plan === 'PRO' && account.planDetail.tier === 'trial';
    if (planId === 'monthly' || planId === 'annual' || planId === 'lifetime') {
      return account.plan === 'PRO' && account.planDetail.tier === planId;
    }
    return false;
  }

  /* ---------- toasts ---------- */
  function toast(message, opts) {
    const options = opts || {};
    const stack = $('#toastStack');
    if (!stack) return;
    while (stack.children.length >= 3) stack.removeChild(stack.firstElementChild);
    const el = document.createElement('div');
    el.className = 'toast' + (options.type === 'error' ? ' toast--error' : '');
    el.setAttribute('role', options.type === 'error' ? 'alert' : 'status');
    const dot = document.createElement('span');
    dot.className = 'toast__dot';
    dot.setAttribute('aria-hidden', 'true');
    const msg = document.createElement('span');
    msg.className = 'toast__msg';
    msg.textContent = message;
    el.appendChild(dot);
    el.appendChild(msg);
    let timer = 0;
    function dismiss() {
      window.clearTimeout(timer);
      if (!el.parentNode) return;
      el.classList.add('is-leaving');
      window.setTimeout(function () { if (el.parentNode) el.parentNode.removeChild(el); }, 240);
    }
    if (options.actionLabel && typeof options.onAction === 'function') {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'toast__action';
      btn.textContent = options.actionLabel;
      btn.addEventListener('click', function () {
        try { options.onAction(); } finally { dismiss(); }
      });
      el.appendChild(btn);
    }
    stack.appendChild(el);
    timer = window.setTimeout(dismiss, options.duration || 3800);
  }

  /* ---------- overlay manager (stacked dialogs, focus trap, scroll lock) ---------- */
  function focusableIn(root) {
    return $$('a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])', root)
      .filter(function (el) { return el.offsetParent !== null || el === document.activeElement; });
  }

  function openOverlay(el, opts) {
    const options = opts || {};
    if (!el || overlayStack.indexOf(el) !== -1) return;
    const meta = { trigger: options.trigger || document.activeElement, onClose: options.onClose || null };
    overlayMeta.set(el, meta);
    el.hidden = false;
    document.body.classList.add('is-locked');
    overlayStack.push(el);
    window.requestAnimationFrame(function () {
      let target = null;
      if (options.initialFocus) {
        target = typeof options.initialFocus === 'string' ? el.querySelector(options.initialFocus) : options.initialFocus;
      }
      if (!target) target = el.querySelector('[data-autofocus]') || focusableIn(el)[0];
      if (target && typeof target.focus === 'function') target.focus({ preventScroll: true });
    });
  }

  function closeOverlay(el, opts) {
    const options = opts || {};
    const index = overlayStack.indexOf(el);
    if (index === -1) return;
    overlayStack.splice(index, 1);
    el.hidden = true;
    const meta = overlayMeta.get(el);
    overlayMeta.delete(el);
    if (!overlayStack.length) document.body.classList.remove('is-locked');
    if (meta && typeof meta.onClose === 'function') {
      try { meta.onClose(); } catch (err) { console.error('[M Studio] overlay onClose failed', err); }
    }
    if (options.restoreFocus !== false && meta && meta.trigger && document.contains(meta.trigger)) {
      try { meta.trigger.focus({ preventScroll: true }); } catch (err) { /* trigger may be gone */ }
    }
  }

  function closeTopOverlay() {
    if (!overlayStack.length) return;
    const top = overlayStack[overlayStack.length - 1];
    if (top.id === 'authModal' && ui.authBusy) return;
    if (top.id === 'checkoutDrawer' && ui.checkout && ui.checkout.loading) return;
    closeOverlay(top);
  }

  document.addEventListener('keydown', function (e) {
    if (!overlayStack.length) return;
    const top = overlayStack[overlayStack.length - 1];
    if (e.key === 'Escape') {
      if (top.id === 'authModal' && ui.authBusy) return;
      if (top.id === 'checkoutDrawer' && ui.checkout && ui.checkout.loading) return;
      e.preventDefault();
      closeOverlay(top);
      return;
    }
    if (e.key === 'Tab') {
      const list = focusableIn(top);
      if (!list.length) { e.preventDefault(); return; }
      const first = list[0];
      const last = list[list.length - 1];
      const active = document.activeElement;
      if (e.shiftKey) {
        if (active === first || !top.contains(active)) { e.preventDefault(); last.focus({ preventScroll: true }); }
      } else if (active === last || !top.contains(active)) {
        e.preventDefault(); first.focus({ preventScroll: true });
      }
    }
  });

  /* ======================================================================
     2. Header / account UI
     ====================================================================== */
  function renderAuthUI() {
    const user = Store.getUser();
    const account = Store.getAccount();
    const actions = $('#headerActions');
    if (!actions) return;
    ui.accountMenuOpen = false;

    if (user && account) {
      const initials = initialsOf(user.name, user.email);
      const isPro = account.plan === 'PRO';
      const planClass = isPro ? 'pro' : 'free';
      actions.innerHTML =
        '<div class="account">' +
          '<button type="button" class="account__pill" data-action="toggle-account-menu" aria-haspopup="true" aria-expanded="false" aria-label="Account menu for ' + esc(user.name) + '">' +
            '<span class="account__avatar" aria-hidden="true">' + esc(initials) + '</span>' +
            '<span class="account__name">' + esc(user.name) + '</span>' +
            '<span class="account__plan account__plan--' + planClass + '">' + account.plan + '</span>' +
            '<svg class="icon account__chev" aria-hidden="true"><use href="#icon-chevron"></use></svg>' +
          '</button>' +
          '<div class="account__menu" role="menu" aria-label="Account menu" hidden>' +
            '<div class="account__menu-head">' +
              '<div class="account__menu-name">' + esc(user.name) + '</div>' +
              '<div class="account__menu-email">' + esc(user.email) + '</div>' +
              '<div class="account__menu-plan"><span class="account__plan account__plan--' + planClass + '">' + account.plan + '</span><span>' + esc(planSummary(account)) + '</span></div>' +
            '</div>' +
            '<button type="button" class="account__menu-item" role="menuitem" data-action="open-dashboard">' + icon('monitor') + ' Account dashboard</button>' +
            '<button type="button" class="account__menu-item" role="menuitem" data-action="open-dashboard-billing">' + icon('card') + ' Plan &amp; billing</button>' +
            '<button type="button" class="account__menu-item" role="menuitem" data-action="open-link-device">' + icon('plus') + ' Link a device</button>' +
            '<div class="account__menu-sep" role="separator"></div>' +
            '<button type="button" class="account__menu-item account__menu-item--danger" role="menuitem" data-action="sign-out">' + icon('arrow-up-right') + ' Sign out</button>' +
          '</div>' +
        '</div>';
    } else {
      actions.innerHTML =
        '<button type="button" class="btn btn--ink btn--sm btn--auth" data-open-auth="signin">' +
          '<span class="auth-btn__long">Sign in / Create account</span><span class="auth-btn__short">Sign in</span>' +
        '</button>';
    }

    renderMobileAuth();
    const footerAuth = $('[data-action="footer-auth"]');
    if (footerAuth) footerAuth.textContent = user ? 'Account dashboard' : 'Sign in';
  }

  function renderMobileAuth() {
    const holder = $('#mobileAuth');
    if (!holder) return;
    const user = Store.getUser();
    const account = Store.getAccount();
    if (user && account) {
      const isPro = account.plan === 'PRO';
      holder.innerHTML =
        '<div class="mobile-account">' +
          '<span class="mobile-account__avatar" aria-hidden="true">' + esc(initialsOf(user.name, user.email)) + '</span>' +
          '<span class="mobile-account__info"><span class="mobile-account__name">' + esc(user.name) + '</span><span class="mobile-account__mail">' + esc(user.email) + '</span></span>' +
          '<span class="account__plan account__plan--' + (isPro ? 'pro' : 'free') + '">' + account.plan + '</span>' +
        '</div>' +
        '<button type="button" class="btn btn--ink btn--full" data-close-overlay data-action="open-dashboard">' + icon('monitor') + ' Open dashboard</button>' +
        '<button type="button" class="btn btn--outline btn--full" data-close-overlay data-action="sign-out">Sign out</button>';
    } else {
      holder.innerHTML =
        '<button type="button" class="btn btn--ink btn--full" data-close-overlay data-open-auth="signin">Sign in / Create account</button>' +
        '<button type="button" class="btn btn--signal btn--full" data-close-overlay data-action="start-trial">Start 7-day free trial ' + icon('arrow') + '</button>';
    }
  }

  function toggleAccountMenu(force) {
    const pill = $('.account__pill');
    const menu = $('.account__menu');
    if (!pill || !menu) return;
    const open = typeof force === 'boolean' ? force : menu.hidden;
    menu.hidden = !open;
    pill.setAttribute('aria-expanded', String(open));
    ui.accountMenuOpen = open;
    if (open) {
      const first = menu.querySelector('button');
      if (first) first.focus({ preventScroll: true });
    }
  }
  function closeAccountMenu() {
    if (!ui.accountMenuOpen) return;
    const pill = $('.account__pill');
    const menu = $('.account__menu');
    if (pill) pill.setAttribute('aria-expanded', 'false');
    if (menu) menu.hidden = true;
    ui.accountMenuOpen = false;
  }

  async function signOutFlow() {
    closeAccountMenu();
    ['dashboard', 'deviceModal', 'checkoutDrawer', 'methodsDrawer'].forEach(function (id) {
      const el = document.getElementById(id);
      if (el && !el.hidden) closeOverlay(el, { restoreFocus: false });
    });
    await Auth.signOut();
    toast('Signed out. Your timeline is still yours.');
  }

  /* ======================================================================
     3. Auth modal
     ====================================================================== */
  const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

  function showAuthAlert(message, type) {
    const el = $('#authAlert');
    if (!el) return;
    el.hidden = false;
    el.classList.toggle('form-alert--ok', type === 'ok');
    el.textContent = message;
  }
  function clearFieldError(inputId, errorId) {
    const input = document.getElementById(inputId);
    const error = document.getElementById(errorId);
    if (input && input.closest('.field')) input.closest('.field').classList.remove('is-invalid');
    if (error) { error.hidden = true; error.textContent = ''; }
  }
  function setFieldError(inputId, errorId, message) {
    const input = document.getElementById(inputId);
    const error = document.getElementById(errorId);
    if (input && input.closest('.field')) input.closest('.field').classList.add('is-invalid');
    if (error) { error.hidden = false; error.textContent = message; }
  }
  function clearAuthErrors() {
    const alert = $('#authAlert');
    if (alert) { alert.hidden = true; alert.textContent = ''; alert.classList.remove('form-alert--ok'); }
    clearFieldError('authName', 'authNameError');
    clearFieldError('authEmail', 'authEmailError');
    clearFieldError('authPassword', 'authPasswordError');
    const terms = $('#authTermsField');
    if (terms) terms.classList.remove('is-invalid');
  }
  function friendlyAuthError(err) {
    const msg = (err && err.message) || 'Something went wrong. Please try again.';
    if (/invalid login credentials/i.test(msg)) return 'That email and password don’t match. Check them and try again.';
    if (/email not confirmed/i.test(msg)) return 'Confirm your email first — we sent you a link.';
    if (/already registered|already exists|user already/i.test(msg)) return 'An account with this email already exists. Sign in instead.';
    if (/rate limit|too many/i.test(msg)) return 'Too many attempts. Wait a minute and try again.';
    if (/failed to fetch|network|load failed/i.test(msg)) return 'We couldn’t reach the sign-in service. Check your connection and try again.';
    return msg;
  }
  function updatePwMeter() {
    const input = $('#authPassword');
    const meter = $('#pwMeter');
    const label = $('#pwMeterLabel');
    if (!input || !meter || !label) return;
    const pw = input.value;
    let score = 0;
    if (pw.length >= 8) score = 1;
    if (pw.length >= 12) score = 2;
    if (pw.length >= 10 && /[a-z]/.test(pw) && /[A-Z]/.test(pw) && /[\d\W_]/.test(pw)) score = 3;
    if (pw.length < 8) score = pw.length ? 1 : 0;
    meter.setAttribute('data-level', String(score));
    label.textContent = ['Use 8+ characters', 'Could be stronger', 'Good password', 'Strong password'][score];
  }
  function setAuthBusy(busy, which) {
    ui.authBusy = busy ? (which || 'submit') : null;
    const signup = ui.authMode === 'signup';
    const submit = $('#authSubmit');
    const google = $('#googleAuthBtn');
    const tabs = $$('.auth-tabs button');
    if (submit) {
      submit.disabled = Boolean(busy);
      const spinner = submit.querySelector('.spinner');
      const label = submit.querySelector('.btn__label');
      const arrow = submit.querySelector('.btn__arrow');
      if (spinner) spinner.hidden = !(busy && which === 'submit');
      if (label) label.textContent = busy && which === 'submit' ? (signup ? 'Creating account…' : 'Signing in…') : (signup ? 'Create account' : 'Sign in');
      if (arrow) arrow.style.display = busy && which === 'submit' ? 'none' : '';
    }
    if (google) {
      google.disabled = Boolean(busy);
      const spinner = google.querySelector('.spinner');
      const label = $('#googleAuthLabel');
      if (spinner) spinner.hidden = !(busy && which === 'google');
      if (label) label.textContent = busy && which === 'google' ? 'Connecting to Google…' : 'Continue with Google';
    }
    tabs.forEach(function (t) { t.disabled = Boolean(busy); });
  }
  function setAuthMode(mode) {
    ui.authMode = mode === 'signup' ? 'signup' : 'signin';
    const signup = ui.authMode === 'signup';
    const tabIn = $('#authTabSignin');
    const tabUp = $('#authTabSignup');
    if (tabIn && tabUp) {
      tabIn.classList.toggle('is-active', !signup);
      tabUp.classList.toggle('is-active', signup);
      tabIn.setAttribute('aria-selected', String(!signup));
      tabUp.setAttribute('aria-selected', String(signup));
      tabIn.tabIndex = signup ? -1 : 0;
      tabUp.tabIndex = signup ? 0 : -1;
    }
    $('#authTitle').textContent = signup ? 'Create your account.' : 'Welcome back.';
    const pending = ui.pendingAuth;
    let sub = signup ? 'Start with a 7-day trial. No card required.' : 'Sign in to manage your plan, devices, and license.';
    if (pending && pending.type === 'checkout') sub = (signup ? 'Create an account' : 'Sign in') + ' to continue to checkout — your plan is waiting.';
    if (pending && pending.type === 'trial') sub = (signup ? 'Create an account' : 'Sign in') + ' to start your 7-day free trial. No card required.';
    $('#authSub').textContent = sub;
    $('#authNameField').hidden = !signup;
    $('#authTermsField').hidden = !signup;
    $('#pwMeter').hidden = !signup;
    $('#authForgotBtn').hidden = signup;
    $('#authPassword').setAttribute('autocomplete', signup ? 'new-password' : 'current-password');
    $('#authPassword').placeholder = signup ? 'At least 8 characters' : 'Your password';
    $('#authSwitch').innerHTML = signup
      ? 'Already have an account? <button type="button" data-auth-switch="signin">Sign in</button>'
      : 'New to M Studio? <button type="button" data-auth-switch="signup">Create an account</button>';
    const pw = $('#authPassword');
    if (pw) pw.value = '';
    clearAuthErrors();
    updatePwMeter();
    setAuthBusy(false);
  }
  function resetAuthForm() {
    const form = $('#authForm');
    if (form) form.reset();
    const pw = $('#authPassword');
    if (pw) pw.type = 'password';
    const toggle = $('#authPwToggle');
    if (toggle) { toggle.setAttribute('aria-pressed', 'false'); toggle.setAttribute('aria-label', 'Show password'); }
    setAuthMode('signin');
  }
  function openAuth(mode, pending) {
    if (pending !== undefined) ui.pendingAuth = pending;
    setAuthMode(mode || 'signin');
    const authModal = $('#authModal');
    const initial = ui.authMode === 'signup' ? '#authName' : '#authEmail';
    openOverlay(authModal, {
      initialFocus: initial,
      onClose: function () { ui.pendingAuth = null; setAuthBusy(false); }
    });
    if (Auth.urlError) {
      showAuthAlert(Auth.urlError);
      Auth.urlError = '';
    }
  }
  function validateAuthForm() {
    const signup = ui.authMode === 'signup';
    const name = $('#authName').value.trim();
    const email = $('#authEmail').value.trim();
    const password = $('#authPassword').value;
    let ok = true;
    clearAuthErrors();
    if (signup && name.length < 2) {
      setFieldError('authName', 'authNameError', name.length ? 'Name is too short.' : 'Enter your name.');
      ok = false;
    }
    if (!EMAIL_RE.test(email)) {
      setFieldError('authEmail', 'authEmailError', email ? 'Enter a valid email, like you@studio.com.' : 'Enter your email address.');
      ok = false;
    }
    if (password.length < 8) {
      setFieldError('authPassword', 'authPasswordError', password ? 'Use at least 8 characters.' : 'Enter your password.');
      ok = false;
    }
    if (signup && !$('#authTerms').checked) {
      $('#authTermsField').classList.add('is-invalid');
      if (ok) showAuthAlert('Please accept the Terms of Service and Privacy Policy to create an account.');
      ok = false;
    }
    return ok;
  }
  function runPendingAuth(pending) {
    if (!pending) return;
    window.setTimeout(function () {
      if (pending.type === 'trial') startTrialFlow();
      else if (pending.type === 'checkout') openCheckout(pending.planId);
      else if (pending.type === 'open-dashboard') openDashboard();
      else if (pending.type === 'open-dashboard-billing') openDashboard('billing');
      else if (pending.type === 'link-device') { openDashboard(); startDeviceFlow(); }
    }, 40);
  }
  function finishAuth(user, message) {
    const pending = ui.pendingAuth;
    ui.pendingAuth = null;
    setAuthBusy(false);
    closeOverlay($('#authModal'));
    resetAuthForm();
    const first = String((user && user.name) || 'there').trim().split(/\s+/)[0] || 'there';
    toast(message.replace(/\.$/, '') + ', ' + first + '.', { type: 'ok' });
    runPendingAuth(pending);
  }
  async function handleAuthSubmit(e) {
    e.preventDefault();
    if (ui.authBusy) return;
    if (!validateAuthForm()) {
      const firstInvalid = $('#authForm .field.is-invalid input');
      if (firstInvalid) firstInvalid.focus();
      return;
    }
    const signup = ui.authMode === 'signup';
    const name = $('#authName').value.trim();
    const email = $('#authEmail').value.trim();
    const password = $('#authPassword').value;
    clearAuthErrors();
    setAuthBusy(true, 'submit');
    try {
      if (signup) {
        const result = await Auth.signUp({ name: name, email: email, password: password });
        if (result && result.needsConfirmation) {
          setAuthBusy(false);
          showAuthAlert('Almost there — check ' + email + ' for a confirmation link, then sign in.', 'ok');
          return;
        }
        finishAuth(result.user, 'Account created');
      } else {
        const result = await Auth.signInWithPassword(email, password);
        finishAuth(result.user, 'Welcome back');
      }
    } catch (err) {
      setAuthBusy(false);
      showAuthAlert(friendlyAuthError(err));
    }
  }
  async function handleGoogleAuth() {
    if (ui.authBusy) return;
    clearAuthErrors();
    setAuthBusy(true, 'google');
    try {
      const result = await Auth.signInWithGoogle();
      if (result && result.redirecting) return; // browser is navigating to Google
      finishAuth(result.user, 'Signed in with Google');
    } catch (err) {
      setAuthBusy(false);
      showAuthAlert(friendlyAuthError(err));
    }
  }
  async function handleForgotPassword() {
    const email = $('#authEmail').value.trim();
    if (!EMAIL_RE.test(email)) {
      setFieldError('authEmail', 'authEmailError', 'Enter your email address first and we’ll send a reset link.');
      $('#authEmail').focus();
      return;
    }
    const btn = $('#authForgotBtn');
    const original = btn.textContent;
    btn.disabled = true;
    btn.textContent = 'Sending…';
    try {
      const result = await Auth.resetPassword(email);
      showAuthAlert('If an account exists for ' + email + ', a reset link is on its way.' + (result.demo ? ' (Demo: no email is actually sent.)' : ''), 'ok');
    } catch (err) {
      showAuthAlert(friendlyAuthError(err));
    } finally {
      btn.disabled = false;
      btn.textContent = original;
    }
  }

  /* ======================================================================
     4. Pricing cards + comparison table
     ====================================================================== */
  function renderPricing() {
    const grid = $('#pricingGrid');
    if (!grid) return;
    const account = Store.getAccount();

    grid.innerHTML = DATA.plans.map(function (plan) {
      const current = planIsCurrent(account, plan.id);
      const lightButton = plan.theme === 'signal' || plan.theme === 'cream';
      const btnClass = lightButton ? 'btn--ink' : 'btn--ghost-light';
      const cta = current
        ? (plan.id === 'trial' ? 'Trial active — open dashboard' : 'Current plan — open dashboard')
        : plan.cta;
      const action = current
        ? 'data-action="open-dashboard"'
        : 'data-action="choose-plan" data-plan="' + plan.id + '"';
      return (
        '<article class="price-card price-card--' + plan.theme + '" aria-labelledby="plan-' + plan.id + '">' +
          (plan.badge ? '<span class="price-card__badge">' + esc(plan.badge) + '</span>' : '') +
          '<div class="price-card__head">' +
            '<h3 id="plan-' + plan.id + '">' + esc(plan.name) + '</h3>' +
            '<span class="price-card__kicker">' + esc(plan.kicker) + '</span>' +
          '</div>' +
          '<div class="price-card__price-row">' +
            '<span class="price-card__price">' + esc(plan.priceLabel) + '</span>' +
            '<span class="price-card__cadence">' + esc(plan.cadence) + '</span>' +
          '</div>' +
          '<div class="price-card__equiv">' + (plan.equivalent ? esc(plan.equivalent) : '') + '</div>' +
          '<p class="price-card__note">' + esc(plan.note) + '</p>' +
          '<button type="button" class="btn ' + btnClass + '" ' + action + '>' +
            '<span>' + esc(cta) + '</span>' + icon(current ? 'arrow-up-right' : 'arrow') +
          '</button>' +
          '<ul class="price-card__features">' +
            plan.features.map(function (f) { return '<li>' + icon('check') + '<span>' + esc(f) + '</span></li>'; }).join('') +
          '</ul>' +
        '</article>'
      );
    }).join('');

    renderCompareTable();
  }

  function renderCompareTable() {
    const table = $('#compareTable');
    if (!table) return;
    let head = '<thead><tr><th scope="col">Feature</th>';
    DATA.plans.forEach(function (plan) {
      head += '<th scope="col">' + esc(plan.name) + (plan.featured ? '<span>Best value</span>' : '') + '</th>';
    });
    head += '</tr></thead>';

    let body = '<tbody>';
    DATA.compareRows.forEach(function (group) {
      body += '<tr class="group-row"><th colspan="5" scope="colgroup">' + esc(group.group) + '</th></tr>';
      group.rows.forEach(function (row) {
        body += '<tr><th scope="row">' + esc(row.label) + '</th>';
        row.values.forEach(function (value) {
          if (value === true) {
            body += '<td><span class="table-check" role="img" aria-label="Included">' + icon('check') + '</span></td>';
          } else if (value === false) {
            body += '<td><span class="table-dash" aria-label="Not included">—</span></td>';
          } else {
            const cls = row.label === 'Price' ? ' class="table-price"' : '';
            body += '<td' + cls + '>' + esc(value) + '</td>';
          }
        });
        body += '</tr>';
      });
    });
    body += '</tbody>';
    table.innerHTML = '<caption class="sr-only">Comparison of M Studio plans</caption>' + head + body;
  }

  function startTrialFlow() {
    const account = Store.getAccount();
    if (!account) {
      ui.pendingAuth = { type: 'trial' };
      openAuth('signup');
      return;
    }
    if (account.plan === 'PRO') {
      toast('You’re already on PRO — manage your plan in the dashboard.');
      openDashboard();
      return;
    }
    Store.startTrial();
    toast('Trial started — all 10 tools and 2 devices are unlocked for 7 days.', { type: 'ok' });
    openDashboard();
  }

  function handleChoosePlan(planId) {
    const account = Store.getAccount();
    if (planId === 'trial') {
      if (!account) { ui.pendingAuth = { type: 'trial' }; openAuth('signup'); }
      else startTrialFlow();
      return;
    }
    if (!account) {
      ui.pendingAuth = { type: 'checkout', planId: planId };
      openAuth('signup');
      return;
    }
    if (planIsCurrent(account, planId)) { openDashboard(); return; }
    openCheckout(planId);
  }

  /* ======================================================================
     5. Tools explorer
     ====================================================================== */
  function isToolLocked(tool) {
    const account = Store.getAccount();
    return Boolean(account && tool.pro && account.plan !== 'PRO');
  }
  function activeTool() {
    for (let i = 0; i < DATA.tools.length; i += 1) if (DATA.tools[i].id === ui.toolsActive) return DATA.tools[i];
    return DATA.tools[0];
  }
  function renderTools() {
    const account = Store.getAccount();
    const list = $('#toolsList');
    const detail = $('#toolsDetail');
    const banner = $('#toolsBanner');
    if (!list || !detail || !banner) return;

    // Plan-aware banner
    if (!account) {
      banner.hidden = true;
      banner.innerHTML = '';
    } else if (account.plan === 'PRO') {
      banner.hidden = false;
      banner.className = 'tools-banner tools-banner--pro';
      banner.innerHTML =
        '<div class="tools-banner__left">' + icon('spark') + '<span><strong>PRO is active.</strong> All 10 tools and every Pro library are unlocked on your account.</span></div>' +
        '<button type="button" class="btn btn--sm" data-action="open-dashboard">Manage plan</button>';
    } else {
      banner.hidden = false;
      banner.className = 'tools-banner tools-banner--free';
      banner.innerHTML =
        '<div class="tools-banner__left">' + icon('lock') + '<span><strong>FREE plan.</strong> 4 Pro libraries are locked. You’re previewing them in demo mode.</span></div>' +
        '<button type="button" class="btn btn--signal btn--sm" data-action="choose-plan" data-plan="annual">Unlock all 10 tools ' + icon('arrow') + '</button>';
    }

    const active = activeTool();
    list.setAttribute('aria-orientation', window.innerWidth <= 900 ? 'horizontal' : 'vertical');
    list.innerHTML = DATA.tools.map(function (tool) {
      const selected = tool.id === active.id;
      const locked = isToolLocked(tool);
      let flag = '';
      if (locked) flag = '<span class="tool-item__flag tool-item__flag--locked">' + icon('lock') + 'LOCKED</span>';
      else if (tool.pro) flag = '<span class="tool-item__flag">PRO</span>';
      return (
        '<button type="button" class="tool-item' + (selected ? ' is-active' : '') + '" role="tab" id="tool-tab-' + tool.id + '"' +
        ' aria-selected="' + selected + '" aria-controls="toolsDetail" tabindex="' + (selected ? '0' : '-1') + '" data-tool="' + tool.id + '">' +
          '<span class="tool-item__num">' + esc(tool.num) + '</span>' +
          '<span class="tool-item__text"><span class="tool-item__name">' + esc(tool.name) + '</span><span class="tool-item__short">' + esc(tool.short) + '</span></span>' +
          flag +
        '</button>'
      );
    }).join('');

    renderToolsDetail(true);
  }

  function renderToolsDetail(firstPaint) {
    const detail = $('#toolsDetail');
    if (!detail) return;
    const tool = activeTool();
    const account = Store.getAccount();
    const locked = isToolLocked(tool);

    let actionHtml = '';
    if (locked) {
      actionHtml = '<button type="button" class="btn btn--signal" data-action="choose-plan" data-plan="annual">Unlock with PRO ' + icon('arrow') + '</button>';
    } else if (tool.preview) {
      actionHtml = '<button type="button" class="btn btn--ink" data-tool-preview="' + tool.id + '">' + icon('play') + ' Try in timeline</button>';
      if (tool.pro && !account) {
        actionHtml += '<button type="button" class="btn btn--outline" data-action="start-trial">Start 7-day trial</button>';
      }
    } else if (tool.pro && !account) {
      actionHtml = '<button type="button" class="btn btn--signal" data-action="start-trial">Start 7-day trial ' + icon('arrow') + '</button>';
    } else {
      actionHtml = '<button type="button" class="btn btn--ink" data-tool-use="' + tool.id + '">' + icon('spark') + ' Use in Premiere Pro</button>';
    }

    const kicker = esc(tool.num) + ' <i></i> ' + esc(tool.kicker);
    const lockOverlay = locked
      ? '<div class="tools-lock"><span class="tools-lock__icon">' + icon('lock') + '</span><strong>Locked on FREE</strong><span>This Pro library unlocks with the 7-day trial or any paid plan.</span></div>'
      : '';

    detail.classList.toggle('is-locked', locked);
    detail.setAttribute('aria-labelledby', 'tool-tab-' + tool.id);
    detail.innerHTML =
      '<div class="tools-detail__visual">' +
        tool.visual +
        lockOverlay +
      '</div>' +
      '<div class="tools-detail__body">' +
        '<div class="tools-detail__top">' +
          '<span class="tools-detail__kicker">' + kicker + '</span>' +
          '<span class="chip ' + (tool.pro ? 'chip--pro' : 'chip--soft') + '">' + (locked ? 'LOCKED · PRO' : tool.pro ? 'PRO LIBRARY' : 'INCLUDED') + '</span>' +
        '</div>' +
        '<h3>' + esc(tool.name) + '.</h3>' +
        '<p class="tools-detail__desc">' + esc(tool.description) + '</p>' +
        '<ul class="tool-points">' +
          tool.bullets.map(function (b) { return '<li>' + icon('check') + '<span>' + esc(b) + '</span></li>'; }).join('') +
        '</ul>' +
        '<div class="tools-detail__foot">' +
          '<div class="tools-detail__meta">' + tool.meta.map(function (m) { return '<span>' + esc(m) + '</span>'; }).join('') + '</div>' +
          '<div class="tools-detail__actions">' + actionHtml + '</div>' +
        '</div>' +
      '</div>';

    if (!firstPaint) {
      detail.classList.remove('is-entering');
      void detail.offsetWidth; // restart the entrance animation
      detail.classList.add('is-entering');
    }
  }

  function selectTool(id, focusTab) {
    if (!DATA.tools.some(function (t) { return t.id === id; })) return;
    ui.toolsActive = id;
    renderTools();
    if (focusTab) {
      const tab = $('#tool-tab-' + id);
      if (tab) tab.focus({ preventScroll: true });
    }
  }

  function renderLibraryStats() {
    const holder = $('#libraryStats');
    if (!holder) return;
    holder.innerHTML = DATA.libraryCounts.map(function (item) {
      return '<div class="lib-stat"><b>' + esc(item.value) + '</b><span>' + esc(item.label) + '</span></div>';
    }).join('');
  }

  /* ======================================================================
     6. Anatomy, FAQ, info sheets
     ====================================================================== */
  function initAnatomy() {
    const anatomy = $('#anatomy');
    if (!anatomy) return;
    anatomy.addEventListener('click', function (e) {
      const btn = e.target.closest('[data-anatomy-layer]');
      if (!btn) return;
      const key = btn.getAttribute('data-anatomy-layer');
      const willShow = !btn.classList.contains('is-on');
      btn.classList.toggle('is-on', willShow);
      btn.classList.toggle('is-off', !willShow);
      btn.setAttribute('aria-pressed', String(willShow));
      const overlay = anatomy.querySelector('[data-ov="' + key + '"]');
      if (overlay) overlay.classList.toggle('is-off', !willShow);
      const onCount = $$('[data-anatomy-layer].is-on', anatomy).length + 1; // + base footage layer
      const chip = $('#anatomyCount');
      if (chip) chip.textContent = onCount + ' layers on';
    });
  }

  function renderFaq() {
    const list = $('#faqList');
    if (!list) return;
    list.innerHTML = DATA.faqs.map(function (item, index) {
      const open = index === 0;
      return (
        '<div class="faq-item' + (open ? ' is-open' : '') + '">' +
          '<h3><button type="button" class="faq-q" id="faq-q-' + index + '" aria-expanded="' + open + '" aria-controls="faq-a-' + index + '">' +
            '<span>' + esc(item.q) + '</span>' +
            '<span class="faq-q__icon" aria-hidden="true">' + icon('plus') + '</span>' +
          '</button></h3>' +
          '<div class="faq-a" id="faq-a-' + index + '" role="region" aria-labelledby="faq-q-' + index + '"' + (open ? '' : ' inert') + '>' +
            '<div class="faq-a__inner"><p>' + esc(item.a) + '</p></div>' +
          '</div>' +
        '</div>'
      );
    }).join('');
  }

  function setFaqItem(item, open) {
    const btn = item.querySelector('.faq-q');
    const panel = item.querySelector('.faq-a');
    item.classList.toggle('is-open', open);
    if (btn) btn.setAttribute('aria-expanded', String(open));
    if (panel) panel.inert = !open;
  }

  function initFaq() {
    const list = $('#faqList');
    if (!list) return;
    list.addEventListener('click', function (e) {
      const btn = e.target.closest('.faq-q');
      if (!btn) return;
      const item = btn.closest('.faq-item');
      const willOpen = !item.classList.contains('is-open');
      $$('.faq-item.is-open', list).forEach(function (other) { if (other !== item) setFaqItem(other, false); });
      setFaqItem(item, willOpen);
    });
  }

  function openInfo(key) {
    const item = DATA.info[key];
    if (!item) return;
    const body = $('#infoBody');
    body.innerHTML = '<span class="mono">' + esc(item.eyebrow) + '</span><h2 id="infoTitle">' + esc(item.title) + '</h2>' + item.html;
    openOverlay($('#infoModal'), { initialFocus: '#infoModal .modal__close' });
  }

  /* ======================================================================
     7. Checkout drawer + payment methods
     ====================================================================== */
  const WALLETS = [
    { id: 'apple', name: 'Apple Pay', mark: 'Pay', cls: 'apple', desc: 'Face ID or Touch ID on Safari and Apple devices' },
    { id: 'google', name: 'Google Pay', mark: 'G', cls: 'google', desc: 'Pay with the card saved to your Google account' },
    { id: 'paypal', name: 'PayPal', mark: 'PP', cls: 'paypal', desc: 'Log in to PayPal and approve the payment' }
  ];
  const LOCALS = [
    { id: 'upi', name: 'UPI', mark: 'UPI', desc: 'India · Google Pay, PhonePe, Paytm, or any UPI app' },
    { id: 'ideal', name: 'iDEAL', mark: 'iD', desc: 'Netherlands · pay directly from your bank account' },
    { id: 'alipay', name: 'Alipay / WeChat Pay', mark: 'CN', desc: 'China · scan to pay with either wallet' },
    { id: 'pix', name: 'Pix', mark: 'PIX', desc: 'Brazil · approve in your banking app' }
  ];

  function walletById(id) { return WALLETS.filter(function (w) { return w.id === id; })[0] || WALLETS[0]; }
  function localById(id) { return LOCALS.filter(function (l) { return l.id === id; })[0] || LOCALS[0]; }

  function detectCardBrand(value) {
    const d = String(value || '').replace(/\D/g, '');
    if (/^4/.test(d)) return { key: 'visa', label: 'VISA' };
    if (/^(5[1-5]|2[2-7])/.test(d)) return { key: 'mastercard', label: 'MC' };
    if (/^3[47]/.test(d)) return { key: 'amex', label: 'AMEX' };
    if (/^(6011|65|64[4-9])/.test(d)) return { key: 'discover', label: 'DISC' };
    return { key: 'card', label: 'CARD' };
  }
  function formatCardNumber(value) {
    let d = String(value || '').replace(/\D/g, '');
    const amex = /^3[47]/.test(d);
    d = d.slice(0, amex ? 15 : 16);
    const parts = [];
    if (amex) {
      parts.push(d.slice(0, 4), d.slice(4, 10), d.slice(10, 15));
    } else {
      for (let i = 0; i < d.length; i += 4) parts.push(d.slice(i, i + 4));
    }
    return parts.filter(Boolean).join(' ');
  }
  function formatExpiry(value) {
    const d = String(value || '').replace(/\D/g, '').slice(0, 4);
    if (d.length <= 2) return d;
    return d.slice(0, 2) + ' / ' + d.slice(2);
  }
  function luhnValid(digits) {
    if (!/^\d+$/.test(digits)) return false;
    let sum = 0;
    let double = false;
    for (let i = digits.length - 1; i >= 0; i -= 1) {
      let n = Number(digits.charAt(i));
      if (double) { n *= 2; if (n > 9) n -= 9; }
      sum += n;
      double = !double;
    }
    return sum % 10 === 0;
  }
  function checkoutMethodLabel(c) {
    if (c.tab === 'card') {
      const digits = c.card.number.replace(/\D/g, '');
      const brand = detectCardBrand(digits);
      return (brand.key === 'card' ? 'Card' : brand.label.charAt(0) + brand.label.slice(1).toLowerCase()) + (digits.length >= 4 ? ' •••• ' + digits.slice(-4) : '');
    }
    if (c.tab === 'wallet') return walletById(c.wallet).name;
    return localById(c.local).name;
  }
  function checkoutSubmitLabel(c) {
    const plan = planById(c.planId);
    if (!plan) return 'Pay';
    if (c.tab === 'card') return 'Pay ' + Store.formatMoney(plan.price) + ' · Activate PRO';
    if (c.tab === 'wallet') return 'Continue with ' + walletById(c.wallet).name;
    return 'Continue with ' + localById(c.local).name;
  }
  function checkoutLoadingLabel(c) {
    if (c.tab === 'wallet') return 'Confirming with ' + walletById(c.wallet).name + '…';
    if (c.tab === 'local') return 'Authorizing with ' + localById(c.local).name + '…';
    return 'Processing payment…';
  }

  // Sandbox card is pre-filled so the demo flow can be tested in one click.
  function demoExpiry() {
    const d = new Date();
    d.setFullYear(d.getFullYear() + 3);
    const mm = String(d.getMonth() + 1).padStart(2, '0');
    const yy = String(d.getFullYear()).slice(-2);
    return mm + ' / ' + yy;
  }

  function openCheckout(planId) {
    const account = Store.getAccount();
    if (!account) {
      ui.pendingAuth = { type: 'checkout', planId: planId };
      openAuth('signup');
      return;
    }
    const plan = planById(planId);
    if (!plan || plan.id === 'trial') { toast('That plan isn’t available for checkout.', { type: 'error' }); return; }
    ui.checkout = {
      planId: plan.id,
      tab: 'card',
      wallet: 'apple',
      local: 'upi',
      loading: false,
      error: '',
      success: null,
      card: { number: '4242 4242 4242 4242', expiry: demoExpiry(), cvc: '123', name: account.profile.name || '' }
    };
    $('#checkoutTitle').textContent = account.plan === 'PRO' ? 'Switch to ' + plan.name : 'Start PRO';
    renderCheckout();
    openOverlay($('#checkoutDrawer'), {
      initialFocus: '#coCardNumber',
      onClose: function () { ui.checkout = null; }
    });
  }

  function checkoutSummaryHtml(plan, account) {
    const price = Store.formatMoney(plan.price);
    const renew = plan.id === 'lifetime'
      ? 'One-time payment. No renewal, ever.'
      : plan.id === 'annual'
        ? 'Renews yearly at $129 until canceled. Cancel anytime in your dashboard.'
        : 'Renews monthly at $19 until canceled. Cancel anytime in your dashboard.';
    const equiv = plan.equivalent ? '<div class="checkout-line"><span>' + esc(plan.equivalent) + '</span><span>included</span></div>' : '';
    return (
      '<section class="checkout-summary" aria-label="Order summary">' +
        '<div class="checkout-summary__top">' +
          '<div><div class="checkout-summary__name">M Studio · ' + esc(plan.name) + '</div><div class="checkout-summary__title">PRO — all 10 tools, 2 devices</div></div>' +
          '<div class="checkout-summary__price">' + price + '<small>' + (plan.id === 'lifetime' ? 'one time' : plan.id === 'annual' ? 'per year' : 'per month') + '</small></div>' +
        '</div>' +
        '<div class="checkout-lines">' +
          '<div class="checkout-line"><span>Subtotal</span><span>' + price + '</span></div>' +
          equiv +
          '<div class="checkout-line"><span>Tax</span><span>Calculated by provider</span></div>' +
          '<div class="checkout-line checkout-line--total"><span>Total due today</span><span>' + price + ' USD</span></div>' +
        '</div>' +
        '<p class="checkout-summary__note">' + esc(renew) + '</p>' +
      '</section>' +
      '<div class="checkout-account"><span>Account</span><strong>' + esc(account.profile.email) + '</strong></div>'
    );
  }

  function cardPaneHtml(c) {
    const brand = detectCardBrand(c.card.number);
    return (
      '<div class="field">' +
        '<label for="coCardNumber">Card number</label>' +
        '<div class="card-input-wrap">' +
          '<input id="coCardNumber" type="text" inputmode="numeric" autocomplete="cc-number" placeholder="4242 4242 4242 4242" maxlength="19" value="' + esc(c.card.number) + '" aria-describedby="coCardNumberError">' +
          '<span class="card-brand" id="coCardBrand">' + brand.label + '</span>' +
        '</div>' +
        '<p class="field__error" id="coCardNumberError" hidden></p>' +
      '</div>' +
      '<div class="field-row">' +
        '<div class="field">' +
          '<label for="coCardExpiry">Expiry</label>' +
          '<input id="coCardExpiry" type="text" inputmode="numeric" autocomplete="cc-exp" placeholder="MM / YY" maxlength="7" value="' + esc(c.card.expiry) + '" aria-describedby="coCardExpiryError">' +
          '<p class="field__error" id="coCardExpiryError" hidden></p>' +
        '</div>' +
        '<div class="field">' +
          '<label for="coCardCvc">CVC</label>' +
          '<input id="coCardCvc" type="text" inputmode="numeric" autocomplete="cc-csc" placeholder="123" maxlength="4" value="' + esc(c.card.cvc) + '" aria-describedby="coCardCvcError">' +
          '<p class="field__error" id="coCardCvcError" hidden></p>' +
        '</div>' +
      '</div>' +
      '<div class="field">' +
        '<label for="coCardName">Name on card</label>' +
        '<input id="coCardName" type="text" autocomplete="cc-name" placeholder="Maya Chen" maxlength="60" value="' + esc(c.card.name) + '" aria-describedby="coCardNameError">' +
        '<p class="field__error" id="coCardNameError" hidden></p>' +
      '</div>' +
      '<div class="field-foot">' +
        '<button type="button" class="demo-fill" data-co-fill>Fill demo card</button>' +
        '<span>Sandbox · no real charge</span>' +
      '</div>'
    );
  }

  function walletPaneHtml(c) {
    return (
      '<div class="wallet-list" role="radiogroup" aria-label="Digital wallet">' +
        WALLETS.map(function (w) {
          const selected = c.wallet === w.id;
          return (
            '<button type="button" class="wallet-option' + (selected ? ' is-selected' : '') + '" role="radio" aria-checked="' + selected + '" data-wallet="' + w.id + '">' +
              '<span class="wallet-option__icon wallet-option__icon--' + w.cls + '" aria-hidden="true">' + w.mark + '</span>' +
              '<span class="wallet-option__text"><b>' + esc(w.name) + '</b><span>' + esc(w.desc) + '</span></span>' +
              '<span class="radio-dot" aria-hidden="true"></span>' +
            '</button>'
          );
        }).join('') +
      '</div>' +
      '<p class="checkout-note">You’ll confirm the amount in the ' + esc(walletById(c.wallet).name) + ' sheet. Wallet availability depends on your device, browser, and billing region.</p>'
    );
  }

  function localPaneHtml(c) {
    return (
      '<div class="local-list" role="radiogroup" aria-label="Local payment method">' +
        LOCALS.map(function (l) {
          const selected = c.local === l.id;
          return (
            '<button type="button" class="local-option' + (selected ? ' is-selected' : '') + '" role="radio" aria-checked="' + selected + '" data-local="' + l.id + '">' +
              '<span class="local-option__flag" aria-hidden="true">' + l.mark + '</span>' +
              '<span class="local-option__text"><b>' + esc(l.name) + '</b><span>' + esc(l.desc) + '</span></span>' +
              '<span class="radio-dot" aria-hidden="true"></span>' +
            '</button>'
          );
        }).join('') +
      '</div>' +
      '<p class="checkout-note">You’ll approve the converted total on ' + esc(localById(c.local).name) + '’s secure page. In this preview the redirect is simulated and no money moves.</p>'
    );
  }

  function renderCheckout() {
    const c = ui.checkout;
    const body = $('#checkoutBody');
    if (!c || !body) return;
    const plan = planById(c.planId);
    const account = Store.getAccount();
    if (!plan || !account) return;

    if (c.success) {
      const s = c.success;
      body.innerHTML =
        '<div class="checkout-success">' +
          '<div class="success-mark">' + icon('check') + '</div>' +
          '<h3 tabindex="-1">PRO is active.</h3>' +
          '<p>Your ' + esc(plan.name) + ' plan is live on ' + esc(account.profile.email) + '. Open Premiere Pro or After Effects → M Studio and sign in; the panel checks your license automatically.</p>' +
          '<div class="checkout-success__receipt">' +
            '<div><span>Order</span><b>' + esc(s.orderId) + '</b></div>' +
            '<div><span>Plan</span><b>PRO · ' + esc(plan.name) + '</b></div>' +
            '<div><span>Amount</span><b>' + Store.formatMoney(s.amount) + ' USD</b></div>' +
            '<div><span>Method</span><b>' + esc(s.methodLabel) + '</b></div>' +
            '<div><span>Status</span><b>Active</b></div>' +
          '</div>' +
          '<div class="checkout-success__actions">' +
            '<button type="button" class="btn btn--ink btn--full" data-co-dashboard>Open dashboard ' + icon('arrow') + '</button>' +
            '<button type="button" class="btn btn--outline btn--full" data-co-done>Done</button>' +
          '</div>' +
          '<p class="checkout-success__help">Nothing to reinstall. If the panel still shows FREE, close and reopen M Studio or choose <b>Check license</b> inside the panel. Receipts are listed under Billing &amp; activation.</p>' +
        '</div>';
      return;
    }

    const activeWallet = walletById(c.wallet);
    const activeLocal = localById(c.local);
    const pane = c.tab === 'card' ? cardPaneHtml(c) : c.tab === 'wallet' ? walletPaneHtml(c) : localPaneHtml(c);
    const tabs = [
      { id: 'card', label: 'Card', icon: 'card' },
      { id: 'wallet', label: 'Wallet', icon: 'wallet' },
      { id: 'local', label: 'Local', icon: 'globe' }
    ].map(function (t) {
      const active = c.tab === t.id;
      return '<button type="button" role="tab" class="' + (active ? 'is-active' : '') + '" aria-selected="' + active + '" data-pay-tab="' + t.id + '">' + icon(t.icon) + ' ' + t.label + '</button>';
    }).join('');

    body.innerHTML =
      checkoutSummaryHtml(plan, account) +
      '<div class="pay-tabs" role="tablist" aria-label="Payment method">' + tabs + '</div>' +
      '<div class="pay-pane" role="tabpanel" aria-label="' + (c.tab === 'card' ? 'Card details' : c.tab === 'wallet' ? 'Digital wallets' : 'Local payment methods') + '">' + pane + '</div>' +
      '<div class="form-alert checkout-error" role="alert" tabindex="-1"' + (c.error ? '' : ' hidden') + '>' + esc(c.error) + '</div>' +
      '<button type="button" class="btn btn--signal btn--full checkout-submit" data-co-submit' + (c.loading ? ' disabled' : '') + '>' +
        (c.loading ? '<span class="spinner"></span><span>' + esc(checkoutLoadingLabel(c)) + '</span>' : '<span>' + esc(checkoutSubmitLabel(c)) + '</span>' + icon('arrow')) +
      '</button>' +
      '<div class="checkout-secure">' + icon('shield') + ' Sandbox checkout · no real charge</div>';
  }

  function clearCoFieldError(inputId, errorId) {
    const input = document.getElementById(inputId);
    const error = document.getElementById(errorId);
    if (input && input.closest('.field')) input.closest('.field').classList.remove('is-invalid');
    if (error) { error.hidden = true; error.textContent = ''; }
  }
  function setCoFieldError(inputId, errorId, message) {
    const input = document.getElementById(inputId);
    const error = document.getElementById(errorId);
    if (input && input.closest('.field')) input.closest('.field').classList.add('is-invalid');
    if (error) { error.hidden = false; error.textContent = message; }
  }
  function validateCard() {
    const c = ui.checkout;
    if (!c) return false;
    let ok = true;
    clearCoFieldError('coCardNumber', 'coCardNumberError');
    clearCoFieldError('coCardExpiry', 'coCardExpiryError');
    clearCoFieldError('coCardCvc', 'coCardCvcError');
    clearCoFieldError('coCardName', 'coCardNameError');

    const digits = c.card.number.replace(/\D/g, '');
    if (!digits) { setCoFieldError('coCardNumber', 'coCardNumberError', 'Enter your card number.'); ok = false; }
    else if (digits.length < 15 || !luhnValid(digits)) { setCoFieldError('coCardNumber', 'coCardNumberError', 'That card number doesn’t look right. Check the digits.'); ok = false; }

    const exp = c.card.expiry.replace(/\D/g, '');
    if (exp.length !== 4) { setCoFieldError('coCardExpiry', 'coCardExpiryError', 'Use MM / YY.'); ok = false; }
    else {
      const month = Number(exp.slice(0, 2));
      const year = 2000 + Number(exp.slice(2));
      const now = new Date();
      const expired = year < now.getFullYear() || (year === now.getFullYear() && month < now.getMonth() + 1);
      if (month < 1 || month > 12) { setCoFieldError('coCardExpiry', 'coCardExpiryError', 'Month must be 01–12.'); ok = false; }
      else if (expired) { setCoFieldError('coCardExpiry', 'coCardExpiryError', 'That date has passed. Use a future expiry.'); ok = false; }
    }

    if (!/^\d{3,4}$/.test(c.card.cvc)) { setCoFieldError('coCardCvc', 'coCardCvcError', '3 or 4 digits.'); ok = false; }
    if (c.card.name.trim().length < 2) { setCoFieldError('coCardName', 'coCardNameError', 'Enter the name on the card.'); ok = false; }
    return ok;
  }

  async function handleCheckoutSubmit() {
    const c = ui.checkout;
    if (!c || c.loading) return;
    const account = Store.getAccount();
    const plan = planById(c.planId);
    if (!account || !plan) return;
    if (c.tab === 'card' && !validateCard()) {
      const firstInvalid = $('#checkoutBody .field.is-invalid input');
      if (firstInvalid) firstInvalid.focus();
      return;
    }
    c.error = '';
    c.loading = true;
    renderCheckout();

    const digits = c.card.number.replace(/\D/g, '');
    const method = c.tab === 'card'
      ? { type: 'card', brand: detectCardBrand(digits).key, last4: digits.slice(-4) }
      : c.tab === 'wallet'
        ? { type: 'wallet', provider: c.wallet }
        : { type: 'local', provider: c.local };
    const methodLabel = checkoutMethodLabel(c);

    try {
      // Live mode: Worker creates a Stripe Checkout / local provider session and returns { url }.
      const session = await API.createCheckoutSession(plan.id, method);
      if (session && session.url) {
        window.location.href = session.url;
        return;
      }
      // Sandbox: settle the payment locally after a realistic delay.
      await wait(1200);
      if (ui.checkout !== c) return;
      if (c.tab === 'card' && digits === '4000000000000002') {
        const declined = new Error('Your card was declined. Try another card or payment method.');
        declined.code = 'card_declined';
        throw declined;
      }
      const orderId = Store.newId('ord');
      c.loading = false;
      Store.activatePlan(plan.id, methodLabel, plan.price, orderId);
      c.success = { orderId: orderId, amount: plan.price, methodLabel: methodLabel };
      renderCheckout();
      const heading = $('#checkoutBody .checkout-success h3');
      if (heading) heading.focus({ preventScroll: true });
      toast('Payment confirmed — PRO is active.', { type: 'ok' });
    } catch (err) {
      if (ui.checkout !== c) return;
      c.loading = false;
      c.error = (err && err.message) || 'Payment could not be completed. Try again or pick another method.';
      renderCheckout();
      const alertEl = $('#checkoutBody .checkout-error');
      if (alertEl && !alertEl.hidden) alertEl.focus({ preventScroll: true });
    }
  }

  function handleCheckoutClick(e) {
    const c = ui.checkout;
    if (!c) return;
    if (e.target.closest('#deviceCopyBtn')) return; // not in this drawer, defensive

    const tab = e.target.closest('[data-pay-tab]');
    if (tab) {
      if (c.loading) return;
      c.tab = tab.getAttribute('data-pay-tab');
      c.error = '';
      renderCheckout();
      window.requestAnimationFrame(function () {
        const active = $('#checkoutBody [data-pay-tab].is-active');
        if (active) active.focus({ preventScroll: true });
      });
      return;
    }
    const wallet = e.target.closest('[data-wallet]');
    if (wallet) {
      if (c.loading) return;
      c.wallet = wallet.getAttribute('data-wallet');
      c.error = '';
      renderCheckout();
      window.requestAnimationFrame(function () {
        const active = $('#checkoutBody [data-wallet].is-selected');
        if (active) active.focus({ preventScroll: true });
      });
      return;
    }
    const local = e.target.closest('[data-local]');
    if (local) {
      if (c.loading) return;
      c.local = local.getAttribute('data-local');
      c.error = '';
      renderCheckout();
      window.requestAnimationFrame(function () {
        const active = $('#checkoutBody [data-local].is-selected');
        if (active) active.focus({ preventScroll: true });
      });
      return;
    }
    const fill = e.target.closest('[data-co-fill]');
    if (fill) {
      if (c.loading) return;
      const user = Store.getUser();
      c.card = { number: '4242 4242 4242 4242', expiry: '12 / 29', cvc: '123', name: c.card.name || (user && user.name) || 'Maya Chen' };
      c.error = '';
      renderCheckout();
      const numberInput = $('#coCardNumber');
      if (numberInput) numberInput.focus({ preventScroll: true });
      return;
    }
    const submit = e.target.closest('[data-co-submit]');
    if (submit) { handleCheckoutSubmit(); return; }
    const dash = e.target.closest('[data-co-dashboard]');
    if (dash) { closeOverlay($('#checkoutDrawer')); openDashboard(); return; }
    const done = e.target.closest('[data-co-done]');
    if (done) { closeOverlay($('#checkoutDrawer')); }
  }

  function handleCheckoutInput(e) {
    const c = ui.checkout;
    if (!c) return;
    const t = e.target;
    if (t.id === 'coCardNumber') {
      const formatted = formatCardNumber(t.value);
      t.value = formatted;
      c.card.number = formatted;
      const brand = detectCardBrand(formatted);
      const brandEl = $('#coCardBrand');
      if (brandEl) brandEl.textContent = brand.label;
      clearCoFieldError('coCardNumber', 'coCardNumberError');
    } else if (t.id === 'coCardExpiry') {
      const formatted = formatExpiry(t.value);
      t.value = formatted;
      c.card.expiry = formatted;
      clearCoFieldError('coCardExpiry', 'coCardExpiryError');
    } else if (t.id === 'coCardCvc') {
      const digits = t.value.replace(/\D/g, '').slice(0, 4);
      t.value = digits;
      c.card.cvc = digits;
      clearCoFieldError('coCardCvc', 'coCardCvcError');
    } else if (t.id === 'coCardName') {
      c.card.name = t.value;
      clearCoFieldError('coCardName', 'coCardNameError');
    }
  }

  /* ======================================================================
     8. Download dialog
     ====================================================================== */
  function detectOS() {
    const platform = (navigator.userAgentData && navigator.userAgentData.platform) || navigator.platform || '';
    const ua = navigator.userAgent || '';
    if (/Mac/i.test(platform) || /Mac OS X/i.test(ua)) return 'mac';
    if (/Win/i.test(platform) || /Windows/i.test(ua)) return 'win';
    return 'win';
  }
  function downloadInfo(os) {
    if (os === 'mac') {
      return { file: 'MStudio-1.8.0-macOS-universal.pkg', meta: 'Universal · Apple silicon & Intel', size: '124 MB' };
    }
    return { file: 'MStudio-1.8.0-Windows-x64.exe', meta: '64-bit installer · Windows 10 / 11', size: '131 MB' };
  }
  function openDownload() {
    if (ui.download && ui.download.timerId) window.clearInterval(ui.download.timerId);
    ui.download = { os: detectOS(), busy: false, done: false, progress: 0, timerId: 0, message: '' };
    renderDownload();
    openOverlay($('#downloadModal'), {
      initialFocus: '#downloadBody [data-os].is-selected',
      onClose: function () {
        if (ui.download && ui.download.timerId) window.clearInterval(ui.download.timerId);
        ui.download = null;
      }
    });
  }
  function renderDownload() {
    const d = ui.download;
    const body = $('#downloadBody');
    if (!d || !body) return;
    const info = downloadInfo(d.os);
    const osOptions = [
      { id: 'mac', name: 'macOS', detail: 'macOS 12 Monterey or later · Universal' },
      { id: 'win', name: 'Windows', detail: 'Windows 10 or 11 · 64-bit' }
    ].map(function (o) {
      const selected = d.os === o.id;
      return (
        '<button type="button" class="os-option' + (selected ? ' is-selected' : '') + '" role="radio" aria-checked="' + selected + '" data-os="' + o.id + '"' + (d.busy ? ' disabled' : '') + '>' +
          '<span class="os-option__text"><b>' + o.name + '</b><span>' + o.detail + '</span></span>' +
          '<span class="radio-dot" aria-hidden="true"></span>' +
        '</button>'
      );
    }).join('');

    const buttonLabel = d.busy ? 'Preparing download…' : d.done ? 'Download again' : (d.os === 'mac' ? 'Download for macOS' : 'Download for Windows');
    let messageHtml = '';
    if (d.message) {
      messageHtml = '<div class="download-msg" id="downloadMsg" role="status" tabindex="-1">' + d.message + '</div>';
    }

    body.innerHTML =
      '<span class="mono">M STUDIO ' + esc(CONFIG.version || '1.8.0') + ' · FREE TRIAL INCLUDED</span>' +
      '<h2 id="downloadTitle">Get the installer.</h2>' +
      '<p class="download-modal__lede">One installer registers M Studio in both Premiere Pro and After Effects. Quit your host apps before installing.</p>' +
      '<div class="os-options" role="radiogroup" aria-label="Operating system">' + osOptions + '</div>' +
      '<div class="download-file"><strong>' + esc(info.file) + '</strong><span>' + esc(info.size) + '<br>' + esc(info.meta) + '</span></div>' +
      '<div class="download-actions">' +
        '<button type="button" class="btn btn--signal btn--full" data-download-start' + (d.busy ? ' disabled' : '') + '>' +
          (d.busy ? '<span class="spinner"></span>' : icon('download')) + '<span>' + buttonLabel + '</span>' +
        '</button>' +
      '</div>' +
      '<div class="download-progress"' + (d.busy || d.done ? '' : ' hidden') + '><span id="downloadProgressBar" style="width:' + (d.busy || d.done ? d.progress : 0) + '%"></span></div>' +
      messageHtml +
      '<div class="download-steps">' +
        '<span><b>01</b> Quit Premiere Pro and After Effects.</span>' +
        '<span><b>02</b> Run the installer, then reopen your host.</span>' +
        '<span><b>03</b> Open Window → Extensions → M Studio and sign in.</span>' +
      '</div>';
  }
  function handleDownloadClick(e) {
    const d = ui.download;
    if (!d) return;
    const osBtn = e.target.closest('[data-os]');
    if (osBtn) {
      if (d.busy) return;
      d.os = osBtn.getAttribute('data-os');
      d.done = false;
      d.progress = 0;
      d.message = '';
      renderDownload();
      window.requestAnimationFrame(function () {
        const selected = $('#downloadBody [data-os].is-selected');
        if (selected) selected.focus({ preventScroll: true });
      });
      return;
    }
    const start = e.target.closest('[data-download-start]');
    if (!start) return;
    if (d.busy) return;

    const info = downloadInfo(d.os);
    const liveUrl = (CONFIG.downloads && CONFIG.downloads[d.os]) || '';
    if (liveUrl && !/YOUR[-_]|example\.com/i.test(liveUrl)) {
      // Live mode: hand off to the real installer on R2 / your CDN.
      const a = document.createElement('a');
      a.href = liveUrl;
      a.rel = 'noopener';
      a.download = '';
      document.body.appendChild(a);
      a.click();
      a.remove();
      d.done = true;
      d.progress = 100;
      d.message = '<b>Download started.</b> Check your browser’s downloads folder for <code>' + esc(info.file) + '</code>. Quit Premiere Pro and After Effects before installing.';
      renderDownload();
      window.requestAnimationFrame(function () { const b = $('#downloadBody [data-download-start]'); if (b) b.focus({ preventScroll: true }); });
      return;
    }

    // Sandbox: animate a believable download, then explain where the real file comes from.
    d.busy = true;
    d.done = false;
    d.progress = 0;
    d.message = '';
    renderDownload();
    window.requestAnimationFrame(function () { const b = $('#downloadBody [data-download-start]'); if (b) b.focus({ preventScroll: true }); });
    let progress = 0;
    d.timerId = window.setInterval(function () {
      if (ui.download !== d) { window.clearInterval(d.timerId); return; }
      progress = Math.min(100, progress + 11 + Math.random() * 16);
      d.progress = Math.round(progress);
      const bar = $('#downloadProgressBar');
      if (bar) bar.style.width = d.progress + '%';
      if (progress >= 100) {
        window.clearInterval(d.timerId);
        d.timerId = 0;
        d.busy = false;
        d.done = true;
        d.message = '<b>Demo build:</b> no binary was downloaded. In production this button serves <code>' + esc(info.file) + '</code> from Cloudflare R2 — set <code>downloads.' + d.os + '</code> in <code>assets/js/config.js</code>.';
        renderDownload();
        window.requestAnimationFrame(function () {
          const msg = $('#downloadMsg');
          if (msg) msg.focus({ preventScroll: true });
        });
      }
    }, 180);
  }

  /* ======================================================================
     9. Account dashboard
     ====================================================================== */
  function getPlanView(account) {
    const d = account.planDetail || {};
    if (account.plan !== 'PRO') {
      return {
        badge: 'FREE',
        tierName: 'Free plan',
        statusLabel: 'Active',
        statusClass: 'free',
        desc: '6 of 10 tools, 1 connected device, and 3 inserts a day. Pro libraries stay locked until you upgrade.',
        renewLine: 'No renewal · no payment method on file',
        billingTitle: 'FREE — no payment method',
        billingDesc: 'You’re on the free plan. Start the 7-day trial or choose a plan to unlock every tool and a second device.'
      };
    }
    if (d.tier === 'trial') {
      const days = Store.daysLeft(d.renewsAt);
      return {
        badge: 'PRO',
        tierName: 'Pro Trial',
        statusLabel: 'Trialing',
        statusClass: 'trialing',
        desc: 'All 10 tools, every Pro library, and 2 connected devices. No card on file.',
        renewLine: 'Trial ends ' + Store.formatDate(d.renewsAt) + ' · ' + days + ' day' + (days === 1 ? '' : 's') + ' left · ends automatically, never auto-charges',
        billingTitle: 'PRO — 7-day trial · Trialing',
        billingDesc: 'Trial active. Ends ' + Store.formatDate(d.renewsAt) + ' with no charge and no auto-conversion.'
      };
    }
    if (d.tier === 'lifetime') {
      return {
        badge: 'PRO',
        tierName: 'Pro Lifetime',
        statusLabel: 'Active',
        statusClass: 'active',
        desc: 'All 10 tools, every Pro library, unlimited inserts, and 2 connected devices — yours with no renewal.',
        renewLine: 'No renewal · every future update included',
        billingTitle: 'PRO — Lifetime · Active',
        billingDesc: 'Paid once. No renewal, ever. Every future update is included.'
      };
    }
    const annual = d.tier === 'annual';
    if (d.status === 'canceled') {
      return {
        badge: 'PRO',
        tierName: annual ? 'Pro Annual' : 'Pro Monthly',
        statusLabel: 'Canceled',
        statusClass: 'canceled',
        desc: 'All 10 tools and 2 connected devices stay unlocked until the end of the period you already paid for.',
        renewLine: 'Access ends ' + Store.formatDate(d.renewsAt) + ' · renewal canceled, no further charges',
        billingTitle: 'PRO — ' + (annual ? 'Annual' : 'Monthly') + ' · Canceled',
        billingDesc: 'Renewal canceled. Access continues until ' + Store.formatDate(d.renewsAt) + ', then the account returns to FREE.'
      };
    }
    return {
      badge: 'PRO',
      tierName: annual ? 'Pro Annual' : 'Pro Monthly',
      statusLabel: 'Active',
      statusClass: 'active',
      desc: 'All 10 tools, every Pro library, unlimited inserts and watermark-free exports, and 2 connected devices.',
      renewLine: 'Renews ' + Store.formatDate(d.renewsAt) + ' · ' + (annual ? '$129/year' : '$19/month') + ' until canceled',
      billingTitle: 'PRO — ' + (annual ? 'Annual' : 'Monthly') + ' · Active',
      billingDesc: 'Active plan. Renews ' + Store.formatDate(d.renewsAt) + '. Cancel anytime and keep access to the end of the paid period.'
    };
  }

  function renderDashboard() {
    const account = Store.getAccount();
    const dashboard = $('#dashboard');
    if (!dashboard) return;
    if (!account) {
      if (!dashboard.hidden) closeOverlay(dashboard, { restoreFocus: false });
      return;
    }
    const user = account.profile;
    const first = String(user.name || 'there').trim().split(/\s+/)[0] || 'there';
    const hour = new Date().getHours();
    const greeting = hour < 12 ? 'Good morning' : hour < 18 ? 'Good afternoon' : 'Good evening';
    const title = $('#dashTitle');
    if (title) title.innerHTML = greeting + ', <span id="dashName">' + esc(first) + '</span>.';
    const meta = $('#dashMeta');
    if (meta) meta.textContent = user.email + ' · ' + providerLabel(user.provider) + ' · Member since ' + Store.formatDate(user.createdAt, { month: 'short', year: 'numeric' });
    $('#dashPlan').innerHTML = renderDashPlan(account);
    $('#dashDevices').innerHTML = renderDashDevices(account);
    $('#dashBilling').innerHTML = renderDashBilling(account);
    $('#dashProfile').innerHTML = renderDashProfile(account);
    if (ui.editingProfile) {
      window.requestAnimationFrame(function () {
        const input = $('#profileNameInput');
        if (input) { input.focus({ preventScroll: true }); input.setSelectionRange(input.value.length, input.value.length); }
      });
    }
  }

  function renderDashPlan(account) {
    const view = getPlanView(account);
    return (
      '<div class="dash-plan dash-plan--' + account.plan.toLowerCase() + '" data-watermark="' + account.plan + '">' +
        '<div class="dash-plan__main">' +
          '<span class="dash-plan__label">Current plan</span>' +
          '<div class="dash-plan__row">' +
            '<span class="dash-plan__badge">' + account.plan + '</span>' +
            '<span class="dash-plan__tier">' + esc(view.tierName) + '</span>' +
            '<span class="dash-plan__status dash-plan__status--' + view.statusClass + '">' + esc(view.statusLabel) + '</span>' +
          '</div>' +
          '<p class="dash-plan__desc">' + esc(view.desc) + '</p>' +
          '<p class="dash-plan__renew">' + esc(view.renewLine) + '</p>' +
        '</div>' +
        '<div class="dash-switcher">' +
          '<div class="dash-switcher__label"><span>Demo plan switcher</span>' + icon('spark') + '</div>' +
          '<div class="dash-switcher__control" role="group" aria-label="Demo plan switcher">' +
            '<button type="button" data-plan-switch="FREE" class="' + (account.plan === 'FREE' ? 'is-active' : '') + '" aria-pressed="' + (account.plan === 'FREE') + '">FREE</button>' +
            '<button type="button" data-plan-switch="PRO" class="' + (account.plan === 'PRO' ? 'is-active' : '') + '" aria-pressed="' + (account.plan === 'PRO') + '">PRO</button>' +
          '</div>' +
          '<p class="dash-switcher__note">Flip this to test gated vs. unlocked states instantly. Demo only — no charge, no refund.</p>' +
        '</div>' +
      '</div>'
    );
  }

  function renderDashDevices(account) {
    const limit = Store.deviceLimit();
    const count = account.devices.length;
    const over = count > limit;
    const pill = over ? 'count-pill count-pill--warn' : 'count-pill';
    const pillText = over ? count + ' / ' + limit + ' · over limit' : count + ' / ' + limit + ' connected';

    let rows = '';
    if (!count) {
      rows = '<div class="dash-empty">No devices linked yet. Link one to start using M Studio in Premiere Pro or After Effects.</div>';
    } else {
      rows = account.devices.map(function (dev) {
        const iconHtml = '<span class="device-row__icon">' + icon('monitor') + '</span>';
        if (ui.confirmRevokeId === dev.id) {
          return (
            '<div class="device-row" data-device-id="' + esc(dev.id) + '">' + iconHtml +
              '<div class="device-row__info"><div class="device-row__name">' + esc(dev.name) + '</div>' +
              '<div class="device-row__meta">' + esc(dev.host) + ' · ' + esc(dev.os) + '</div></div>' +
              '<div class="device-confirm">' +
                '<span>Disconnect this device? M Studio signs out there within seconds.</span>' +
                '<div><button type="button" class="btn-cancel" data-device-action="cancel-revoke">Cancel</button>' +
                '<button type="button" class="btn-danger" data-device-action="confirm-revoke" data-device-id="' + esc(dev.id) + '">Disconnect</button></div>' +
              '</div>' +
            '</div>'
          );
        }
        const activeText = dev.current ? 'Active now' : 'Last active ' + Store.timeAgo(dev.lastActiveAt);
        return (
          '<div class="device-row" data-device-id="' + esc(dev.id) + '">' + iconHtml +
            '<div class="device-row__info">' +
              '<div class="device-row__name">' + esc(dev.name) + (dev.current ? '<span class="chip chip--this">This device</span>' : '') + '</div>' +
              '<div class="device-row__meta">' + esc(dev.host) + ' · ' + esc(dev.os) + ' · ' + esc(activeText) + '</div>' +
            '</div>' +
            '<div class="device-row__actions"><button type="button" class="btn-revoke" data-device-action="ask-revoke" data-device-id="' + esc(dev.id) + '">Revoke</button></div>' +
          '</div>'
        );
      }).join('');
    }

    const note = over
      ? 'You’re ' + (count - limit) + ' device' + (count - limit > 1 ? 's' : '') + ' over the FREE limit. Revoke one, or switch to PRO to add another.'
      : 'Your ' + (account.plan === 'PRO' ? 'Pro' : 'Free') + ' plan includes ' + limit + ' device' + (limit > 1 ? 's' : '') + '. Premiere Pro and After Effects on the same machine share one seat.';

    return (
      '<div class="dash-card__head">' +
        '<div><h3 id="devicesTitle">Connected devices</h3><p class="dash-card__sub">Each NLE machine counts as one device. Revoking frees the seat immediately.</p></div>' +
        '<span class="' + pill + '">' + pillText + '</span>' +
      '</div>' +
      rows +
      '<div class="dash-devices__foot">' +
        '<span>' + esc(note) + '</span>' +
        '<button type="button" class="btn btn--ink btn--sm" data-device-action="link-new">' + icon('plus') + ' Link new NLE device</button>' +
      '</div>'
    );
  }

  function renderDashBilling(account) {
    const view = getPlanView(account);
    const entries = account.billing.slice().reverse().slice(0, 6);
    let listHtml = '';
    if (!entries.length) {
      listHtml = '<div class="billing-empty">No payments yet. Start the 7-day trial or choose a plan — receipts will appear here automatically.</div>';
    } else {
      listHtml = '<ul class="billing-list">' + entries.map(function (entry) {
        const chipClass = entry.status === 'Trial' ? 'status-chip status-chip--trial' : entry.amount === 0 ? 'status-chip status-chip--zero' : 'status-chip';
        return (
          '<li>' +
            '<div><div class="billing-list__desc">' + esc(entry.description) + '</div>' +
            '<div class="billing-list__meta">' + esc(Store.formatDate(entry.date, { month: 'short', day: 'numeric', year: 'numeric' })) + ' · ' + esc(entry.method) + ' · ' + esc(entry.id) + '</div></div>' +
            '<div class="billing-list__amt"><span>' + Store.formatMoney(entry.amount) + '</span><span class="' + chipClass + '">' + esc(entry.status) + '</span></div>' +
          '</li>'
        );
      }).join('') + '</ul>';
    }

    let guide;
    if (account.plan === 'PRO' && account.planDetail.tier === 'trial') {
      guide = 'Your trial is active. There’s no card on file and nothing to cancel — it ends by itself. Add a paid plan anytime to keep the tools.';
    } else if (account.plan === 'PRO') {
      guide = 'Your plan is active. If M Studio still shows FREE inside the panel, close and reopen it or choose Check license. Changes normally land in under 10 seconds.';
    } else {
      guide = 'After payment: the provider confirms, the webhook flips your plan to PRO, and M Studio unlocks on its next check — usually under 10 seconds.';
    }

    return (
      '<div class="dash-card__head">' +
        '<div><h3 id="billingTitle">Billing &amp; activation</h3><p class="dash-card__sub">Receipts, renewal dates, and what happens after a payment clears.</p></div>' +
        '<span class="count-pill">' + entries.length + ' receipt' + (entries.length === 1 ? '' : 's') + '</span>' +
      '</div>' +
      '<div class="billing-status">' +
        '<span class="billing-status__icon">' + icon(account.plan === 'PRO' ? 'shield' : 'card') + '</span>' +
        '<div class="billing-status__text"><b>' + esc(view.billingTitle) + '</b><span>' + esc(view.billingDesc) + '</span></div>' +
      '</div>' +
      listHtml +
      '<div class="activation-guide">' +
        '<span class="mono">Activation status</span>' +
        '<ol><li>' + esc(guide) + '</li></ol>' +
      '</div>' +
      billingActionsHtml(account)
    );
  }

  function billingActionsHtml(account) {
    const d = account.planDetail || {};
    const canCancel = account.plan === 'PRO' && (d.tier === 'monthly' || d.tier === 'annual') && d.status !== 'canceled';
    if (canCancel && ui.billingConfirm) {
      return (
        '<div class="billing-confirm" role="group" aria-label="Cancel renewal">' +
          '<p><b>Cancel the renewal?</b> You keep PRO until ' + esc(Store.formatDate(d.renewsAt)) + '. After that the account returns to FREE, with no further charges.</p>' +
          '<div class="billing-confirm__actions">' +
            '<button type="button" class="btn btn--ink btn--sm" data-billing-action="confirm">Cancel renewal</button>' +
            '<button type="button" class="btn btn--outline btn--sm" data-billing-action="dismiss">Keep my plan</button>' +
          '</div>' +
        '</div>'
      );
    }
    return (
      '<div class="dash-card__actions">' +
        (canCancel ? '<button type="button" class="dash-card__link" data-billing-action="manage">Manage billing ' + icon('arrow') + '</button>' : '') +
        '<button type="button" class="dash-card__link" data-action="open-methods">View supported payment methods ' + icon('arrow') + '</button>' +
      '</div>'
    );
  }

  function handleBillingAction(action) {
    const account = Store.getAccount();
    if (!account) return;
    if (action === 'manage') {
      if (API.isLive()) {
        API.openBillingPortal().then(function (result) {
          if (result && result.url) { window.location.href = result.url; return; }
          toast('Billing portal is not available for this account yet.', { type: 'error' });
        }).catch(function (err) {
          toast((err && err.message) || 'Could not open the billing portal.', { type: 'error' });
        });
        return;
      }
      ui.billingConfirm = true;
      renderDashboard();
      const first = $('#dashBilling [data-billing-action="confirm"]');
      if (first) first.focus();
      return;
    }
    if (action === 'dismiss') {
      ui.billingConfirm = false;
      renderDashboard();
      return;
    }
    if (action === 'confirm') {
      try {
        const updated = Store.cancelRenewal();
        ui.billingConfirm = false;
        renderDashboard();
        toast('Renewal canceled — PRO stays on until ' + Store.formatDate(updated.planDetail.renewsAt) + '.', { type: 'ok' });
      } catch (err) {
        ui.billingConfirm = false;
        renderDashboard();
        toast((err && err.message) || 'Could not cancel the renewal.', { type: 'error' });
      }
    }
  }

  function renderDashProfile(account) {
    const user = account.profile;
    const view = getPlanView(account);
    const initials = initialsOf(user.name, user.email);
    let extra;
    if (ui.editingProfile) {
      extra =
        '<div class="profile-edit">' +
          '<label class="sr-only" for="profileNameInput">Display name</label>' +
          '<input id="profileNameInput" type="text" maxlength="60" autocomplete="name" value="' + esc(user.name) + '">' +
          '<p class="field__error" id="profileNameError" hidden></p>' +
          '<div><button type="button" class="btn btn--ink" data-profile-action="save">Save name</button>' +
          '<button type="button" class="btn btn--outline" data-profile-action="cancel">Cancel</button></div>' +
        '</div>';
    } else {
      extra =
        '<div class="profile-facts">' +
          '<div class="profile-fact"><span>Sign-in</span><span>' + esc(providerLabel(user.provider)) + '</span></div>' +
          '<div class="profile-fact"><span>Member since</span><span>' + esc(Store.formatDate(user.createdAt)) + '</span></div>' +
          '<div class="profile-fact"><span>Plan</span><span>' + account.plan + ' · ' + esc(view.tierName) + '</span></div>' +
          '<div class="profile-fact"><span>Account ID</span><span>' + esc(user.id) + '</span></div>' +
        '</div>' +
        '<button type="button" class="btn btn--outline btn--sm" data-profile-action="edit" style="margin-top:14px;width:100%">Edit display name</button>';
    }
    return (
      '<div class="dash-card__head"><h3 id="profileTitle">Profile</h3></div>' +
      '<div class="profile-row">' +
        '<span class="avatar" aria-hidden="true">' + esc(initials) + '</span>' +
        '<div><div class="profile-row__name">' + esc(user.name) + '</div><div class="profile-row__mail">' + esc(user.email) + '</div></div>' +
      '</div>' +
      extra
    );
  }

  function openDashboard(focusSection) {
    const account = Store.getAccount();
    if (!account) {
      ui.pendingAuth = { type: focusSection === 'billing' ? 'open-dashboard-billing' : 'open-dashboard' };
      openAuth('signin');
      return;
    }
    closeAccountMenu();
    ui.confirmRevokeId = null;
    ui.editingProfile = false;
    renderDashboard();
    const dashboard = $('#dashboard');
    if (dashboard.hidden) {
      openOverlay(dashboard, { initialFocus: '#dashboard .dash-top [data-close-overlay]' });
    }
    if (focusSection === 'billing') {
      window.setTimeout(function () {
        const target = $('#dashBilling');
        if (target) target.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'start' });
      }, 120);
    }
  }

  function switchDemoPlan(plan) {
    const account = Store.getAccount();
    if (!account) return;
    if (account.plan === plan) return;
    ui.confirmRevokeId = null;
    ui.editingProfile = false;
    ui.billingConfirm = false;
    Store.setPlanDemo(plan);
    toast(plan === 'PRO'
      ? 'Demo: PRO is active. All 10 tools and a second device are unlocked.'
      : 'Demo: switched to FREE. Pro libraries and the second device are now locked.', { type: plan === 'PRO' ? 'ok' : 'info' });
    window.requestAnimationFrame(function () {
      const btn = $('#dashPlan [data-plan-switch="' + plan + '"]');
      if (btn) btn.focus({ preventScroll: true });
    });
  }

  async function handleDeviceAction(action, id, btn) {
    if (action === 'ask-revoke') {
      ui.confirmRevokeId = id;
      renderDashboard();
      window.requestAnimationFrame(function () {
        const confirmBtn = $('#dashDevices [data-device-action="confirm-revoke"]');
        if (confirmBtn) confirmBtn.focus({ preventScroll: true });
      });
      return;
    }
    if (action === 'cancel-revoke') {
      ui.confirmRevokeId = null;
      renderDashboard();
      window.requestAnimationFrame(function () {
        const revokeBtn = $('#dashDevices [data-device-action="ask-revoke"]');
        if (revokeBtn) revokeBtn.focus({ preventScroll: true });
      });
      return;
    }
    if (action === 'confirm-revoke') {
      ui.confirmRevokeId = null;
      if (btn) { btn.disabled = true; btn.textContent = 'Disconnecting…'; }
      try {
        await API.revokeDevice(id);
        toast('Device disconnected. Its seat is free now.');
      } catch (err) {
        toast((err && err.message) || 'Could not disconnect that device. Try again.', { type: 'error' });
        renderDashboard();
      }
      return;
    }
    if (action === 'link-new') startDeviceFlow();
  }

  function handleProfileAction(action) {
    const account = Store.getAccount();
    if (!account) return;
    if (action === 'edit') {
      ui.editingProfile = true;
      renderDashboard();
      return;
    }
    if (action === 'cancel') {
      ui.editingProfile = false;
      renderDashboard();
      return;
    }
    if (action === 'save') {
      const input = $('#profileNameInput');
      const error = $('#profileNameError');
      const value = input ? input.value.trim() : '';
      if (value.length < 2) {
        if (error) { error.hidden = false; error.textContent = 'Enter at least 2 characters.'; }
        if (input) input.focus();
        return;
      }
      ui.editingProfile = false;
      try {
        Store.updateProfileName(value);
        toast('Display name updated.');
      } catch (err) {
        ui.editingProfile = true;
        if (error) { error.hidden = false; error.textContent = err.message; }
      }
    }
  }

  /* ======================================================================
     10. Device authorization code flow
     ====================================================================== */
  function formatCountdown(ms) {
    const total = Math.max(0, Math.ceil(ms / 1000));
    return pad(Math.floor(total / 60)) + ':' + pad(total % 60);
  }
  function stopDeviceTimer(flow) {
    if (flow && flow.timerId) {
      window.clearInterval(flow.timerId);
      flow.timerId = 0;
    }
  }
  function cleanupDeviceFlow() {
    const flow = ui.device;
    if (!flow) return;
    stopDeviceTimer(flow);
    if (flow.code && flow.status !== 'success') {
      API.cancelDeviceCode(flow.code);
    }
    ui.device = null;
  }
  function startDeviceTimer(flow) {
    stopDeviceTimer(flow);
    function tickTimer() {
      if (ui.device !== flow || $('#deviceModal').hidden) { stopDeviceTimer(flow); return; }
      const remaining = new Date(flow.expiresAt).getTime() - Date.now();
      if (remaining <= 0) {
        stopDeviceTimer(flow);
        flow.status = 'expired';
        renderDeviceModal();
        return;
      }
      const text = $('#deviceTimerText');
      if (text) text.textContent = 'Expires in ' + formatCountdown(remaining);
    }
    tickTimer();
    flow.timerId = window.setInterval(tickTimer, 250);
  }

  function startDeviceFlow() {
    const account = Store.getAccount();
    if (!account) {
      ui.pendingAuth = { type: 'link-device' };
      openAuth('signin');
      return;
    }
    // Cancel any previous pending code / timer before issuing a new one.
    if (ui.device) {
      stopDeviceTimer(ui.device);
      if (ui.device.code && ui.device.status !== 'success') API.cancelDeviceCode(ui.device.code);
      ui.device = null;
    }
    const flow = { status: 'generating', code: null, expiresAt: null, error: '', device: null, timerId: 0 };
    ui.device = flow;
    if (account.devices.length >= Store.deviceLimit()) flow.status = 'limit';
    renderDeviceModal();
    const modal = $('#deviceModal');
    if (modal.hidden) {
      openOverlay(modal, { initialFocus: '#deviceModalBody button, #deviceModalBody [href]', onClose: cleanupDeviceFlow });
    }
    if (flow.status === 'limit') return;

    (async function create() {
      try {
        const result = await API.createDeviceCode();
        if (ui.device !== flow) { API.cancelDeviceCode(result.code); return; }
        flow.code = result.code;
        flow.expiresAt = result.expiresAt;
        flow.status = 'ready';
        renderDeviceModal();
        startDeviceTimer(flow);
        const primary = $('#deviceModalBody [data-device-flow="approve"]');
        if (primary) primary.focus({ preventScroll: true });
      } catch (err) {
        if (ui.device !== flow) return;
        flow.status = err && err.code === 'DEVICE_LIMIT' ? 'limit' : 'error';
        flow.error = (err && err.message) || 'Could not create a device code. Try again.';
        renderDeviceModal();
      }
    })();
  }

  function deviceCodeBlock(flow, expired) {
    const parts = String(flow.code || '').split('-');
    const a = parts[0] || '----';
    const b = parts[1] || '----';
    const remaining = Math.max(0, new Date(flow.expiresAt).getTime() - Date.now());
    return (
      '<div class="device-code' + (expired ? ' is-expired' : '') + '">' +
        '<span class="device-code__label">' + (expired ? 'CODE EXPIRED' : 'ONE-TIME CODE · SINGLE USE') + '</span>' +
        (expired ? '' : '<button type="button" class="device-code__copy" id="deviceCopyBtn" aria-label="Copy device code">' + icon('copy') + '<span>Copy</span></button>') +
        '<div class="device-code__value" aria-label="Device code ' + esc(a) + ' dash ' + esc(b) + '"><span>' + esc(a) + '</span><span class="dash">–</span><span>' + esc(b) + '</span></div>' +
        '<span class="device-code__timer">' + icon('clock') + '<span id="deviceTimerText">' + (expired ? 'Expired after 10 minutes' : 'Expires in ' + formatCountdown(remaining)) + '</span></span>' +
      '</div>'
    );
  }

  function renderDeviceModal() {
    const flow = ui.device;
    const body = $('#deviceModalBody');
    if (!flow || !body) return;
    const account = Store.getAccount();
    if (!account) return;
    const limit = Store.deviceLimit();
    const count = account.devices.length;

    if (flow.status === 'generating') {
      body.innerHTML =
        '<span class="mono">DEVICE LINKING</span>' +
        '<h2 id="deviceModalTitle">Generating a code…</h2>' +
        '<p class="device-modal__lede">A fresh, single-use code is being reserved for this account.</p>' +
        '<div class="device-state"><span class="spinner spinner--lg"></span><strong>Creating a one-time code</strong><span>Checking device seats and picking a code that has never been used.</span></div>';
      return;
    }

    if (flow.status === 'limit') {
      body.innerHTML =
        '<span class="mono">DEVICE LINKING</span>' +
        '<h2 id="deviceModalTitle">Device limit reached</h2>' +
        '<div class="device-state">' +
          '<div class="tools-lock__icon">' + icon('lock') + '</div>' +
          '<strong>Your ' + (account.plan === 'PRO' ? 'Pro' : 'Free') + ' plan includes ' + limit + ' device' + (limit > 1 ? 's' : '') + '.</strong>' +
          '<span>You already have ' + count + ' connected. Revoke a device from the dashboard, or switch to PRO for a second seat.</span>' +
        '</div>' +
        '<div class="device-modal__actions" style="margin-top:16px">' +
          '<button type="button" class="btn btn--signal btn--full" data-device-flow="upgrade">Unlock a second device with PRO ' + icon('arrow') + '</button>' +
          '<button type="button" class="btn btn--outline btn--full" data-device-flow="close">Manage devices</button>' +
        '</div>';
      return;
    }

    if (flow.status === 'error') {
      body.innerHTML =
        '<span class="mono">DEVICE LINKING</span>' +
        '<h2 id="deviceModalTitle">Couldn’t create a code</h2>' +
        '<div class="form-alert" role="alert" style="margin-top:12px">' + esc(flow.error || 'Something went wrong. Try again.') + '</div>' +
        '<div class="device-modal__actions">' +
          '<button type="button" class="btn btn--signal btn--full" data-device-flow="regenerate">Try again</button>' +
          '<button type="button" class="btn btn--outline btn--full" data-device-flow="close">Cancel</button>' +
        '</div>';
      return;
    }

    if (flow.status === 'expired') {
      body.innerHTML =
        '<span class="mono">DEVICE LINKING</span>' +
        '<h2 id="deviceModalTitle">Code expired</h2>' +
        '<p class="device-modal__lede">This code passed its 10-minute window. Codes are single-use, so generate a fresh one and enter it in M Studio.</p>' +
        deviceCodeBlock(flow, true) +
        '<div class="device-modal__actions">' +
          '<button type="button" class="btn btn--signal btn--full" data-device-flow="regenerate">Generate new code</button>' +
          '<button type="button" class="btn btn--outline btn--full" data-device-flow="close">Cancel</button>' +
        '</div>';
      return;
    }

    if (flow.status === 'success') {
      const dev = flow.device || { name: 'NLE device', host: 'Premiere Pro', os: 'Desktop' };
      body.innerHTML =
        '<div class="device-success">' +
          '<div class="success-mark">' + icon('check') + '</div>' +
          '<span class="mono">DEVICE LINKED</span>' +
          '<h2 id="deviceModalTitle">' + esc(dev.name) + ' is in.</h2>' +
          '<p>' + esc(dev.host) + ' · ' + esc(dev.os) + ' now has a seat. ' + count + ' of ' + limit + ' device seats are in use on your ' + (account.plan === 'PRO' ? 'Pro' : 'Free') + ' plan.</p>' +
          '<div class="device-success__meta">' + icon('shield') + ' License active · ' + account.plan + '</div>' +
          '<button type="button" class="btn btn--ink btn--full" data-device-flow="close">Done</button>' +
        '</div>';
      return;
    }

    // ready / approving
    const busy = flow.status === 'approving';
    const live = API.isLive();
    body.innerHTML =
      '<span class="mono">DEVICE LINKING</span>' +
      '<h2 id="deviceModalTitle">Link a new NLE device</h2>' +
      '<p class="device-modal__lede">In Premiere Pro or After Effects, open <strong>M Studio → Account → Link device</strong> and enter this one-time code:</p>' +
      deviceCodeBlock(flow, false) +
      '<ol class="device-steps">' +
        '<li><span class="device-steps__n">1</span><span>Open <b>Window → Extensions → M Studio</b> in Premiere Pro or After Effects.</span></li>' +
        '<li><span class="device-steps__n">2</span><span>Go to <b>Account → Link device</b> and type the 8-character code above.</span></li>' +
        '<li><span class="device-steps__n">3</span><span>The extension approves it; this dashboard adds the device and fills the seat automatically.</span></li>' +
      '</ol>' +
      '<div class="device-modal__actions">' +
        '<button type="button" class="btn btn--signal btn--full" data-device-flow="approve"' + (busy ? ' disabled' : '') + '>' +
          (busy ? '<span class="spinner"></span><span>Approving in M Studio…</span>' : (live ? 'I’ve entered the code — check approval' : 'Simulate approval in Premiere Pro')) +
        '</button>' +
        '<button type="button" class="btn btn--outline btn--full" data-device-flow="close">Cancel</button>' +
      '</div>' +
      '<p class="device-wait"><span class="pulse-dot" aria-hidden="true"></span> ' + (live ? 'Waiting for approval in M Studio' : 'Demo: the button above plays the extension’s part') + '</p>';
  }

  async function copyToClipboard(text) {
    try {
      if (navigator.clipboard && window.isSecureContext) {
        await navigator.clipboard.writeText(text);
        return true;
      }
    } catch (err) { /* fall through to legacy path */ }
    try {
      const ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      const ok = document.execCommand('copy');
      document.body.removeChild(ta);
      return ok;
    } catch (err) { return false; }
  }

  async function handleDeviceFlowClick(e) {
    const flow = ui.device;
    if (!flow) return;

    const copyBtn = e.target.closest('#deviceCopyBtn');
    if (copyBtn) {
      if (!flow.code) return;
      const ok = await copyToClipboard(flow.code);
      const label = copyBtn.querySelector('span');
      if (ok) {
        if (label) label.textContent = 'Copied';
        copyBtn.setAttribute('aria-label', 'Device code copied');
        window.setTimeout(function () {
          if (copyBtn.isConnected) {
            if (label) label.textContent = 'Copy';
            copyBtn.setAttribute('aria-label', 'Copy device code');
          }
        }, 1600);
      } else {
        toast('Couldn’t copy automatically. Select the code and copy it manually.', { type: 'error' });
      }
      return;
    }

    const btn = e.target.closest('[data-device-flow]');
    if (!btn) return;
    const action = btn.getAttribute('data-device-flow');

    if (action === 'close') { closeOverlay($('#deviceModal')); return; }
    if (action === 'regenerate') { startDeviceFlow(); return; }
    if (action === 'upgrade') {
      closeOverlay($('#deviceModal'));
      openCheckout('annual');
      return;
    }
    if (action === 'approve') {
      if (flow.status !== 'ready') return;
      flow.status = 'approving';
      flow.error = '';
      renderDeviceModal();
      try {
        if (API.isLive()) {
          const result = await API.getDeviceCode(flow.code);
          if (ui.device !== flow) return;
          if (result && result.status === 'approved') {
            const devices = await API.listDevices();
            if (ui.device !== flow) return;
            Store.setDevices(devices);
            flow.device = result.device || devices[devices.length - 1] || { name: 'NLE device', host: 'Premiere Pro', os: 'Desktop' };
            flow.status = 'success';
            renderDeviceModal();
            toast('Device linked — ' + flow.device.name + ' is ready.', { type: 'ok' });
          } else if (result && result.status === 'expired') {
            flow.status = 'expired';
            renderDeviceModal();
          } else {
            flow.status = 'ready';
            renderDeviceModal();
            toast('Still waiting for approval. Enter the code in M Studio, then check again.');
          }
        } else {
          const result = await API.approveDeviceCodeDemo(flow.code);
          if (ui.device !== flow) return;
          flow.device = result.device;
          flow.status = 'success';
          stopDeviceTimer(flow);
          renderDeviceModal();
          const doneBtn = $('#deviceModalBody [data-device-flow="close"]');
          if (doneBtn) doneBtn.focus({ preventScroll: true });
          toast('Device linked — ' + result.device.name + ' is ready.', { type: 'ok' });
        }
      } catch (err) {
        if (ui.device !== flow) return;
        flow.status = err && err.code === 'CODE_EXPIRED' ? 'expired' : 'error';
        flow.error = (err && err.message) || 'Approval failed. Generate a new code and try again.';
        renderDeviceModal();
      }
    }
  }

  /* ======================================================================
     11. Global actions, boot, scroll & reveal
     ====================================================================== */
  function handleAction(action, el, e) {
    switch (action) {
      case 'start-trial':
        startTrialFlow();
        break;
      case 'open-download':
        openDownload();
        break;
      case 'open-methods':
        openOverlay($('#methodsDrawer'), { initialFocus: '#methodsDrawer .drawer__head [data-close-overlay]' });
        break;
      case 'choose-plan':
        closeAccountMenu();
        handleChoosePlan(el.getAttribute('data-plan'));
        break;
      case 'open-dashboard':
        openDashboard();
        break;
      case 'open-dashboard-billing':
        openDashboard('billing');
        break;
      case 'open-link-device':
        closeAccountMenu();
        if (!Store.getAccount()) {
          ui.pendingAuth = { type: 'link-device' };
          openAuth('signin');
        } else {
          if ($('#dashboard').hidden) openDashboard();
          startDeviceFlow();
        }
        break;
      case 'sign-out':
        signOutFlow();
        break;
      case 'footer-auth':
        if (Store.getAccount()) openDashboard(); else openAuth('signin');
        break;
      case 'toggle-account-menu':
        toggleAccountMenu();
        break;
      default:
        break;
    }
  }

  function initGlobalEvents() {
    // Global click delegation (close → info → auth → auth switch → tool → action)
    document.addEventListener('click', function (e) {
      const closer = e.target.closest('[data-close-overlay]');
      if (closer) {
        const overlay = closer.closest('.overlay');
        if (overlay && overlayStack[overlayStack.length - 1] === overlay) {
          if (overlay.id === 'authModal' && ui.authBusy) return;
          if (overlay.id === 'checkoutDrawer' && ui.checkout && ui.checkout.loading) return;
          closeOverlay(overlay);
        }
      }

      const infoBtn = e.target.closest('[data-info]');
      if (infoBtn) {
        e.preventDefault();
        openInfo(infoBtn.getAttribute('data-info'));
        return;
      }

      const authBtn = e.target.closest('[data-open-auth]');
      if (authBtn) {
        e.preventDefault();
        openAuth(authBtn.getAttribute('data-open-auth') || 'signin');
        return;
      }

      const authSwitch = e.target.closest('[data-auth-switch]');
      if (authSwitch) {
        setAuthMode(authSwitch.getAttribute('data-auth-switch'));
        const focusEl = ui.authMode === 'signup' ? $('#authName') : $('#authEmail');
        if (focusEl) focusEl.focus({ preventScroll: true });
        return;
      }

      const toolPreview = e.target.closest('[data-tool-preview]');
      if (toolPreview) {
        const id = toolPreview.getAttribute('data-tool-preview');
        if (Preview && typeof Preview.activate === 'function' && Preview.activate(id)) {
          const demo = $('#nleDemo');
          if (demo) demo.scrollIntoView({ behavior: reduceMotion ? 'auto' : 'smooth', block: 'center' });
          window.setTimeout(function () { if (demo) demo.focus({ preventScroll: true }); }, reduceMotion ? 0 : 450);
          toast('Timeline demo switched — press Space to play, Ctrl/⌘+Z to undo.');
        }
        return;
      }

      const toolUse = e.target.closest('[data-tool-use]');
      if (toolUse) {
        const id = toolUse.getAttribute('data-tool-use');
        const tool = DATA.tools.filter(function (t) { return t.id === id; })[0];
        toast('Demo: open Window → Extensions → M Studio in Premiere Pro to use ' + (tool ? tool.name : 'this tool') + '.');
        return;
      }

      const actionEl = e.target.closest('[data-action]');
      if (actionEl) handleAction(actionEl.getAttribute('data-action'), actionEl, e);

      if (!e.target.closest('.account')) closeAccountMenu();
    });

    // Mobile menu
    const menuToggle = $('#menuToggle');
    const mobileNav = $('#mobileNav');
    if (menuToggle && mobileNav) {
      menuToggle.addEventListener('click', function () {
        if (!mobileNav.hidden) { closeOverlay(mobileNav); return; }
        menuToggle.setAttribute('aria-expanded', 'true');
        menuToggle.setAttribute('aria-label', 'Close menu');
        openOverlay(mobileNav, {
          trigger: menuToggle,
          initialFocus: '#mobileNav .mobile-nav__head .icon-btn',
          onClose: function () {
            menuToggle.setAttribute('aria-expanded', 'false');
            menuToggle.setAttribute('aria-label', 'Open menu');
          }
        });
      });
    }

    // Auth modal internals
    const authTabs = $('.auth-tabs');
    if (authTabs) {
      authTabs.addEventListener('click', function (e) {
        const tab = e.target.closest('[data-auth-tab]');
        if (!tab || ui.authBusy) return;
        setAuthMode(tab.getAttribute('data-auth-tab'));
        const focusEl = ui.authMode === 'signup' ? $('#authName') : $('#authEmail');
        if (focusEl) focusEl.focus({ preventScroll: true });
      });
      authTabs.addEventListener('keydown', function (e) {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        if (ui.authBusy) return;
        setAuthMode(ui.authMode === 'signup' ? 'signin' : 'signup');
        const active = $('.auth-tabs button.is-active');
        if (active) active.focus();
      });
    }
    const authForm = $('#authForm');
    if (authForm) authForm.addEventListener('submit', handleAuthSubmit);
    const googleBtn = $('#googleAuthBtn');
    if (googleBtn) googleBtn.addEventListener('click', handleGoogleAuth);
    const forgotBtn = $('#authForgotBtn');
    if (forgotBtn) forgotBtn.addEventListener('click', handleForgotPassword);
    const pwToggle = $('#authPwToggle');
    if (pwToggle) {
      pwToggle.addEventListener('click', function () {
        const input = $('#authPassword');
        const show = input.type === 'password';
        input.type = show ? 'text' : 'password';
        pwToggle.setAttribute('aria-pressed', String(show));
        pwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
        input.focus({ preventScroll: true });
      });
    }
    [['authName', 'authNameError'], ['authEmail', 'authEmailError'], ['authPassword', 'authPasswordError']].forEach(function (pair) {
      const input = document.getElementById(pair[0]);
      if (!input) return;
      input.addEventListener('input', function () {
        clearFieldError(pair[0], pair[1]);
        if (pair[0] === 'authPassword') updatePwMeter();
      });
    });
    const terms = $('#authTerms');
    if (terms) terms.addEventListener('change', function () { $('#authTermsField').classList.remove('is-invalid'); });

    // Checkout drawer
    const checkoutBody = $('#checkoutBody');
    if (checkoutBody) {
      checkoutBody.addEventListener('click', handleCheckoutClick);
      checkoutBody.addEventListener('input', handleCheckoutInput);
    }

    // Download dialog
    const downloadBody = $('#downloadBody');
    if (downloadBody) downloadBody.addEventListener('click', handleDownloadClick);

    // Device modal
    const deviceBody = $('#deviceModalBody');
    if (deviceBody) deviceBody.addEventListener('click', handleDeviceFlowClick);

    // Dashboard delegation
    const dashboard = $('#dashboard');
    if (dashboard) {
      dashboard.addEventListener('click', function (e) {
        const home = e.target.closest('[data-dashboard-home]');
        if (home) {
          e.preventDefault();
          closeOverlay(dashboard, { restoreFocus: false });
          window.scrollTo({ top: 0, behavior: reduceMotion ? 'auto' : 'smooth' });
          return;
        }
        const planBtn = e.target.closest('[data-plan-switch]');
        if (planBtn) { switchDemoPlan(planBtn.getAttribute('data-plan-switch')); return; }
        const devBtn = e.target.closest('[data-device-action]');
        if (devBtn) { handleDeviceAction(devBtn.getAttribute('data-device-action'), devBtn.getAttribute('data-device-id'), devBtn); return; }
        const billBtn = e.target.closest('[data-billing-action]');
        if (billBtn) { handleBillingAction(billBtn.getAttribute('data-billing-action')); return; }
        const profBtn = e.target.closest('[data-profile-action]');
        if (profBtn) { handleProfileAction(profBtn.getAttribute('data-profile-action')); }
      });
      dashboard.addEventListener('keydown', function (e) {
        if (!e.target || e.target.id !== 'profileNameInput') return;
        if (e.key === 'Enter') { e.preventDefault(); handleProfileAction('save'); }
        else if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); handleProfileAction('cancel'); }
      });
    }

    // Tools tablist keyboard navigation
    const toolsList = $('#toolsList');
    if (toolsList) {
      toolsList.addEventListener('click', function (e) {
        const btn = e.target.closest('[data-tool]');
        if (btn) selectTool(btn.getAttribute('data-tool'), true);
      });
      toolsList.addEventListener('keydown', function (e) {
        const keys = ['ArrowDown', 'ArrowUp', 'ArrowRight', 'ArrowLeft', 'Home', 'End'];
        if (keys.indexOf(e.key) === -1) return;
        e.preventDefault();
        let index = DATA.tools.findIndex(function (t) { return t.id === ui.toolsActive; });
        if (e.key === 'Home') index = 0;
        else if (e.key === 'End') index = DATA.tools.length - 1;
        else if (e.key === 'ArrowDown' || e.key === 'ArrowRight') index = (index + 1) % DATA.tools.length;
        else index = (index - 1 + DATA.tools.length) % DATA.tools.length;
        selectTool(DATA.tools[index].id, true);
      });
    }
  }

  function initReveal() {
    const items = $$('[data-reveal]');
    if (!items.length) return;
    if (reduceMotion || !('IntersectionObserver' in window)) {
      items.forEach(function (el) { el.classList.add('is-revealed'); });
      return;
    }
    const groups = new Map();
    items.forEach(function (el) {
      const parent = el.parentElement;
      const idx = groups.get(parent) || 0;
      groups.set(parent, idx + 1);
      el.style.setProperty('--reveal-delay', (idx % 4) * 70 + 'ms');
    });
    const observer = new IntersectionObserver(function (entries) {
      entries.forEach(function (entry) {
        if (entry.isIntersecting) {
          entry.target.classList.add('is-revealed');
          observer.unobserve(entry.target);
        }
      });
    }, { threshold: 0.08, rootMargin: '0px 0px -32px 0px' });
    items.forEach(function (el) { observer.observe(el); });
  }

  function initScrollBehaviour() {
    const header = $('#siteHeader');
    const sections = ['what-it-is', 'tools', 'how-to-use', 'pricing', 'faq']
      .map(function (id) { return document.getElementById(id); })
      .filter(Boolean);
    let ticking = false;

    function update() {
      ticking = false;
      if (header) header.classList.toggle('is-scrolled', window.scrollY > 8);
      const offset = window.innerWidth <= 760 ? 96 : 128;
      const line = window.scrollY + offset;
      let current = '';
      sections.forEach(function (sec) {
        if (sec.offsetTop <= line) current = sec.id;
      });
      if (window.innerHeight + window.scrollY >= document.documentElement.scrollHeight - 6 && sections.length) {
        current = sections[sections.length - 1].id;
      }
      $$('[data-nav-link]').forEach(function (a) {
        const active = a.getAttribute('href') === '#' + current;
        a.classList.toggle('is-active', active);
        if (active) a.setAttribute('aria-current', 'location');
        else a.removeAttribute('aria-current');
      });
    }
    function requestUpdate() {
      if (ticking) return;
      ticking = true;
      window.requestAnimationFrame(update);
    }
    window.addEventListener('scroll', requestUpdate, { passive: true });
    window.addEventListener('resize', requestUpdate);
    update();
  }

  function renderAllForAccount() {
    renderAuthUI();
    renderPricing();
    renderTools();
    const dashboard = $('#dashboard');
    if (dashboard && !dashboard.hidden) renderDashboard();
  }

  // If a still image is missing, swap in a painted SVG stand-in so the layout
  // never shows a broken-image glyph. Runs in the capture phase because image
  // load errors do not bubble.
  var FALLBACK_STILL = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(
    "<svg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 1600 900' preserveAspectRatio='xMidYMid slice'>" +
      "<defs><linearGradient id='g' x1='0' y1='0' x2='1' y2='1'>" +
        "<stop offset='0' stop-color='#3a2c1f'/><stop offset='.52' stop-color='#14130f'/><stop offset='1' stop-color='#6b4a2c'/>" +
      "</linearGradient></defs>" +
      "<rect width='1600' height='900' fill='url(#g)'/>" +
      "<circle cx='1215' cy='285' r='205' fill='#ff5a1f' opacity='.6'/>" +
      "<circle cx='1215' cy='285' r='96' fill='#ffe04a' opacity='.75'/>" +
      "<path d='M0 742 L410 486 L742 704 L1108 438 L1600 772 L1600 900 L0 900 Z' fill='#0b0b0a' opacity='.9'/>" +
      "<path d='M0 812 L300 690 L640 820 L980 660 L1600 846 L1600 900 L0 900 Z' fill='#000' opacity='.55'/>" +
    "</svg>"
  );

  function initImageFallbacks() {
    document.addEventListener('error', function (e) {
      var el = e.target;
      if (!el || el.tagName !== 'IMG' || el.dataset.fallbackApplied) return;
      el.dataset.fallbackApplied = '1';
      el.classList.add('img-fallback');
      el.src = FALLBACK_STILL;
    }, true);
  }

  function init() {
    renderAuthUI();
    renderPricing();
    renderTools();
    renderLibraryStats();
    renderFaq();
    initAnatomy();
    initFaq();
    initImageFallbacks();
    initGlobalEvents();
    initScrollBehaviour();
    initReveal();

    Store.subscribe(function () {
      renderAllForAccount();
    });

    // Expose a small API for the timeline demo + debugging.
    window.MStudio = {
      toast: toast,
      openAuth: openAuth,
      openDashboard: openDashboard
    };

    if (Preview && typeof Preview.init === 'function') Preview.init();

    // Restore live Supabase session (no-op in demo mode).
    Auth.init().catch(function (err) { console.warn('[M Studio] auth init failed', err); });
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();

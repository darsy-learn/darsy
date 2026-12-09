/* ==========================================================================
   Darsy — storefront logic (v3)
   Hash router · EGP catalogue · Plus · cart drawer · checkout · library · studio
   Product tabs · der/die/das quiz · theme · motion
   No dependencies. Works from file:// too.
   ========================================================================== */
(function () {
  'use strict';

  /* ------------------------------ config ------------------------------ */
  var CONFIG = {
    promos: { DARSTUDENT: 0.10 }, // 10% off
    allowDemoCheckout: false // Set true only for local/staging demos; production grants entitlements via webhook
  };
  var DAY = 86400000;

  var SUBJECTS = [
    'German', 'English', 'Maths', 'Physics', 'Chemistry', 'Biology',
    'Arabic', 'French', 'History', 'Geography', 'Economics', 'ICT', 'Other'
  ];

  /* Production seams (see README):
     openCheckout()  -> redirect to Paymob/Fawry hosted checkout
     completeOrder() -> write order + entitlement after a verified webhook
     renderLibrary() -> read entitlements/subscriptions for the signed-in user
     downloadPdf()   -> request a short-lived signed URL, watermarked server-side */

  /* ------------------------------ storage ----------------------------- */
  var store = {
    get: function (k, fallback) {
      try {
        var v = localStorage.getItem('darsy.' + k);
        return v === null ? fallback : JSON.parse(v);
      } catch (e) { return fallback; }
    },
    set: function (k, v) {
      try { localStorage.setItem('darsy.' + k, JSON.stringify(v)); } catch (e) {}
    }
  };

  /* ------------------------------ state ------------------------------- */
  var state = {
    products: [],
    studioProducts: [],
    theme: store.get('theme', 'light'),
    owned: store.get('owned', []),
    cloudOwned: [],
    cloudPurchased: [],
    hasPlusEntitlements: false,
    cart: store.get('cart', []),
    buyer: store.get('buyer', null),
    demoMode: store.get('demoMode', false),
    promo: store.get('promo', ''),
    plus: store.get('plus', null),
    promoError: '',
    filter: 'all',
    subjectFilter: 'all',
    query: '',
    route: 'home',
    cloud: !!(window.DarsyCloud && window.DarsyCloud.enabled),
    user: null,
    profile: null,
    profiles: [],
    lastUserId: null,
    authMode: 'signin',
    studioTab: 'packs',
    pendingFree: null
  };

  /* ------------------------------ helpers ----------------------------- */
  function $(sel, root) { return (root || document).querySelector(sel); }
  function $$(sel, root) { return Array.prototype.slice.call((root || document).querySelectorAll(sel)); }
  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }
  function safeHttpUrl(u) {
    if (!u) return '';
    try {
      var parsed = new URL(String(u).trim(), location.href);
      return (parsed.protocol === 'https:' || parsed.protocol === 'http:') ? parsed.href : '';
    } catch (e) { return ''; }
  }
  function money(egp) {
    var rounded = Math.round(Number(egp) || 0);
    return 'E£' + rounded.toLocaleString('en-US');
  }
  function byId(id) {
    for (var i = 0; i < state.products.length; i++) {
      if (state.products[i].id === id) return state.products[i];
    }
    for (var j = 0; j < state.studioProducts.length; j++) {
      if (state.studioProducts[j].id === id) return state.studioProducts[j];
    }
    return null;
  }
  function isOwned(id) {
    return state.owned.indexOf(id) !== -1 || state.cloudPurchased.indexOf(id) !== -1;
  }
  function inCart(id) { return state.cart.indexOf(id) !== -1; }
  function isAdmin() { return !!(state.profile && state.profile.role === 'admin'); }
  function isTeacher() { return !!(state.profile && (state.profile.role === 'teacher' || state.profile.role === 'admin')); }
  function roleLabel(role) {
    return role === 'admin' ? 'Owner / admin' : role === 'teacher' ? 'Teacher' : 'Student';
  }
  function signedIn() { return !!state.user; }
  function accountName() {
    if (!state.profile) return '';
    return state.profile.full_name || (state.user && state.user.email) || 'Student';
  }
  function productSubject(p) { return (p && (p.subject || p.tag)) || 'Other'; }

  /* -------------------------------- plus ------------------------------ */
  function plusActive() {
    return !!(state.plus && state.plus.expires && state.plus.expires > Date.now());
  }
  function plusPlan(id) {
    var plans = window.PLUS_PLANS || [];
    var wanted = id || (state.plus && state.plus.plan);
    if (wanted === 'master') wanted = 'pro';
    for (var i = 0; i < plans.length; i++) {
      if (plans[i].id === wanted) return plans[i];
    }
    return wanted ? null : (plans[0] || null);
  }
  function hasAccess(id) { return isOwned(id); }
  function fmtDate(ts) {
    try {
      return new Date(ts).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' });
    } catch (e) { return ''; }
  }
  function plusDaysLeft() {
    return Math.max(0, Math.ceil((state.plus.expires - Date.now()) / DAY));
  }
  function planDiscountRate() {
    var p = plusActive() ? plusPlan() : null;
    return p && p.discount ? p.discount / 100 : 0;
  }
  function memberPrice(price) {
    var rate = planDiscountRate();
    return Math.max(0, Math.round((Number(price) || 0) * (1 - rate)));
  }
  function planCredits() {
    if (!plusActive()) return 0;
    if (state.plus && typeof state.plus.credits === 'number') return Math.max(0, state.plus.credits);
    var p = plusPlan();
    return p ? (p.credits || 0) : 0;
  }
  function packCreditCost(p) {
    var rules = window.PLUS_RULES || {};
    return p && p.type === 'bundle' ? (rules.bundleCredits || 2) : 1;
  }
  function isFreePack(p) { return !!(p && Number(p.price) === 0); }
  function allFree(items) {
    return !!(items && items.length) && items.every(isFreePack);
  }
  function isHiddenProduct(id) {
    return (window.DARSY_HIDDEN_PRODUCT_IDS || []).indexOf(id) !== -1;
  }

  var toastTimer;
  function toast(msg) {
    var t = $('#toast');
    if (!t) return;
    t.textContent = msg;
    t.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { t.classList.remove('show'); }, 2600);
  }

  /* Provider-agnostic event seam. Silent until an analytics layer is added. */
  function track(name, props) {
    try {
      var data = props || {};
      if (typeof window.darsyTrack === 'function') { window.darsyTrack(name, data); return; }
      if (Array.isArray(window.dataLayer)) window.dataLayer.push({ event: name, data: data });
    } catch (e) {}
  }

  /* ------------------------------ accounts ---------------------------- */
  function updateAccountUI() {
    var btn = $('#account-btn');
    if (btn) {
      var label = signedIn() ? 'Account · ' + accountName() : 'Sign in';
      btn.setAttribute('aria-label', label);
      btn.setAttribute('title', label);
      btn.classList.toggle('on', signedIn());
    }
    var mob = $('#mobile-account');
    if (mob) mob.textContent = signedIn() ? 'Account' : 'Sign in';
  }

  function openAuth(mode, message) {
    if (!state.cloud) {
      toast('Accounts need Supabase — check js/supabase.js');
      return;
    }
    state.authMode = mode === 'signup' ? 'signup' : 'signin';
    var signup = state.authMode === 'signup';
    var freeGate = /free pack/i.test(message || '');
    openModal('' +
      '<div class="modal-body auth-modal">' +
        '<span class="eyebrow">' + (freeGate ? 'Your free pack' : signup ? 'Join Darsy' : 'Welcome back') + '</span>' +
        '<h2>' + (freeGate ? 'Save it to your library' : signup ? 'Create your account' : 'Sign in') + '</h2>' +
        '<p class="auth-sub">' + (freeGate
          ? 'Create a free account or sign in and this pack stays yours — no card, no payment.'
          : signup
            ? 'One account keeps your packs, downloads and teacher access together.'
            : 'Your packs, downloads and teacher tools are waiting.') + '</p>' +
        (message && !freeGate ? '<div class="auth-message">' + esc(message) + '</div>' : '') +
        '<div class="auth-tabs">' +
          '<button type="button" class="' + (signup ? '' : 'on') + '" data-auth-mode="signin">Sign in</button>' +
          '<button type="button" class="' + (signup ? 'on' : '') + '" data-auth-mode="signup">Create account</button>' +
        '</div>' +
        '<form id="auth-form" novalidate>' +
          (signup ? '<label class="field"><span>Full name</span><input type="text" name="name" required autocomplete="name" placeholder="Mariam Hassan"></label>' : '') +
          '<label class="field"><span>Email address</span><input type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label>' +
          '<label class="field"><span>Password</span><input type="password" name="password" required minlength="8" autocomplete="' + (signup ? 'new-password' : 'current-password') + '" placeholder="At least 8 characters"></label>' +
          '<div class="auth-error" id="auth-error" role="alert"></div>' +
          '<button class="btn btn-primary btn-block" type="submit">' + (signup ? 'Create account' : 'Sign in') + ICON_ARROW + '</button>' +
          (signup ? '' : '<button class="auth-link" type="button" data-auth-forgot>Forgot your password?</button>') +
        '</form>' +
        '<p class="auth-fine">' + (freeGate
          ? 'No card details are needed. One account per student.'
          : signup
            ? 'By creating an account you agree to the personal-use licence. One account per student.'
            : 'Teacher access is granted by the Darsy owner after you sign in.') + '</p>' +
        (signup ? '<p class="auth-fine auth-minor">Under 16? Ask a parent or guardian before creating an account.</p>' : '') +
      '</div>');

    var form = $('#auth-form');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var email = form.querySelector('[name=email]').value.trim();
      var password = form.querySelector('[name=password]').value;
      var name = signup ? form.querySelector('[name=name]').value.trim() : '';
      var submit = form.querySelector('button[type=submit]');
      var errEl = $('#auth-error');
      errEl.textContent = '';
      submit.disabled = true;
      submit.textContent = signup ? 'Creating…' : 'Signing in…';

      var run = signup ? window.DarsyCloud.signUp(name, email, password) : window.DarsyCloud.signIn(email, password);
      run.then(function (result) {
        var session = signup ? result.session : result;
        if (signup && !session) {
          errEl.textContent = 'Check your email to confirm the account, then sign in.';
          return;
        }
        return applySession(session).then(function () {
          return loadCatalogue();
        }).then(function () {
          var pending = state.pendingFree;
          state.pendingFree = null;
          if (pending && pending.length) {
            var pendingItems = pending.map(byId).filter(Boolean);
            if (pendingItems.length) { completeOrder(pendingItems, null, null); return; }
          }
          closeModal();
          var role = state.profile && state.profile.role;
          toast(role === 'admin' ? 'You’re signed in as the owner' : 'Signed in — welcome back');
        });
      }).catch(function (err) {
        errEl.textContent = err && err.message ? err.message : 'Could not sign in';
      }).then(function () {
        submit.disabled = false;
        submit.textContent = signup ? 'Create account' : 'Sign in';
      });
    });
  }

  function openForgot(message) {
    openModal('' +
      '<div class="modal-body auth-modal">' +
        '<span class="eyebrow">Password help</span>' +
        '<h2>Reset your password</h2>' +
        '<p class="auth-sub">Enter the email on your Darsy account and we&rsquo;ll send a link to set a new password.</p>' +
        (message ? '<div class="auth-message">' + esc(message) + '</div>' : '') +
        '<form id="forgot-form" novalidate>' +
          '<label class="field"><span>Email address</span><input type="email" name="email" required autocomplete="email" placeholder="you@example.com"></label>' +
          '<div class="auth-error" id="forgot-error" role="alert"></div>' +
          '<button class="btn btn-primary btn-block" type="submit">Send reset link' + ICON_ARROW + '</button>' +
        '</form>' +
        '<button class="auth-link" type="button" data-auth-mode="signin">Back to sign in</button>' +
        '<p class="auth-fine">The link opens a page where you choose a new password. It expires after a short time.</p>' +
      '</div>');

    var form = $('#forgot-form');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var email = form.querySelector('[name=email]').value.trim();
      var submit = form.querySelector('button[type=submit]');
      var errEl = $('#forgot-error');
      errEl.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Sending…';
      try { localStorage.setItem('darsy:recovery', String(Date.now())); } catch (e) {}
      window.DarsyCloud.resetPassword(email).then(function () {
        openForgot('Check your inbox — the reset link is on its way to ' + email + '.');
      }).catch(function (err) {
        errEl.textContent = err && err.message ? err.message : 'Could not send the reset email';
      }).then(function () {
        if (submit) { submit.disabled = false; submit.innerHTML = 'Send reset link' + ICON_ARROW; }
      });
    });
  }

  function openNewPassword() {
    openModal('' +
      '<div class="modal-body auth-modal">' +
        '<span class="eyebrow">Almost there</span>' +
        '<h2>Choose a new password</h2>' +
        '<p class="auth-sub">Pick something only you know. At least 8 characters.</p>' +
        '<form id="newpass-form" novalidate>' +
          '<label class="field"><span>New password</span><input type="password" name="password" required minlength="8" autocomplete="new-password" placeholder="At least 8 characters"></label>' +
          '<label class="field"><span>Confirm password</span><input type="password" name="confirm" required minlength="8" autocomplete="new-password" placeholder="Type it again"></label>' +
          '<div class="auth-error" id="newpass-error" role="alert"></div>' +
          '<button class="btn btn-primary btn-block" type="submit">Save new password' + ICON_ARROW + '</button>' +
        '</form>' +
      '</div>');

    var form = $('#newpass-form');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var password = form.querySelector('[name=password]').value;
      var confirm = form.querySelector('[name=confirm]').value;
      var submit = form.querySelector('button[type=submit]');
      var errEl = $('#newpass-error');
      errEl.textContent = '';
      if (password !== confirm) { errEl.textContent = 'The two passwords do not match.'; return; }
      submit.disabled = true;
      submit.textContent = 'Saving…';
      window.DarsyCloud.updatePassword(password).then(function () {
        return applySession(state.user ? { user: state.user } : null);
      }).then(function () {
        closeModal();
        toast('Password updated — you&rsquo;re signed in');
        history.replaceState(null, '', location.pathname + location.search);
      }).catch(function (err) {
        errEl.textContent = err && err.message ? err.message : 'Could not change the password';
      }).then(function () {
        if (submit) { submit.disabled = false; submit.innerHTML = 'Save new password' + ICON_ARROW; }
      });
    });
  }

  function openAccount() {
    if (!signedIn()) { openAuth('signin', 'Sign in to sync your packs and open the Studio.'); return; }
    var p = state.profile || {};
    var role = p.role || 'student';
    openModal('' +
      '<div class="modal-body account-modal">' +
        '<div class="account-head">' +
          '<span class="account-avatar" aria-hidden="true">' + esc((accountName() || 'S').charAt(0).toUpperCase()) + '</span>' +
          '<div><span class="eyebrow">Your account</span><h2>' + esc(accountName()) + '</h2><p>' + esc(state.user.email || '') + '</p></div>' +
        '</div>' +
        '<span class="role-badge role-' + esc(role) + '">' + esc(roleLabel(role)) + '</span>' +
        '<div class="account-actions">' +
          '<a class="btn btn-ghost btn-block" href="#/library" data-close>My library' + ICON_ARROW + '</a>' +
          (isTeacher() ? '<button class="btn btn-primary btn-block" type="button" data-open-studio>Open the Studio' + ICON_ARROW + '</button>' : '') +
          (isAdmin() ? '<button class="btn btn-ghost btn-block" type="button" data-open-studio data-studio-people>Manage people &amp; roles</button>' : '') +
          '<button class="btn btn-ghost btn-block" type="button" data-change-password>Change password</button>' +
          '<button class="btn btn-ghost btn-block" type="button" data-sign-out>Sign out</button>' +
        '</div>' +
        (isTeacher() ? '' : '<p class="auth-fine">Teaching on Darsy? Ask the owner to promote this account to <b>Teacher</b>. Teachers can publish packs and upload files.</p>') +
        '<p class="auth-fine">Your account is protected by Supabase. Downloads are personal and tied to you.</p>' +
      '</div>');
  }

  function openTeachInfo() {
    openModal('' +
      '<div class="modal-body">' +
        '<span class="eyebrow">Teach on Darsy</span>' +
        '<h2 style="font-size:28px;margin:8px 0 10px">Your notes. Your students. Your name.</h2>' +
        '<p class="auth-sub">Darsy is opening to teachers across subjects. Publish a pack once, set a fair EGP price, and keep the personal-licence protection that stops files travelling around a class.</p>' +
        '<ul class="inc" style="margin:16px 0">' +
          '<li>Build a print-ready pack inside Darsy — no design software needed</li>' +
          '<li>Upload PDFs or link a video lesson</li>' +
          '<li>Admin reviews and promotes your account to Teacher</li>' +
          '<li>See every pack you publish in one Studio</li>' +
          '<li>Student prices stay E£50–100 per pack</li>' +
        '</ul>' +
        '<button class="btn btn-primary btn-block" type="button" data-contact="Apply to teach">Apply to teach' + ICON_ARROW + '</button>' +
        '<p class="auth-fine">Already have an account? Sign in and ask the owner to promote it.</p>' +
      '</div>');
  }

  function openContact(topic) {
    var topics = ['General', 'Apply to teach', 'School licence', 'Order or refund'];
    var selected = topics.indexOf(topic) !== -1 ? topic : 'General';
    var preName = (state.profile && state.profile.full_name) || (state.buyer && state.buyer.name) || '';
    var preEmail = (state.profile && state.profile.email) || (state.user && state.user.email) || (state.buyer && state.buyer.email) || '';

    openModal('' +
      '<div class="modal-body auth-modal">' +
        '<span class="eyebrow">Contact Darsy</span>' +
        '<h2>Send us a message</h2>' +
        '<p class="auth-sub">Questions, teacher applications or school licences — we reply to every message at <b>darsy.learn@hotmail.com</b>.</p>' +
        '<form id="contact-form" novalidate>' +
          '<label class="field"><span>Topic</span><select name="topic">' +
            topics.map(function (t) {
              return '<option value="' + esc(t) + '"' + (t === selected ? ' selected' : '') + '>' + esc(t) + '</option>';
            }).join('') +
          '</select></label>' +
          '<label class="field"><span>Your name</span><input type="text" name="name" required autocomplete="name" placeholder="Mariam Hassan" value="' + esc(preName) + '"></label>' +
          '<label class="field"><span>Your email</span><input type="email" name="email" required autocomplete="email" placeholder="you@example.com" value="' + esc(preEmail) + '"></label>' +
          '<label class="field"><span>Message</span><textarea name="message" rows="4" required placeholder="Tell us what subject you teach, or how we can help…"></textarea></label>' +
          '<div class="auth-error" id="contact-error" role="alert"></div>' +
          '<button class="btn btn-primary btn-block" type="submit">Send message' + ICON_ARROW + '</button>' +
        '</form>' +
        '<p class="auth-fine">Prefer your own email app? Write to <a href="mailto:darsy.learn@hotmail.com" style="text-decoration:underline">darsy.learn@hotmail.com</a>.</p>' +
      '</div>');

    var form = $('#contact-form');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var submit = form.querySelector('button[type=submit]');
      var errEl = $('#contact-error');
      var payload = {
        name: form.querySelector('[name=name]').value.trim(),
        email: form.querySelector('[name=email]').value.trim(),
        topic: form.querySelector('[name=topic]').value,
        message: form.querySelector('[name=message]').value.trim(),
        _subject: '[Darsy] ' + form.querySelector('[name=topic]').value
      };
      errEl.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Sending…';

      fetch('https://formsubmit.co/ajax/bc8c1180a40915ca06068bd0c0eb3ad1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        if (!res.ok) throw new Error('Could not send right now');
        return res.json();
      }).then(function () {
        openModal('' +
          '<div class="modal-body">' +
            '<div class="success">' +
              '<div class="tick">' + ICON_CHECK + '</div>' +
              '<h2>Message sent.</h2>' +
              '<p>Thanks, <b>' + esc(payload.name) + '</b>. We received your <b>' + esc(payload.topic) + '</b> message and will reply to <b>' + esc(payload.email) + '</b>.</p>' +
              '<div class="actions"><button class="btn btn-primary btn-block" type="button" data-close>Done</button></div>' +
            '</div>' +
          '</div>');
        toast('Message sent');
      }).catch(function (err) {
        errEl.textContent = (err && err.message ? err.message : 'Could not send') + ' — please email darsy.learn@hotmail.com directly.';
        submit.disabled = false;
        submit.textContent = 'Send message';
      });
    });
  }

  /* Shared FormSubmit helper so every signup path behaves the same. */
  function subscribeEmail(email, source, interest) {
    return fetch('https://formsubmit.co/ajax/bc8c1180a40915ca06068bd0c0eb3ad1', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
      body: JSON.stringify({
        email: email,
        interest: interest || 'All subjects',
        _subject: '[Darsy] Launch list signup',
        _template: 'table',
        _replyto: email,
        source: source || 'Website'
      })
    }).then(function (res) {
      if (!res.ok) throw new Error('Could not join right now');
      return res.json();
    }).then(function (data) {
      if (!data || String(data.success) !== 'true') throw new Error('Could not join');
      return true;
    });
  }

  function openLaunchList(source) {
    var preEmail = (state.profile && state.profile.email) || (state.user && state.user.email) || (state.buyer && state.buyer.email) || store.get('newsletter', '') || '';
    var subjects = ['All subjects'].concat(SUBJECTS);
    track('launch_list_open', { source: source || 'Website' });
    openModal('' +
      '<div class="modal-body auth-modal">' +
        '<span class="eyebrow">Launch list</span>' +
        '<h2>Next pack first.</h2>' +
        '<p class="auth-sub">One short email when a new pack is ready. No daily noise, no fake countdowns — and you can leave any time.</p>' +
        '<form id="launch-form" novalidate>' +
          '<label class="field"><span>Email address</span><input type="email" name="email" required autocomplete="email" placeholder="you@example.com" value="' + esc(preEmail) + '"></label>' +
          '<label class="field"><span>What are you studying?</span><select name="interest">' +
            subjects.map(function (s) { return '<option value="' + esc(s) + '">' + esc(s) + '</option>'; }).join('') +
          '</select></label>' +
          '<div class="auth-error" id="launch-error" role="alert"></div>' +
          '<button class="btn btn-primary btn-block" type="submit">Join the list' + ICON_ARROW + '</button>' +
        '</form>' +
        '<p class="auth-fine auth-minor">Under 16? Ask a parent or guardian before joining.</p>' +
      '</div>');

    var form = $('#launch-form');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var email = form.querySelector('[name=email]').value.trim();
      var interest = form.querySelector('[name=interest]').value;
      var submit = form.querySelector('button[type=submit]');
      var errEl = $('#launch-error');
      errEl.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Joining…';
      subscribeEmail(email, source || 'Launch list', interest).then(function () {
        store.set('newsletter', email);
        track('launch_list_join', { interest: interest });
        openModal('' +
          '<div class="modal-body">' +
            '<div class="success">' +
              '<div class="tick">' + ICON_CHECK + '</div>' +
              '<h2>You’re on the list.</h2>' +
              '<p>We’ll email <b>' + esc(email) + '</b> when the next pack is ready. Nothing else.</p>' +
              '<div class="actions"><button class="btn btn-primary btn-block" type="button" data-close>Done</button></div>' +
            '</div>' +
          '</div>');
      }).catch(function () {
        errEl.textContent = 'Could not save that just now — email darsy.learn@hotmail.com and we’ll add you.';
        submit.disabled = false;
        submit.textContent = 'Join the list';
      });
    });
  }

  function openRequestPack(subject) {
    var preName = (state.profile && state.profile.full_name) || (state.buyer && state.buyer.name) || '';
    var preEmail = (state.profile && state.profile.email) || (state.user && state.user.email) || (state.buyer && state.buyer.email) || '';
    var chosen = SUBJECTS.indexOf(subject) !== -1 ? subject : '';
    var boards = ['IGCSE', 'Edexcel', 'Cambridge', 'A-Level', 'O-Level', 'Other'];
    track('request_pack_open', { subject: subject || '' });
    openModal('' +
      '<div class="modal-body auth-modal">' +
        '<span class="eyebrow">Pack request</span>' +
        '<h2>Tell us what to write next.</h2>' +
        '<p class="auth-sub">Requests decide the next pack. A subject, a board and the topic you keep losing marks on is enough.</p>' +
        '<form id="request-form" novalidate>' +
          '<label class="field"><span>Subject</span><select name="subject">' +
            SUBJECTS.map(function (s) { return '<option value="' + esc(s) + '"' + (s === chosen ? ' selected' : '') + '>' + esc(s) + '</option>'; }).join('') +
          '</select></label>' +
          '<label class="field"><span>Exam board</span><select name="board">' +
            boards.map(function (b) { return '<option value="' + esc(b) + '">' + esc(b) + '</option>'; }).join('') +
          '</select></label>' +
          '<label class="field"><span>Topic or paper</span><textarea name="topic" rows="3" required placeholder="e.g. German cases after prepositions, or IGCSE trigonometry word problems"></textarea></label>' +
          '<div class="field-row">' +
            '<label class="field"><span>Your name <em class="field-hint">(optional)</em></span><input type="text" name="name" autocomplete="name" placeholder="Mariam H." value="' + esc(preName) + '"></label>' +
            '<label class="field"><span>Email <em class="field-hint">(optional)</em></span><input type="email" name="email" autocomplete="email" placeholder="you@example.com" value="' + esc(preEmail) + '"></label>' +
          '</div>' +
          '<div class="auth-error" id="request-error" role="alert"></div>' +
          '<button class="btn btn-primary btn-block" type="submit">Send request' + ICON_ARROW + '</button>' +
        '</form>' +
        '<p class="auth-fine auth-minor">Under 16? Ask a parent or guardian before sending your email.</p>' +
      '</div>');

    var form = $('#request-form');
    if (!form) return;
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!form.checkValidity()) { form.reportValidity(); return; }
      var payload = {
        name: form.querySelector('[name=name]').value.trim(),
        email: form.querySelector('[name=email]').value.trim(),
        subject: form.querySelector('[name=subject]').value,
        board: form.querySelector('[name=board]').value,
        topic: form.querySelector('[name=topic]').value.trim(),
        _subject: '[Darsy] Pack request — ' + form.querySelector('[name=subject]').value,
        _template: 'table',
        source: 'Request a pack'
      };
      if (payload.email) payload._replyto = payload.email;
      var submit = form.querySelector('button[type=submit]');
      var errEl = $('#request-error');
      errEl.textContent = '';
      submit.disabled = true;
      submit.textContent = 'Sending…';
      fetch('https://formsubmit.co/ajax/bc8c1180a40915ca06068bd0c0eb3ad1', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'Accept': 'application/json' },
        body: JSON.stringify(payload)
      }).then(function (res) {
        if (!res.ok) throw new Error('Could not send right now');
        return res.json();
      }).then(function (data) {
        if (!data || String(data.success) !== 'true') throw new Error('Could not send');
        track('request_pack_send', { subject: payload.subject, board: payload.board });
        openModal('' +
          '<div class="modal-body">' +
            '<div class="success">' +
              '<div class="tick">' + ICON_CHECK + '</div>' +
              '<h2>Request received.</h2>' +
              '<p>We’ve noted <b>' + esc(payload.subject) + ' · ' + esc(payload.board) + '</b>. It goes into the next planning round — not a promise, but a real vote.</p>' +
              '<div class="actions"><button class="btn btn-primary btn-block" type="button" data-close>Done</button></div>' +
            '</div>' +
          '</div>');
      }).catch(function () {
        errEl.textContent = 'Could not send that just now — email darsy.learn@hotmail.com instead.';
        submit.disabled = false;
        submit.textContent = 'Send request';
      });
    });
  }

  function loadEntitlements() {
    if (!state.user || !state.cloud) {
      state.cloudOwned = [];
      state.cloudPurchased = [];
      state.hasPlusEntitlements = false;
      return Promise.resolve();
    }
    return window.DarsyCloud.listEntitlements().then(function (rows) {
      rows = rows || [];
      state.cloudOwned = rows.map(function (r) { return r.product_id; });
      state.cloudPurchased = rows.filter(function (r) { return r.source !== 'plus'; })
        .map(function (r) { return r.product_id; });
      state.hasPlusEntitlements = rows.some(function (r) { return r.source === 'plus'; });
      refreshAll();
      return syncPlusAccess();
    }).catch(function () { state.cloudOwned = []; state.cloudPurchased = []; state.hasPlusEntitlements = false; });
  }

  // The old demo Plus granted every pack. Plans now grant specific packs through
  // credits, so old blanket `plus` rows are removed and never recreated.
  function syncPlusAccess() {
    if (!state.cloud || !signedIn()) return Promise.resolve();
    if (!state.hasPlusEntitlements) return Promise.resolve();
    return window.DarsyCloud.clearPlusEntitlements().then(function () {
      return window.DarsyCloud.listEntitlements();
    }).then(function (rows) {
      rows = rows || [];
      state.cloudOwned = rows.map(function (r) { return r.product_id; });
      state.cloudPurchased = rows.filter(function (r) { return r.source !== 'plus'; })
        .map(function (r) { return r.product_id; });
      state.hasPlusEntitlements = false;
      refreshAll();
    }).catch(function () {});
  }

  function applySession(session) {
    var uid = session && session.user ? session.user.id : null;
    if (uid === state.lastUserId) return Promise.resolve();
    state.lastUserId = uid;
    state.user = session ? session.user : null;
    state.profile = null;
    if (!uid) {
      state.cloudOwned = [];
      state.cloudPurchased = [];
      state.hasPlusEntitlements = false;
      updateAccountUI();
      refreshAll();
      return Promise.resolve();
    }
    return window.DarsyCloud.profile(uid).then(function (profile) {
      state.profile = profile || { role: 'student', email: state.user.email };
      updateAccountUI();
      refreshAll();
      return loadEntitlements();
    }).catch(function () {
      state.profile = { role: 'student', email: state.user.email };
      updateAccountUI();
      refreshAll();
    });
  }

  function loadCatalogue() {
    if (!state.cloud) return Promise.resolve();
    return window.DarsyCloud.listProducts().then(function (rows) {
      var visible = rows.filter(function (p) { return !isHiddenProduct(p.id); });
      state.studioProducts = isAdmin() ? rows : visible;
      var base = visible.filter(function (p) { return p.published; });
      if (state.demoMode && isAdmin()) {
        base = base.concat((window.DEMO_PRODUCTS || []).map(function (p) {
          return Object.assign({}, p, { demo: true });
        }));
      }
      state.products = base;
      state.owned = state.owned.filter(function (id) { return !!byId(id); });
      state.cart = state.cart.filter(function (id) { return !!byId(id); });
      store.set('owned', state.owned);
      store.set('cart', state.cart);
      refreshAll();
      updateBadge();
      return syncPlusAccess();
    }).catch(function (err) {
      console.warn('Darsy catalogue:', err && err.message ? err.message : err);
    });
  }

  function initCloud() {
    if (!state.cloud) { updateAccountUI(); return; }
    var hasRecoveryLink = /type=recovery/.test(location.hash + '&' + location.search) || /[?&]code=/.test(location.search);
    var requestedAt = 0;
    try { requestedAt = Number(localStorage.getItem('darsy:recovery')) || 0; } catch (e) {}
    var recovering = hasRecoveryLink && (Date.now() - requestedAt < 60 * 60 * 1000);
    function maybeRecover(session, event) {
      if (!session) return;
      if (event === 'PASSWORD_RECOVERY' || recovering) {
        recovering = false;
        try { localStorage.removeItem('darsy:recovery'); } catch (e) {}
        openNewPassword();
      }
    }
    window.DarsyCloud.session().then(function (session) {
      return applySession(session).then(function () {
        if (state.route === 'builder') renderBuilder();
        return loadCatalogue();
      }).then(function () { maybeRecover(session, 'INITIAL'); });
    }).then(function () {
      window.DarsyCloud.onChange(function (session, event) {
        applySession(session).then(function () {
          if (state.route === 'builder') renderBuilder();
          return loadCatalogue();
        }).then(function () { maybeRecover(session, event); });
      });
    }).catch(function (err) {
      console.warn('Darsy cloud:', err && err.message ? err.message : err);
      updateAccountUI();
    });
  }

  /* ------------------------------ icons ------------------------------- */
  var ICON_ARROW = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12h14M13 6l6 6-6 6"/></svg>';
  var ICON_DOWN = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12M6 10l6 6 6-6M4 20h16"/></svg>';
  var ICON_PLAY = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor" aria-hidden="true"><path d="M8 5.5v13l11-6.5z"/></svg>';
  var ICON_PLUS = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" aria-hidden="true"><path d="M12 5v14M5 12h14"/></svg>';
  var ICON_CHECK = '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6L9 17l-5-5"/></svg>';
  var ICON_TRASH = '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 7h16M9 7V5h6v2M6 7l1 13h10l1-13"/></svg>';

  /* ------------------------------ catalogue ---------------------------- */
  function productCard(p, idx) {
    var owned = isOwned(p.id);
    var access = hasAccess(p.id);
    var added = inCart(p.id);
    var free = isFreePack(p);
    var member = plusActive() && !owned && !free;
    var rate = planDiscountRate();
    var memberCut = member && rate ? Math.round(p.price * rate) : 0;
    var credits = packCreditCost(p);
    var action = p.type === 'video'
      ? '<button class="icon-add added" type="button" data-play="' + esc(p.id) + '" aria-label="Watch ' + esc(p.title) + '">' + ICON_PLAY + '</button>'
      : '<button class="icon-add added" type="button" data-download="' + esc(p.id) + '" aria-label="Download ' + esc(p.title) + '">' + ICON_DOWN + '</button>';
    return '' +
      '<article class="pcard reveal" style="--d:' + (idx * 55) + 'ms" data-product="' + esc(p.id) + '">' +
        '<button class="cover ' + esc(p.gradient) + '" type="button" aria-label="View ' + esc(p.title) + '">' +
          '<span class="cover-badge">' + (p.type === 'video' ? 'Video' : p.type === 'bundle' ? 'Bundle' : 'PDF') + '</span>' +
          '<span class="cover-glyph" aria-hidden="true">' + esc(p.glyph) + '</span>' +
          '<span class="cover-meta">' + esc(p.meta) + '</span>' +
        '</button>' +
        '<div class="pcard-body">' +
          '<div class="pcard-kicker"><span>' + esc(p.tag) + '</span>' +
            (owned
              ? '<span class="pcard-level" style="color:var(--emerald)">✓ Owned</span>'
              : free
                ? '<span class="pcard-level pcard-free">Free sample</span>'
                : member && rate
                  ? '<span class="pcard-level">✦ ' + Math.round(rate * 100) + '% member price</span>'
                  : '<span class="pcard-level">' + esc(p.level) + '</span>') +
          '</div>' +
          '<h3>' + esc(p.title) + '</h3>' +
          '<p>' + esc(p.blurb) + '</p>' +
          '<div class="pcard-foot">' +
            '<span class="price">' +
              (owned ? 'Owned'
                : free ? 'Free'
                : member && memberCut
                  ? money(p.price - memberCut) + '<s>' + money(p.price) + '</s>'
                  : money(p.price) + (p.oldPrice ? '<s>' + money(p.oldPrice) + '</s>' : '')) +
            '</span>' +
            '<div class="pcard-actions">' +
              (access ? action
                : '<button class="icon-add' + (added ? ' added' : '') + '" type="button" data-add="' + esc(p.id) + '" aria-label="Add ' + esc(p.title) + ' to cart">' +
                    (added ? ICON_CHECK : ICON_PLUS) + '</button>') +
              '<button class="pill-btn" type="button" data-open="' + esc(p.id) + '">' + (free ? 'Get free' : member ? 'Claim · ' + credits : 'View') + ICON_ARROW + '</button>' +
            '</div>' +
          '</div>' +
        '</div>' +
      '</article>';
  }

  function renderFeatured() {
    var grid = $('#featured-grid');
    if (!grid) return;
    var featured = state.products.filter(function (p) { return p.featured; });
    if (!featured.length) featured = state.products.slice(0, 3);
    var empty = !featured.length;
    var eyebrow = $('#featured-eyebrow');
    var title = $('#featured-title');
    var cta = $('#featured-cta');
    if (eyebrow) eyebrow.textContent = empty ? 'In the studio' : 'The packs';
    if (title) title.innerHTML = empty
      ? 'The first packs are <em>being written</em>.'
      : 'Start with a <em>favourite</em>.';
    if (cta) {
      if (empty) {
        cta.setAttribute('href', '#roadmap');
        cta.innerHTML = 'See what’s coming' + ICON_ARROW;
      } else {
        cta.setAttribute('href', '#/shop');
        cta.innerHTML = 'All packs' + ICON_ARROW;
      }
    }
    grid.innerHTML = (state.demoMode && isAdmin() ? '<div class="demo-banner" style="grid-column:1/-1;margin:0 0 4px"><b>Preview catalogue.</b> Layout samples only — publish your real packs in the Studio.</div>' : '') +
      (featured.length
        ? featured.map(function (p, i) { return productCard(p, i); }).join('')
        : '<div class="catalogue-empty compact">' +
            '<p>Notes and lessons across the subjects Egyptian students actually sit. Join the list and we’ll send the first one — plus a launch code.</p>' +
            '<div class="catalogue-empty-actions">' +
              '<button class="btn btn-primary" type="button" data-newsletter>Get notified</button>' +
              '<button class="btn btn-ghost" type="button" data-request-pack>Request a pack</button>' +
            '</div>' +
          '</div>');
    observeReveals();
  }

  function renderHero() {
    var primary = $('#hero-primary');
    var secondary = $('#hero-secondary');
    var chip = $('#hero-price-chip');
    var lede = $('#hero-lede');
    if (lede) {
      lede.innerHTML = state.products.length
        ? 'Clear, exam-focused packs from teachers who know the syllabus — languages, maths, sciences and more. Packs from <b>E£50</b>, or monthly pack credits with <b>Darsy plans</b>.'
        : 'Clear, exam-focused packs from teachers who know the syllabus — languages, maths, sciences and more. The first packs are <b>being written now</b> — join the list and get the launch code.';
    }
    if (!primary) return;
    var navCta = $('#nav-cta');
    var mobileCta = $('#mobile-cta');
    [navCta, mobileCta].forEach(function (el) {
      if (!el) return;
      if (state.products.length) {
        el.removeAttribute('data-newsletter');
        el.setAttribute('href', '#/shop');
      } else {
        el.setAttribute('data-newsletter', '');
      }
    });
    if (navCta) navCta.innerHTML = (state.products.length ? 'Shop packs' : 'Join the list') + ICON_ARROW;
    if (mobileCta) mobileCta.textContent = state.products.length ? 'Shop packs' : 'Join the list';
    var free = null;
    for (var i = 0; i < state.products.length; i++) {
      var p = state.products[i];
      if (isFreePack(p) && p.published !== false) { free = p; break; }
    }
    if (free) {
      primary.setAttribute('data-open', free.id);
      primary.removeAttribute('data-newsletter');
      primary.href = '#/shop';
      primary.innerHTML = 'Get the free sample' + ICON_ARROW;
      if (secondary) { secondary.href = '#/shop'; secondary.textContent = 'Browse all packs'; }
      if (chip) chip.textContent = 'Free sample + paid packs';
    } else if (!state.products.length) {
      primary.removeAttribute('data-open');
      primary.setAttribute('data-newsletter', '');
      primary.href = '#/shop';
      primary.innerHTML = 'Join the launch list' + ICON_ARROW;
      if (secondary) { secondary.href = '#roadmap'; secondary.textContent = 'See what’s coming'; }
      if (chip) chip.textContent = 'First packs in progress';
    } else {
      primary.removeAttribute('data-open');
      primary.removeAttribute('data-newsletter');
      primary.href = '#/shop';
      primary.innerHTML = 'Shop packs' + ICON_ARROW;
      if (secondary) { secondary.href = '#sample'; secondary.textContent = 'See a sample page'; }
      if (chip) chip.textContent = 'From E£50';
    }
    syncCta(!!state.products.length);
  }

  function syncCta(hasPacks) {
    var eyebrow = $('#cta-eyebrow');
    var title = $('#cta-title');
    var copy = $('#cta-copy');
    var primary = $('#cta-primary');
    var secondary = $('#cta-secondary');
    if (!primary) return;
    if (hasPacks) {
      if (eyebrow) eyebrow.textContent = 'Start small';
      if (title) title.innerHTML = 'Pick one pack.<br><em>Keep it forever.</em>';
      if (copy) copy.textContent = 'From E£50 — less than a delivery, worth a whole term of guessing.';
      primary.href = '#/shop';
      primary.removeAttribute('data-newsletter');
      primary.innerHTML = 'Shop packs' + ICON_ARROW;
      if (secondary) { secondary.href = '#/plus'; secondary.textContent = 'Or get monthly pack credits with Darsy plans →'; }
    } else {
      if (eyebrow) eyebrow.textContent = 'Opening soon';
      if (title) title.innerHTML = 'Be first in line.<br><em>Get the first pack.</em>';
      if (copy) copy.textContent = 'Packs are being written now. Join the launch list and we’ll send the first one with a launch code.';
      primary.href = '#/shop';
      primary.setAttribute('data-newsletter', '');
      primary.innerHTML = 'Join the launch list' + ICON_ARROW;
      if (secondary) { secondary.href = '#roadmap'; secondary.textContent = 'See what’s coming →'; }
    }
  }

  function renderRoadmap() {
    var grid = $('#roadmap-grid');
    if (!grid) return;
    var items = window.DARSY_ROADMAP || [];
    if (!items.length) {
      grid.innerHTML = '<div class="roadmap-empty"><p>New subjects are being planned. Tell us what you need.</p><button class="btn btn-ghost" type="button" data-request-pack>Request a pack</button></div>';
      return;
    }
    grid.innerHTML = items.map(function (r, i) {
      var live = String(r.status || '').toLowerCase() === 'in progress';
      return '' +
        '<article class="roadmap-card reveal" style="--d:' + (i * 70) + 'ms">' +
          '<div class="roadmap-top">' +
            '<span class="roadmap-subj">' + esc(r.subject) + '</span>' +
            '<span class="roadmap-status' + (live ? ' live' : '') + '">' + esc(r.status) + '</span>' +
          '</div>' +
          '<h3>' + esc(r.title) + '</h3>' +
          '<p>' + esc(r.note) + '</p>' +
          '<button class="link-arrow" type="button" data-request-pack="' + esc(r.subject) + '">Ask for this' + ICON_ARROW + '</button>' +
        '</article>';
    }).join('');
    observeReveals();
  }

  function renderSubjectFilters() {
    var root = $('#subject-filters');
    if (!root) return;
    var seen = {};
    state.products.forEach(function (p) {
      var s = productSubject(p);
      if (s) seen[s] = true;
    });
    var list = Object.keys(seen).sort(function (a, b) { return a.localeCompare(b); });
    if (state.subjectFilter !== 'all' && list.indexOf(state.subjectFilter) === -1) state.subjectFilter = 'all';
    root.innerHTML = '<button type="button" class="chip' + (state.subjectFilter === 'all' ? ' on' : '') + '" data-subject="all">All subjects</button>' +
      list.map(function (s) {
        return '<button type="button" class="chip' + (state.subjectFilter === s ? ' on' : '') + '" data-subject="' + esc(s) + '">' + esc(s) + '</button>';
      }).join('');
    var bar = root.closest('.subject-bar');
    if (bar) bar.hidden = !state.products.length;
  }

  function renderShop() {
    var grid = $('#shop-grid');
    if (!grid) return;
    var q = state.query.trim().toLowerCase();
    var list = state.products.filter(function (p) {
      var okType = state.filter === 'all' || p.type === state.filter;
      var okSubject = state.subjectFilter === 'all' || productSubject(p) === state.subjectFilter;
      var okQ = !q || (p.title + ' ' + p.tag + ' ' + p.blurb + ' ' + p.level + ' ' + productSubject(p)).toLowerCase().indexOf(q) !== -1;
      return okType && okSubject && okQ;
    });
    if (!state.products.length) {
      var bar = $('#shop-bar');
      if (bar) bar.hidden = true;
      grid.innerHTML = '<div class="catalogue-empty">' +
        '<span class="eyebrow">Catalogue in progress</span>' +
        '<h3>The shop opens with the first real pack.</h3>' +
        '<p>No placeholder products — when a pack is ready, it appears here. Join the list and you’ll get it first.</p>' +
        '<div class="catalogue-empty-actions">' +
          '<button class="btn btn-primary" type="button" data-newsletter>Get notified</button>' +
          '<a class="btn btn-ghost" href="#/plus">See plans</a>' +
        '</div>' +
      '</div>';
    } else {
      var bar = $('#shop-bar');
      if (bar) bar.hidden = false;
      grid.innerHTML = list.map(function (p, i) { return productCard(p, i); }).join('');
    }
    var empty = $('#shop-empty');
    if (empty) empty.hidden = !(state.products.length && !list.length);
    renderSubjectFilters();
    observeReveals();
  }

  function renderDemoNotice() {
    var shop = $('#view-shop');
    if (!shop) return;
    var old = $('#demo-notice', shop);
    if (old) old.remove();
    if (!state.demoMode || !isAdmin()) return;
    var head = shop.querySelector('.page-head');
    if (!head) return;
    var note = document.createElement('div');
    note.id = 'demo-notice';
    note.className = 'demo-banner';
    note.innerHTML = '<b>Preview catalogue.</b> These are layout samples, not real products. Publish your own packs in the Studio.';
    head.insertAdjacentElement('afterend', note);
  }

  /* ------------------------------ library ----------------------------- */
  function libraryOwnerNote() {
    if (!state.buyer || !state.buyer.name) return '';
    return '<p class="library-owner">🔒 Personal licence · files stamped to <b>' + esc(state.buyer.name) + '</b></p>';
  }

  function plusBanner() {
    if (!plusActive()) return '';
    var plan = plusPlan();
    var cancelled = !!state.plus.cancelled;
    var credits = planCredits();
    var rate = planDiscountRate();
    return '' +
      '<div class="library-plus">' +
        '<div>' +
          '<span class="eyebrow">' + esc(plan ? plan.name : 'Darsy plan') + ' · ' + (cancelled ? 'Ending' : 'Active') + '</span>' +
          '<h3>' + credits + (credits === 1 ? ' pack credit' : ' pack credits') + ' to claim.</h3>' +
          '<p>' + (cancelled
            ? 'Renewal is cancelled. You keep your credits and member prices until ' + fmtDate(state.plus.expires) + '.'
            : 'Renews on ' + fmtDate(state.plus.expires) + (rate ? ' · ' + Math.round(rate * 100) + '% off extra packs' : '') + '.') +
              ' Packs you claim stay yours forever.</p>' +
        '</div>' +
        '<div class="plus-status-actions">' +
          '<a class="btn btn-primary btn-sm" href="#/shop">Use a credit' + ICON_ARROW + '</a>' +
          '<a class="btn btn-ghost btn-sm" href="#/plus">Manage plan</a>' +
        '</div>' +
      '</div>';
  }

  function renderLibrary() {
    var body = $('#library-body');
    if (!body) return;
    var lede = $('#library-lede');
    if (lede) {
      lede.textContent = signedIn()
        ? 'Signed in as ' + (state.user.email || accountName()) + '. Purchases and claimed packs sync across your devices; downloads are personal.'
        : 'Packs you bought or claimed — yours to keep. Sign in to sync your shelf across devices.';
    }
    var active = plusActive();
    var ids = state.owned.concat(state.cloudOwned).filter(function (id, i, all) {
      return all.indexOf(id) === i && !!byId(id);
    });

    if (!ids.length) {
      var emptyTitle = active ? 'Your credits are ready' : (signedIn() ? 'Your shelf is empty' : 'Sign in to open your shelf');
      var emptyCopy = active
        ? 'Use a credit on any pack in the shop. Whatever you claim stays on this shelf forever.'
        : signedIn()
          ? 'Buy a pack and it lands here — downloads and lessons, kept forever.'
          : 'Already bought a pack? Sign in and it appears here. New here? Browse the shop and start with one pack.';
      body.innerHTML = plusBanner() +
        '<div class="empty-state">' +
          '<div class="big">✳</div>' +
          '<h3>' + esc(emptyTitle) + '</h3>' +
          '<p>' + esc(emptyCopy) + '</p>' +
          '<div class="catalogue-empty-actions">' +
            (signedIn() ? '' : '<button class="btn btn-primary" type="button" data-account>Sign in</button>') +
            '<a class="btn ' + (signedIn() ? 'btn-primary' : 'btn-ghost') + '" href="#/shop">' + (active ? 'Use a credit' : 'Browse the shop') + ICON_ARROW + '</a>' +
            (active ? '' : '<a class="btn btn-ghost" href="#/plus">Compare plans</a>') +
          '</div>' +
        '</div>';
      return;
    }

    body.innerHTML = libraryOwnerNote() + plusBanner() + '<div class="library-list">' + ids.map(function (id) {
      var p = byId(id);
      if (!p) return '';
      var acts = p.type === 'video'
        ? '<button class="btn btn-primary btn-sm" type="button" data-play="' + esc(p.id) + '">' + ICON_PLAY + ' Watch</button>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-download="' + esc(p.id) + '">' + ICON_DOWN + ' PDF notes</button>'
        : '<button class="btn btn-primary btn-sm" type="button" data-download="' + esc(p.id) + '">' + ICON_DOWN + (p.filePath ? ' Download' : ' Sample PDF') + '</button>';
      var meta = isOwned(p.id)
        ? 'Owned · personal licence · lifetime access'
        : 'In your library · personal licence';
      return '' +
        '<article class="lcard">' +
          '<div class="lcover ' + esc(p.gradient) + '"><span class="cover-glyph" aria-hidden="true">' + esc(p.glyph) + '</span></div>' +
          '<div class="lbody">' +
            '<span class="mini">' + esc(p.tag) + ' · ' + esc(p.meta) + '</span>' +
            '<h3>' + esc(p.title) + '</h3>' +
            '<div class="lmeta">' + esc(meta) + '</div>' +
          '</div>' +
          '<div class="lacts">' + acts + '</div>' +
        '</article>';
    }).join('') + '</div>';
  }

  /* ------------------------------- plus page -------------------------- */
  function renderPlus() {
    var plansEl = $('#plus-plans');
    var statusEl = $('#plus-status');
    if (!plansEl || !statusEl) return;
    var plans = window.PLUS_PLANS || [];
    var active = plusActive();
    var current = plusPlan();
    var open = state.products.length > 0;
    var canPay = !state.cloud || CONFIG.allowDemoCheckout;

    if (active && current) {
      var cancelled = !!state.plus.cancelled;
      var credits = planCredits();
      var rate = planDiscountRate();
      statusEl.innerHTML = '' +
        '<div class="plus-status">' +
          '<div>' +
            '<span class="eyebrow">' + (cancelled ? 'Renewal cancelled' : 'Your plan is active') + '</span>' +
            '<h3>' + esc(current.name) + ' · ' + credits + (credits === 1 ? ' credit' : ' credits') + ' left</h3>' +
            '<p>' + (cancelled
              ? 'You keep your credits and member prices until ' + fmtDate(state.plus.expires) + '. Nothing will renew.'
              : 'Renews on ' + fmtDate(state.plus.expires) + ' · ' + plusDaysLeft() + ' days left' +
                (rate ? ' · ' + Math.round(rate * 100) + '% off extra packs' : '') + '. Packs you claim stay yours forever.') + '</p>' +
          '</div>' +
          '<div class="plus-status-actions">' +
            '<a class="btn btn-primary btn-sm" href="#/shop">Use a credit' + ICON_ARROW + '</a>' +
            (cancelled ? '' : '<button class="btn btn-ghost btn-sm" type="button" data-plus-cancel>Cancel renewal</button>') +
          '</div>' +
        '</div>';
    } else if (state.plus && state.plus.expires) {
      statusEl.innerHTML = '' +
        '<div class="plus-status plus-status-ended">' +
          '<div>' +
            '<span class="eyebrow">Plan ended</span>' +
            '<h3>Your plan ended on ' + fmtDate(state.plus.expires) + '.</h3>' +
            '<p>Packs you claimed are still yours. Renew to get new monthly credits and member discounts.</p>' +
          '</div>' +
          '<div class="plus-status-actions">' +
            '<a class="btn btn-primary btn-sm" href="#/shop">Browse packs' + ICON_ARROW + '</a>' +
            '<a class="btn btn-ghost btn-sm" href="#/library">Open library</a>' +
          '</div>' +
        '</div>';
    } else if (!open) {
      statusEl.innerHTML = '' +
        '<div class="plus-status">' +
          '<div>' +
            '<span class="eyebrow">Pre-launch</span>' +
            '<h3>Plans start with the first real pack.</h3>' +
            '<p>The first pack is being written. Join the launch list and you’ll hear first — with a launch code.</p>' +
          '</div>' +
          '<div class="plus-status-actions">' +
            '<button class="btn btn-primary btn-sm" type="button" data-newsletter>Join the launch list</button>' +
            '<a class="btn btn-ghost btn-sm" href="#/shop">Visit the shop' + ICON_ARROW + '</a>' +
          '</div>' +
        '</div>';
    } else if (!canPay) {
      statusEl.innerHTML = '' +
        '<div class="plus-status">' +
          '<div>' +
            '<span class="eyebrow">Opening soon</span>' +
            '<h3>Online checkout is being connected.</h3>' +
            '<p>Card, wallet and Fawry payments in EGP are being set up. Join the launch list and we’ll email you when plans open — nothing on this site charges a card today.</p>' +
          '</div>' +
          '<div class="plus-status-actions">' +
            '<button class="btn btn-primary btn-sm" type="button" data-newsletter>Get launch updates</button>' +
          '</div>' +
        '</div>';
    } else {
      statusEl.innerHTML = '';
    }

    plansEl.innerHTML = plans.map(function (plan) {
      var isCurrent = active && current && current.id === plan.id;
      var featured = plan.id === 'pro';
      var label;
      if (active) {
        label = isCurrent ? 'Current plan' : 'Plans are active';
      } else if (!open) {
        label = 'Opens with the first pack';
      } else if (!canPay) {
        label = 'Get launch updates';
      } else {
        label = 'Choose ' + plan.name;
      }
      var disabled = active || !open;
      var priceCut = plan.discount ? '<span class="plan-cut">' + plan.discount + '% off extra packs</span>' : '';
      return '' +
        '<article class="plan' + (featured ? ' plan-featured' : '') + (isCurrent ? ' plan-current' : '') + '">' +
          (plan.badge ? '<span class="plan-badge">' + esc(plan.badge) + '</span>' : '') +
          '<div class="plan-head">' +
            '<h3>' + esc(plan.name) + '</h3>' +
            '<p>' + esc(plan.tagline) + '</p>' +
          '</div>' +
          '<div class="plan-price">' + money(plan.price) + '<small>/' + esc(plan.period) + '</small></div>' +
          '<div class="plan-credits"><b>' + (plan.credits || 0) + '</b> pack credit' + ((plan.credits || 0) === 1 ? '' : 's') + ' every month' + priceCut + '</div>' +
          '<p class="plan-note">' + esc(plan.note) + '</p>' +
          '<ul class="plan-list">' + (plan.includes || []).map(function (i) {
            return '<li>' + esc(i) + '</li>';
          }).join('') + '</ul>' +
          '<button class="btn ' + (featured && !disabled ? 'btn-primary' : 'btn-ghost') + '" type="button" ' +
            (!disabled && !canPay
              ? 'data-newsletter'
              : 'data-plus-buy="' + esc(plan.id) + '"') +
            (disabled ? ' disabled' : '') + '>' +
            esc(label) + ((disabled || !canPay) ? '' : ICON_ARROW) +
          '</button>' +
        '</article>';
    }).join('');
  }

  function cancelPlus() {
    if (!plusActive() || state.plus.cancelled) return;
    if (!window.confirm('Cancel renewal? You keep Plus until ' + fmtDate(state.plus.expires) + '.')) return;
    state.plus.cancelled = true;
    store.set('plus', state.plus);
    renderPlus();
    renderLibrary();
    toast('Renewal cancelled — access stays until ' + fmtDate(state.plus.expires));
  }

  /* ------------------------------ modal ------------------------------- */
  var modalRoot = null;
  var modalOpen = false;
  var modalReturnFocus = null;
  var modalCleanup = null;

  function openModal(html, wide) {
    modalRoot = $('#modal-root');
    if (!modalRoot) return;
    if (modalCleanup) { try { modalCleanup(); } catch (e) {} modalCleanup = null; }
    if (!modalOpen) modalReturnFocus = document.activeElement;
    modalRoot.innerHTML =
      '<div class="modal-overlay" data-close></div>' +
      '<div class="modal' + (wide ? ' modal-wide' : '') + '" role="dialog" aria-modal="true" tabindex="-1">' +
        '<button class="modal-close" type="button" data-close aria-label="Close">' +
          '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
        '</button>' +
        html +
      '</div>';
    modalRoot.classList.add('open');
    modalOpen = true;
    document.body.classList.add('locked');
    var panel = modalRoot.querySelector('.modal');
    if (panel) setTimeout(function () { panel.focus(); }, 60);
  }

  function closeModal() {
    if (!modalRoot) return;
    if (modalCleanup) { try { modalCleanup(); } catch (e) {} modalCleanup = null; }
    modalRoot.classList.remove('open');
    modalRoot.innerHTML = '';
    modalOpen = false;
    state.pendingFree = null;
    if (!cartOpen) document.body.classList.remove('locked');
    if (modalReturnFocus && modalReturnFocus.isConnected) {
      try { modalReturnFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    modalReturnFocus = null;
  }

  /* ------------------------------ sample ------------------------------ */
  var SAMPLE_ROWS = {
    German: [
      ['der', 'masculine', 'der Tisch'],
      ['die', 'feminine', 'die Lampe'],
      ['das', 'neuter', 'das Fenster']
    ],
    New: [
      ['Rule', 'the short version', 'one line'],
      ['Example', 'worked slowly', 'one page'],
      ['Trap', 'where marks go', 'one fix']
    ]
  };

  function samplePaper(p) {
    var rows = SAMPLE_ROWS[p.tag] || SAMPLE_ROWS[p.subject] || SAMPLE_ROWS.New;
    var cls = ['m', 'f', 'n'];
    return '' +
      '<div class="mini-paper">' +
        '<div class="mp-head"><span>Darsy · ' + esc(p.tag) + '</span><span>Sample</span></div>' +
        '<h4>' + esc(p.title) + '</h4>' +
        '<p>' + esc(p.blurb) + '</p>' +
        '<div class="mp-rows">' + rows.map(function (r, i) {
          return '<div><b class="' + cls[i % 3] + '">' + esc(r[0]) + '</b><span>' + esc(r[1]) + '</span><i>' + esc(r[2]) + '</i></div>';
        }).join('') + '</div>' +
        '<div class="mp-note"><b>Memory hook</b> — this is the page you photograph and keep on your phone.</div>' +
        '<div class="mp-foot"><span>Page 1 of the pack</span><span>darsy</span></div>' +
      '</div>';
  }

  function tabsPanel(p) {
    var inc = p.includes.map(function (i) { return '<li>' + esc(i) + '</li>'; }).join('');
    return '' +
      '<div class="tabs" role="tablist">' +
        '<button class="tab on" type="button" role="tab" aria-selected="true" data-tab="inside">What’s inside</button>' +
        '<button class="tab" type="button" role="tab" aria-selected="false" data-tab="sample">Sample</button>' +
        '<button class="tab" type="button" role="tab" aria-selected="false" data-tab="how">How it works</button>' +
      '</div>' +
      '<div class="tabpanel" data-panel="inside"><ul class="inc">' + inc + '</ul></div>' +
      '<div class="tabpanel" data-panel="sample" hidden>' + samplePaper(p) + '</div>' +
      '<div class="tabpanel" data-panel="how" hidden>' +
        '<ul class="inc">' +
          '<li>Pay once in EGP — instant access, no waiting</li>' +
          '<li>PDFs are stamped with your name — personal licence, not for forwarding</li>' +
          '<li>Print A4 or read on your phone</li>' +
          '<li>Free updates for the life of the pack</li>' +
        '</ul>' +
        '<p class="buy-meta" style="text-align:left">Your download links are personal. Sharing the file is outside the licence, and plan access stays tied to your account.</p>' +
      '</div>';
  }

  function openProduct(id) {
    var p = byId(id);
    if (!p) return;
    var owned = isOwned(p.id);
    var free = isFreePack(p);
    var member = plusActive() && !owned && !free;
    var rate = planDiscountRate();
    var cut = member && rate ? Math.round(p.price * rate) : 0;
    var credits = packCreditCost(p);
    openModal('' +
      '<div class="pmodal">' +
        '<div class="pmodal-art ' + esc(p.gradient) + '">' +
          '<span class="cover-badge">' + (p.type === 'video' ? 'Video lesson' : p.type === 'bundle' ? 'Bundle' : 'PDF notes') + '</span>' +
          '<span class="cover-glyph" aria-hidden="true">' + esc(p.glyph) + '</span>' +
          '<span class="cover-meta">' + esc(p.meta) + '</span>' +
          '<p class="art-note">' + esc(p.blurb) + '</p>' +
        '</div>' +
        '<div class="pmodal-body">' +
          '<div class="pcard-kicker"><span>' + esc(p.tag) + '</span><span class="pcard-level">' + esc(p.level) + '</span></div>' +
          '<h2>' + esc(p.title) + '</h2>' +
          '<p class="blurb">' + esc(p.blurb) + '</p>' +
          tabsPanel(p) +
          '<div class="buy-row">' +
            '<span class="price">' +
              (owned ? 'Owned'
                : free ? 'Free'
                : member && cut
                  ? money(p.price - cut) + '<s>' + money(p.price) + '</s>'
                  : money(p.price) + (p.oldPrice ? '<s>' + money(p.oldPrice) + '</s>' : '')) +
            '</span>' +
            (owned
              ? '<div class="buy-actions"><button class="btn btn-primary" type="button" data-go-library>Go to library' + ICON_ARROW + '</button></div>'
              : free
                ? '<div class="buy-actions">' +
                    '<button class="btn btn-ghost" type="button" data-add="' + esc(p.id) + '">Add to cart</button>' +
                    '<button class="btn btn-primary" type="button" data-buy-now="' + esc(p.id) + '">Get it free' + ICON_ARROW + '</button>' +
                  '</div>'
                : member
                  ? '<div class="buy-actions">' +
                      '<button class="btn btn-primary" type="button" data-claim="' + esc(p.id) + '">Claim · ' + credits + ' credit' + (credits === 1 ? '' : 's') + '</button>' +
                      '<button class="btn btn-ghost" type="button" data-add="' + esc(p.id) + '">Buy extra · ' + money(memberPrice(p.price)) + '</button>' +
                    '</div>'
                  : '<div class="buy-actions">' +
                      '<button class="btn btn-ghost" type="button" data-add="' + esc(p.id) + '">Add to cart</button>' +
                      '<button class="btn btn-primary" type="button" data-buy-now="' + esc(p.id) + '">Buy now' + ICON_ARROW + '</button>' +
                    '</div>') +
          '</div>' +
          '<p class="buy-meta">' +
            (owned
              ? 'You own this · lifetime updates · personal licence'
              : free
                ? 'Free pack · no payment needed · personal licence'
                : member
                  ? 'Uses ' + credits + ' of your ' + planCredits() + ' credits · packs you claim stay yours'
                  : 'One payment · personal licence · instant access') +
          '</p>' +
          (owned || free ? '' : '<a class="plus-inline" href="#/plus" data-close>' +
            (member ? 'Member price is ' + money(memberPrice(p.price)) + ' · manage your plan →' : 'Or save with <b>Darsy plans</b> →') +
          '</a>') +
        '</div>' +
      '</div>', true);
  }

  /* ------------------------------ cart -------------------------------- */
  var cartRoot = null;
  var cartOpen = false;
  var cartReturnFocus = null;

  function cartItems() {
    return state.cart.map(byId).filter(Boolean);
  }
  function cartTotals() {
    var sub = cartItems().reduce(function (n, p) { return n + p.price; }, 0);
    var promoRate = CONFIG.promos[state.promo] || 0;
    var memberRate = planDiscountRate();
    var rate = Math.max(promoRate, memberRate);
    var disc = sub * rate;
    return { sub: sub, disc: disc, rate: rate, promoRate: promoRate, memberRate: memberRate, total: Math.max(0, sub - disc) };
  }
  function cartCount() { return state.cart.length; }

  function updateBadge() {
    var b = $('#cart-count');
    if (!b) return;
    var n = cartCount();
    b.textContent = String(n);
    b.hidden = n === 0;
    var btn = $('#cart-btn');
    if (btn) btn.setAttribute('aria-label', n ? 'Open cart, ' + n + ' item' + (n > 1 ? 's' : '') : 'Open cart');
  }

  function addToCart(id) {
    var p = byId(id);
    if (!p) return;
    if (isOwned(id)) { toast('You already own this — check your library'); return; }
    if (inCart(id)) { openCart(); return; }
    state.cart.push(id);
    store.set('cart', state.cart);
    updateBadge();
    if (modalOpen) closeModal();
    if (cartOpen) refreshCart(); else openCart();
    renderShop();
    renderFeatured();
  }

  function claimPack(id) {
    var p = byId(id);
    if (!p) return;
    if (isOwned(id)) { toast('You already own this pack'); return; }
    if (isFreePack(p)) { completeOrder([p], null, null); return; }
    if (!plusActive()) { toast('Start a plan to use pack credits'); return; }
    if (state.cloud && !CONFIG.allowDemoCheckout) {
      toast('Claiming opens with payments — your credits are safe');
      return;
    }
    var cost = packCreditCost(p);
    var left = planCredits();
    if (left < cost) {
      toast('Not enough credits — you have ' + left + ' and this needs ' + cost);
      return;
    }
    state.plus.credits = left - cost;
    store.set('plus', state.plus);
    if (p.cloud && signedIn()) {
      window.DarsyCloud.grantEntitlement(p.id, 'credit').catch(function () {});
      state.cloudOwned.push(p.id);
      state.cloudPurchased.push(p.id);
    } else {
      state.owned.push(p.id);
      store.set('owned', state.owned);
    }
    updateBadge();
    refreshAll();
    toast('Claimed · ' + state.plus.credits + ' credit' + (state.plus.credits === 1 ? '' : 's') + ' left');
    if (state.route !== 'library') location.hash = '#/library';
  }

  function removeFromCart(id) {
    state.cart = state.cart.filter(function (x) { return x !== id; });
    store.set('cart', state.cart);
    updateBadge();
    refreshCart();
    renderShop();
    renderFeatured();
  }

  function cartShell() {
    return '' +
      '<div class="cart-overlay" data-cart-close></div>' +
      '<aside class="cart-panel" role="dialog" aria-modal="true" aria-label="Shopping cart" tabindex="-1">' +
        '<div class="cart-head">' +
          '<div><h2>Your cart</h2><div class="count" id="cart-sub">0 packs</div></div>' +
          '<button class="icon-btn" type="button" data-cart-close aria-label="Close cart">' +
            '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M6 6l12 12M18 6L6 18"/></svg>' +
          '</button>' +
        '</div>' +
        '<div class="cart-items" id="cart-body"></div>' +
        '<div class="cart-foot" id="cart-foot"></div>' +
      '</aside>';
  }

  function openCart() {
    cartRoot = $('#cart-root');
    if (!cartRoot) return;
    var mobile = $('#mobile-menu');
    if (mobile && !mobile.hidden) {
      mobile.hidden = true;
      var burger = $('#burger');
      if (burger) burger.setAttribute('aria-expanded', 'false');
    }
    cartRoot.innerHTML = cartShell();
    cartRoot.classList.add('open');
    cartReturnFocus = document.activeElement;
    cartOpen = true;
    document.body.classList.add('locked');
    refreshCart();
    var panel = cartRoot.querySelector('.cart-panel');
    if (panel) setTimeout(function () { panel.focus(); }, 40);
  }

  function closeCart() {
    if (!cartRoot) return;
    cartRoot.classList.remove('open');
    cartRoot.innerHTML = '';
    cartOpen = false;
    if (!modalOpen) document.body.classList.remove('locked');
    if (cartReturnFocus && cartReturnFocus.isConnected) {
      try { cartReturnFocus.focus({ preventScroll: true }); } catch (e) {}
    }
    cartReturnFocus = null;
  }

  function upsellBlock(list, label) {
    if (!list.length) return '';
    return '' +
      '<div class="upsell">' +
        '<div class="upsell-label">' + esc(label) + '</div>' +
        list.map(function (p) {
          return '' +
            '<div class="uitem">' +
              '<div class="ucover ' + esc(p.gradient) + '"><span class="cover-glyph" aria-hidden="true">' + esc(p.glyph) + '</span></div>' +
              '<div class="uinfo"><h4>' + esc(p.title) + '</h4><span>' + esc(p.tag) + ' · ' + money(p.price) + '</span></div>' +
              '<button class="uadd" type="button" data-add="' + esc(p.id) + '" aria-label="Add ' + esc(p.title) + '">' + ICON_PLUS + '</button>' +
            '</div>';
        }).join('') +
      '</div>';
  }

  function refreshCart() {
    if (!cartRoot || !cartOpen) { updateBadge(); return; }
    var body = $('#cart-body');
    var foot = $('#cart-foot');
    var sub = $('#cart-sub');
    var items = cartItems();

    if (sub) sub.textContent = items.length + (items.length === 1 ? ' pack' : ' packs');

    if (!items.length) {
      var picks = state.products.filter(function (p) { return p.featured && !isOwned(p.id); });
      if (!picks.length) picks = state.products.filter(function (p) { return !isOwned(p.id); });
      body.innerHTML = '' +
        '<div class="cart-empty">' +
          '<div class="glyph">✳</div>' +
          '<h3>Nothing here yet</h3>' +
          '<p>Pick a pack and it will wait here for you.</p>' +
          '<a class="btn btn-primary" href="#/shop" data-cart-close>Browse the shop' + ICON_ARROW + '</a>' +
        '</div>' +
        upsellBlock(picks.slice(0, 3), 'Popular right now');
      foot.innerHTML = '<p class="cart-note">One payment · files delivered instantly</p>';
      return;
    }

    var itemsHtml = items.map(function (p) {
      return '' +
        '<div class="citem">' +
          '<div class="citem-cover ' + esc(p.gradient) + '"><span class="cover-glyph" aria-hidden="true">' + esc(p.glyph) + '</span></div>' +
          '<div><h3>' + esc(p.title) + '</h3><div class="cmeta">' + esc(p.tag) + ' · ' + esc(p.meta) + '</div><div class="cprice">' + (isFreePack(p) ? 'Free' : money(p.price)) + '</div></div>' +
          '<button class="rm" type="button" data-remove="' + esc(p.id) + '" aria-label="Remove ' + esc(p.title) + '">' + ICON_TRASH + '</button>' +
        '</div>';
    }).join('');

    // gentle cross-sell: same subject first, then featured
    var tags = items.map(function (p) { return p.tag; });
    var ownsParts = isOwned('german-articles') && isOwned('german-dictation');
    var hasBundle = isOwned('german-bundle') || inCart('german-bundle');
    var recs = state.products.filter(function (p) {
      if (inCart(p.id) || isOwned(p.id) || items.length >= 4) return false;
      if (p.id === 'german-bundle' && ownsParts) return false;
      if (hasBundle && (p.id === 'german-articles' || p.id === 'german-dictation')) return false;
      return true;
    }).sort(function (a, b) {
      var sa = (tags.indexOf(a.tag) !== -1 ? 2 : 0) + (a.featured ? 1 : 0);
      var sb = (tags.indexOf(b.tag) !== -1 ? 2 : 0) + (b.featured ? 1 : 0);
      return sb - sa;
    }).slice(0, 2);

    itemsHtml += upsellBlock(recs, 'Pairs well with');

    body.innerHTML = itemsHtml;

    var t = cartTotals();
    var freeCart = allFree(items);
    var promoHtml = freeCart ? '' : (t.rate
      ? '<div class="promo-ok"><span>Code ' + esc(state.promo) + ' — ' + Math.round(t.rate * 100) + '% off</span><button type="button" data-clear-promo>Remove</button></div>'
      : '<form class="promo" id="promo-form"><input id="promo-input" type="text" placeholder="Promo code" autocomplete="off" aria-label="Promo code"><button type="submit">Apply</button></form>' +
        (state.promoError ? '<p class="promo-err" id="promo-err">' + esc(state.promoError) + '</p>' : ''));
    foot.innerHTML =
      promoHtml +
      '<div class="totals">' +
        '<div class="row"><span>Subtotal</span><span>' + (freeCart ? 'Free' : money(t.sub)) + '</span></div>' +
        (t.disc ? '<div class="row save"><span>' + (t.memberRate > t.promoRate ? 'Darsy member discount' : 'Student discount') + '</span><span>−' + money(t.disc) + '</span></div>' : '') +
        '<div class="grand"><span>Total</span><b>' + (freeCart ? 'Free' : money(t.total)) + '</b></div>' +
      '</div>' +
      '<button class="btn btn-primary" type="button" data-checkout>' + (freeCart ? (items.length === 1 ? 'Get it free' : 'Get them free') : 'Checkout') + ICON_ARROW + '</button>' +
      '<p class="cart-note">' + (freeCart ? 'No payment needed · saved to your library' : 'Secure checkout · instant download · lifetime access') + '</p>';
  }

  function applyPromo(code) {
    var c = (code || '').trim().toUpperCase();
    state.promoError = '';
    if (CONFIG.promos[c]) {
      state.promo = c;
      store.set('promo', c);
      refreshCart();
    } else {
      state.promo = '';
      store.set('promo', '');
      state.promoError = 'That promo code is not valid.';
      refreshCart();
      var input = $('#promo-input');
      if (input) input.focus();
    }
  }

  /* ------------------------------ checkout ---------------------------- */
  function openCheckout(planId) {
    var plan = planId ? plusPlan(planId) : null;
    if (planId && !plan) return;
    if (planId && !state.products.length) { toast('Plans open when the first pack is published'); return; }
    if (plusActive() && plan) {
      toast('Your plan is already active — manage it below');
      return;
    }
    var items = plan ? [] : cartItems();
    if (!plan && !items.length) { toast('Your cart is empty'); return; }
    var freeOrder = !plan && allFree(items);
    track('checkout_open', { free: freeOrder, items: items.length, plan: plan ? plan.id : '' });
    if (state.cloud && !CONFIG.allowDemoCheckout && !freeOrder) {
      toast('Online payments are being connected — checkout opens at launch');
      return;
    }
    if (state.cloud && !signedIn()) {
      state.pendingFree = freeOrder ? items.map(function (p) { return p.id; }) : null;
      openAuth('signin', freeOrder
        ? 'Sign in so this free pack is saved to your account and your library.'
        : 'Sign in first — your purchase is saved to your account and your library.');
      return;
    }
    var preEmail = (state.profile && state.profile.email) || (state.user && state.user.email) || (state.buyer && state.buyer.email) || '';
    var preName = (state.profile && state.profile.full_name) || (state.buyer && state.buyer.name) || '';
    var t = plan ? { sub: plan.price, disc: 0, rate: 0, total: plan.price } : cartTotals();
    if (cartOpen) closeCart();

    var rows = plan
      ? '<div class="summary plan-summary">' +
          '<div class="scover g-forest"><span class="cover-glyph" aria-hidden="true">✦</span></div>' +
          '<div><span class="mini">Darsy plan · ' + (plan.credits || 0) + ' credit' + ((plan.credits || 0) === 1 ? '' : 's') + '/month</span><h3>' + esc(plan.name) + ' · ' + esc(plan.period) + '</h3></div>' +
          '<span class="sprice">' + money(plan.price) + '</span>' +
        '</div>'
      : items.map(function (p) {
          return '' +
            '<div class="summary">' +
              '<div class="scover ' + esc(p.gradient) + '"><span class="cover-glyph" aria-hidden="true">' + esc(p.glyph) + '</span></div>' +
              '<div><span class="mini">' + esc(p.tag) + '</span><h3>' + esc(p.title) + '</h3></div>' +
              '<span class="sprice">' + (isFreePack(p) ? 'Free' : money(p.price)) + '</span>' +
            '</div>';
        }).join('');

    var note = freeOrder
      ? '<div class="free-note"><span>✳</span><span><b>Free pack.</b> No payment is taken. ' +
          (state.cloud && signedIn() ? 'It is saved to your account and appears in your library. ' : 'It is added to your library. ') +
          '<span class="minor-inline">Under 16? Ask a parent or guardian first.</span>' +
        '</span></div>'
      : '<div class="demo-note"><span>⚠</span><span><b>Checkout opens at launch.</b> No payment is taken and no card details are requested. ' +
          'This test order ' + (plan
            ? 'activates the plan in this browser.'
            : 'adds ' + (items.length > 1 ? 'these packs' : 'this pack') + ' to your library.') +
        '</span></div>';

    var fields = freeOrder ? '' :
      '<label class="field"><span>Email address</span><input type="email" name="email" required placeholder="you@example.com" autocomplete="email" value="' + esc(preEmail) + '"></label>' +
      '<label class="field"><span>Your name <em class="field-hint">(printed on your PDFs)</em></span><input type="text" name="name" required placeholder="A. Student" autocomplete="name" value="' + esc(preName) + '"></label>';

    openModal('' +
      '<div class="modal-body">' +
        '<div class="co-head">' +
          '<h2>' + (plan ? 'Start ' + esc(plan.name) : freeOrder ? 'Get it free' : 'Checkout') + '</h2>' +
          '<p>' + (freeOrder ? 'No card needed. It is added to your library and stays yours.' : 'No card details are requested — online payment opens at launch.') + '</p>' +
        '</div>' +
        (items.length > 1 ? '<div class="co-list">' + rows + '</div>' : rows) +
        (t.disc ? '<div class="totals" style="margin-bottom:14px"><div class="row save"><span>' + (t.memberRate > t.promoRate ? 'Darsy member discount' : esc(state.promo) + ' discount') + '</span><span>−' + money(t.disc) + '</span></div><div class="row"><span>Total</span><span style="color:var(--ink);font-weight:800">' + money(t.total) + '</span></div></div>' : '') +
        note +
        '<form id="checkout-form" novalidate>' +
          fields +
          '<button class="btn btn-primary btn-block" type="submit">' +
            (plan ? 'Start ' + esc(plan.name) + ' (test)' : freeOrder ? 'Add to my library' : 'Complete test order') + ICON_ARROW +
          '</button>' +
          '<p class="secure">' + (freeOrder ? '🔒 No payment details needed · personal licence' : '🔒 No card fields · nothing is charged') + '</p>' +
        '</form>' +
      '</div>');

    var form = $('#checkout-form');
    form.addEventListener('submit', function (e) {
      e.preventDefault();
      if (!freeOrder && !form.checkValidity()) { form.reportValidity(); return; }
      var nameEl = form.querySelector('[name=name]');
      var emailEl = form.querySelector('[name=email]');
      completeOrder(items, plan, {
        name: nameEl ? nameEl.value.trim() : preName,
        email: emailEl ? emailEl.value.trim() : preEmail
      });
    });
  }

  function activatePlus(plan) {
    var now = Date.now();
    state.plus = { plan: plan.id, started: now, expires: now + plan.days * DAY, credits: plan.credits || 0, cancelled: false };
    store.set('plus', state.plus);
    state.cart = [];
    state.promo = '';
    store.set('cart', []);
    store.set('promo', '');
    updateBadge();
  }

  function completeOrder(items, plan, buyer) {
    if (buyer) {
      state.buyer = buyer;
      store.set('buyer', buyer);
    }

    if (plan) {
      activatePlus(plan);
      refreshAll();
      syncPlusAccess();
      track('plan_start', { plan: plan.id, credits: plan.credits || 0 });
      openModal('' +
        '<div class="modal-body">' +
          '<div class="success">' +
            '<div class="tick">' +
              '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>' +
            '</div>' +
            '<h2>' + esc(plan.name) + ' is on.</h2>' +
            '<p><b>' + (plan.credits || 0) + ' pack credit' + ((plan.credits || 0) === 1 ? '' : 's') + '</b> added. Your plan runs until <b>' + fmtDate(state.plus.expires) + '</b>.' +
              '<br>Use a credit on any pack in the shop — whatever you claim stays yours.</p>' +
            '<div class="actions">' +
              '<a class="btn btn-primary btn-block" href="#/shop" data-close>Use a credit' + ICON_ARROW + '</a>' +
              '<a class="btn btn-ghost btn-block" href="#/library" data-close>Open my library</a>' +
            '</div>' +
          '</div>' +
        '</div>');
      toast(plan.name + ' is active');
      return;
    }

    var freeOrder = allFree(items);
    items.forEach(function (p) {
      if (isOwned(p.id)) return;
      if (p.cloud && signedIn()) {
        state.cloudOwned.push(p.id);
        state.cloudPurchased.push(p.id);
        window.DarsyCloud.grantEntitlement(p.id, isFreePack(p) ? 'free' : 'demo').catch(function (err) {
          state.cloudOwned = state.cloudOwned.filter(function (id) { return id !== p.id; });
          state.cloudPurchased = state.cloudPurchased.filter(function (id) { return id !== p.id; });
          refreshAll();
          toast(err && err.message ? err.message : 'Could not save this pack to your account');
        });
      } else {
        state.owned.push(p.id);
      }
    });
    store.set('owned', state.owned);
    state.cart = [];
    state.promo = '';
    store.set('cart', []);
    store.set('promo', '');
    updateBadge();
    refreshAll();
    track(freeOrder ? 'free_claim' : 'checkout_complete', { items: items.length });

    var shareText = freeOrder
      ? 'I just got a free Darsy sample' + (items.length === 1 ? ' — ' + items[0].title : '') + '. Grab yours: https://darsy-learn.github.io/darsy/'
      : '';

    openModal('' +
      '<div class="modal-body">' +
        '<div class="success">' +
          '<div class="tick">' +
            '<svg viewBox="0 0 24 24" width="30" height="30" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6L9 17l-5-5"/></svg>' +
          '</div>' +
          '<h2>' + (freeOrder ? (items.length > 1 ? 'They’re yours.' : 'It’s yours.') : (items.length > 1 ? 'You own them.' : 'You own it.')) + '</h2>' +
          '<p>' + (items.length > 1
            ? '<b>' + items.length + ' packs</b> are now in your library.'
            : '<b>' + esc(items[0].title) + '</b> is now in your library.') +
            '<br>' + (freeOrder ? 'No payment was taken. ' : '') + 'Download the files or start the lessons whenever you like.</p>' +
          '<div class="actions">' +
            '<a class="btn btn-primary btn-block" href="#/library" data-close>Go to library' + ICON_ARROW + '</a>' +
            (items.length === 1 && items[0].type === 'video'
              ? '<button class="btn btn-ghost btn-block" type="button" data-play="' + esc(items[0].id) + '">' + ICON_PLAY + ' Watch the lesson</button>' : '') +
            (items.length === 1 && items[0].type !== 'video'
              ? '<button class="btn btn-ghost btn-block" type="button" data-download="' + esc(items[0].id) + '">' + ICON_DOWN + ' Download the PDF</button>' : '') +
            (freeOrder
              ? '<a class="btn btn-ghost btn-block" href="https://wa.me/?text=' + encodeURIComponent(shareText) + '" target="_blank" rel="noopener" data-share="whatsapp">Share on WhatsApp</a>' +
                '<button class="btn btn-ghost btn-block" type="button" data-launch-list>Get the next pack first</button>'
              : '') +
          '</div>' +
        '</div>' +
      '</div>');
  }

  /* ------------------------------ download ---------------------------- */
  function downloadPdf(p) {
    var title = p.title.replace(/[^\x20-\x7E]/g, '');
    var lines = p.includes.map(function (l) { return l.replace(/[^\x20-\x7E]/g, ''); });
    var buyer = state.buyer || {};
    var who = (buyer.name || 'Darsy student').replace(/[^\x20-\x7E]/g, '');
    var mail = (buyer.email || '').replace(/[^\x20-\x7E]/g, '');
    var licence = 'Licensed to ' + who + (mail ? ' - ' + mail : '');
    var content =
      'BT /F1 20 Tf 60 760 Td (' + pdfEsc(title) + ') Tj ET\n' +
      'BT /F1 11 Tf 60 735 Td (Darsy sample export - demo file) Tj ET\n' +
      'BT /F1 9 Tf 60 716 Td (' + pdfEsc(licence) + ') Tj ET\n' +
      lines.map(function (l, i) {
        return 'BT /F1 12 Tf 60 ' + (690 - i * 22) + ' Td (- ' + pdfEsc(l) + ') Tj ET\n';
      }).join('') +
      'BT /F1 9 Tf 60 100 Td (Personal licence. Not for resale or redistribution.) Tj ET\n' +
      'BT /F1 9 Tf 60 86 Td (Replace this with the real watermarked PDF from your storage bucket.) Tj ET\n';
    var objs = [];
    objs.push('<< /Type /Catalog /Pages 2 0 R >>');
    objs.push('<< /Type /Pages /Kids [3 0 R] /Count 1 >>');
    objs.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 595 842] /Resources << /Font << /F1 5 0 R >> >> /Contents 4 0 R >>');
    objs.push('<< /Length ' + content.length + ' >>\nstream\n' + content + 'endstream');
    objs.push('<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>');

    var pdf = '%PDF-1.4\n';
    var offsets = [];
    objs.forEach(function (o, i) {
      offsets.push(pdf.length);
      pdf += (i + 1) + ' 0 obj\n' + o + '\nendobj\n';
    });
    var xref = pdf.length;
    pdf += 'xref\n0 ' + (objs.length + 1) + '\n0000000000 65535 f \n';
    offsets.forEach(function (off) {
      pdf += String(off).padStart(10, '0') + ' 00000 n \n';
    });
    pdf += 'trailer\n<< /Size ' + (objs.length + 1) + ' /Root 1 0 R >>\nstartxref\n' + xref + '\n%%EOF';

    var blob = new Blob([pdf], { type: 'application/pdf' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = p.id + '-darsy-sample.pdf';
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(function () { URL.revokeObjectURL(url); }, 4000);
    toast('Downloading ' + p.title);
  }
  function pdfEsc(s) {
    return String(s).replace(/\\/g, '\\\\').replace(/\(/g, '\\(').replace(/\)/g, '\\)');
  }

  /* ------------------------------ video player ------------------------ */
  function openPlayer(id) {
    var p = byId(id);
    if (!p) return;
    var chapters = [
      ['Introduction', '0:00'],
      ['The core idea', '2:14'],
      ['Worked example', '8:40'],
      ['Common traps', '18:22'],
      ['Exam questions', '29:05'],
      ['Recap', '38:50']
    ];
    openModal('' +
      '<div class="modal-body" style="padding:0">' +
        '<div class="player-screen">' +
          '<button class="vplay" type="button" data-toggle-play aria-label="Play">' + ICON_PLAY + '</button>' +
          '<div class="pnote"><span>' + esc(p.title) + '</span><span>Demo player · connect Mux/Bunny to stream</span></div>' +
          '<div class="progress"><i></i></div>' +
        '</div>' +
        '<div style="padding:22px 24px 26px">' +
          '<span class="mini">' + esc(p.tag) + ' · ' + esc(p.meta) + '</span>' +
          '<h2 style="font-size:24px;margin:8px 0 4px">' + esc(p.title) + '</h2>' +
          '<p style="font-size:13px;color:var(--muted);line-height:1.6">Chapter list below. In production this becomes a signed HLS stream.</p>' +
          '<div class="chapters">' + chapters.map(function (c) {
            return '<button type="button" data-chapter><span>' + c[0] + '</span><span>' + c[1] + '</span></button>';
          }).join('') + '</div>' +
        '</div>' +
      '</div>', true);

    var playing = false, prog = 0, timer = null;
    var bar = modalRoot.querySelector('.progress i');
    var btn = modalRoot.querySelector('[data-toggle-play]');
    function tick() {
      prog = Math.min(100, prog + 0.45);
      if (bar) bar.style.width = prog + '%';
      if (prog >= 100) stop();
    }
    function play() {
      playing = true;
      btn.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="currentColor"><rect x="7" y="5" width="3.5" height="14" rx="1"/><rect x="13.5" y="5" width="3.5" height="14" rx="1"/></svg>';
      timer = setInterval(tick, 120);
    }
    function stop() {
      playing = false;
      clearInterval(timer);
      btn.innerHTML = ICON_PLAY;
    }
    btn.addEventListener('click', function () { playing ? stop() : play(); });
    modalCleanup = stop;
  }

  /* ------------------------------ studio ------------------------------ */
  function openStudio(tab) {
    if (!state.cloud) { toast('Studio needs Supabase — check js/supabase.js'); return; }
    if (!signedIn()) { openAuth('signin', 'Sign in to open the Studio.'); return; }
    if (!isTeacher()) { openTeachInfo(); return; }
    if (tab === 'people' && isAdmin()) state.studioTab = 'people';
    else if (tab === 'packs' || !isAdmin()) state.studioTab = 'packs';
    renderStudio();
  }

  function studioOwnerLabel(p) {
    if (p.ownerId === (state.user && state.user.id)) return 'You';
    var prof = state.profiles.filter(function (u) { return u.id === p.ownerId; })[0];
    return prof ? (prof.full_name || prof.email || 'Teacher') : 'Another teacher';
  }

  function studioPacks() {
    var list = state.studioProducts.filter(function (p) {
      return isAdmin() || p.ownerId === (state.user && state.user.id);
    });
    if (!list.length) {
      return '<p class="studio-empty">No packs yet. Publish your first one below — it goes live as soon as you tick “Published”.</p>';
    }
    return list.map(function (p) {
      return '' +
        '<div class="studio-row">' +
          '<span class="swatch ' + esc(p.gradient) + '"></span>' +
          '<span class="sname">' + esc(p.title) +
            '<br><span class="smeta">' + esc(productSubject(p)) + ' · ' + money(p.price) + ' · ' +
              (p.published ? 'Live' : 'Draft') + ' · ' + esc(studioOwnerLabel(p)) +
              (p.filePath ? ' · File attached' : ' · No file') +
            '</span>' +
          '</span>' +
          '<button class="del" type="button" data-studio-del="' + esc(p.id) + '" aria-label="Delete ' + esc(p.title) + '">' + ICON_TRASH + '</button>' +
        '</div>';
    }).join('');
  }

  function studioSubjects(selected) {
    return SUBJECTS.map(function (s) {
      return '<option' + (s === selected ? ' selected' : '') + '>' + esc(s) + '</option>';
    }).join('');
  }

  function peopleRows() {
    if (!isAdmin()) return '';
    if (!state.profiles.length) return '<p class="studio-empty">Loading people…</p>';
    return state.profiles.map(function (u) {
      var me = state.user && u.id === state.user.id;
      var role = u.role || 'student';
      return '' +
        '<div class="person-row" data-person="' + esc(u.id) + '">' +
          '<div class="person-id">' +
            '<b>' + esc(u.full_name || u.email || 'Student') + (me ? ' <span class="you">you</span>' : '') + '</b>' +
            '<span>' + esc(u.email || '') + '</span>' +
          '</div>' +
          '<select data-role-select aria-label="Role for ' + esc(u.email || u.id) + '">' +
            '<option value="student"' + (role === 'student' ? ' selected' : '') + '>Student</option>' +
            '<option value="teacher"' + (role === 'teacher' ? ' selected' : '') + '>Teacher</option>' +
            '<option value="admin"' + (role === 'admin' ? ' selected' : '') + '>Admin</option>' +
          '</select>' +
          '<button class="btn btn-ghost btn-sm" type="button" data-role-save>Save</button>' +
        '</div>';
    }).join('');
  }

  function loadStudioProfiles() {
    if (!isAdmin()) return;
    window.DarsyCloud.listProfiles().then(function (list) {
      state.profiles = list;
      var box = $('#studio-people');
      if (box) box.innerHTML = peopleRows();
    }).catch(function (err) {
      var box = $('#studio-people');
      if (box) box.innerHTML = '<p class="studio-empty">' + esc(err && err.message ? err.message : 'Could not load people') + '</p>';
    });
  }

  function renderStudio() {
    var role = state.profile ? state.profile.role : 'student';
    var admin = isAdmin();
    var packPanel = '' +
      '<div class="studio-list" id="studio-list">' + studioPacks() + '</div>' +
      '<button class="btn btn-ghost btn-block" type="button" data-open-builder>No PDF yet? Build a pack in Darsy' + ICON_ARROW + '</button>' +
      '<form class="studio-form" id="studio-form" novalidate>' +
        '<div class="studio-form-head"><h3>New pack</h3><span>Upload a file, set a price, publish.</span></div>' +
        '<label class="field"><span>Pack title</span><input name="title" required placeholder="e.g. Organic Chemistry: Mechanisms"></label>' +
        '<div class="field-row">' +
          '<label class="field"><span>Subject</span><select name="subject">' + studioSubjects('German') + '</select></label>' +
          '<label class="field"><span>Level</span><input name="level" value="IGCSE · Edexcel" placeholder="IGCSE · AS / A-Level"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field"><span>Format</span><select name="type">' +
            '<option value="notes">PDF notes</option><option value="video">Video lesson</option><option value="bundle">Bundle</option>' +
          '</select></label>' +
          '<label class="field"><span>Price in EGP</span><input name="price" type="number" min="0" max="1000" step="1" value="59" required></label>' +
        '</div>' +
        '<label class="field"><span>Pages or duration</span><input name="meta" value="24 pages" placeholder="24 pages / 40 min"></label>' +
        '<label class="field"><span>Short description</span><textarea name="blurb" rows="2" placeholder="One line on what it fixes."></textarea></label>' +
        '<label class="field"><span>What’s inside <em class="field-hint">(one per line)</em></span><textarea name="includes" rows="3" placeholder="24 printable pages&#10;Answer key"></textarea></label>' +
        '<div class="field-row">' +
          '<label class="field"><span>Cover style</span><select name="gradient">' +
            '<option value="g-forest">Forest</option><option value="g-sand">Sand</option><option value="g-rose">Rose</option>' +
            '<option value="g-sky">Sky</option><option value="g-plum">Plum</option><option value="g-ink">Ink</option>' +
          '</select></label>' +
          '<label class="field"><span>Cover letters</span><input name="glyph" maxlength="4" placeholder="C₆"></label>' +
        '</div>' +
        '<label class="field"><span>Pack file <em class="field-hint">(PDF or ZIP, up to 40 MB)</em></span>' +
          '<input name="file" type="file" accept=".pdf,.zip,application/pdf,application/zip">' +
          '<em class="field-hint">Uploaded to private storage. Students get a short-lived link tied to their account.</em></label>' +
        '<label class="field"><span>Video URL <em class="field-hint">(optional)</em></span><input name="videoUrl" type="url" placeholder="https://…"></label>' +
        '<div class="studio-checks">' +
          '<label class="check"><input type="checkbox" name="published" checked><span>Published in the shop</span></label>' +
          '<label class="check"><input type="checkbox" name="featured"><span>Feature on the home page</span></label>' +
        '</div>' +
        '<p class="studio-hint">Keep single packs at E£50–100. The file stays private; the licence line stays personal.</p>' +
        '<div class="studio-status" id="studio-status" role="status"></div>' +
        '<div class="studio-actions">' +
          '<button class="btn btn-primary" type="submit">Publish pack' + ICON_ARROW + '</button>' +
          (admin ? '<button class="btn btn-ghost" type="button" id="studio-preview">' + (state.demoMode ? 'Clear demo preview' : 'Preview demo packs') + '</button>' : '') +
        '</div>' +
      '</form>';

    openModal('' +
      '<div class="modal-body studio-modal">' +
        '<span class="eyebrow">Studio · ' + esc(roleLabel(role)) + '</span>' +
        '<h2 style="font-size:26px;margin:8px 0 6px">' + (admin ? 'Run the shop.' : 'Publish your packs.') + '</h2>' +
        '<p class="studio-intro">Signed in as <b>' + esc(accountName() || state.user.email) + '</b>. ' +
          (admin ? 'You can publish, delete any pack, and promote teachers.' : 'Your uploads go straight to the live catalogue.') + '</p>' +
        (admin ? '<div class="studio-tabs">' +
          '<button type="button" class="' + (state.studioTab === 'packs' ? 'on' : '') + '" data-studio-tab="packs">Packs</button>' +
          '<button type="button" class="' + (state.studioTab === 'people' ? 'on' : '') + '" data-studio-tab="people">People &amp; roles</button>' +
        '</div>' : '') +
        (state.studioTab === 'people' && admin
          ? '<div id="studio-people" class="studio-people">' + peopleRows() + '</div>'
          : packPanel) +
        '<div class="studio-foot"><span>Files live in a private Supabase bucket. Publishing is limited to teachers and the owner.</span></div>' +
      '</div>', true);

    var tabs = $$('[data-studio-tab]');
    tabs.forEach(function (b) {
      b.addEventListener('click', function () {
        state.studioTab = b.getAttribute('data-studio-tab');
        renderStudio();
      });
    });

    var previewBtn = $('#studio-preview');
    if (previewBtn) previewBtn.addEventListener('click', function () {
      state.demoMode = !state.demoMode;
      store.set('demoMode', state.demoMode);
      loadCatalogue().then(function () {
        renderStudio();
        toast(state.demoMode ? 'Demo preview loaded — labelled in the shop' : 'Demo preview removed');
      });
    });

    var builderBtn = $('[data-open-builder]');
    if (builderBtn) builderBtn.addEventListener('click', function () {
      closeModal();
      location.hash = '#/builder';
    });

    var listEl = $('#studio-list');
    if (listEl) listEl.addEventListener('click', function (e) {
      var del = e.target.closest('[data-studio-del]');
      if (!del) return;
      var id = del.getAttribute('data-studio-del');
      var p = state.studioProducts.filter(function (x) { return x.id === id; })[0];
      if (!window.confirm('Delete “' + (p ? p.title : 'this pack') + '” from the shop? The uploaded file is removed too.')) return;
      del.disabled = true;
      window.DarsyCloud.deleteProduct(id).then(function () {
        if (p && p.filePath) window.DarsyCloud.removePack(p.filePath);
        toast('Pack deleted');
        return loadCatalogue();
      }).then(function () {
        renderStudio();
      }).catch(function (err) {
        toast(err && err.message ? err.message : 'Could not delete the pack');
        del.disabled = false;
      });
    });

    var form = $('#studio-form');
    if (form) form.addEventListener('submit', function (e) {
      e.preventDefault();
      var data = new FormData(form);
      var title = String(data.get('title') || '').trim();
      var price = Math.round(Number(data.get('price')));
      var file = data.get('file');
      var status = $('#studio-status');
      function setStatus(msg) { if (status) status.textContent = msg; }
      if (!title) { toast('Give the pack a title'); form.querySelector('[name=title]').focus(); return; }
      if (!isFinite(price) || price < 0) { toast('Add a valid price in EGP'); form.querySelector('[name=price]').focus(); return; }
      if (price > 0 && (price < 50 || price > 100)) toast('Heads up: single packs usually work best at E£50–100');
      if (file && file.size > 40 * 1024 * 1024) { toast('That file is over 40 MB — compress it first'); return; }

      var rawVideoUrl = String(data.get('videoUrl') || '').trim();
      var safeVideoUrl = rawVideoUrl ? safeHttpUrl(rawVideoUrl) : '';
      if (rawVideoUrl && !safeVideoUrl) { toast('Video URL must start with https:// or http://'); form.querySelector('[name=videoUrl]').focus(); return; }
      var includes = String(data.get('includes') || '').split('\n')
        .map(function (s) { return s.trim(); }).filter(Boolean);
      var glyph = String(data.get('glyph') || '').trim() || title.charAt(0).toUpperCase();
      var submit = form.querySelector('button[type=submit]');
      submit.disabled = true;
      setStatus('Creating the pack…');

      var payload = {
        owner_id: state.user.id,
        subject: String(data.get('subject') || 'Other'),
        title: title,
        level: String(data.get('level') || '').trim() || 'All levels',
        type: String(data.get('type') || 'notes'),
        price_egp: price,
        meta: String(data.get('meta') || '').trim() || 'New pack',
        glyph: glyph,
        gradient: String(data.get('gradient') || 'g-forest'),
        blurb: String(data.get('blurb') || '').trim() || 'A new Darsy pack.',
        includes: includes.length ? includes : ['Contents being added'],
        video_url: safeVideoUrl || null,
        published: false,
        featured: false
      };

      window.DarsyCloud.saveProduct(payload).then(function (created) {
        var chain = Promise.resolve(created);
        if (file && file.size) {
          setStatus('Uploading the file…');
          chain = chain.then(function () {
            return window.DarsyCloud.uploadPack(created.id, file);
          }).then(function (path) {
            setStatus('Attaching the download…');
            return window.DarsyCloud.updateProduct(created.id, { file_path: path });
          });
        }
        return chain.then(function () {
          setStatus('Publishing…');
          return window.DarsyCloud.updateProduct(created.id, {
            published: data.get('published') === 'on',
            featured: data.get('featured') === 'on'
          });
        });
      }).then(function () {
        toast('Published — “' + title + '” is live');
        return loadCatalogue();
      }).then(function () {
        renderStudio();
      }).catch(function (err) {
        setStatus((err && err.message ? err.message : 'Could not publish') + ' — fix it and try again.');
        toast(err && err.message ? err.message : 'Could not publish the pack');
        submit.disabled = false;
      });
    });

    var people = $('#studio-people');
    if (people) {
      loadStudioProfiles();
      people.addEventListener('click', function (e) {
        var btn = e.target.closest('[data-role-save]');
        if (!btn) return;
        var row = btn.closest('[data-person]');
        var uid = row.getAttribute('data-person');
        var select = row.querySelector('[data-role-select]');
        var newRole = select.value;
        btn.disabled = true;
        btn.textContent = 'Saving…';
        window.DarsyCloud.setRole(uid, newRole).then(function () {
          state.profiles.forEach(function (u) { if (u.id === uid) u.role = newRole; });
          if (state.user && uid === state.user.id) {
            state.profile.role = newRole;
            updateAccountUI();
          }
          toast('Role updated to ' + roleLabel(newRole));
          var box = $('#studio-people');
          if (box) box.innerHTML = peopleRows();
        }).catch(function (err) {
          toast(err && err.message ? err.message : 'Could not change the role');
          btn.disabled = false;
          btn.textContent = 'Save';
        });
      });
    }
  }

  /* ------------------------------ quiz -------------------------------- */
  var QUIZ = [
    { n: 'Tisch', a: 'der', why: 'der Tisch — masculine. Learn the article as part of the word: der Tisch, den Tisch, am Tisch.' },
    { n: 'Lampe', a: 'die', why: 'die Lampe — feminine. Nouns ending in -e are usually die: die Lampe, die Schule, die Blume.' },
    { n: 'Fenster', a: 'das', why: 'das Fenster — neuter. A lexical one to memorise, not an -er rule: das Fenster, das Zimmer, das Wasser.' },
    { n: 'Zeitung', a: 'die', why: 'die Zeitung — feminine. The ending -ung is always die.' },
    { n: 'Mädchen', a: 'das', why: 'das Mädchen — neuter. The ending -chen is always das.' }
  ];
  var quiz = { order: [], i: 0, score: 0, answered: false };
  var quizBest = store.get('quizBest', null);

  function quizStart() {
    quiz.order = QUIZ.slice();
    for (var i = quiz.order.length - 1; i > 0; i--) {
      var j = Math.floor(Math.random() * (i + 1));
      var tmp = quiz.order[i]; quiz.order[i] = quiz.order[j]; quiz.order[j] = tmp;
    }
    quiz.i = 0; quiz.score = 0; quiz.answered = false;
    renderQuiz();
    renderQuizBest();
  }

  function renderQuizBest() {
    var el = $('#quiz-best');
    if (!el) return;
    el.textContent = quizBest === null ? 'Best so far: —' : 'Your best: ' + quizBest + ' / 5';
  }

  function renderQuiz() {
    var card = $('#quiz-card');
    if (!card) return;

    if (quiz.i >= quiz.order.length) {
      var msg = quiz.score === 5 ? 'Perfect. The gender rules are already in there.'
        : quiz.score >= 3 ? 'Solid instinct. The pack turns it into a rule you can trust.'
        : 'Good start — the rules are exactly what the pack fixes.';
      card.innerHTML =
        '<div class="quiz-result">' +
          '<div class="quiz-sub">Your score</div>' +
          '<div class="score">' + quiz.score + '<span> / 5</span></div>' +
          '<p>' + esc(msg) + '</p>' +
          '<div class="actions">' +
            '<button class="btn btn-primary btn-block" type="button" data-quiz-restart>Play again</button>' +
            '<a class="btn btn-ghost btn-block" href="#/shop">See the German pack' + ICON_ARROW + '</a>' +
          '</div>' +
        '</div>';
      if (quizBest === null || quiz.score > quizBest) {
        quizBest = quiz.score;
        store.set('quizBest', quizBest);
      }
      renderQuizBest();
      return;
    }

    var q = quiz.order[quiz.i];
    quiz.answered = false;
    card.innerHTML =
      '<div class="quiz-top"><span>Noun ' + (quiz.i + 1) + ' of ' + QUIZ.length + '</span><span>' + quiz.score + ' correct</span></div>' +
      '<div class="quiz-sub">What is the article?</div>' +
      '<div class="quiz-noun">' + esc(q.n) + '</div>' +
      '<div class="quiz-opts" role="group" aria-label="Choose the article">' +
        '<button class="quiz-opt" type="button" data-art="der">der</button>' +
        '<button class="quiz-opt" type="button" data-art="die">die</button>' +
        '<button class="quiz-opt" type="button" data-art="das">das</button>' +
      '</div>' +
      '<div class="quiz-fb" id="quiz-fb" aria-live="polite">Pick one — the explanation appears after.</div>' +
      '<div class="quiz-dots">' + QUIZ.map(function (_, i) {
        return '<i class="' + (i < quiz.i ? 'on' : '') + '"></i>';
      }).join('') + '</div>';
  }

  function answerQuiz(art) {
    if (quiz.answered) return;
    quiz.answered = true;
    var q = quiz.order[quiz.i];
    var ok = art === q.a;
    if (ok) quiz.score++;

    $$('.quiz-opt').forEach(function (b) {
      b.disabled = true;
      if (b.getAttribute('data-art') === q.a) b.classList.add('good');
      else if (b.getAttribute('data-art') === art) b.classList.add('bad');
      else b.classList.add('fade');
    });

    var fb = $('#quiz-fb');
    if (fb) {
      fb.innerHTML =
        '<span>' + (ok ? '<b>Correct.</b> ' : '<b>Not quite.</b> ') + esc(q.why) + '</span><br>' +
        '<button class="next" type="button" data-quiz-next>' +
          (quiz.i === QUIZ.length - 1 ? 'See your score' : 'Next noun') + ICON_ARROW +
        '</button>';
    }
    var top = $('.quiz-top span:last-child');
    if (top) top.textContent = quiz.score + ' correct';
  }

  /* ------------------------------ pack builder ------------------------ */
  var BUILDER_DRAFTS = 'builder-drafts-v1';
  var BUILDER_LAST = 'builder-last';
  var builderDoc = null;
  var builderSaveTimer = null;
  var BUILDER_BLOCK_LABELS = {
    goals: 'What you’ll learn',
    concept: 'Rule / concept',
    diagram: 'Diagram',
    practice: 'Practice questions',
    answers: 'Answer key',
    summary: 'Quick recap',
    note: 'Exam tip'
  };
  window.addEventListener('afterprint', function () {
    document.body.classList.remove('builder-printing');
  });
  window.addEventListener('beforeunload', function () {
    if (builderDoc) builderPersist(builderDoc);
  });

  function builderUid(prefix) {
    return (prefix || 'b') + Date.now().toString(36) + Math.random().toString(36).slice(2, 6);
  }

  function builderBlock(type) {
    var b = { id: builderUid(), type: type };
    if (type === 'goals') { b.heading = 'What you’ll learn'; b.items = []; }
    else if (type === 'concept') { b.heading = 'The rule'; b.body = ''; b.points = []; b.example = ''; b.mistake = ''; }
    else if (type === 'diagram') {
      b.heading = 'Compare';
      b.layout = 'compare';
      b.intro = '';
      b.left = { title: 'Option A', items: [] };
      b.right = { title: 'Option B', items: [] };
      b.items = [];
      b.centre = '';
    }
    else if (type === 'practice') { b.heading = 'Practice'; b.items = []; }
    else if (type === 'answers') { b.heading = 'Answer key'; b.items = []; }
    else if (type === 'summary') { b.heading = 'Quick recap'; b.items = []; }
    else { b.heading = 'Exam tip'; b.body = ''; }
    return b;
  }

  function builderBlank() {
    return {
      id: builderUid('d'),
      updatedAt: Date.now(),
      settings: {
        title: 'Untitled pack',
        subtitle: 'Clear notes, one idea at a time.',
        subject: 'German',
        board: 'IGCSE · Edexcel',
        level: 'A1–B1',
        teacher: (state.profile && state.profile.full_name) || accountName() || '',
        price: 59,
        theme: 'forest'
      },
      blocks: [
        builderBlock('goals'),
        builderBlock('concept'),
        builderBlock('practice'),
        builderBlock('answers')
      ]
    };
  }

  function builderDrafts() {
    var list = store.get(BUILDER_DRAFTS, []);
    return Array.isArray(list) ? list : [];
  }

  function builderPersist(doc) {
    if (!doc) return;
    doc.updatedAt = Date.now();
    var list = builderDrafts();
    var found = false;
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === doc.id) { list[i] = doc; found = true; break; }
    }
    if (!found) list.unshift(doc);
    store.set(BUILDER_DRAFTS, list);
    store.set(BUILDER_LAST, doc.id);
  }

  function builderEnsure() {
    if (builderDoc) return builderDoc;
    var list = builderDrafts();
    var last = store.get(BUILDER_LAST, null);
    var found = null;
    for (var i = 0; i < list.length; i++) { if (list[i] && list[i].id === last) { found = list[i]; break; } }
    builderDoc = found || list[0] || builderBlank();
    if (!list.length) builderPersist(builderDoc);
    return builderDoc;
  }

  function builderFindBlock(doc, id) {
    for (var i = 0; i < doc.blocks.length; i++) { if (doc.blocks[i].id === id) return doc.blocks[i]; }
    return null;
  }

  function builderLines(value) {
    return String(value || '').split('\n').map(function (s) { return s.trim(); }).filter(Boolean);
  }

  function builderText(value) {
    return esc(value || '').replace(/\n/g, '<br>');
  }

  function builderDraftName(doc) {
    return (doc.settings && doc.settings.title) || 'Untitled pack';
  }

  function builderGate(kind) {
    if (kind === 'cloud') {
      return '<div class="builder-card builder-gate"><h3>The builder needs accounts</h3>' +
        '<p>Supabase is not configured in this copy, so drafts cannot be tied to a teacher yet.</p></div>';
    }
    if (kind === 'signin') {
      return '<div class="builder-card builder-gate"><h3>Sign in to build</h3>' +
        '<p>Drafts are saved to this browser and the pack is published from your teacher account.</p>' +
        '<button class="btn btn-primary" type="button" data-account>Sign in' + ICON_ARROW + '</button></div>';
    }
    return '<div class="builder-card builder-gate"><h3>Teachers only</h3>' +
      '<p>Ask the Darsy owner to promote this account to <b>Teacher</b>. Then the builder, uploads and publishing unlock together.</p>' +
      '<button class="btn btn-primary" type="button" data-teach>Apply to teach' + ICON_ARROW + '</button></div>';
  }

  function builderToolbarHTML(doc) {
    var options = builderDrafts().map(function (d) {
      return '<option value="' + esc(d.id) + '"' + (d.id === doc.id ? ' selected' : '') + '>' +
        esc(builderDraftName(d)) + '</option>';
    }).join('');
    return '' +
      '<div class="builder-toolbar">' +
        '<label class="field draft-pick"><span>Draft</span><select id="builder-draft-select">' + options + '</select></label>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-builder-new>New</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-builder-duplicate>Duplicate</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-builder-delete>Delete</button>' +
        '<span class="builder-status" id="builder-status" role="status">Saved</span>' +
        '<button class="btn btn-primary btn-sm" type="button" data-builder-print>Export PDF' + ICON_ARROW + '</button>' +
        '<button class="btn btn-ghost btn-sm" type="button" data-open-studio>Studio</button>' +
      '</div>';
  }

  function builderSettingsHTML(doc) {
    var s = doc.settings;
    var subjects = SUBJECTS.map(function (x) {
      return '<option' + (x === s.subject ? ' selected' : '') + '>' + esc(x) + '</option>';
    }).join('');
    var themes = [['forest', 'Forest'], ['mint', 'Mint'], ['gold', 'Gold'], ['ink', 'Ink']].map(function (t) {
      return '<option value="' + t[0] + '"' + (t[0] === s.theme ? ' selected' : '') + '>' + t[1] + '</option>';
    }).join('');
    return '' +
      '<div class="builder-card">' +
        '<h3>Pack settings</h3>' +
        '<label class="field"><span>Title</span><input data-bset="title" value="' + esc(s.title) + '" placeholder="e.g. German Articles &amp; Cases"></label>' +
        '<label class="field"><span>Subtitle</span><input data-bset="subtitle" value="' + esc(s.subtitle) + '" placeholder="One line under the title"></label>' +
        '<div class="field-row">' +
          '<label class="field"><span>Subject</span><select data-bset="subject">' + subjects + '</select></label>' +
          '<label class="field"><span>Theme</span><select data-bset="theme">' + themes + '</select></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field"><span>Board</span><input data-bset="board" value="' + esc(s.board) + '" placeholder="IGCSE · Edexcel"></label>' +
          '<label class="field"><span>Level</span><input data-bset="level" value="' + esc(s.level) + '" placeholder="A1–B1"></label>' +
        '</div>' +
        '<div class="field-row">' +
          '<label class="field"><span>Teacher</span><input data-bset="teacher" value="' + esc(s.teacher) + '" placeholder="Your name"></label>' +
          '<label class="field"><span>Price (EGP)</span><input data-bset="price" type="number" min="0" max="1000" step="1" value="' + esc(s.price) + '"></label>' +
        '</div>' +
      '</div>';
  }

  function builderDiagramFieldsHTML(b) {
    var layout = b.layout || 'compare';
    var shapes = [
      ['compare', 'Compare — two columns'],
      ['steps', 'Steps — numbered flow'],
      ['timeline', 'Timeline'],
      ['cycle', 'Cycle — 3 to 6 stages']
    ].map(function (x) {
      return '<option value="' + x[0] + '"' + (x[0] === layout ? ' selected' : '') + '>' + x[1] + '</option>';
    }).join('');
    var html = '' +
      '<div class="field-row builder-field-row">' +
        '<label class="field"><span>Shape</span><select data-bfield="layout">' + shapes + '</select></label>' +
        '<label class="field"><span>Heading</span><input data-bfield="heading" value="' + esc(b.heading || '') + '"></label>' +
      '</div>' +
      '<label class="field"><span>Intro line <em class="field-hint">(optional)</em></span>' +
        '<input data-bfield="intro" value="' + esc(b.intro || '') + '" placeholder="One line above the diagram"></label>';

    if (layout === 'compare') {
      var side = function (key, label) {
        var part = b[key] || { title: '', items: [] };
        return '<div class="builder-sub">' +
          '<b class="builder-sub-title">' + label + '</b>' +
          '<label class="field"><span>Title</span><input data-bfield="' + key + '.title" value="' + esc(part.title || '') + '"></label>' +
          '<label class="field"><span>Points (one per line)</span><textarea data-bfield="' + key + '.items" rows="4">' + esc((part.items || []).join('\n')) + '</textarea></label>' +
        '</div>';
      };
      return html + side('left', 'Left side') + side('right', 'Right side');
    }
    if (layout === 'steps') {
      return html +
        '<label class="field"><span>Steps (one per line)</span><textarea data-bfield="items" rows="6">' + esc((b.items || []).join('\n')) + '</textarea></label>' +
        '<p class="builder-hint">Each line becomes a numbered step. Keep every step to a short phrase.</p>';
    }
    if (layout === 'timeline') {
      return html +
        '<label class="field"><span>Entries — year | event</span><textarea data-bfield="items" rows="6" placeholder="1914 | Archduke Franz Ferdinand is shot">' + esc((b.items || []).join('\n')) + '</textarea></label>' +
        '<p class="builder-hint">One entry per line: the date, a pipe, then the event. Lines without a pipe still work.</p>';
    }
    return html +
      '<label class="field"><span>Centre label <em class="field-hint">(optional)</em></span><input data-bfield="centre" value="' + esc(b.centre || '') + '" placeholder="The cycle name"></label>' +
      '<label class="field"><span>Stages (3–6, one per line)</span><textarea data-bfield="items" rows="6">' + esc((b.items || []).join('\n')) + '</textarea></label>' +
      '<p class="builder-hint">Three to six stages read best. Extra lines are ignored.</p>';
  }

  function builderBlockFieldsHTML(b) {
    if (b.type === 'goals' || b.type === 'practice' || b.type === 'answers' || b.type === 'summary') {
      var label = b.type === 'practice' ? 'Questions (one per line)'
        : b.type === 'answers' ? 'Answers (one per line)'
        : b.type === 'summary' ? 'Recap points (one per line)'
        : 'Goals (one per line)';
      var rows = b.type === 'practice' || b.type === 'answers' ? 7 : 4;
      return '<label class="field"><span>Heading</span><input data-bfield="heading" value="' + esc(b.heading) + '"></label>' +
        '<label class="field"><span>' + label + '</span><textarea data-bfield="items" rows="' + rows + '">' + esc((b.items || []).join('\n')) + '</textarea></label>';
    }
    if (b.type === 'concept') {
      return '<label class="field"><span>Heading</span><input data-bfield="heading" value="' + esc(b.heading) + '"></label>' +
        '<label class="field"><span>Explanation</span><textarea data-bfield="body" rows="3">' + esc(b.body || '') + '</textarea></label>' +
        '<label class="field"><span>Key points (one per line)</span><textarea data-bfield="points" rows="4">' + esc((b.points || []).join('\n')) + '</textarea></label>' +
        '<label class="field"><span>Example</span><textarea data-bfield="example" rows="2">' + esc(b.example || '') + '</textarea></label>' +
        '<label class="field"><span>Common mistake</span><textarea data-bfield="mistake" rows="2">' + esc(b.mistake || '') + '</textarea></label>';
    }
    if (b.type === 'diagram') return builderDiagramFieldsHTML(b);
    return '<label class="field"><span>Heading</span><input data-bfield="heading" value="' + esc(b.heading) + '"></label>' +
      '<label class="field"><span>Tip</span><textarea data-bfield="body" rows="4">' + esc(b.body || '') + '</textarea></label>';
  }

  function builderBlocksHTML(doc) {
    var html = doc.blocks.map(function (b, i) {
      return '' +
        '<div class="builder-block" data-block-id="' + esc(b.id) + '">' +
          '<div class="builder-block-head">' +
            '<b>' + esc(BUILDER_BLOCK_LABELS[b.type] || 'Block') + '</b>' +
            '<div class="moves">' +
              '<button type="button" data-bmove="up" data-id="' + esc(b.id) + '" aria-label="Move up"' + (i === 0 ? ' disabled' : '') + '>↑</button>' +
              '<button type="button" data-bmove="down" data-id="' + esc(b.id) + '" aria-label="Move down"' + (i === doc.blocks.length - 1 ? ' disabled' : '') + '>↓</button>' +
              '<button type="button" data-bdup="' + esc(b.id) + '" aria-label="Duplicate block">⧉</button>' +
              '<button type="button" data-bdel="' + esc(b.id) + '" aria-label="Delete block">✕</button>' +
            '</div>' +
          '</div>' +
          '<div class="builder-block-body">' + builderBlockFieldsHTML(b) + '</div>' +
        '</div>';
    }).join('');
    var addOptions = Object.keys(BUILDER_BLOCK_LABELS).map(function (type) {
      return '<option value="' + type + '">' + esc(BUILDER_BLOCK_LABELS[type]) + '</option>';
    }).join('');
    return '' +
      '<div class="builder-card">' +
        '<h3>Content blocks</h3>' +
        (html || '<p class="builder-empty">No blocks yet. Add the first one below.</p>') +
        '<div class="builder-add">' +
          '<label class="field"><span>Add a block</span><select id="builder-add-type">' + addOptions + '</select></label>' +
          '<button class="btn btn-ghost" type="button" data-builder-add>Add</button>' +
        '</div>' +
        '<p class="builder-hint">Each block becomes one A4 page. Keep one idea per page; split long topics into two blocks. Drafts save to this browser automatically.</p>' +
      '</div>';
  }

  function builderPipeLine(value) {
    var s = String(value || '');
    var at = s.indexOf('|');
    if (at === -1) return { label: '', text: s.trim() };
    return { label: s.slice(0, at).trim(), text: s.slice(at + 1).trim() };
  }

  function builderDiagramBody(b) {
    var layout = b.layout || 'compare';
    var head = '<h3>' + esc(b.heading || 'Diagram') + '</h3>' +
      (b.intro ? '<p class="sheet-intro">' + esc(b.intro) + '</p>' : '');
    var items = (b.items || []).filter(Boolean);

    if (layout === 'compare') {
      var col = function (part, cls, fallback) {
        var p = part || { title: '', items: [] };
        var pts = (p.items || []).filter(Boolean);
        return '<div class="cmp-col' + cls + '">' +
          '<h4>' + esc(p.title || fallback) + '</h4>' +
          (pts.length
            ? '<ul>' + pts.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'
            : '<p class="sheet-placeholder">Add points in the editor.</p>') +
        '</div>';
      };
      return head +
        '<div class="sheet-compare">' +
          col(b.left, '', 'Option A') +
          '<div class="cmp-vs"><span>vs</span></div>' +
          col(b.right, ' alt', 'Option B') +
        '</div>';
    }
    if (layout === 'steps') {
      return head + (items.length
        ? '<div class="sheet-steps">' + items.map(function (x, i) {
            return '<div class="sheet-step"><b>' + (i + 1) + '</b><p>' + esc(x) + '</p></div>';
          }).join('') + '</div>'
        : '<p class="sheet-placeholder">Add your steps in the editor — one per line.</p>');
    }
    if (layout === 'timeline') {
      var entries = items.map(builderPipeLine).filter(function (e) { return e.label || e.text; });
      var dated = entries.some(function (e) { return e.label; });
      return head + (entries.length
        ? '<div class="sheet-timeline' + (dated ? '' : ' tl-plain') + '">' + entries.map(function (e) {
            return '<div class="tl-item">' +
              (dated ? '<b>' + esc(e.label) + '</b>' : '') +
              '<div><p>' + esc(e.text || '') + '</p></div>' +
            '</div>';
          }).join('') + '</div>'
        : '<p class="sheet-placeholder">Add dated events in the editor, one per line.</p>');
    }
    var stages = items.slice(0, 6);
    if (stages.length < 3) {
      return head + '<p class="sheet-placeholder">Add at least three stages to draw the cycle.</p>';
    }
    var n = stages.length;
    return head +
      '<div class="sheet-cycle">' +
        stages.map(function (x, i) {
          var a = -90 + (360 / n) * i;
          return '<div class="cycle-node" style="--a:' + a.toFixed(1) + 'deg;--na:' + (-a).toFixed(1) + 'deg"><b>' + esc(x) + '</b></div>';
        }).join('') +
        stages.map(function (x, i) {
          var a = -90 + (360 / n) * (i + 0.5);
          return '<span class="cycle-arrow" aria-hidden="true" style="--a:' + a.toFixed(1) + 'deg;--na:' + (-a).toFixed(1) + 'deg;--aa:' + (90 + a).toFixed(1) + 'deg">' +
            '<svg viewBox="0 0 24 24" width="14" height="14" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><path d="M9 5l7 7-7 7"/></svg>' +
          '</span>';
        }).join('') +
        (b.centre ? '<div class="cycle-centre">' + esc(b.centre) + '</div>' : '') +
      '</div>';
  }

  function builderPreviewHTML(doc) {
    var s = doc.settings || {};
    var total = doc.blocks.length + 1;
    var inside = doc.blocks.map(function (b) {
      return b.heading || BUILDER_BLOCK_LABELS[b.type] || '';
    }).filter(Boolean).slice(0, 6);
    var pages = [];
    pages.push('' +
      '<article class="sheet-page sheet-cover theme-' + esc(s.theme || 'forest') + '">' +
        '<div class="sheet-brand"><span>Darsy</span><span>' + esc(s.subject || '') + '</span></div>' +
        '<div class="sheet-cover-main">' +
          '<span class="sheet-kicker">' + esc(s.board || '') + '</span>' +
          '<h2>' + esc(s.title || 'Untitled pack') + '</h2>' +
          '<p class="sheet-sub">' + esc(s.subtitle || '') + '</p>' +
        '</div>' +
        '<div class="sheet-cover-meta">' +
          '<span>' + esc(s.level || '') + '</span>' +
          '<span>' + esc(s.teacher || 'Darsy') + '</span>' +
          '<span>' + (Number(s.price) === 0 ? 'Free sample' : money(s.price)) + '</span>' +
        '</div>' +
        (inside.length ? '<p class="sheet-inside">Inside · ' + esc(inside.join(' · ')) + '</p>' : '') +
        '<div class="sheet-foot"><span>Personal licence · do not share</span><span>Page 1 of ' + total + '</span></div>' +
      '</article>');

    doc.blocks.forEach(function (b, idx) {
      var body = '';
      if (b.type === 'goals') {
        var goals = (b.items || []).filter(Boolean);
        body = '<h3>' + esc(b.heading || 'What you’ll learn') + '</h3>' +
          (goals.length
            ? '<ul class="sheet-list">' + goals.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'
            : '<p class="sheet-placeholder">Add your learning goals in the editor.</p>');
      } else if (b.type === 'concept') {
        var points = (b.points || []).filter(Boolean);
        var conceptEmpty = !b.body && !points.length && !b.example && !b.mistake;
        body = '<h3>' + esc(b.heading || 'The rule') + '</h3>' +
          (b.body ? '<p>' + builderText(b.body) + '</p>' : '') +
          (points.length ? '<ul class="sheet-list">' + points.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>' : '') +
          (b.example ? '<div class="sheet-box"><b>Example</b><p>' + builderText(b.example) + '</p></div>' : '') +
          (b.mistake ? '<div class="sheet-box warn"><b>Common mistake</b><p>' + builderText(b.mistake) + '</p></div>' : '') +
          (conceptEmpty ? '<p class="sheet-placeholder">Explain the rule, then add an example and the mistake students make.</p>' : '');
      } else if (b.type === 'diagram') {
        body = builderDiagramBody(b);
      } else if (b.type === 'practice') {
        var questions = (b.items || []).filter(Boolean);
        body = '<h3>' + esc(b.heading || 'Practice') + '</h3>' +
          (questions.length
            ? '<div class="sheet-q-list">' + questions.map(function (x, i) {
                return '<div class="sheet-q"><b>' + (i + 1) + '</b><div><span>' + esc(x) + '</span><i class="sheet-lines"></i></div></div>';
              }).join('') + '</div>'
            : '<p class="sheet-placeholder">Add practice questions in the editor — one per line.</p>');
      } else if (b.type === 'answers') {
        var answers = (b.items || []).filter(Boolean);
        body = '<h3>' + esc(b.heading || 'Answer key') + '</h3>' +
          (answers.length
            ? '<div class="sheet-answers">' + answers.map(function (x, i) {
                return '<div><b>' + (i + 1) + '</b><span>' + esc(x) + '</span></div>';
              }).join('') + '</div>'
            : '<p class="sheet-placeholder">Add the matching answers in the editor.</p>');
      } else if (b.type === 'summary') {
        var recap = (b.items || []).filter(Boolean);
        body = '<h3>' + esc(b.heading || 'Quick recap') + '</h3>' +
          (recap.length
            ? '<ul class="sheet-list">' + recap.map(function (x) { return '<li>' + esc(x) + '</li>'; }).join('') + '</ul>'
            : '<p class="sheet-placeholder">Add a short recap in the editor.</p>');
      } else {
        body = '<h3>' + esc(b.heading || 'Exam tip') + '</h3>' +
          (b.body ? '<div class="sheet-box"><b>Remember</b><p>' + builderText(b.body) + '</p></div>' : '<p class="sheet-placeholder">Add the exam tip in the editor.</p>');
      }
      pages.push('' +
        '<article class="sheet-page theme-' + esc(s.theme || 'forest') + '">' +
          '<div class="sheet-brand sheet-brand-ink"><span>Darsy notes</span><span>' + esc(s.subject || '') + ' · ' + esc(s.board || '') + '</span></div>' +
          '<div class="sheet-body' + (b.type === 'diagram' ? ' sheet-body-diagram' : '') + '">' + body + '</div>' +
          '<div class="sheet-foot"><span>Darsy · ' + esc(s.title || 'Untitled pack') + ' · Personal use only</span><span>Page ' + (idx + 2) + ' of ' + total + '</span></div>' +
        '</article>');
    });
    return pages.join('');
  }

  function builderUpdatePreview() {
    if (!builderDoc) return;
    var html = builderPreviewHTML(builderDoc);
    var preview = $('#builder-preview');
    if (preview) preview.innerHTML = html;
    var print = $('#builder-print');
    if (print) print.innerHTML = html;
    builderFitPreview();
  }

  function builderFitPreview() {
    var box = $('#builder-preview');
    if (!box) return;
    var pages = box.querySelectorAll('.sheet-page');
    if (!pages.length) return;
    var scale = (box.clientWidth - 32) / 720;
    if (scale > 1) scale = 1;
    if (scale < 0.4) scale = 0.4;
    for (var i = 0; i < pages.length; i++) pages[i].style.zoom = scale;
  }

  var builderResizeTimer = null;
  window.addEventListener('resize', function () {
    if (state.route !== 'builder') return;
    clearTimeout(builderResizeTimer);
    builderResizeTimer = setTimeout(builderFitPreview, 120);
  });

  function builderScheduleSave(doc) {
    if (builderSaveTimer) clearTimeout(builderSaveTimer);
    var status = $('#builder-status');
    if (status) status.textContent = 'Saving…';
    builderSaveTimer = setTimeout(function () {
      builderPersist(doc);
      if (status) status.textContent = 'Saved';
    }, 350);
  }

  function builderOpen(id) {
    if (builderDoc) builderPersist(builderDoc);
    var list = builderDrafts();
    for (var i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) { builderDoc = list[i]; break; }
    }
    if (!builderDoc || builderDoc.id !== id) builderDoc = builderBlank();
    store.set(BUILDER_LAST, builderDoc.id);
    renderBuilder();
  }

  function renderBuilder() {
    var root = $('#builder-root');
    if (!root) return;
    if (!state.cloud) { root.innerHTML = builderGate('cloud'); return; }
    if (!signedIn()) { root.innerHTML = builderGate('signin'); return; }
    if (!isTeacher()) { root.innerHTML = builderGate('teacher'); return; }
    var doc = builderEnsure();
    root.innerHTML = builderToolbarHTML(doc) +
      '<div class="builder-shell">' +
        '<div class="builder-panel">' + builderSettingsHTML(doc) + builderBlocksHTML(doc) + '</div>' +
        '<div class="builder-preview-wrap">' +
          '<div class="builder-preview" id="builder-preview" aria-label="A4 preview"></div>' +
          '<p class="builder-hint builder-preview-hint">Preview is A4. Export opens your browser’s print dialog — choose “Save as PDF”.</p>' +
        '</div>' +
      '</div>';
    builderUpdatePreview();
    builderBind();
  }

  function builderBind() {
    var root = $('#builder-root');
    if (!root || root.dataset.bound) return;
    root.dataset.bound = '1';

    root.addEventListener('input', function (e) {
      var t = e.target;
      if (!builderDoc) return;
      if (t.hasAttribute('data-bset')) {
        var key = t.getAttribute('data-bset');
        builderDoc.settings[key] = t.value;
        builderUpdatePreview();
        builderScheduleSave(builderDoc);
        return;
      }
      if (t.hasAttribute('data-bfield')) {
        var wrap = t.closest('[data-block-id]');
        if (!wrap) return;
        var block = builderFindBlock(builderDoc, wrap.getAttribute('data-block-id'));
        if (!block) return;
        var field = t.getAttribute('data-bfield');
        if (field === 'items' || field === 'points') {
          block[field] = builderLines(t.value);
        } else if (field.indexOf('.') > -1) {
          var bits = field.split('.');
          var part = block[bits[0]] || (block[bits[0]] = {});
          part[bits[1]] = bits[1] === 'items' ? builderLines(t.value) : t.value;
        } else {
          block[field] = t.value;
        }
        builderUpdatePreview();
        builderScheduleSave(builderDoc);
      }
    });

    root.addEventListener('change', function (e) {
      var t = e.target;
      if (t.id === 'builder-draft-select') { builderOpen(t.value); return; }
      if (t.tagName === 'SELECT' && t.hasAttribute('data-bfield')) {
        var wrap = t.closest('[data-block-id]');
        var block = wrap && builderFindBlock(builderDoc, wrap.getAttribute('data-block-id'));
        if (block) {
          block[t.getAttribute('data-bfield')] = t.value;
          builderPersist(builderDoc);
          renderBuilder();
        }
        return;
      }
      if (t.hasAttribute('data-bset')) {
        builderDoc.settings[t.getAttribute('data-bset')] = t.value;
        builderUpdatePreview();
        builderScheduleSave(builderDoc);
      }
    });

    root.addEventListener('click', function (e) {
      var t = e.target;
      if (t.closest('[data-builder-new]')) {
        builderPersist(builderDoc);
        builderDoc = builderBlank();
        builderPersist(builderDoc);
        renderBuilder();
        toast('New draft started');
        return;
      }
      if (t.closest('[data-builder-duplicate]')) {
        builderPersist(builderDoc);
        var copy = JSON.parse(JSON.stringify(builderDoc));
        copy.id = builderUid('d');
        copy.settings.title = (copy.settings.title || 'Untitled pack') + ' copy';
        copy.updatedAt = Date.now();
        builderPersist(copy);
        builderDoc = copy;
        store.set(BUILDER_LAST, copy.id);
        renderBuilder();
        toast('Draft duplicated');
        return;
      }
      if (t.closest('[data-builder-delete]')) {
        if (!window.confirm('Delete this draft? This cannot be undone.')) return;
        var id = builderDoc.id;
        var list = builderDrafts().filter(function (d) { return d && d.id !== id; });
        store.set(BUILDER_DRAFTS, list);
        builderDoc = list[0] || builderBlank();
        builderPersist(builderDoc);
        renderBuilder();
        toast('Draft deleted');
        return;
      }
      if (t.closest('[data-builder-print]')) {
        builderPersist(builderDoc);
        builderUpdatePreview();
        document.body.classList.add('builder-printing');
        window.print();
        return;
      }
      if (t.closest('[data-builder-add]')) {
        var sel = $('#builder-add-type');
        builderDoc.blocks.push(builderBlock(sel ? sel.value : 'concept'));
        builderPersist(builderDoc);
        renderBuilder();
        return;
      }
      var move = t.closest('[data-bmove]');
      if (move) {
        var bid = move.getAttribute('data-id');
        var idx = builderDoc.blocks.findIndex(function (b) { return b.id === bid; });
        if (idx === -1) return;
        var to = move.getAttribute('data-bmove') === 'up' ? idx - 1 : idx + 1;
        if (to < 0 || to >= builderDoc.blocks.length) return;
        var moved = builderDoc.blocks.splice(idx, 1)[0];
        builderDoc.blocks.splice(to, 0, moved);
        builderPersist(builderDoc);
        renderBuilder();
        return;
      }
      var dup = t.closest('[data-bdup]');
      if (dup) {
        var source = builderFindBlock(builderDoc, dup.getAttribute('data-bdup'));
        if (!source) return;
        var clone = JSON.parse(JSON.stringify(source));
        clone.id = builderUid();
        var at = builderDoc.blocks.indexOf(source);
        builderDoc.blocks.splice(at + 1, 0, clone);
        builderPersist(builderDoc);
        renderBuilder();
        return;
      }
      var del = t.closest('[data-bdel]');
      if (del) {
        builderDoc.blocks = builderDoc.blocks.filter(function (b) { return b.id !== del.getAttribute('data-bdel'); });
        builderPersist(builderDoc);
        renderBuilder();
      }
    });
  }

  /* ------------------------------ router ------------------------------ */
  function showRoute(name) {
    if (state.route === 'builder' && builderSaveTimer) {
      clearTimeout(builderSaveTimer);
      builderSaveTimer = null;
      if (builderDoc) builderPersist(builderDoc);
    }
    var views = { home: '#view-home', shop: '#view-shop', plus: '#view-plus', library: '#view-library', about: '#view-about', builder: '#view-builder' };
    if (!views[name]) name = 'home';
    var changed = state.route !== name;
    state.route = name;
    $$('.view').forEach(function (v) { v.hidden = true; });
    var target = $(views[name]);
    if (target) target.hidden = false;
    $$('.nav-links a, .mobile-menu a').forEach(function (a) {
      a.classList.toggle('active', a.getAttribute('data-nav') === name);
    });
    if (changed) window.scrollTo({ top: 0, behavior: 'auto' });
    if (name === 'shop') { renderShop(); renderDemoNotice(); }
    if (name === 'plus') renderPlus();
    if (name === 'library') renderLibrary();
    if (name === 'builder') renderBuilder();
    var titles = {
      home: 'Darsy — exam notes & lessons for Egyptian students',
      shop: 'Shop packs · Darsy',
      plus: 'Darsy plans · monthly pack credits',
      library: 'Your library · Darsy',
      about: 'About Darsy',
      builder: 'Pack Builder · Darsy'
    };
    document.title = titles[name] || 'Darsy';
  }

  function parseHash() {
    var h = (location.hash || '#/').replace(/^#\/?/, '').split('?')[0];
    if (h === '' || h === 'home') return 'home';
    return h;
  }

  function onHashChange() {
    var h = location.hash || '';
    var isRoute = h === '' || h === '#' || h === '#/' || h.indexOf('#/') === 0;

    if (!isRoute) {
      var id = h.slice(1);
      showRoute('home');
      var el = document.getElementById(id);
      if (el) setTimeout(function () { el.scrollIntoView({ behavior: 'smooth', block: 'start' }); }, 40);
      return;
    }
    showRoute(parseHash());
  }

  /* ------------------------------ motion ------------------------------ */
  var revealObserver;
  function observeReveals() {
    if (!('IntersectionObserver' in window)) {
      $$('.reveal').forEach(function (el) { el.classList.add('in'); });
      return;
    }
    if (!revealObserver) {
      revealObserver = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (en.isIntersecting) { en.target.classList.add('in'); revealObserver.unobserve(en.target); }
        });
      }, { rootMargin: '0px 0px -8% 0px', threshold: 0.06 });
    }
    $$('.reveal:not(.in)').forEach(function (el) { revealObserver.observe(el); });
  }

  function animateCounters() {
    $$('[data-count]').forEach(function (el) {
      if (el.dataset.done) return;
      var io = new IntersectionObserver(function (entries) {
        entries.forEach(function (en) {
          if (!en.isIntersecting) return;
          el.dataset.done = '1';
          io.disconnect();
          var target = parseFloat(el.dataset.count);
          var decimals = parseInt(el.dataset.decimals || '0', 10);
          var suffix = el.dataset.suffix || '';
          var start = performance.now();
          var dur = 1200;
          function step(now) {
            var t = Math.min(1, (now - start) / dur);
            var eased = 1 - Math.pow(1 - t, 3);
            var val = target * eased;
            el.textContent = (decimals ? val.toFixed(decimals) : Math.round(val).toLocaleString()) + suffix;
            if (t < 1) requestAnimationFrame(step);
          }
          requestAnimationFrame(step);
        });
      }, { threshold: 0.4 });
      io.observe(el);
    });
  }

  function initParallax() {
    var stage = $('#hero-stage');
    if (!stage) return;
    var reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce || window.innerWidth < 941) return;
    var raf = 0;
    stage.addEventListener('pointermove', function (e) {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        var r = stage.getBoundingClientRect();
        var px = ((e.clientX - r.left) / r.width - .5) * 2;
        var py = ((e.clientY - r.top) / r.height - .5) * 2;
        stage.style.setProperty('--px', px.toFixed(3));
        stage.style.setProperty('--py', py.toFixed(3));
      });
    });
    stage.addEventListener('pointerleave', function () {
      stage.style.setProperty('--px', '0');
      stage.style.setProperty('--py', '0');
    });
  }

  function initProgress() {
    var bar = $('#scroll-bar');
    if (!bar) return;
    var raf = 0;
    function tick() {
      if (raf) return;
      raf = requestAnimationFrame(function () {
        raf = 0;
        var h = document.documentElement.scrollHeight - window.innerHeight;
        var p = h > 0 ? window.scrollY / h : 0;
        bar.style.transform = 'scaleX(' + Math.min(1, Math.max(0, p)).toFixed(4) + ')';
      });
    }
    window.addEventListener('scroll', tick, { passive: true });
    window.addEventListener('resize', tick);
    tick();
  }

  function initMarquee() {
    var strip = $('.marquee');
    if (!strip || !('IntersectionObserver' in window)) return;
    new IntersectionObserver(function (entries) {
      entries.forEach(function (en) { strip.classList.toggle('paused', !en.isIntersecting); });
    }, { rootMargin: '120px 0px' }).observe(strip);
  }

  /* ------------------------------ theme ------------------------------- */
  var ICON_MOON = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A8.5 8.5 0 1 1 11.2 3a6.6 6.6 0 0 0 9.8 9.8z"/></svg>';
  var ICON_SUN = '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';

  function applyTheme() {
    document.documentElement.setAttribute('data-theme', state.theme);
    var btn = $('#theme-btn');
    if (btn) {
      btn.innerHTML = state.theme === 'dark' ? ICON_SUN : ICON_MOON;
      btn.setAttribute('aria-label', state.theme === 'dark' ? 'Switch to light mode' : 'Switch to dark mode');
    }
    var meta = $('meta[name=theme-color]');
    if (meta) meta.content = state.theme === 'dark' ? '#0C0F0C' : '#0C3B2A';
  }

  /* ------------------------------ focus trap -------------------------- */
  function trapFocus(e, root) {
    if (!root) return;
    var f = $$('a[href], button:not([disabled]), input, select, textarea, [tabindex]:not([tabindex="-1"])', root)
      .filter(function (el) { return el.offsetParent !== null; });
    if (!f.length) return;
    var first = f[0], last = f[f.length - 1];
    if (!root.contains(document.activeElement)) { e.preventDefault(); first.focus(); return; }
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
  }

  /* ------------------------------ boot -------------------------------- */
  function refreshAll() {
    renderHero();
    renderFeatured();
    renderRoadmap();
    renderShop();
    renderLibrary();
    renderPlus();
    renderDemoNotice();
    updateBadge();
    if (cartOpen) refreshCart();
  }

  function init() {
    var stored = store.get('products-v3', null);
    state.products = (stored === null ? (window.SEED_PRODUCTS || []) : stored).filter(function (p) {
      return !isHiddenProduct(p.id);
    }).slice();
    state.demoMode = !!store.get('demoMode', false);
    // Local mode can prune immediately. Cloud mode waits for the catalogue so
    // a cart containing cloud UUIDs is not wiped on boot.
    if (!state.cloud) {
      state.owned = state.owned.filter(function (id) { return !!byId(id); });
      state.cart = state.cart.filter(function (id) { return !!byId(id); });
      store.set('owned', state.owned);
      store.set('cart', state.cart);
    }

    applyTheme();
    refreshAll();
    animateCounters();
    quizStart();
    initParallax();
    initProgress();
    initMarquee();
    observeReveals();

    var y = $('#year');
    if (y) y.textContent = new Date().getFullYear();

    // theme
    var themeBtn = $('#theme-btn');
    if (themeBtn) themeBtn.addEventListener('click', function () {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      store.set('theme', state.theme);
      applyTheme();
    });

    // burger
    var burger = $('#burger');
    var mobile = $('#mobile-menu');
    if (burger && mobile) {
      burger.addEventListener('click', function () {
        var open = mobile.hidden;
        mobile.hidden = !open;
        burger.setAttribute('aria-expanded', String(open));
      });
      mobile.addEventListener('click', function (e) {
        if (e.target.closest('a')) { mobile.hidden = true; burger.setAttribute('aria-expanded', 'false'); }
      });
    }

    // cart
    var cartBtn = $('#cart-btn');
    if (cartBtn) cartBtn.addEventListener('click', openCart);

    // account
    var accountBtn = $('#account-btn');
    if (accountBtn) accountBtn.addEventListener('click', openAccount);

    // nav shadow
    var nav = $('#nav');
    function onScroll() {
      if (nav) nav.classList.toggle('scrolled', window.scrollY > 8);
    }
    window.addEventListener('scroll', onScroll, { passive: true });
    onScroll();

    // shop controls
    var filters = $('#shop-filters');
    if (filters) filters.addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      state.filter = b.getAttribute('data-filter');
      $$('.chip', filters).forEach(function (c) { c.classList.toggle('on', c === b); });
      renderShop();
    });
    var subjects = $('#subject-filters');
    if (subjects) subjects.addEventListener('click', function (e) {
      var b = e.target.closest('.chip');
      if (!b) return;
      state.subjectFilter = b.getAttribute('data-subject');
      renderShop();
    });
    var search = $('#shop-search');
    if (search) search.addEventListener('input', function () {
      state.query = this.value;
      renderShop();
    });

    // quiz
    var quizRoot = $('#quiz-card');
    if (quizRoot) {
      quizRoot.addEventListener('click', function (e) {
        var opt = e.target.closest('.quiz-opt');
        if (opt) { answerQuiz(opt.getAttribute('data-art')); return; }
        if (e.target.closest('[data-quiz-next]')) { quiz.i++; renderQuiz(); return; }
        if (e.target.closest('[data-quiz-restart]')) { quizStart(); return; }
      });
    }

    // cart interactions
    var cartEl = $('#cart-root');
    if (cartEl) {
      cartEl.addEventListener('click', function (e) {
        if (e.target.closest('[data-cart-close]')) { closeCart(); return; }
        var rm = e.target.closest('[data-remove]');
        if (rm) { removeFromCart(rm.getAttribute('data-remove')); return; }
        if (e.target.closest('[data-clear-promo]')) {
          state.promo = ''; store.set('promo', ''); refreshCart(); return;
        }
        if (e.target.closest('[data-checkout]')) { openCheckout(); return; }
      });
      cartEl.addEventListener('submit', function (e) {
        if (e.target.id === 'promo-form') {
          e.preventDefault();
          applyPromo($('#promo-input').value);
        }
      });
    }

    // global click delegation
    document.addEventListener('click', function (e) {
      var t = e.target;

      var card = t.closest('[data-product]');
      if (card && !t.closest('[data-open]') && !t.closest('[data-add]') && !t.closest('[data-download]')) {
        openProduct(card.getAttribute('data-product'));
        return;
      }

      var open = t.closest('[data-open]');
      if (open) { if (open.tagName === 'A') e.preventDefault(); openProduct(open.getAttribute('data-open')); return; }

      var add = t.closest('[data-add]');
      if (add) {
        var aid = add.getAttribute('data-add');
        if (add.classList.contains('added') && inCart(aid)) { openCart(); return; }
        addToCart(aid); return;
      }

      var plusBuy = t.closest('[data-plus-buy]');
      if (plusBuy) {
        if (plusActive()) { toast('Your plan is already active'); return; }
        openCheckout(plusBuy.getAttribute('data-plus-buy'));
        return;
      }

      var claim = t.closest('[data-claim]');
      if (claim) { claimPack(claim.getAttribute('data-claim')); return; }

      var plusCancel = t.closest('[data-plus-cancel]');
      if (plusCancel) { cancelPlus(); return; }

      var buyNow = t.closest('[data-buy-now]');
      if (buyNow) {
        var bid = buyNow.getAttribute('data-buy-now');
        if (!inCart(bid)) state.cart.push(bid);
        store.set('cart', state.cart);
        updateBadge();
        openCheckout();
        return;
      }

      var buy = t.closest('[data-buy]');
      if (buy) { openCheckout(); return; }

      var dl = t.closest('[data-download]');
      if (dl) {
        var dp = byId(dl.getAttribute('data-download'));
        if (dp) {
          if (!hasAccess(dp.id)) { toast('Buy this pack first — or claim it with a plan credit'); return; }
          if (dp.cloud && dp.filePath) {
            toast('Preparing your download…');
            window.DarsyCloud.signedPackUrl(dp.filePath).then(function (url) {
              window.open(url, '_blank', 'noopener');
            }).catch(function (err) {
              toast(err && err.message ? err.message : 'Could not prepare the download');
            });
          } else if (dp.videoUrl || dp.fileUrl) {
            var safeUrl = safeHttpUrl(dp.videoUrl || dp.fileUrl);
            if (!safeUrl) { toast('Invalid pack URL'); return; }
            window.open(safeUrl, '_blank', 'noopener,noreferrer');
            toast('Opening your pack');
          } else if (state.demoMode) {
            downloadPdf(dp);
          } else {
            toast('This pack’s file isn’t attached yet — email darsy.learn@hotmail.com and we’ll fix it.');
          }
        }
        return;
      }

      var play = t.closest('[data-play]');
      if (play) {
        var pid = play.getAttribute('data-play');
        if (!hasAccess(pid)) { toast('Buy this pack first — or claim it with a plan credit'); return; }
        var pp = byId(pid);
        var safePlayUrl = pp && pp.videoUrl ? safeHttpUrl(pp.videoUrl) : '';
        if (safePlayUrl) window.open(safePlayUrl, '_blank', 'noopener,noreferrer');
        else if (state.demoMode) openPlayer(pid);
        else toast('This lesson isn’t attached yet — email darsy.learn@hotmail.com and we’ll fix it.');
        return;
      }

      var tab = t.closest('[data-tab]');
      if (tab) {
        var name = tab.getAttribute('data-tab');
        var scope = tab.closest('.pmodal-body');
        $$('.tab', scope).forEach(function (b) {
          var on = b === tab;
          b.classList.toggle('on', on);
          b.setAttribute('aria-selected', String(on));
        });
        $$('.tabpanel', scope).forEach(function (p) {
          p.hidden = p.getAttribute('data-panel') !== name;
        });
        return;
      }

      if (t.closest('[data-close]')) { closeModal(); return; }
      if (t.closest('[data-go-library]')) {
        closeModal();
        location.hash = '#/library';
        return;
      }
      var account = t.closest('[data-account]');
      if (account) { e.preventDefault(); openAccount(); return; }

      var authMode = t.closest('[data-auth-mode]');
      if (authMode) { openAuth(authMode.getAttribute('data-auth-mode')); return; }

      if (t.closest('[data-auth-forgot]')) { openForgot(); return; }
      if (t.closest('[data-change-password]')) { openNewPassword(); return; }

      if (t.closest('[data-sign-out]')) {
        closeModal();
        window.DarsyCloud.signOut().then(function () {
          return applySession(null);
        }).then(function () {
          return loadCatalogue();
        }).then(function () {
          toast('Signed out');
        });
        return;
      }

      var studioBtn = t.closest('[data-open-studio]');
      if (studioBtn) {
        e.preventDefault();
        openStudio(studioBtn.hasAttribute('data-studio-people') ? 'people' : undefined);
        return;
      }

      if (t.closest('[data-teach]')) {
        e.preventDefault();
        openTeachInfo();
        return;
      }

      var contactBtn = t.closest('[data-contact]');
      if (contactBtn) {
        e.preventDefault();
        openContact(contactBtn.getAttribute('data-contact'));
        return;
      }

      var requestPack = t.closest('[data-request-pack]');
      if (requestPack) {
        e.preventDefault();
        openRequestPack(requestPack.getAttribute('data-request-pack'));
        return;
      }

      if (t.closest('[data-launch-list]')) {
        e.preventDefault();
        openLaunchList('Free sample success');
        return;
      }

      var shareBtn = t.closest('[data-share]');
      if (shareBtn) track('share', { channel: shareBtn.getAttribute('data-share') });

      if (t.closest('[data-newsletter]')) {
        e.preventDefault();
        openLaunchList('Inline CTA');
        return;
      }
    });

    // keyboard
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape') {
        if (cartOpen) closeCart();
        else if (modalOpen) closeModal();
        return;
      }
      if (e.key === 'Tab') {
        if (cartOpen) trapFocus(e, cartEl);
        else if (modalOpen) trapFocus(e, modalRoot);
        return;
      }
      if (e.key === '/' && !modalOpen && !cartOpen && !/input|textarea|select/i.test(document.activeElement.tagName)) {
        e.preventDefault();
        if (state.route !== 'shop') { location.hash = '#/shop'; }
        setTimeout(function () { var s = $('#shop-search'); if (s) s.focus(); }, 60);
      }
    });

    // newsletter — delivered to the Darsy inbox through FormSubmit, the same
    // activated endpoint the contact form uses. The local copy is only a
    // fallback so a returning visitor still sees they signed up.
    var news = $('#newsletter');
    if (news) news.addEventListener('submit', function (e) {
      e.preventDefault();
      var input = $('#news-email');
      var msg = $('#news-msg');
      var submit = news.querySelector('button[type=submit]');
      var email = (input.value || '').trim();
      if (!email) return;
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        msg.textContent = 'That email doesn’t look right — check it and try again.';
        input.focus();
        return;
      }

      store.set('newsletter', email);
      submit.disabled = true;
      msg.textContent = 'Joining the list…';

      subscribeEmail(email, 'Website footer', 'All subjects').then(function () {
        news.reset();
        msg.textContent = 'You’re on the list — thank you.';
        track('launch_list_join', { source: 'footer' });
        toast('Subscribed');
      }).catch(function () {
        msg.textContent = 'Could not save that just now — email darsy.learn@hotmail.com and we’ll add you.';
        toast('Could not subscribe');
      }).then(function () {
        submit.disabled = false;
      });
    });

    // footer domain
    var fd = $('#footer-domain');
    var host = location.hostname || '';
    var live = host && host !== 'localhost' && host !== '127.0.0.1' && location.protocol !== 'file:';
    if (fd) fd.textContent = live ? host : 'darsy.site';

    window.addEventListener('hashchange', onHashChange);
    onHashChange();
    initCloud();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();

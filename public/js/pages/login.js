// Shiksha EMS — sign-in screen with one-click demo accounts.
import { post, esc, initials } from '../api.js';
import { icon, brandMark, loginOrnament, setBusy, showFormError } from '../ui.js';

const DEMO_GROUPS = [
  {
    label: 'Suryodaya Secondary School · Institutional · Ward 4, Himalaya Municipality',
    accounts: [
      { email: 'admin@shiksha.test', name: 'Kamala Adhikari', desc: 'School admin · principal' },
      { email: 'teacher@shiksha.test', name: 'Prakash Bhattarai', desc: 'Teacher · class teacher, Grade 8 A' },
      { email: 'accountant@shiksha.test', name: 'Sita Karki', desc: 'Accountant · fees and finance' },
      { email: 'parent@shiksha.test', name: 'Hari Prasad Rai', desc: 'Parent of Nirajan Rai · Grade 8 A' },
      { email: 'parent2@shiksha.test', name: 'Ram Bahadur Magar', desc: 'Parent of Aayusha Magar · Grade 5 A' },
      { email: 'student@example', name: 'Student', desc: 'Student · view own records' }
    ]
  }
];

function demoAccountsHtml() {
  return DEMO_GROUPS.map((group) => `
    <div class="demo__group">
      <div class="demo__group-label">${esc(group.label)}</div>
      <div class="demo__list">
        ${group.accounts.map((a) => `
          <button class="demo-account" type="button" data-demo-email="${esc(a.email)}">
            <span class="demo-account__avatar">${esc(initials(a.name))}</span>
            <span class="demo-account__info">
              <strong>${esc(a.name)}</strong>
              <span>${esc(a.desc)}</span>
            </span>
            <span class="demo-account__go">${icon('arrowRight', 16)}</span>
          </button>`).join('')}
      </div>
    </div>`).join('');
}

export function renderLogin(app, ctx, { notice = '' } = {}) {
  app.innerHTML = `<div class="login">
    <section class="login__brand" aria-label="About Shiksha EMS">
      <div class="login__brand-top">${brandMark(40)}<span>Shiksha EMS</span></div>
      <div class="login__brand-copy">
        <div class="eyebrow eyebrow--light">Nepal school management</div>
        <h1>Every classroom,<br><em>in step.</em></h1>
        <p class="login__lead">Attendance, report cards, fees, homework, library, transport, guardian messages and IEMIS-ready records — built around the Bikram Sambat calendar and how Nepali schools actually work.</p>
        <ul class="login__points">
          <li><span class="dot">${icon('check', 13)}</span><span><strong>Bikram Sambat calendar</strong> and NEB letter grading with GPA report cards.</span></li>
          <li><span class="dot">${icon('check', 13)}</span><span><strong>IEMIS-ready student records</strong> validated against all 16 fields, exported in one click.</span></li>
          <li><span class="dot">${icon('check', 13)}</span><span><strong>eSewa, Khalti, Fonepay &amp; cash</strong> fee tracking with numbered receipts.</span></li>
          <li><span class="dot">${icon('check', 13)}</span><span><strong>One school, every wing</strong> — staff, timetable, homework, finance, library and transport in a single workspace.</span></li>
        </ul>
      </div>
      <div class="login__brand-foot">Demo workspace · This school, its staff and students are fictional · Built for Nepali community and institutional schools</div>
      ${loginOrnament()}
    </section>
    <section class="login__panel">
      <div class="login__card">
        <div class="login__mobile-brand">${brandMark(34)}<span>Shiksha EMS</span></div>
        <div class="eyebrow">Sign in</div>
        <h2 class="login__title">Welcome back</h2>
        <p class="login__sub">Use your school account to open the workspace.</p>
        ${notice ? `<div class="form-note" role="status" style="margin-bottom:14px">${icon('info', 17)}<span>${esc(notice)}</span></div>` : ''}
        <form id="login-form" novalidate>
          <div class="form-error" id="login-error" role="alert" hidden></div>
          <div class="field">
            <label for="login-email">Email address</label>
            <input id="login-email" name="email" type="email" autocomplete="username" inputmode="email" placeholder="you@school.edu.np" required>
          </div>
          <div class="field">
            <label for="login-password">Password</label>
            <div class="pw-wrap">
              <input id="login-password" name="password" type="password" autocomplete="current-password" placeholder="Enter your password" required>
              <button class="pw-toggle" type="button" id="pw-toggle" aria-label="Show password" aria-pressed="false">Show</button>
            </div>
          </div>
          <button class="btn btn--primary btn--lg btn--block" type="submit" id="login-submit">Sign in</button>
        </form>
        <div class="demo">
          <div class="demo__head">
            <div class="demo__title">Explore with a demo account</div>
            <div class="demo__pass">Password for all: <code>demo1234</code></div>
          </div>
          ${demoAccountsHtml()}
        </div>
      </div>
    </section>
  </div>`;

  const form = app.querySelector('#login-form');
  const emailInput = app.querySelector('#login-email');
  const passwordInput = app.querySelector('#login-password');
  const errorBox = app.querySelector('#login-error');
  const submitBtn = app.querySelector('#login-submit');
  const pwToggle = app.querySelector('#pw-toggle');
  const demoButtons = [...app.querySelectorAll('[data-demo-email]')];

  pwToggle.addEventListener('click', () => {
    const show = passwordInput.type === 'password';
    passwordInput.type = show ? 'text' : 'password';
    pwToggle.textContent = show ? 'Hide' : 'Show';
    pwToggle.setAttribute('aria-label', show ? 'Hide password' : 'Show password');
    pwToggle.setAttribute('aria-pressed', String(show));
    passwordInput.focus();
  });

  const setDemoBusy = (busy) => {
    demoButtons.forEach((b) => { b.disabled = busy; });
  };

  const doLogin = async (email, password, fromDemo = false) => {
    showFormError(errorBox, '');
    submitBtn.disabled = true;
    setDemoBusy(true);
    setBusy(submitBtn, true, 'Signing in…');
    try {
      const res = await post('/api/auth/login', { email, password });
      ctx.onLogin(res.user);
    } catch (err) {
      showFormError(errorBox, err.message || 'Sign in failed. Please try again.');
      passwordInput.value = '';
      if (!fromDemo) passwordInput.focus();
    } finally {
      setBusy(submitBtn, false);
      submitBtn.disabled = false;
      setDemoBusy(false);
    }
  };

  form.addEventListener('submit', (e) => {
    e.preventDefault();
    const email = emailInput.value.trim().toLowerCase();
    const password = passwordInput.value;
    if (!email) { showFormError(errorBox, 'Please enter your email address.'); emailInput.focus(); return; }
    if (!password) { showFormError(errorBox, 'Please enter your password.'); passwordInput.focus(); return; }
    doLogin(email, password);
  });

  demoButtons.forEach((btn) => {
    btn.addEventListener('click', () => {
      const email = btn.dataset.demoEmail;
      emailInput.value = email;
      passwordInput.value = 'demo1234';
      doLogin(email, 'demo1234', true);
    });
  });

  // Do not auto-focus on touch-sized screens; harmless on desktop.
  emailInput.focus({ preventScroll: true });
}

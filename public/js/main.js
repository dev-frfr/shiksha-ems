// Shiksha EMS — boot, hash router, session handling and shared page context.
import { get, post } from './api.js';
import { pageLoading, errorState, closeModal, toast } from './ui.js';
import { renderShell } from './layout.js';
import { renderLogin } from './pages/login.js';
import * as dashboard from './pages/dashboard.js';
import * as students from './pages/students.js';
import * as staff from './pages/staff.js';
import * as attendance from './pages/attendance.js';
import * as timetable from './pages/timetable.js';
import * as homework from './pages/homework.js';
import * as exams from './pages/exams.js';
import * as fees from './pages/fees.js';
import * as finance from './pages/finance.js';
import * as library from './pages/library.js';
import * as transport from './pages/transport.js';
import * as notices from './pages/notices.js';
import * as messages from './pages/messages.js';
import * as iemis from './pages/iemis.js';
import * as audit from './pages/audit.js';
import * as settings from './pages/settings.js';

const app = document.getElementById('app');

const state = { user: null, meta: null, classesCache: null };
let renderSeq = 0;

const ALL = ['admin', 'teacher', 'accountant', 'parent'];

const ROUTES = [
  { name: 'dashboard', re: /^\/dashboard$/, roles: ['admin', 'teacher', 'accountant'], section: 'School workspace', title: 'Dashboard', page: dashboard.renderSchool },
  { name: 'home', re: /^\/home$/, roles: ['parent'], section: 'Family portal', title: 'Overview', page: dashboard.renderParent },
  { name: 'students', re: /^\/students$/, roles: ['admin', 'teacher'], section: 'Students', title: 'Students', page: students.renderList },
  { name: 'student-profile', re: /^\/students\/(\d+)$/, roles: ['admin', 'teacher'], active: 'students', section: 'Students', title: 'Student profile', page: students.renderProfile },
  { name: 'report-card', re: /^\/report-card$/, roles: ['parent'], active: 'report-card', section: 'Family portal', title: 'Report card', page: students.renderParentReportCard },
  { name: 'staff', re: /^\/staff$/, roles: ['admin', 'teacher', 'accountant'], section: 'Staff', title: 'Staff', page: staff.renderPage },
  { name: 'attendance', re: /^\/attendance$/, roles: ['admin', 'teacher'], section: 'Attendance', title: 'Attendance', page: attendance.renderPage },
  { name: 'timetable', re: /^\/timetable$/, roles: ALL, section: 'Timetable', title: 'Timetable', page: timetable.renderPage },
  { name: 'homework', re: /^\/homework$/, roles: ALL, section: 'Homework', title: 'Homework', page: homework.renderPage },
  { name: 'exams', re: /^\/exams$/, roles: ['admin', 'teacher'], section: 'Exams & results', title: 'Exams & results', page: exams.renderPage },
  { name: 'fees', re: /^\/fees$/, roles: ['admin', 'accountant', 'parent'], section: 'Fees & receipts', title: 'Fees & receipts', page: fees.renderPage },
  { name: 'finance', re: /^\/finance$/, roles: ['admin', 'accountant'], section: 'Finance', title: 'Finance', page: finance.renderPage },
  { name: 'library', re: /^\/library$/, roles: ['admin', 'teacher', 'accountant'], section: 'Library', title: 'Library', page: library.renderPage },
  { name: 'transport', re: /^\/transport$/, roles: ALL, section: 'Transport', title: 'Transport', page: transport.renderPage },
  { name: 'notices', re: /^\/notices$/, roles: ALL, section: 'Notices', title: 'Notices', page: notices.renderPage },
  { name: 'messages', re: /^\/messages$/, roles: ALL, section: 'Messages', title: 'Messages', page: messages.renderPage },
  { name: 'iemis', re: /^\/iemis$/, roles: ['admin'], section: 'IEMIS export', title: 'IEMIS export', page: iemis.renderPage },
  { name: 'audit', re: /^\/audit$/, roles: ['admin'], section: 'Activity log', title: 'Activity log', page: audit.renderPage },
  { name: 'settings', re: /^\/settings$/, roles: ALL, section: 'School settings', title: 'School settings', page: settings.renderPage }
];

function defaultHash(role) {
  if (role === 'parent') return '#/home';
  return '#/dashboard';
}

function parseHash() {
  const raw = location.hash.startsWith('#/') ? location.hash.slice(1) : '';
  if (!raw) return { path: '', query: new URLSearchParams() };
  const idx = raw.indexOf('?');
  const path = idx === -1 ? raw : raw.slice(0, idx);
  const query = new URLSearchParams(idx === -1 ? '' : raw.slice(idx + 1));
  return { path, query };
}

function matchRoute(path) {
  for (const route of ROUTES) {
    const m = route.re.exec(path || '');
    if (m) return { ...route, params: m.slice(1) };
  }
  return null;
}

const ctx = {
  get user() { return state.user; },
  get meta() { return state.meta; },
  onLogin(user) { handleLogin(user); },
  navigate(hash) {
    if (location.hash === hash) renderRoute();
    else location.hash = hash;
  },
  refresh() { return renderRoute(); },
  invalidateClasses() { state.classesCache = null; },
  async classes(force = false) {
    if (!state.classesCache || force) {
      const d = await get('/api/dashboard');
      state.classesCache = Array.isArray(d.classes) ? d.classes : [];
    }
    return state.classesCache;
  },
  async subjects(grade) {
    const d = await get(`/api/subjects${grade ? `?grade=${encodeURIComponent(grade)}` : ''}`);
    return Array.isArray(d && d.data) ? d.data : [];
  },
  async staffList() {
    const d = await get('/api/staff');
    return Array.isArray(d && d.data) ? d.data : [];
  },
  updateSchool(school) {
    if (!school) return;
    state.user = { ...state.user, school: { ...(state.user.school || {}), ...school } };
  },
  rememberClasses(list) {
    if (Array.isArray(list) && list.length) {
      state.classesCache = list.map((c) => ({
        id: c.id, name: c.name, grade: c.grade, section: c.section, shift: c.shift,
        room: c.room, students: c.students, attendance_rate: c.attendance_rate, today: c.today
      }));
    }
  },
  toast
};

async function renderRoute() {
  if (!state.user) return;
  closeModal();
  const parsed = parseHash();
  let route = matchRoute(parsed.path);
  const fallbackPath = defaultHash(state.user.role).slice(1);

  if (!route || !route.roles.includes(state.user.role)) {
    history.replaceState(null, '', `${location.pathname}${location.search}${defaultHash(state.user.role)}`);
    route = matchRoute(fallbackPath);
  }
  const query = parsed.path && route.re.test(parsed.path) ? parsed.query : new URLSearchParams();
  const seq = ++renderSeq;
  document.title = `${route.title} · Shiksha EMS`;

  const { page } = renderShell(app, {
    user: state.user,
    meta: state.meta,
    active: route.active || route.name,
    section: route.section,
    title: route.title,
    onSignOut: signOut
  });
  page.innerHTML = pageLoading();

  try {
    await route.page(page, ctx, route.params || [], query);
    if (seq !== renderSeq) return;
    page.focus({ preventScroll: true });
  } catch (err) {
    if (seq !== renderSeq) return;
    if (err && err.status === 401) return;
    page.innerHTML = errorState(err && err.message ? err.message : 'The page could not be loaded.');
    page.querySelector('[data-reload]')?.addEventListener('click', () => renderRoute());
  }
}

function handleLogin(user) {
  state.user = user;
  state.classesCache = null;
  const { path } = parseHash();
  const match = matchRoute(path);
  const target = match && match.roles.includes(user.role) && location.hash.startsWith('#/')
    ? location.hash
    : defaultHash(user.role);
  history.replaceState(null, '', `${location.pathname}${location.search}${target}`);
  renderRoute();
}

async function signOut() {
  try { await post('/api/auth/logout', {}); } catch { /* session may already be gone */ }
  state.user = null;
  state.classesCache = null;
  closeModal();
  document.title = 'Shiksha EMS — Nepal school management';
  history.replaceState(null, '', `${location.pathname}${location.search}`);
  renderLogin(app, ctx);
}

function handleUnauthorized() {
  if (!state.user) return;
  state.user = null;
  state.classesCache = null;
  closeModal();
  document.title = 'Shiksha EMS — Nepal school management';
  history.replaceState(null, '', `${location.pathname}${location.search}`);
  renderLogin(app, ctx, { notice: 'Your session expired or was signed out elsewhere. Please sign in again.' });
}

function attachGlobalListeners() {
  const skip = document.querySelector('.skip-link');
  skip?.addEventListener('click', (e) => {
    e.preventDefault();
    const main = document.getElementById('main');
    if (main) { main.focus(); main.scrollIntoView({ block: 'start' }); }
  });

  window.addEventListener('hashchange', () => {
    if (!state.user) return;
    if (!location.hash.startsWith('#/')) {
      history.replaceState(null, '', `${location.pathname}${location.search}${defaultHash(state.user.role)}`);
    }
    renderRoute();
  });

  window.addEventListener('shiksha:unauthorized', handleUnauthorized);

  app.addEventListener('click', (e) => {
    const row = e.target.closest('tr[data-href]');
    if (!row) return;
    if (e.target.closest('a, button, input, select, textarea, label')) return;
    location.hash = row.dataset.href;
  });
}

async function boot() {
  attachGlobalListeners();
  try {
    const me = await get('/api/auth/me');
    state.meta = me.meta;
    state.user = me.user || null;
  } catch (err) {
    app.innerHTML = errorState('Could not reach the Shiksha EMS server. Make sure the server is running, then reload.');
    app.querySelector('.error-state')?.classList.add('page');
    app.querySelector('[data-reload]')?.addEventListener('click', () => location.reload());
    return;
  }
  if (state.user) renderRoute();
  else renderLogin(app, ctx);
}

boot();

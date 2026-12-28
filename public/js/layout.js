// Shiksha EMS — application shell: sidebar navigation, topbar and page container.
import { esc, initials, avatarTone, ROLE_LABELS } from './api.js';
import { icon, brandMark } from './ui.js';

const NAV_BY_ROLE = {
  admin: {
    label: 'School workspace',
    items: [
      { key: 'dashboard', label: 'Dashboard', href: '#/dashboard', icon: 'grid' },
      { key: 'students', label: 'Students', href: '#/students', icon: 'users' },
      { key: 'staff', label: 'Staff', href: '#/staff', icon: 'staff' },
      { key: 'attendance', label: 'Attendance', href: '#/attendance', icon: 'clipboard' },
      { key: 'timetable', label: 'Timetable', href: '#/timetable', icon: 'calendar' },
      { key: 'homework', label: 'Homework', href: '#/homework', icon: 'notebook' },
      { key: 'exams', label: 'Exams & results', href: '#/exams', icon: 'book' },
      { key: 'fees', label: 'Fees & receipts', href: '#/fees', icon: 'wallet' },
      { key: 'finance', label: 'Finance', href: '#/finance', icon: 'receipt' },
      { key: 'library', label: 'Library', href: '#/library', icon: 'library' },
      { key: 'transport', label: 'Transport', href: '#/transport', icon: 'bus' },
      { key: 'notices', label: 'Notices', href: '#/notices', icon: 'megaphone' },
      { key: 'messages', label: 'Messages', href: '#/messages', icon: 'chat' },
      { key: 'iemis', label: 'IEMIS export', href: '#/iemis', icon: 'file' },
      { key: 'audit', label: 'Activity log', href: '#/audit', icon: 'activity' },
      { key: 'settings', label: 'School settings', href: '#/settings', icon: 'settings' }
    ]
  },
  teacher: {
    label: 'Teaching workspace',
    items: [
      { key: 'dashboard', label: 'Dashboard', href: '#/dashboard', icon: 'grid' },
      { key: 'students', label: 'Students', href: '#/students', icon: 'users' },
      { key: 'attendance', label: 'Attendance', href: '#/attendance', icon: 'clipboard' },
      { key: 'timetable', label: 'Timetable', href: '#/timetable', icon: 'calendar' },
      { key: 'homework', label: 'Homework', href: '#/homework', icon: 'notebook' },
      { key: 'exams', label: 'Exams & results', href: '#/exams', icon: 'book' },
      { key: 'library', label: 'Library', href: '#/library', icon: 'library' },
      { key: 'transport', label: 'Transport', href: '#/transport', icon: 'bus' },
      { key: 'notices', label: 'Notices', href: '#/notices', icon: 'megaphone' },
      { key: 'messages', label: 'Messages', href: '#/messages', icon: 'chat' }
    ]
  },
  accountant: {
    label: 'Accounts workspace',
    items: [
      { key: 'dashboard', label: 'Dashboard', href: '#/dashboard', icon: 'grid' },
      { key: 'fees', label: 'Fees & receipts', href: '#/fees', icon: 'wallet' },
      { key: 'finance', label: 'Finance', href: '#/finance', icon: 'receipt' },
      { key: 'library', label: 'Library', href: '#/library', icon: 'library' },
      { key: 'transport', label: 'Transport', href: '#/transport', icon: 'bus' },
      { key: 'notices', label: 'Notices', href: '#/notices', icon: 'megaphone' },
      { key: 'messages', label: 'Messages', href: '#/messages', icon: 'chat' }
    ]
  },
  parent: {
    label: 'Family portal',
    items: [
      { key: 'home', label: 'Overview', href: '#/home', icon: 'home' },
      { key: 'report-card', label: 'Report card', href: '#/report-card', icon: 'fileCheck' },
      { key: 'fees', label: 'Fees & receipts', href: '#/fees', icon: 'wallet' },
      { key: 'homework', label: 'Homework', href: '#/homework', icon: 'notebook' },
      { key: 'timetable', label: 'Timetable', href: '#/timetable', icon: 'calendar' },
      { key: 'notices', label: 'Notices', href: '#/notices', icon: 'megaphone' },
      { key: 'messages', label: 'Messages', href: '#/messages', icon: 'chat' }
    ]
  }
};

const SCHOOL_TYPE_LABELS = { community: 'Community school', institutional: 'Institutional school' };

function sidebarCard(user, meta) {
  const school = user.school || {};
  return `<div class="sidebar__card">
    <strong>${esc(school.name || 'School workspace')}</strong>
    <span>${esc(school.name_np || '')}${school.name_np ? ' · ' : ''}Ward ${esc(school.ward ?? '—')}, ${esc(school.palika || '')}</span>
    <div class="chip-set">
      <span class="badge badge--dark">${esc(SCHOOL_TYPE_LABELS[school.type] || 'School')}</span>
      <span class="badge badge--dark">AY ${esc(meta.bs_year)} BS</span>
    </div>
  </div>`;
}

function navHtml(user, active) {
  const cfg = NAV_BY_ROLE[user.role] || NAV_BY_ROLE.parent;
  const items = cfg.items.map((item) => `
    <a class="nav__item${item.key === active ? ' is-active' : ''}" href="${item.href}"${item.key === active ? ' aria-current="page"' : ''}>
      ${icon(item.icon, 18)}<span>${esc(item.label)}</span>
    </a>`).join('');
  return `<div class="nav__label">${esc(cfg.label)}</div>${items}`;
}

/**
 * Render the authenticated app shell into the #app container.
 * @returns {{ page: HTMLElement, closeNav: () => void }}
 */
export function renderShell(app, { user, meta, active, section, title, onSignOut }) {
  const dateLine = meta
    ? `${meta.today_bs_short} BS · ${meta.weekday_en}`
    : '';
  const dateSub = meta ? `${meta.weekday_np} · ${meta.today_bs_np}` : '';

  app.innerHTML = `
  <div class="shell" id="shell">
    <aside class="sidebar" id="sidebar" aria-label="Main navigation">
      <a class="sidebar__brand" href="${(NAV_BY_ROLE[user.role] || NAV_BY_ROLE.parent).items[0].href}" style="text-decoration:none">
        ${brandMark(38)}
        <div>
          <div class="sidebar__name">Shiksha EMS</div>
          <div class="sidebar__np np">शिक्षा व्यवस्थापन प्रणाली</div>
        </div>
      </a>
      ${sidebarCard(user, meta || {})}
      <nav class="nav" aria-label="${esc(section || 'Sections')}">
        ${navHtml(user, active)}
      </nav>
      <div class="sidebar__user">
        <span class="avatar avatar--sm ${avatarTone(user.name)}">${esc(initials(user.name))}</span>
        <div class="sidebar__user-info">
          <strong>${esc(user.name)}</strong>
          <span>${esc(ROLE_LABELS[user.role] || user.role)}</span>
        </div>
        <button class="icon-btn icon-btn--light" type="button" data-signout aria-label="Sign out" title="Sign out">${icon('logout', 18)}</button>
      </div>
    </aside>
    <div class="nav-scrim" data-nav-close></div>
    <main class="main" id="main" tabindex="-1">
      <header class="topbar">
        <button class="icon-btn icon-btn--box topbar__menu" type="button" data-nav-open aria-label="Open navigation" aria-controls="sidebar" aria-expanded="false">${icon('menu', 20)}</button>
        <div class="topbar__crumb">
          <span class="crumb-section">Shiksha EMS</span>
          <span class="sep crumb-sep">/</span>
          <span class="crumb-section">${esc(section || '')}</span>
          <span class="sep crumb-sep">/</span>
          <strong>${esc(title || '')}</strong>
        </div>
        <div class="topbar__right">
          <div class="date-chip" title="${esc(meta?.today_bs || '')}">
            <span class="date-chip__icon">${icon('calendar', 17)}</span>
            <div>
              <strong>${esc(dateLine)}</strong>
              <small class="np">${esc(dateSub)}</small>
            </div>
          </div>
        </div>
      </header>
      <div id="page"></div>
    </main>
  </div>`;

  const shell = app.querySelector('#shell');
  const page = app.querySelector('#page');
  const menuBtn = app.querySelector('[data-nav-open]');
  const openNav = () => {
    shell.classList.add('nav-open');
    menuBtn?.setAttribute('aria-expanded', 'true');
  };
  const closeNav = () => {
    shell.classList.remove('nav-open');
    menuBtn?.setAttribute('aria-expanded', 'false');
  };
  menuBtn?.addEventListener('click', openNav);
  app.querySelector('[data-nav-close]')?.addEventListener('click', closeNav);
  app.querySelectorAll('.nav__item').forEach((a) => a.addEventListener('click', closeNav));
  app.querySelectorAll('[data-signout]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      btn.disabled = true;
      try { await onSignOut(); } finally { btn.disabled = false; }
    });
  });
  return { page, closeNav };
}

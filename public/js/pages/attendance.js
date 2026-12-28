// Shiksha EMS — daily attendance marking by class and Bikram Sambat date.
import { get, post, esc, plural } from '../api.js';
import { icon, emptyState, toast, options } from '../ui.js';

const STATUSES = [
  { key: 'present', label: 'Present' },
  { key: 'late', label: 'Late' },
  { key: 'absent', label: 'Absent' },
  { key: 'leave', label: 'Leave' }
];
const SHIFT_LABELS = { day: 'Day shift', morning: 'Morning shift' };

function isRealAdDate(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return false;
  const [y, m, d] = s.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === m - 1 && dt.getUTCDate() === d;
}

function shiftDate(dateStr, delta) {
  const d = new Date(`${dateStr}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() + delta);
  return d.toISOString().slice(0, 10);
}

function tabsHtml(isAdmin, active) {
  if (!isAdmin) return '';
  return `<div class="tabs" role="tablist" aria-label="Attendance type">
    <a class="tab${active === 'students' ? ' is-active' : ''}" role="tab" aria-selected="${active === 'students'}" href="#/attendance">Student attendance</a>
    <a class="tab${active === 'staff' ? ' is-active' : ''}" role="tab" aria-selected="${active === 'staff'}" href="#/attendance?tab=staff">Staff attendance</a>
  </div>`;
}

async function renderStaffAttendance(root, ctx, query) {
  const today = ctx.meta.today_ad;
  const dateParam = query.get('date');
  let dateAd = dateParam && isRealAdDate(dateParam) && dateParam <= today ? dateParam : today;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Attendance</div>
        <h1>Staff attendance</h1>
        <p class="page-head__sub">Mark daily attendance for teaching and non-teaching staff. Records are kept by AD date and displayed with the Bikram Sambat equivalent.</p>
      </div>
    </div>
    <div style="margin-bottom:14px">${tabsHtml(true, 'staff')}</div>

    <section class="card card--pad" style="margin-bottom:16px">
      <div class="att-toolbar">
        <div class="field">
          <label for="stf-date">Date (AD)</label>
          <div class="date-nav">
            <button class="icon-btn icon-btn--box" type="button" id="stf-prev" aria-label="Previous day" title="Previous day">${icon('chevronLeft', 18)}</button>
            <input class="input" id="stf-date" type="date" value="${esc(dateAd)}" max="${esc(today)}" aria-describedby="stf-date-meta">
            <button class="icon-btn icon-btn--box" type="button" id="stf-next" aria-label="Next day" title="Next day">${icon('chevronRight', 18)}</button>
          </div>
        </div>
        <div class="field" style="max-width:none;flex:1 1 220px">
          <label>Bikram Sambat date</label>
          <div id="stf-date-meta" class="muted" style="padding:9px 0;font-size:14px">Loading…</div>
        </div>
      </div>
      <div id="stf-notice" style="margin-top:12px"></div>
    </section>

    <div id="stf-content"></div>
  </div>`;

  const dateInput = root.querySelector('#stf-date');
  const prevBtn = root.querySelector('#stf-prev');
  const nextBtn = root.querySelector('#stf-next');
  const metaEl = root.querySelector('#stf-date-meta');
  const noticeEl = root.querySelector('#stf-notice');
  const contentEl = root.querySelector('#stf-content');

  let state = new Map();
  let current = null;
  let saving = false;

  const syncUrl = () => {
    const hash = `#/attendance?tab=staff&date=${dateAd}`;
    if (location.hash !== hash) history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
  };

  const updateRow = (row, sid) => {
    const status = state.get(sid);
    row.classList.toggle('is-absent', status === 'absent');
    row.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.status === status ? 'true' : 'false');
    });
  };

  const counts = () => {
    const c = { present: 0, late: 0, absent: 0, leave: 0, unmarked: 0 };
    for (const s of current.staff) {
      const st = state.get(s.staff_id);
      if (st) c[st] += 1; else c.unmarked += 1;
    }
    return c;
  };

  const updateCounts = () => {
    if (!current) return;
    const c = counts();
    const stats = contentEl.querySelector('#stf-stats');
    if (stats) {
      stats.innerHTML = `<span><strong>${current.staff.length}</strong> staff</span>
        <span>Present <strong>${c.present}</strong></span>
        <span>Late <strong>${c.late}</strong></span>
        <span>Absent <strong>${c.absent}</strong></span>
        <span>Leave <strong>${c.leave}</strong></span>
        <span>Unmarked <strong>${c.unmarked}</strong></span>`;
    }
  };

  const renderRows = () => {
    contentEl.innerHTML = `<div class="att-list" id="stf-list">${current.staff.map((s) => `
      <div class="att-row" data-staff="${s.staff_id}">
        <span class="att-row__no">${esc(s.employee_code || '—')}</span>
        <div class="att-row__who">
          <div class="att-row__name">${esc(s.full_name)}</div>
          <div class="att-row__sub">${esc(s.role_title || '')}${s.department ? ` · ${esc(s.department)}` : ''}</div>
        </div>
        <div class="seg" role="group" aria-label="Attendance status for ${esc(s.full_name)}">
          ${STATUSES.map((st) => `<button class="seg-btn" type="button" data-status="${st.key}" aria-pressed="${state.get(s.staff_id) === st.key ? 'true' : 'false'}">${st.label}</button>`).join('')}
        </div>
      </div>`).join('')}</div>
      <div class="save-bar">
        <div class="save-bar__stats" id="stf-stats"></div>
        <button class="btn btn--ghost btn--sm" type="button" id="stf-all-present" style="color:#fffaf0;border-color:rgba(255,255,255,0.3)">${icon('check', 15)} Mark all present</button>
        <button class="btn btn--ghost btn--sm" type="button" id="stf-clear" style="color:#fffaf0;border-color:rgba(255,255,255,0.3)">Clear</button>
        <button class="btn btn--primary" type="button" id="stf-save">${icon('check', 16)} Save attendance</button>
      </div>`;

    contentEl.querySelector('#stf-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      const row = btn.closest('.att-row');
      const sid = Number(row.dataset.staff);
      const status = btn.dataset.status;
      state.set(sid, state.get(sid) === status ? null : status);
      updateRow(row, sid);
      updateCounts();
    });
    contentEl.querySelector('#stf-all-present').addEventListener('click', () => {
      current.staff.forEach((s) => state.set(s.staff_id, 'present'));
      contentEl.querySelectorAll('.att-row').forEach((row) => updateRow(row, Number(row.dataset.staff)));
      updateCounts();
    });
    contentEl.querySelector('#stf-clear').addEventListener('click', () => {
      current.staff.forEach((s) => state.set(s.staff_id, null));
      contentEl.querySelectorAll('.att-row').forEach((row) => updateRow(row, Number(row.dataset.staff)));
      updateCounts();
    });
    contentEl.querySelector('#stf-save').addEventListener('click', save);
    updateCounts();
  };

  const load = async () => {
    syncUrl();
    nextBtn.disabled = dateAd >= today;
    metaEl.textContent = 'Loading…';
    contentEl.innerHTML = `<div class="card card--pad"><div class="skeleton" style="height:220px"></div></div>`;
    try {
      const data = await get(`/api/staff-attendance?date_ad=${encodeURIComponent(dateAd)}`);
      current = data;
      state = new Map(data.staff.map((s) => [s.staff_id, s.status || null]));
      dateInput.value = data.date_ad;
      dateInput.max = today;
      nextBtn.disabled = data.date_ad >= today;
      metaEl.innerHTML = `<strong>${esc(data.date_bs)}</strong> <span class="np">· ${esc(data.weekday)}</span>`;
      const notices = [];
      if (data.is_saturday) notices.push(`<div class="form-note">${icon('info', 16)}<span><strong>${esc(data.weekday)} is the weekly holiday.</strong> Staff attendance can still be recorded for special duties.</span></div>`);
      if (!data.is_today) notices.push(`<div class="form-note form-note--info">${icon('calendar', 16)}<span>You are editing a past date (<strong>${esc(data.date_ad)}</strong>).</span></div>`);
      noticeEl.innerHTML = notices.join('<div style="height:8px"></div>');
      if (!data.staff.length) {
        contentEl.innerHTML = `<section class="card card--pad">${emptyState('staff', 'No active staff', 'Add staff members from the Staff page, then come back to mark attendance.')}</section>`;
        return;
      }
      renderRows();
    } catch (err) {
      metaEl.textContent = '';
      contentEl.innerHTML = `<section class="card card--pad">${emptyState('alert', 'Could not load staff attendance', err.message || 'Please try again.')}</section>`;
    }
  };

  const save = async () => {
    if (saving || !current) return;
    const records = current.staff
      .filter((s) => state.get(s.staff_id))
      .map((s) => ({ staff_id: s.staff_id, status: state.get(s.staff_id) }));
    if (!records.length) {
      toast('Choose a status for at least one staff member before saving.', 'warn');
      return;
    }
    const saveBtn = contentEl.querySelector('#stf-save');
    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    try {
      const res = await post('/api/staff-attendance', { date_ad: dateAd, records });
      toast(`Saved staff attendance for ${res.saved} ${plural(res.saved, 'staff member')}.`);
      await load();
    } catch (err) {
      toast(err.message || 'Could not save staff attendance.', 'error');
    } finally {
      saving = false;
      const btn = contentEl.querySelector('#stf-save');
      if (btn) { btn.disabled = false; btn.innerHTML = `${icon('check', 16)} Save attendance`; }
    }
  };

  dateInput.addEventListener('change', () => {
    if (!isRealAdDate(dateInput.value)) { dateInput.value = dateAd; return; }
    if (dateInput.value > today) { dateInput.value = dateAd; toast('Attendance cannot be marked for a future date.', 'warn'); return; }
    dateAd = dateInput.value;
    load();
  });
  prevBtn.addEventListener('click', () => { dateAd = shiftDate(dateAd, -1); load(); });
  nextBtn.addEventListener('click', () => { if (dateAd >= today) return; dateAd = shiftDate(dateAd, 1); load(); });

  await load();
}

export async function renderPage(root, ctx, params, query) {
  if (ctx.user.role === 'admin' && query.get('tab') === 'staff') {
    await renderStaffAttendance(root, ctx, query);
    return;
  }
  const classes = await ctx.classes();
  if (!classes.length) {
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="eyebrow">Attendance</div><h1>Attendance</h1></div></div>
      <section class="card card--pad">${emptyState('book', 'No classes found', 'This school has no classes configured yet.')}</section>
    </div>`;
    return;
  }

  const today = ctx.meta.today_ad;
  const classParam = Number(query.get('class'));
  let classId = classes.some((c) => c.id === classParam) ? classParam : classes[0].id;
  const dateParam = query.get('date');
  let dateAd = dateParam && isRealAdDate(dateParam) && dateParam <= today ? dateParam : today;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Attendance</div>
        <h1>Mark daily attendance</h1>
        <p class="page-head__sub">Pick a class and date, then tap a status for each student. Marking a student absent automatically queues a mock SMS alert to the guardian — no duplicate alert is sent if they are already recorded absent.</p>
      </div>
    </div>

    <div style="margin-bottom:14px">${tabsHtml(ctx.user.role === 'admin', 'students')}</div>

    <section class="card card--pad" style="margin-bottom:16px">
      <div class="att-toolbar">
        <div class="field">
          <label for="att-class">Class</label>
          <select id="att-class">${options(classes.map((c) => ({ value: c.id, label: `${c.name} · ${SHIFT_LABELS[c.shift] || c.shift}` })), classId)}</select>
        </div>
        <div class="field">
          <label for="att-date">Date (AD)</label>
          <div class="date-nav">
            <button class="icon-btn icon-btn--box" type="button" id="att-prev" aria-label="Previous day" title="Previous day">${icon('chevronLeft', 18)}</button>
            <input class="input" id="att-date" type="date" value="${esc(dateAd)}" max="${esc(today)}" aria-describedby="att-date-meta">
            <button class="icon-btn icon-btn--box" type="button" id="att-next" aria-label="Next day" title="Next day">${icon('chevronRight', 18)}</button>
          </div>
        </div>
        <div class="field" style="max-width:none;flex:1 1 220px">
          <label>Bikram Sambat date</label>
          <div id="att-date-meta" class="muted" style="padding:9px 0;font-size:14px">Loading…</div>
        </div>
      </div>
      <div id="att-notice" style="margin-top:12px"></div>
    </section>

    <div id="att-content"></div>
  </div>`;

  const classSelect = root.querySelector('#att-class');
  const dateInput = root.querySelector('#att-date');
  const prevBtn = root.querySelector('#att-prev');
  const nextBtn = root.querySelector('#att-next');
  const metaEl = root.querySelector('#att-date-meta');
  const noticeEl = root.querySelector('#att-notice');
  const contentEl = root.querySelector('#att-content');

  /** @type {Map<number, string|null>} */
  let state = new Map();
  let current = null;
  let saving = false;

  const syncUrl = () => {
    const hash = `#/attendance?class=${classId}&date=${dateAd}`;
    if (location.hash !== hash) history.replaceState(null, '', `${location.pathname}${location.search}${hash}`);
  };

  const renderRows = () => {
    contentEl.innerHTML = `<div class="att-list" id="att-list">${current.students.map((s) => `
      <div class="att-row" data-student="${s.student_id}">
        <span class="att-row__no">${esc(s.roll_no ?? '—')}</span>
        <div class="att-row__who">
          <div class="att-row__name">${esc(s.full_name)}</div>
          <div class="att-row__sub">${s.iemis_uid ? `IEMIS ${esc(s.iemis_uid)}` : 'IEMIS UID missing'}</div>
        </div>
        <div class="seg" role="group" aria-label="Attendance status for ${esc(s.full_name)}">
          ${STATUSES.map((st) => `<button class="seg-btn" type="button" data-status="${st.key}" aria-pressed="${state.get(s.student_id) === st.key ? 'true' : 'false'}">${st.label}</button>`).join('')}
        </div>
      </div>`).join('')}</div>
      <div class="save-bar">
        <div class="save-bar__stats" id="att-stats"></div>
        <button class="btn btn--ghost btn--sm" type="button" id="att-all-present" style="color:#fffaf0;border-color:rgba(255,255,255,0.3)">${icon('check', 15)} Mark all present</button>
        <button class="btn btn--ghost btn--sm" type="button" id="att-clear" style="color:#fffaf0;border-color:rgba(255,255,255,0.3)">Clear</button>
        <button class="btn btn--primary" type="button" id="att-save">${icon('check', 16)} Save attendance</button>
      </div>`;

    contentEl.querySelector('#att-list').addEventListener('click', (e) => {
      const btn = e.target.closest('.seg-btn');
      if (!btn) return;
      const row = btn.closest('.att-row');
      const sid = Number(row.dataset.student);
      const status = btn.dataset.status;
      state.set(sid, state.get(sid) === status ? null : status);
      updateRow(row, sid);
      updateCounts();
    });
    contentEl.querySelector('#att-all-present').addEventListener('click', () => {
      current.students.forEach((s) => state.set(s.student_id, 'present'));
      contentEl.querySelectorAll('.att-row').forEach((row) => updateRow(row, Number(row.dataset.student)));
      updateCounts();
    });
    contentEl.querySelector('#att-clear').addEventListener('click', () => {
      current.students.forEach((s) => state.set(s.student_id, null));
      contentEl.querySelectorAll('.att-row').forEach((row) => updateRow(row, Number(row.dataset.student)));
      updateCounts();
    });
    contentEl.querySelector('#att-save').addEventListener('click', save);
    updateCounts();
  };

  const updateRow = (row, sid) => {
    const status = state.get(sid);
    row.classList.toggle('is-absent', status === 'absent');
    row.querySelectorAll('.seg-btn').forEach((btn) => {
      btn.setAttribute('aria-pressed', btn.dataset.status === status ? 'true' : 'false');
    });
  };

  const counts = () => {
    const c = { present: 0, late: 0, absent: 0, leave: 0, unmarked: 0 };
    for (const s of current.students) {
      const st = state.get(s.student_id);
      if (st) c[st] += 1; else c.unmarked += 1;
    }
    return c;
  };

  const updateCounts = () => {
    if (!current) return;
    const c = counts();
    const stats = contentEl.querySelector('#att-stats');
    if (stats) {
      stats.innerHTML = `<span><strong>${current.students.length}</strong> students</span>
        <span>Present <strong>${c.present}</strong></span>
        <span>Late <strong>${c.late}</strong></span>
        <span>Absent <strong>${c.absent}</strong></span>
        <span>Leave <strong>${c.leave}</strong></span>
        <span>Unmarked <strong>${c.unmarked}</strong></span>`;
    }
  };

  const load = async () => {
    syncUrl();
    nextBtn.disabled = dateAd >= today;
    metaEl.textContent = 'Loading…';
    contentEl.innerHTML = `<div class="card card--pad"><div class="skeleton" style="height:220px"></div></div>`;
    try {
      const data = await get(`/api/attendance?class_id=${classId}&date_ad=${encodeURIComponent(dateAd)}`);
      current = data;
      state = new Map(data.students.map((s) => [s.student_id, s.status || null]));

      dateInput.value = data.date_ad;
      dateInput.max = today;
      nextBtn.disabled = data.date_ad >= today;
      metaEl.innerHTML = `<strong>${esc(data.date_bs)}</strong> <span class="np">· ${esc(data.weekday)}</span>`;

      const notices = [];
      if (data.is_saturday) notices.push(`<div class="form-note">${icon('info', 16)}<span><strong>${esc(data.weekday)} is the weekly holiday.</strong> You can still record special classes or exam-day attendance if the school held one.</span></div>`);
      if (!data.is_today) notices.push(`<div class="form-note form-note--info">${icon('calendar', 16)}<span>You are editing a past date (<strong>${esc(data.date_ad)}</strong>). Changes update reports and the 14-day trend immediately.</span></div>`);
      if (data.is_today && data.marked_count === 0 && data.students.length) notices.push(`<div class="form-note form-note--info">${icon('clock', 16)}<span>Nothing has been marked for today yet. Use <strong>Mark all present</strong> and change only the exceptions to save time.</span></div>`);
      noticeEl.innerHTML = notices.join('<div style="height:8px"></div>');

      if (!data.students.length) {
        contentEl.innerHTML = `<section class="card card--pad">${emptyState('users', 'No active students in this class', 'Admit students to this class from the Students page, then come back to mark attendance.')}</section>`;
        return;
      }
      renderRows();
    } catch (err) {
      metaEl.textContent = '';
      contentEl.innerHTML = `<section class="card card--pad">${emptyState('alert', 'Could not load attendance', err.message || 'Please try again.')}</section>`;
    }
  };

  const save = async () => {
    if (saving || !current) return;
    const records = current.students
      .filter((s) => state.get(s.student_id))
      .map((s) => ({ student_id: s.student_id, status: state.get(s.student_id) }));
    if (!records.length) {
      toast('Choose a status for at least one student before saving.', 'warn');
      return;
    }
    const saveBtn = contentEl.querySelector('#att-save');
    saving = true;
    saveBtn.disabled = true;
    saveBtn.textContent = 'Saving…';
    try {
      const res = await post('/api/attendance', { class_id: classId, date_ad: dateAd, records });
      // Reflect the new saved statuses so alerts are not counted twice.
      current.marked_count = records.length;
      const msg = `Saved attendance for ${res.saved} ${plural(res.saved, 'student')}` +
        (res.absence_alerts ? ` · ${res.absence_alerts} ${plural(res.absence_alerts, 'absence alert')} queued to guardians` : '');
      toast(msg);
      await load();
    } catch (err) {
      toast(err.message || 'Could not save attendance.', 'error');
    } finally {
      saving = false;
      const btn = contentEl.querySelector('#att-save');
      if (btn) { btn.disabled = false; btn.innerHTML = `${icon('check', 16)} Save attendance`; }
    }
  };

  classSelect.addEventListener('change', () => {
    classId = Number(classSelect.value);
    load();
  });
  dateInput.addEventListener('change', () => {
    if (!isRealAdDate(dateInput.value)) { dateInput.value = dateAd; return; }
    if (dateInput.value > today) { dateInput.value = dateAd; toast('Attendance cannot be marked for a future date.', 'warn'); return; }
    dateAd = dateInput.value;
    load();
  });
  prevBtn.addEventListener('click', () => {
    dateAd = shiftDate(dateAd, -1);
    load();
  });
  nextBtn.addEventListener('click', () => {
    if (dateAd >= today) return;
    dateAd = shiftDate(dateAd, 1);
    load();
  });

  await load();
}

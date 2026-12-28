// Shiksha EMS — weekly class timetable grid (Sunday to Friday, 6 periods).
import { get, post, del, esc, num } from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, options
} from '../ui.js';

const DAYS = [
  { dow: 0, short: 'Sun', full: 'Sunday' },
  { dow: 1, short: 'Mon', full: 'Monday' },
  { dow: 2, short: 'Tue', full: 'Tuesday' },
  { dow: 3, short: 'Wed', full: 'Wednesday' },
  { dow: 4, short: 'Thu', full: 'Thursday' },
  { dow: 5, short: 'Fri', full: 'Friday' }
];
const SHIFT_LABELS = { day: 'Day shift', morning: 'Morning shift' };
const DAY_NAMES = DAYS.map((d) => d.full);

function slotInner(slot) {
  if (!slot) return '';
  return `<strong>${esc(slot.subject_name)}</strong><small>${esc(slot.subject_code || '')}</small>${slot.teacher_name ? `<span class="tt-slot__teacher">${esc(slot.teacher_name)}</span>` : ''}${slot.room ? `<small>Room ${esc(slot.room)}</small>` : ''}`;
}

async function openSlotModal(ctx, data, day, periodNo, slot, onDone) {
  const period = data.periods.find((p) => p.period_no === periodNo);
  let staff = [];
  try {
    staff = await ctx.staffList();
  } catch { staff = []; }
  const activeStaff = staff.filter((s) => s.status !== 'inactive');
  const subjectOptions = options(
    data.subjects.map((s) => ({ value: s.id, label: `${s.name}${s.code ? ` (${s.code})` : ''}` })),
    slot ? String(slot.subject_id) : '',
    { placeholder: data.subjects.length ? 'Select subject…' : 'No subjects for this grade' }
  );
  const teacherOptions = options(
    activeStaff.map((s) => ({ value: s.id, label: `${s.full_name} · ${s.role_title || s.department}` })),
    slot && slot.teacher_id ? String(slot.teacher_id) : '',
    { placeholder: 'No teacher assigned' }
  );
  const content = `<div class="form-error" id="tt-error" role="alert" hidden></div>
    <form id="tt-form" novalidate>
      <div class="form-note form-note--info" style="margin-bottom:14px">${icon('info', 16)}<span><strong>${esc(DAYS[day].full)}</strong> · Period ${periodNo}${period ? ` · ${esc(period.start_time)}–${esc(period.end_time)}` : ''} · ${esc(data.class_info.name)}</span></div>
      <div class="form-grid">
        <div class="field"><label for="tt-subject">Subject <span class="req">*</span></label>
          <select id="tt-subject" name="subject_id" required>${subjectOptions}</select></div>
        <div class="field"><label for="tt-teacher">Teacher</label>
          <select id="tt-teacher" name="teacher_id">${teacherOptions}</select></div>
        <div class="field"><label for="tt-room">Room</label>
          <input id="tt-room" name="room" maxlength="40" value="${esc(slot?.room || data.class_info.room || '')}" placeholder="e.g. Room 8A"></div>
      </div>
      <div class="hint" style="margin-top:10px">Period times are fixed: ${(data.periods || []).map((p) => `P${p.period_no} ${p.start_time}`).join(' · ')}. Saving replaces whatever is already in this cell.</div>
    </form>`;
  const clearBtn = slot
    ? `<button class="btn btn--ghost" type="button" data-clear style="margin-right:auto;color:var(--crimson);border-color:#ecc5c0">${icon('close', 15)} Remove period</button>`
    : '';
  const footer = `${clearBtn}<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="tt-form" id="tt-submit">${icon('check', 16)} ${slot ? 'Update period' : 'Save period'}</button>`;

  openModal({
    title: slot ? 'Edit timetable period' : 'Add timetable period',
    eyebrow: data.class_info.name,
    size: 'md',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#tt-form');
      const errorBox = el.querySelector('#tt-error');
      const submitBtn = el.querySelector('#tt-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      el.querySelector('[data-clear]')?.addEventListener('click', async () => {
        if (!slot) return;
        setBusy(el.querySelector('[data-clear]'), true, 'Removing…');
        try {
          await del(`/api/timetable/${slot.id}`);
          close();
          toast(`Removed ${slot.subject_name} from ${DAYS[day].full}, period ${periodNo}.`);
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not remove the period.');
          const btn = el.querySelector('[data-clear]');
          if (btn) { btn.disabled = false; btn.innerHTML = `${icon('close', 15)} Remove period`; }
        }
      });
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        if (!val('subject_id')) { showFormError(errorBox, 'Please choose a subject for this period.'); el.querySelector('#tt-subject').focus(); return; }
        const payload = {
          class_id: data.class_id,
          day_of_week: day,
          period_no: periodNo,
          subject_id: Number(val('subject_id')),
          teacher_id: val('teacher_id') ? Number(val('teacher_id')) : null,
          room: val('room')
        };
        setBusy(submitBtn, true, 'Saving…');
        try {
          await post('/api/timetable', payload);
          close();
          toast(`${DAYS[day].short} period ${periodNo} saved.`);
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not save the timetable period.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx, params, query) {
  const role = ctx.user.role;
  const isParent = role === 'parent';
  const isAdmin = role === 'admin';
  const classes = isParent ? [] : await ctx.classes();

  if (!isParent && !classes.length) {
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="eyebrow">Timetable</div><h1>Class timetable</h1></div></div>
      <section class="card card--pad">${emptyState('calendar', 'No classes found', 'This school has no classes configured yet.')}</section>
    </div>`;
    return;
  }

  const qClass = Number(query.get('class'));
  const classId = classes.some((c) => c.id === qClass) ? qClass : (classes[0] ? classes[0].id : null);
  const data = await get(isParent ? '/api/timetable' : `/api/timetable?class_id=${classId}`);
  const info = data.class_info || {};
  const periods = data.periods || [];
  const slots = data.slots || [];
  const slotMap = new Map(slots.map((s) => [`${s.day_of_week}-${s.period_no}`, s]));

  const classSelect = !isParent && classes.length
    ? `<div class="field" style="min-width:220px;max-width:300px">
        <label for="tt-class">Class</label>
        <select id="tt-class">${options(classes.map((c) => ({ value: c.id, label: `${c.name} · ${SHIFT_LABELS[c.shift] || c.shift}` })), classId)}</select>
      </div>`
    : '';

  const headerCells = DAYS.map((d) => `<th>${esc(d.short)}</th>`).join('');
  const rows = periods.map((p) => {
    const cells = DAYS.map((d) => {
      const slot = slotMap.get(`${d.dow}-${p.period_no}`);
      if (isAdmin) {
        return `<td><button class="tt-slot${slot ? '' : ' tt-slot--empty'}" type="button" data-day="${d.dow}" data-period="${p.period_no}" aria-label="${esc(`${d.full} period ${p.period_no}: ${slot ? slot.subject_name : 'add period'}`)}">${slot ? slotInner(slot) : '+ Add'}</button></td>`;
      }
      return `<td>${slot ? `<div class="tt-slot">${slotInner(slot)}</div>` : '<div class="tt-slot tt-slot--empty">—</div>'}</td>`;
    }).join('');
    return `<tr>
      <td><div class="tt-period"><strong>Period ${p.period_no}</strong><small>${esc(p.start_time)}–${esc(p.end_time)}</small></div></td>
      ${cells}
    </tr>`;
  }).join('');

  const subjectCount = new Set(slots.map((s) => s.subject_id)).size;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Timetable</div>
        <h1>${isParent ? 'Class timetable' : 'Weekly timetable'}</h1>
        <p class="page-head__sub">${isParent
          ? `${esc(info.name || 'Your child’s class')} · Sunday to Friday, six periods a day.`
          : `Sunday to Friday, six periods a day. ${isAdmin ? 'Click any cell to add, change or remove a period.' : 'View-only — the school admin maintains the timetable.'}`}</p>
      </div>
      <div class="page-head__actions">${classSelect}</div>
    </div>

    <section class="card card--pad" style="margin-bottom:16px">
      <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;justify-content:space-between">
        <div style="display:flex;flex-wrap:wrap;gap:6px;align-items:center">
          <span class="tag tag--green">${icon('book', 13)} ${esc(info.name || 'Class')}</span>
          ${info.shift ? `<span class="tag">${esc(SHIFT_LABELS[info.shift] || info.shift)}</span>` : ''}
          ${info.room ? `<span class="tag">Room ${esc(info.room)}</span>` : ''}
          <span class="tag">${num(slots.length)} ${slots.length === 1 ? 'period' : 'periods'} set</span>
          <span class="tag">${num(subjectCount)} ${subjectCount === 1 ? 'subject' : 'subjects'}</span>
        </div>
        <span class="muted small">${num(slots.length)} of ${num(periods.length * DAYS.length)} cells filled</span>
      </div>
    </section>

    ${slots.length || isAdmin
      ? `<section class="card card--pad">
          <div class="table-wrap" style="border-radius:13px">
            <table class="tt-table">
              <thead><tr><th>Period</th>${headerCells}</tr></thead>
              <tbody id="tt-body">${rows}</tbody>
            </table>
          </div>
          ${isAdmin ? `<div class="hint" style="margin-top:10px">Each class shares the same 6-period bell schedule: ${periods.map((p) => `${p.start_time}–${p.end_time}`).join(', ')}. Subjects listed are those configured for ${esc(info.name || 'this class')}.</div>` : ''}
        </section>`
      : `<section class="card card--pad">${emptyState('calendar', 'No timetable published yet', 'Periods added by the school admin will appear here.')}</section>`}
  </div>`;

  root.querySelector('#tt-class')?.addEventListener('change', (e) => {
    location.hash = `#/timetable?class=${encodeURIComponent(e.target.value)}`;
  });

  if (isAdmin) {
    root.querySelector('#tt-body')?.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-day]');
      if (!btn) return;
      const day = Number(btn.dataset.day);
      const periodNo = Number(btn.dataset.period);
      const slot = slotMap.get(`${day}-${periodNo}`) || null;
      openSlotModal(ctx, data, day, periodNo, slot, () => ctx.refresh());
    });
  }
}

export { DAY_NAMES };

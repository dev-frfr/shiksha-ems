// Shiksha EMS — class homework assignments (teachers publish, guardians view).
import { get, post, patch, esc, num, plural } from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, options
} from '../ui.js';

const STATUS_BADGE = {
  open: '<span class="badge badge--present">Open</span>',
  closed: '<span class="badge badge--muted">Closed</span>'
};

function homeworkBadge(h) {
  if (h.status === 'closed') return STATUS_BADGE.closed;
  if (h.is_overdue) return '<span class="badge badge--overdue">Overdue</span>';
  return STATUS_BADGE.open;
}

function homeworkItem(h, canManage) {
  return `<div class="hw-item">
    <div class="hw-item__head">
      <span class="hw-item__title">${esc(h.title)}</span>
      ${homeworkBadge(h)}
      <span class="tag tag--green">${esc(h.class_name || 'Class')}</span>
      <span class="tag">${esc(h.subject_name || 'Subject')}</span>
    </div>
    <div class="hw-item__meta">
      <span>${icon('calendar', 13)} Assigned ${esc(h.assigned_date_bs || '—')} BS</span>
      <span>· Due <strong>${esc(h.due_date_bs || '—')} BS</strong>${h.is_overdue ? ' · past due' : ''}</span>
      ${h.teacher_name ? `<span>· ${esc(h.teacher_name)}</span>` : ''}
    </div>
    <div class="hw-item__body">${esc(h.description || '')}</div>
    ${canManage && h.status === 'open'
      ? `<div class="hw-item__actions"><button class="btn btn--soft btn--sm" type="button" data-close-hw="${h.id}">${icon('check', 14)} Mark as closed</button></div>`
      : ''}
  </div>`;
}

async function openHomeworkModal(ctx, classes, initialClassId, onDone) {
  const classOptions = options(
    classes.map((c) => ({ value: c.id, label: c.name })),
    initialClassId || '',
    { placeholder: 'Select class…' }
  );
  const todayBs = (ctx.meta && ctx.meta.today_bs_iso) || '';
  const content = `<div class="form-error" id="hw-error" role="alert" hidden></div>
    <form id="hw-form" novalidate>
      <div class="form-grid">
        <div class="field span-2"><label for="hw-title">Title <span class="req">*</span></label>
          <input id="hw-title" name="title" maxlength="140" autocomplete="off" required placeholder="e.g. Algebra worksheet — Chapter 4"></div>
        <div class="field"><label for="hw-class">Class <span class="req">*</span></label>
          <select id="hw-class" name="class_id" required>${classOptions}</select></div>
        <div class="field"><label for="hw-subject">Subject <span class="req">*</span></label>
          <select id="hw-subject" name="subject_id" required><option value="">Select class first…</option></select></div>
        <div class="field"><label for="hw-assigned">Assigned date (BS)</label>
          <input id="hw-assigned" name="assigned_date_bs" maxlength="10" inputmode="numeric" value="${esc(todayBs)}" placeholder="2083-09-13"></div>
        <div class="field"><label for="hw-due">Due date (BS) <span class="req">*</span></label>
          <input id="hw-due" name="due_date_bs" maxlength="10" inputmode="numeric" required placeholder="2083-09-18"></div>
        <div class="field span-2"><label for="hw-desc">Description <span class="req">*</span></label>
          <textarea id="hw-desc" name="description" maxlength="1500" required placeholder="Explain what students need to do, which pages or exercises, and what to bring to class."></textarea></div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Open homework is visible to guardians in the family portal as soon as it is saved. Mark it closed once the due date has passed.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="hw-form" id="hw-submit">${icon('plus', 16)} Assign homework</button>`;

  openModal({
    title: 'Assign homework',
    eyebrow: 'Homework',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#hw-form');
      const errorBox = el.querySelector('#hw-error');
      const submitBtn = el.querySelector('#hw-submit');
      const classSel = el.querySelector('#hw-class');
      const subjectSel = el.querySelector('#hw-subject');
      el.querySelector('[data-cancel]').addEventListener('click', close);

      const loadSubjects = async () => {
        const cid = Number(classSel.value);
        const cls = classes.find((c) => c.id === cid);
        if (!cls) { subjectSel.innerHTML = '<option value="">Select class first…</option>'; return; }
        subjectSel.innerHTML = '<option value="">Loading subjects…</option>';
        try {
          const subjects = await ctx.subjects(cls.grade);
          subjectSel.innerHTML = options(
            subjects.map((s) => ({ value: s.id, label: `${s.name}${s.code ? ` (${s.code})` : ''}` })),
            '',
            { placeholder: subjects.length ? 'Select subject…' : 'No subjects for this grade' }
          );
        } catch (err) {
          subjectSel.innerHTML = '<option value="">Could not load subjects</option>';
        }
      };
      classSel.addEventListener('change', loadSubjects);
      if (classSel.value) loadSubjects();

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        const title = val('title');
        const description = val('description');
        const dueDateBs = val('due_date_bs');
        if (!title) { showFormError(errorBox, 'Please enter a title for the homework.'); el.querySelector('#hw-title').focus(); return; }
        if (!val('class_id')) { showFormError(errorBox, 'Please select the class.'); classSel.focus(); return; }
        if (!val('subject_id')) { showFormError(errorBox, 'Please select a subject.'); subjectSel.focus(); return; }
        if (!/^\d{4}-\d{2}-\d{2}$/.test(dueDateBs)) { showFormError(errorBox, 'Due date (BS) must look like 2083-09-18.'); el.querySelector('#hw-due').focus(); return; }
        if (!description) { showFormError(errorBox, 'Please describe the homework for students.'); el.querySelector('#hw-desc').focus(); return; }
        setBusy(submitBtn, true, 'Assigning…');
        try {
          await post('/api/homework', {
            title,
            description,
            class_id: Number(val('class_id')),
            subject_id: Number(val('subject_id')),
            assigned_date_bs: val('assigned_date_bs'),
            due_date_bs: dueDateBs
          });
          close();
          toast(`Homework “${title}” assigned.`);
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not assign the homework.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx, params, query) {
  const role = ctx.user.role;
  const isParent = role === 'parent';
  const canManage = role === 'admin' || role === 'teacher';
  const classes = isParent ? [] : await ctx.classes();
  if (!isParent && role !== 'accountant' && !classes.length) {
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="eyebrow">Homework</div><h1>Homework</h1></div></div>
      <section class="card card--pad">${emptyState('notebook', 'No classes found', 'This school has no classes configured yet.')}</section>
    </div>`;
    return;
  }

  const qStatus = query.get('status');
  const statusFilter = ['open', 'closed', 'all'].includes(qStatus) ? qStatus : 'open';
  const qClass = Number(query.get('class'));
  const classFilter = classes.some((c) => c.id === qClass) ? qClass : '';

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Homework</div>
        <h1>Homework</h1>
        <p class="page-head__sub">${isParent
          ? 'Homework assigned to your child’s class. Check the due date (BS) and help your child complete each task on time.'
          : canManage
            ? 'Assign homework to a class and subject, and review what is open or past due. Guardians see new homework as soon as it is saved.'
            : 'Review homework assigned to each class and subject, and see what is still open or overdue.'}</p>
      </div>
      <div class="page-head__actions">
        ${canManage ? `<button class="btn btn--primary" type="button" id="hw-new-btn">${icon('plus', 16)} Assign homework</button>` : ''}
      </div>
    </div>

    <section class="card card--pad" style="margin-bottom:16px">
      <div class="filters" style="margin-bottom:0">
        ${!isParent && classes.length ? `<div class="field">
          <label for="hw-f-class">Class</label>
          <select id="hw-f-class">${options(classes.map((c) => ({ value: c.id, label: c.name })), classFilter, { placeholder: 'All classes' })}</select>
        </div>` : ''}
        <div class="field">
          <label for="hw-f-status">Status</label>
          <select id="hw-f-status">${options([
            { value: 'open', label: 'Open' }, { value: 'closed', label: 'Closed' }, { value: 'all', label: 'All homework' }
          ], statusFilter)}</select>
        </div>
      </div>
    </section>

    <section class="card card--pad">
      <div class="card__head">
        <div><h2 class="card__title">Assignments</h2><div class="card__sub" id="hw-summary">Loading…</div></div>
      </div>
      <div id="hw-list"><div class="skeleton" style="height:180px"></div></div>
    </section>
  </div>`;

  const listEl = root.querySelector('#hw-list');
  const summaryEl = root.querySelector('#hw-summary');
  const classSel = root.querySelector('#hw-f-class');
  const statusSel = root.querySelector('#hw-f-status');
  let current = [];

  const load = async () => {
    const params2 = new URLSearchParams();
    params2.set('status', statusSel.value);
    if (classSel && classSel.value) params2.set('class_id', classSel.value);
    listEl.innerHTML = '<div class="skeleton" style="height:140px"></div>';
    try {
      const res = await get(`/api/homework?${params2.toString()}`);
      current = res.data || [];
      summaryEl.textContent = `${current.length} ${plural(current.length, 'assignment')}${statusSel.value === 'all' ? '' : ` · ${statusSel.value}`}`;
      if (!current.length) {
        listEl.innerHTML = emptyState('notebook', 'No homework found',
          statusSel.value === 'closed'
            ? 'Homework that has been closed will be listed here.'
            : statusSel.value === 'open'
              ? 'There is no open homework right now. Switch to “All homework” to see closed assignments.'
              : 'Homework assigned to this class will appear here.');
        return;
      }
      listEl.innerHTML = current.map((h) => homeworkItem(h, canManage)).join('');
    } catch (err) {
      summaryEl.textContent = '';
      listEl.innerHTML = emptyState('alert', 'Could not load homework', err.message || 'Please try again.');
    }
  };

  classSel?.addEventListener('change', load);
  statusSel.addEventListener('change', load);

  listEl.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-close-hw]');
    if (!btn) return;
    const id = Number(btn.dataset.closeHw);
    setBusy(btn, true, 'Closing…');
    try {
      await patch(`/api/homework/${id}/close`, {});
      toast('Homework marked as closed.');
      await load();
    } catch (err) {
      toast(err.message || 'Could not close the homework.', 'error');
      setBusy(btn, false);
    }
  });

  root.querySelector('#hw-new-btn')?.addEventListener('click', () => {
    openHomeworkModal(ctx, classes, classSel ? classSel.value : '', load);
  });

  await load();
}

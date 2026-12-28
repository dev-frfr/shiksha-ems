// Shiksha EMS — school notices and circulars (pinned first, audience aware).
import { get, post, patch, del, esc, num, fmtWhen } from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, options, confirmModal
} from '../ui.js';

const FALLBACK_CATEGORIES = ['general', 'exam', 'holiday', 'event', 'ptm'];
const FALLBACK_AUDIENCES = ['all', 'staff', 'students_parents'];
const CATEGORY_LABELS = {
  general: 'General', exam: 'Examination', holiday: 'Holiday', event: 'Event', ptm: 'Parent–teacher meeting'
};
const CATEGORY_TONE = { general: '', exam: 'tag--green', holiday: 'tag--gold', event: 'tag--green', ptm: 'tag--gold' };
const AUDIENCE_LABELS = { all: 'Everyone', staff: 'Staff only', students_parents: 'Students & parents' };
const AUDIENCE_ICON = { all: 'users', staff: 'staff', students_parents: 'home' };
const todayIso = () => new Date().toISOString().slice(0, 10);

function openNoticeModal(ctx, notice, onDone) {
  const isEdit = Boolean(notice);
  const categories = (ctx.meta && ctx.meta.notice_categories) || FALLBACK_CATEGORIES;
  const audiences = (ctx.meta && ctx.meta.notice_audiences) || FALLBACK_AUDIENCES;
  const content = `<div class="form-error" id="nt-error" role="alert" hidden></div>
    <form id="nt-form" novalidate>
      <div class="form-grid">
        <div class="field span-2"><label for="nt-title">Notice title <span class="req">*</span></label>
          <input id="nt-title" name="title" maxlength="160" autocomplete="off" required value="${esc(notice?.title || '')}" placeholder="e.g. Second term examination routine"></div>
        <div class="field"><label for="nt-category">Category <span class="req">*</span></label>
          <select id="nt-category" name="category">${options(categories.map((c) => ({ value: c, label: CATEGORY_LABELS[c] || c })), notice?.category || 'general')}</select></div>
        <div class="field"><label for="nt-audience">Audience <span class="req">*</span></label>
          <select id="nt-audience" name="audience">${options(audiences.map((a) => ({ value: a, label: AUDIENCE_LABELS[a] || a })), notice?.audience || 'all')}</select></div>
        <div class="field"><label for="nt-event">Event date (BS)</label>
          <input id="nt-event" name="event_date_bs" maxlength="10" inputmode="numeric" value="${esc(notice?.event_date_bs || '')}" placeholder="e.g. 2083-09-20 (optional)"></div>
        <div class="field" style="display:flex;align-items:flex-end;padding-bottom:8px">
          <label class="check-row"><input type="checkbox" name="pinned" ${notice?.pinned ? 'checked' : ''}> Pin to top of notice board</label>
        </div>
        <div class="field span-2"><label for="nt-body">Notice body <span class="req">*</span></label>
          <textarea id="nt-body" name="body" maxlength="2000" required style="min-height:150px" placeholder="Write the full notice. Blank lines are kept as written.">${esc(notice?.body || '')}</textarea></div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>“${esc(AUDIENCE_LABELS.students_parents)}” is visible to guardians in the family portal. Notices marked “${esc(AUDIENCE_LABELS.staff)}” are hidden from guardians.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="nt-form" id="nt-submit">${icon(isEdit ? 'check' : 'megaphone', 16)} ${isEdit ? 'Save changes' : 'Publish notice'}</button>`;

  openModal({
    title: isEdit ? 'Edit notice' : 'Publish a notice',
    eyebrow: isEdit ? notice.title : 'Notice board',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#nt-form');
      const errorBox = el.querySelector('#nt-error');
      const submitBtn = el.querySelector('#nt-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        const title = val('title');
        const body = val('body');
        const eventDate = val('event_date_bs');
        if (!title) { showFormError(errorBox, 'Please enter a title for the notice.'); el.querySelector('#nt-title').focus(); return; }
        if (eventDate && !/^\d{4}-\d{2}-\d{2}$/.test(eventDate)) { showFormError(errorBox, 'Event date (BS) must look like 2083-09-20, or leave it blank.'); el.querySelector('#nt-event').focus(); return; }
        if (!body) { showFormError(errorBox, 'Please write the notice body.'); el.querySelector('#nt-body').focus(); return; }
        const payload = {
          title, body, event_date_bs: eventDate,
          category: val('category') || 'general',
          audience: val('audience') || 'all',
          pinned: Boolean(fd.get('pinned'))
        };
        setBusy(submitBtn, true, 'Saving…');
        try {
          if (isEdit) {
            await patch(`/api/notices/${notice.id}`, payload);
            close();
            toast('Notice updated.');
          } else {
            await post('/api/notices', payload);
            close();
            toast('Notice published to the notice board.');
          }
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not save the notice.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx, params, query) {
  const role = ctx.user.role;
  const isAdmin = role === 'admin';
  const isParent = role === 'parent';
  const categories = (ctx.meta && ctx.meta.notice_categories) || FALLBACK_CATEGORIES;
  const qCat = query.get('category');
  const category = categories.includes(qCat) ? qCat : '';

  const res = await get('/api/notices');
  const all = res.data || [];
  const notices = category ? all.filter((n) => n.category === category) : all;
  const pinnedCount = all.filter((n) => n.pinned).length;

  const items = notices.length
    ? notices.map((n) => `<article class="notice-item">
        <div class="notice-item__head">
          ${n.pinned ? `<span class="badge badge--partial">${icon('info', 12)} Pinned</span>` : ''}
          <span class="notice-item__title">${esc(n.title)}</span>
          <span class="tag ${CATEGORY_TONE[n.category] || ''}">${esc(CATEGORY_LABELS[n.category] || n.category)}</span>
          <span class="tag">${icon(AUDIENCE_ICON[n.audience] || 'users', 12)} ${esc(AUDIENCE_LABELS[n.audience] || n.audience)}</span>
        </div>
        <div class="notice-item__foot">
          <span>${icon('calendar', 13)} Published ${n.created_at ? fmtWhen(n.created_at) : '—'}</span>
          ${n.created_by_name ? `<span>· by ${esc(n.created_by_name)}</span>` : ''}
          ${n.event_date_bs ? `<span>· <strong>Event date ${esc(n.event_date_bs)} BS</strong></span>` : ''}
        </div>
        <div class="notice-item__body">${esc(n.body)}</div>
        ${isAdmin ? `<div class="notice-item__actions">
          <button class="btn btn--soft btn--sm" type="button" data-edit-notice="${n.id}">${icon('notebook', 14)} Edit</button>
          <button class="btn btn--ghost btn--sm" type="button" data-pin-notice="${n.id}">${icon(n.pinned ? 'close' : 'plus', 14)} ${n.pinned ? 'Unpin' : 'Pin to top'}</button>
          <button class="btn btn--ghost btn--sm" type="button" data-del-notice="${n.id}" style="color:var(--crimson);border-color:#ecc5c0">${icon('close', 14)} Delete</button>
        </div>` : ''}
      </article>`).join('')
    : emptyState('megaphone', 'No notices yet', isAdmin
      ? 'Publish the first notice to share exams, holidays, events or parent–teacher meetings.'
      : isParent ? 'Notices from the school will appear here.' : 'Notices published by the school admin will appear here.');

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Notices</div>
        <h1>Notice board</h1>
        <p class="page-head__sub">${isAdmin
          ? 'Publish circulars for everyone, staff only, or students and guardians. Pinned notices stay at the top for quick reading.'
          : isParent
            ? 'Notices and circulars from the school. Staff-only notices are not shown in the family portal.'
            : 'School notices and circulars — pinned items appear first, followed by the newest notices.'}</p>
      </div>
      <div class="page-head__actions">
        ${isAdmin ? `<button class="btn btn--primary" type="button" id="nt-new">${icon('plus', 16)} Publish notice</button>` : ''}
      </div>
    </div>

    <section class="card card--pad" style="margin-bottom:16px">
      <div class="filters" style="margin-bottom:0">
        <div class="field">
          <label for="nt-filter">Category</label>
          <select id="nt-filter">${options(categories.map((c) => ({ value: c, label: CATEGORY_LABELS[c] || c })), category, { placeholder: 'All categories' })}</select>
        </div>
        <div class="field" style="flex:1 1 auto;max-width:none;align-self:center">
          <span class="muted small">${num(all.length)} ${all.length === 1 ? 'notice' : 'notices'}${pinnedCount ? ` · ${num(pinnedCount)} pinned` : ''}${category ? ` · filtered to ${esc(CATEGORY_LABELS[category] || category)}` : ''}</span>
        </div>
      </div>
    </section>

    <section class="card card--pad">
      <div class="card__head">
        <div><h2 class="card__title">${category ? `${CATEGORY_LABELS[category] || category} notices` : 'Latest notices'}</h2>
          <div class="card__sub">${notices.length} ${notices.length === 1 ? 'notice' : 'notices'} shown${isParent ? ' · staff-only notices hidden' : ''}</div></div>
      </div>
      ${items}
    </section>
  </div>`;

  root.querySelector('#nt-filter').addEventListener('change', (e) => {
    const value = e.target.value;
    location.hash = value ? `#/notices?category=${encodeURIComponent(value)}` : '#/notices';
  });

  if (!isAdmin) return;

  root.querySelector('#nt-new').addEventListener('click', () => {
    openNoticeModal(ctx, null, () => ctx.refresh());
  });

  root.querySelector('.card--pad:last-child').addEventListener('click', (e) => {
    const editBtn = e.target.closest('[data-edit-notice]');
    if (editBtn) {
      const notice = all.find((n) => n.id === Number(editBtn.dataset.editNotice));
      if (notice) openNoticeModal(ctx, notice, () => ctx.refresh());
      return;
    }
    const pinBtn = e.target.closest('[data-pin-notice]');
    if (pinBtn) {
      const notice = all.find((n) => n.id === Number(pinBtn.dataset.pinNotice));
      if (!notice) return;
      setBusy(pinBtn, true, 'Saving…');
      patch(`/api/notices/${notice.id}`, { pinned: !notice.pinned })
        .then(async () => {
          toast(notice.pinned ? 'Notice unpinned.' : 'Notice pinned to the top.');
          await ctx.refresh();
        })
        .catch((err) => {
          toast(err.message || 'Could not update the notice.', 'error');
          setBusy(pinBtn, false);
        });
      return;
    }
    const delBtn = e.target.closest('[data-del-notice]');
    if (delBtn) {
      const notice = all.find((n) => n.id === Number(delBtn.dataset.delNotice));
      if (!notice) return;
      confirmModal({
        title: 'Delete this notice?',
        message: `“${notice.title}” will be removed from the notice board and the family portal. This cannot be undone.`,
        confirmLabel: 'Delete notice',
        busyLabel: 'Deleting…',
        onConfirm: async () => {
          await del(`/api/notices/${notice.id}`);
          toast('Notice deleted.');
          await ctx.refresh();
        }
      });
    }
  });
}

// Shiksha EMS — school activity log (audit trail).
import { get, esc, fmtWhen, num, plural } from '../api.js';
import { icon, emptyState } from '../ui.js';

function rowsHtml(entries) {
  return entries.map((e) => `<tr>
      <td class="nowrap mono small">${esc(fmtWhen(e.created_at))}</td>
      <td><span class="cell-main">${esc(e.user_name || 'System')}</span></td>
      <td><span class="tag tag--mono">${esc(e.action)}</span></td>
      <td>
        <div>${esc(e.detail || '—')}</div>
        ${e.entity ? `<div class="cell-user__sub">${esc(e.entity)}${e.entity_id ? ` #${esc(e.entity_id)}` : ''}</div>` : ''}
      </td>
    </tr>`).join('');
}

export async function renderPage(root, ctx, params, query) {
  void params;
  void query;
  const res = await get('/api/audit');
  const entries = res.data || [];

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Activity log</div>
        <h1>Activity log</h1>
        <p class="page-head__sub">A record of important actions taken in this school: sign-ins, student admissions, attendance saves, exam and mark changes, fee payments, messages and IEMIS exports. Useful for accountability and for the school's privacy and data-handling obligations.</p>
      </div>
    </div>

    <div class="note-band" style="margin-bottom:18px">
      ${icon('lock', 17)}
      <span><strong>Kept deliberately minimal:</strong> the log stores who did what and when — never passwords, full student records or payment references. The latest 100 entries for ${esc(ctx.user.school ? ctx.user.school.name : 'this school')} are shown here.</span>
    </div>

    <section class="card card--pad">
      <div class="card__head">
        <div>
          <h2 class="card__title">Recorded actions</h2>
          <div class="card__sub" id="audit-count" role="status"></div>
        </div>
        <span class="tag">${icon('activity', 13)} ${num(entries.length)} ${plural(entries.length, 'entry', 'entries')}</span>
      </div>

      ${entries.length ? `
        <div class="filters">
          <div class="field field--grow">
            <label for="audit-search">Search activity</label>
            <div class="search-wrap">${icon('search', 16)}<input id="audit-search" type="search" placeholder="User, action, entity or detail…" autocomplete="off"></div>
          </div>
        </div>
        <div class="table-wrap">
          <table class="table">
            <thead><tr><th>Time</th><th>User</th><th>Action</th><th>Detail</th></tr></thead>
            <tbody id="audit-body"></tbody>
          </table>
        </div>
      ` : emptyState('activity', 'No activity recorded yet', 'Actions such as sign-ins, attendance saves, payments and messages will appear here as staff use the system.')}
    </section>
  </div>`;

  if (!entries.length) return;

  const body = root.querySelector('#audit-body');
  const countEl = root.querySelector('#audit-count');
  const searchInput = root.querySelector('#audit-search');

  const applyFilter = () => {
    const q = searchInput.value.trim().toLowerCase();
    const shown = entries.filter((e) => {
      if (!q) return true;
      return [e.user_name, e.action, e.detail, e.entity, e.entity_id, fmtWhen(e.created_at)]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    countEl.textContent = `Showing ${num(shown.length)} of ${num(entries.length)} ${plural(entries.length, 'entry', 'entries')} · newest first`;
    body.innerHTML = shown.length
      ? rowsHtml(shown)
      : `<tr><td colspan="4">${emptyState('search', 'No activity matches your search', 'Try a different name, action keyword (for example payment or attendance) or detail.')}</td></tr>`;
  };

  searchInput.addEventListener('input', applyFilter);
  applyFilter();
}

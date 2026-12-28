// Shiksha EMS — IEMIS-ready student data preview and CSV export.
import {
  get, esc, num, plural, downloadFile, GENDER_LABELS, titleCase
} from '../api.js';
import { icon, toast, setBusy, emptyState } from '../ui.js';

// Keys in the same order as the server's IEMIS_COLUMNS.
const KEYS = [
  'admission_no', 'iemis_uid', 'full_name', 'gender', 'grade', 'section', 'dob_bs', 'caste_ethnicity',
  'mother_tongue', 'disability', 'guardian_name', 'guardian_phone', 'ward', 'address',
  'status', 'admission_bs'
];

const WRAP_KEYS = new Set(['full_name', 'caste_ethnicity', 'mother_tongue', 'address']);

function cellValue(row, key) {
  if (key === 'gender') return GENDER_LABELS[row.gender] || row.gender || '';
  if (key === 'status') return row.status ? titleCase(row.status) : '';
  const value = row[key];
  return value === null || value === undefined ? '' : String(value);
}

function missingCell() {
  return '<span class="empty-cell">Missing</span>';
}

function previewCell(row, key, isSticky = false) {
  const value = cellValue(row, key).trim();
  const classes = [];
  if (isSticky) classes.push('sticky-col');
  if (WRAP_KEYS.has(key)) classes.push('wrap');
  if (!value) classes.push('cell-missing');
  const cls = classes.length ? ` class="${classes.join(' ')}"` : '';
  if (!value) return `<td${cls}>${missingCell()}</td>`;
  if (key === 'full_name') {
    return `<td${cls}><a class="cell-main" href="#/students/${row.student_id}">${esc(value)}</a></td>`;
  }
  return `<td${cls}>${esc(value)}</td>`;
}

export async function renderPage(root, ctx, params, query) {
  void params;
  void query;
  const d = await get('/api/iemis/preview');
  const summary = d.summary || { total: 0, ready: 0, with_issues: 0 };
  const rows = d.rows || [];
  const issues = d.issues || [];
  const columns = d.columns || [];
  const school = d.school || {};

  const headCells = KEYS.map((key, i) => {
    const label = columns[i] || key;
    const cls = i === 0 ? 'sticky-col' : '';
    return `<th${cls ? ` class="${cls}"` : ''}>${esc(label)}</th>`;
  }).join('');

  const bodyRows = rows.map((row) => {
    const cells = KEYS.map((key, i) => previewCell(row, key, i === 0)).join('');
    return `<tr>${cells}</tr>`;
  }).join('');

  const issueRows = issues.map((it) => `<tr>
      <td><a class="cell-main" href="#/students/${it.student_id}">${esc(it.full_name)}</a>
        <div class="cell-user__sub">${esc(it.class_name || '—')}</div></td>
      <td>${it.iemis_uid ? `<span class="tag tag--mono">${esc(it.iemis_uid)}</span>` : '<span class="empty-cell">Not assigned</span>'}</td>
      <td><div class="issue-chips">${(it.missing || []).map((m) => `<span class="tag tag--gold">${esc(m)}</span>`).join('')}</div></td>
    </tr>`).join('');

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">IEMIS export · ${esc(school.code || '')}</div>
        <h1>IEMIS-ready student export</h1>
        <p class="page-head__sub">Check every active student's record against the IEMIS template, fix missing fields, then download a UTF-8 CSV to upload to the national Education Management Information System portal. Generated for ${esc(school.name || '')}, ${esc(school.palika || '')} · Ward ${esc(school.ward ?? '—')}, ${esc(school.district || '')}.</p>
      </div>
      <div class="page-head__actions iemis-actions">
        <span class="tag">${icon('calendar', 14)} ${esc(d.today_bs || '')} BS</span>
        <button class="btn btn--primary" type="button" id="iemis-export">${icon('download', 16)} Export CSV</button>
      </div>
    </div>

    <div class="iemis-summary">
      <div class="stat">
        <div class="stat__top"><span class="stat__label">Active students</span>
          <span class="stat__icon">${icon('users', 17)}</span></div>
        <div class="stat__value">${num(summary.total)}</div>
        <div class="stat__sub">Included in the export for ${esc(school.code || 'this school')}</div>
      </div>
      <div class="stat">
        <div class="stat__top"><span class="stat__label">Ready to export</span>
          <span class="stat__icon stat__icon--green">${icon('fileCheck', 17)}</span></div>
        <div class="stat__value">${num(summary.ready)}</div>
        <div class="stat__sub">All required IEMIS fields are filled</div>
      </div>
      <div class="stat${summary.with_issues ? ' stat--alert' : ''}">
        <div class="stat__top"><span class="stat__label">Needs attention</span>
          <span class="stat__icon stat__icon--crimson">${icon('alert', 17)}</span></div>
        <div class="stat__value">${num(summary.with_issues)}</div>
        <div class="stat__sub">${summary.with_issues ? 'Missing one or more required fields below' : 'Nothing missing — every row is complete'}</div>
      </div>
    </div>

    <div class="note-band" style="margin-bottom:18px">
      ${icon('info', 17)}
      <span><strong>How the file is built:</strong> 16 columns in IEMIS template order, UTF-8 with BOM (so Nepali text opens correctly in Excel), CRLF line endings, and formula-injection protection on every cell. School code <strong>${esc(school.code || '—')}</strong> · Ward <strong>${esc(school.ward ?? '—')}</strong> · ${esc(school.palika || '')}, ${esc(school.district || '')} · generated ${esc(d.today_bs || '')} BS. This export is prepared for manual upload to the IEMIS portal — the demo does not submit directly to the national system.</span>
    </div>

    ${issues.length ? `<section class="card card--pad" style="margin-bottom:18px">
      <div class="card__head">
        <div>
          <h2 class="card__title">Students needing attention before export</h2>
          <div class="card__sub">${num(issues.length)} of ${num(summary.total)} ${plural(summary.total, 'student')} missing required fields · open a profile to complete the record</div>
        </div>
        <span class="tag tag--gold">${icon('alert', 13)} ${num(issues.length)} ${plural(issues.length, 'issue')}</span>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Student</th><th>IEMIS UID</th><th>Missing fields</th></tr></thead>
          <tbody>${issueRows}</tbody>
        </table>
      </div>
      <div class="hint" style="margin-top:10px">Rows with missing fields are still exported with blank cells so nothing is silently dropped — complete the fields on the student profile and export again for a clean file.</div>
    </section>` : `<div class="note-band" style="margin-bottom:18px">
      ${icon('check', 17)}
      <span><strong>All records complete:</strong> every active student has the fields needed for the IEMIS export. Download the CSV and upload it to the portal.</span>
    </div>`}

    <section class="card card--pad">
      <div class="card__head">
        <div>
          <h2 class="card__title">Export preview</h2>
          <div class="card__sub">${num(rows.length)} active ${plural(rows.length, 'student')} · ${num(columns.length || KEYS.length)} columns · missing cells highlighted</div>
        </div>
        <span class="tag">${icon('file', 13)} CSV preview</span>
      </div>
      ${rows.length ? `<div class="table-wrap">
        <table class="table iemis-table">
          <thead><tr>${headCells}</tr></thead>
          <tbody>${bodyRows}</tbody>
        </table>
      </div>
      <div class="hint" style="margin-top:10px">Scroll sideways to review all ${num(columns.length || KEYS.length)} columns. The admission number column stays pinned. Dates of birth are shown in Bikram Sambat (BS) as required by IEMIS.</div>`
      : emptyState('users', 'No active students to export', 'Admit students to this school and they will appear in the IEMIS preview automatically.')}
    </section>
  </div>`;

  const exportBtn = root.querySelector('#iemis-export');
  exportBtn.addEventListener('click', async () => {
    setBusy(exportBtn, true, 'Preparing CSV…');
    try {
      const filename = await downloadFile('/api/iemis/export.csv', 'iemis.csv');
      toast(`Downloaded ${filename} — ${num(rows.length)} ${plural(rows.length, 'student')} exported.`);
    } catch (err) {
      toast(err.message || 'Could not export the IEMIS CSV.', 'error');
    } finally {
      setBusy(exportBtn, false);
    }
  });
}

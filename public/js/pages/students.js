// Shiksha EMS — student directory, profile, admission and report cards.
import {
  get, post, api, esc, npr, npr2, num, fmtPct, initials, avatarTone, plural, gradeClass,
  GENDER_LABELS, FALLBACK_BANDS, STATUS_LABELS
} from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, attendanceBadge, feeBadge,
  ringSvg, printArea, options
} from '../ui.js';

const STATUS_BADGE = { active: 'badge--present', transferred: 'badge--info', graduated: 'badge--leave', dropped: 'badge--muted' };
const SHIFT_LABELS = { day: 'Day shift', morning: 'Morning shift' };
const CASTE_SUGGESTIONS = ['Brahmin/Chhetri', 'Janajati', 'Newar', 'Madhesi', 'Dalit', 'Tharu', 'Muslim', 'Other'];
const TONGUE_SUGGESTIONS = ['Nepali', 'Tamang', 'Magar', 'Gurung', 'Rai', 'Newari', 'Maithili', 'Bhojpuri', 'Tharu', 'Urdu', 'Other'];
const DISABILITY_OPTIONS = [
  { value: 'none', label: 'None' }, { value: 'physical', label: 'Physical' }, { value: 'visual', label: 'Visual' },
  { value: 'hearing', label: 'Hearing' }, { value: 'intellectual', label: 'Intellectual' }, { value: 'other', label: 'Other' }
];

function datalist(id, items) {
  return `<datalist id="${id}">${items.map((i) => `<option value="${esc(i)}"></option>`).join('')}</datalist>`;
}

function statusBadge(status) {
  return `<span class="badge ${STATUS_BADGE[status] || 'badge--muted'}">${esc(status ? status[0].toUpperCase() + status.slice(1) : '—')}</span>`;
}

function stripHtml(recent) {
  if (!recent || !recent.length) return '<p class="muted small">No attendance has been marked yet.</p>';
  return `<div class="att-strip">${recent.slice().reverse().map((a) => `
    <div class="att-strip__day" title="${esc(a.date_bs_long || a.date_bs)} · ${esc(STATUS_LABELS[a.status] || a.status)}">
      <span class="att-strip__dot att-strip__dot--${esc(a.status)}"></span>
      <strong class="small">${esc(String(a.date_bs).slice(5))}</strong>
      <small>${esc(STATUS_LABELS[a.status] || a.status)}</small>
    </div>`).join('')}</div>`;
}

// ======================================================================
// Student list + admission
// ======================================================================
export async function renderList(root, ctx) {
  const [listRes, classes] = await Promise.all([get('/api/students'), ctx.classes()]);
  const all = listRes.data || [];
  const isAdmin = ctx.user.role === 'admin';
  const school = ctx.user.school || {};

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Students</div>
        <h1>Student directory</h1>
        <p class="page-head__sub">${num(all.length)} ${plural(all.length, 'student')} on record at ${esc(school.name || 'this school')}. Search by name, IEMIS UID or guardian, then open a profile for attendance, results and fees.</p>
      </div>
      <div class="page-head__actions">
        ${isAdmin ? `<button class="btn btn--primary" type="button" id="admit-btn">${icon('userPlus', 17)} Admit student</button>` : ''}
      </div>
    </div>

    <section class="card card--pad">
      <div class="filters">
        <div class="field field--grow">
          <label for="st-search">Search</label>
          <div class="search-wrap">${icon('search', 16)}<input id="st-search" type="search" placeholder="Name, admission no, IEMIS UID…" autocomplete="off"></div>
        </div>
        <div class="field">
          <label for="st-class">Class</label>
          <select id="st-class">${options(classes.map((c) => ({ value: c.id, label: c.name })), '', { placeholder: 'All classes' })}</select>
        </div>
        <div class="field">
          <label for="st-status">Status</label>
          <select id="st-status">${options([
            { value: 'active', label: 'Active' }, { value: 'transferred', label: 'Transferred' },
            { value: 'graduated', label: 'Graduated' }, { value: 'dropped', label: 'Dropped' }
          ], 'active', { placeholder: 'All statuses' })}</select>
        </div>
      </div>
      <div class="muted small" id="st-count" style="margin-bottom:10px" role="status"></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Student</th><th>IEMIS UID</th><th>Class</th><th class="num">Roll</th><th>Guardian</th><th>Status</th></tr></thead>
          <tbody id="st-body"></tbody>
        </table>
      </div>
    </section>
  </div>`;

  const body = root.querySelector('#st-body');
  const countEl = root.querySelector('#st-count');
  const searchInput = root.querySelector('#st-search');
  const classSelect = root.querySelector('#st-class');
  const statusSelect = root.querySelector('#st-status');

  const rowHtml = (s) => `<tr data-href="#/students/${s.id}">
    <td><div class="cell-user">
      <span class="avatar avatar--sm ${avatarTone(s.full_name)}">${esc(initials(s.full_name))}</span>
      <div><a class="cell-main" href="#/students/${s.id}">${esc(s.full_name)}</a>
        <div class="cell-user__sub">${s.admission_no ? `${esc(s.admission_no)} · ` : ''}${esc(s.full_name_np || GENDER_LABELS[s.gender] || '')}</div></div>
    </div></td>
    <td>${s.iemis_uid ? `<span class="tag tag--mono">${esc(s.iemis_uid)}</span>` : '<span class="tag tag--gold">Missing</span>'}</td>
    <td>${esc(s.class_name || '—')}</td>
    <td class="num">${esc(s.roll_no ?? '—')}</td>
    <td>${esc(s.guardian_name || '—')}<div class="cell-user__sub">${esc(s.guardian_phone || '')}</div></td>
    <td>${statusBadge(s.status)}</td>
  </tr>`;

  const applyFilters = () => {
    const q = searchInput.value.trim().toLowerCase();
    const cls = classSelect.value;
    const status = statusSelect.value;
    const rows = all.filter((s) => {
      if (cls && String(s.class_id) !== cls) return false;
      if (status && s.status !== status) return false;
      if (!q) return true;
      return [s.full_name, s.full_name_np, s.admission_no, s.iemis_uid, s.guardian_name, s.guardian_phone]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    countEl.textContent = `Showing ${rows.length} of ${all.length} ${plural(all.length, 'student')}`;
    body.innerHTML = rows.length
      ? rows.map(rowHtml).join('')
      : `<tr><td colspan="6">${emptyState('search', 'No students match these filters', 'Try a different search term or clear the class and status filters.')}</td></tr>`;
  };

  searchInput.addEventListener('input', applyFilters);
  classSelect.addEventListener('change', applyFilters);
  statusSelect.addEventListener('change', applyFilters);
  applyFilters();

  if (isAdmin) {
    root.querySelector('#admit-btn').addEventListener('click', () => openStudentModal(ctx, classes));
  }
}

async function openStudentModal(ctx, classes, student = null) {
  const isEdit = Boolean(student);
  let transportRoutes = [];
  try {
    const routesRes = await get('/api/transport/routes');
    transportRoutes = Array.isArray(routesRes && routesRes.data) ? routesRes.data : [];
  } catch { transportRoutes = []; }
  const routeOptions = options(
    transportRoutes.map((r) => ({ value: r.id, label: `${r.route_name} · ${r.bus_number}` })),
    isEdit ? String(student.transport_route_id || '') : '',
    { placeholder: 'No school transport' }
  );
  const classOptions = options(
    classes.map((c) => ({ value: c.id, label: `${c.name} · ${SHIFT_LABELS[c.shift] || c.shift}` })),
    isEdit ? String(student.class_id || '') : '',
    { placeholder: 'Select class…' }
  );
  const currentDisability = isEdit ? (student.disability || 'none') : 'none';
  const disabilityList = DISABILITY_OPTIONS.some((o) => o.value === currentDisability)
    ? DISABILITY_OPTIONS
    : [...DISABILITY_OPTIONS, { value: currentDisability, label: currentDisability[0].toUpperCase() + currentDisability.slice(1) }];
  const statusOptions = [
    { value: 'active', label: 'Active' },
    { value: 'transferred', label: 'Transferred' },
    { value: 'graduated', label: 'Graduated' },
    { value: 'dropped', label: 'Dropped' }
  ];

  const content = `<div class="form-error" id="admit-error" role="alert" hidden></div>
    <form id="admit-form" novalidate>
      <div class="form-grid">
        <div class="field"><label for="ad-name">Full name <span class="req">*</span></label>
          <input id="ad-name" name="full_name" required maxlength="120" autocomplete="off" value="${esc(student?.full_name || '')}" placeholder="e.g. Anusha Karki"></div>
        <div class="field"><label for="ad-np">Nepali name</label>
          <input id="ad-np" name="full_name_np" maxlength="120" lang="ne" value="${esc(student?.full_name_np || '')}" placeholder="अनुशा कार्की"></div>
        <div class="field"><label for="ad-gender">Gender <span class="req">*</span></label>
          <select id="ad-gender" name="gender" required>${options([{ value: 'female', label: 'Female' }, { value: 'male', label: 'Male' }, { value: 'other', label: 'Other' }], isEdit ? student.gender : '', { placeholder: 'Select…' })}</select></div>
        <div class="field"><label for="ad-class">Class <span class="req">*</span></label>
          <select id="ad-class" name="class_id" required>${classOptions}</select></div>
        <div class="field"><label for="ad-roll">Roll number</label>
          <input id="ad-roll" name="roll_no" type="number" min="1" max="300" step="1" inputmode="numeric" value="${esc(student?.roll_no ?? '')}" placeholder="e.g. 24"></div>
        <div class="field"><label for="ad-dob">Date of birth (BS)</label>
          <input id="ad-dob" name="dob_bs" inputmode="numeric" maxlength="10" value="${esc(student?.dob_bs_short || '')}" placeholder="2070-04-12" aria-describedby="ad-dob-hint">
          <div class="hint" id="ad-dob-hint">${student?.dob_bs && student?.dob_ad ? `${esc(student.dob_bs)} BS = ${esc(student.dob_ad)} AD` : 'Bikram Sambat, YYYY-MM-DD — converted to AD automatically.'}</div></div>
        <div class="field"><label for="ad-iemis">IEMIS unique ID</label>
          <input id="ad-iemis" name="iemis_uid" maxlength="40" autocomplete="off" value="${esc(student?.iemis_uid || '')}" placeholder="e.g. IEMIS-2083-10099">
          <div class="hint">Leave blank if not assigned yet — it will be flagged in the IEMIS export.</div></div>
        <div class="field"><label for="ad-admission">Admission date (BS)</label>
          <input id="ad-admission" name="admission_bs" inputmode="numeric" maxlength="10" value="${esc(isEdit ? (student.admission_bs || '') : (ctx.meta.today_bs_iso || ''))}" placeholder="2083-04-15"></div>
        <div class="field"><label for="ad-admission-no">Admission number</label>
          <input id="ad-admission-no" name="admission_no" maxlength="40" autocomplete="off" value="${esc(student?.admission_no || '')}" placeholder="Auto-generated if blank" aria-describedby="ad-admission-no-hint">
          <div class="hint" id="ad-admission-no-hint">${isEdit ? 'Must be unique across the school.' : 'Leave blank to generate the next school admission number automatically.'}</div></div>
        ${isEdit ? `<div class="field"><label for="ad-status">Status</label>
          <select id="ad-status" name="status">${options(statusOptions, student.status || 'active')}</select></div>` : ''}

        <div class="form-section span-2">
          <div class="form-section__title">IEMIS &amp; equity details</div>
          <div class="form-grid">
            <div class="field"><label for="ad-caste">Caste / ethnicity</label>
              <input id="ad-caste" name="caste_ethnicity" list="caste-list" maxlength="60" value="${esc(student?.caste_ethnicity || '')}" placeholder="Select or type">
              ${datalist('caste-list', CASTE_SUGGESTIONS)}</div>
            <div class="field"><label for="ad-tongue">Mother tongue</label>
              <input id="ad-tongue" name="mother_tongue" list="tongue-list" maxlength="60" value="${esc(student?.mother_tongue || '')}" placeholder="Select or type">
              ${datalist('tongue-list', TONGUE_SUGGESTIONS)}</div>
            <div class="field"><label for="ad-disability">Disability</label>
              <select id="ad-disability" name="disability">${options(disabilityList, currentDisability)}</select></div>
            <div class="field"><label for="ad-guardian">Guardian name</label>
              <input id="ad-guardian" name="guardian_name" maxlength="120" autocomplete="off" value="${esc(student?.guardian_name || '')}" placeholder="Parent or guardian"></div>
            <div class="field"><label for="ad-relation">Guardian relation</label>
              <input id="ad-relation" name="guardian_relation" maxlength="40" autocomplete="off" value="${esc(student?.guardian_relation || '')}" placeholder="e.g. Father, Mother, Uncle"></div>
            <div class="field"><label for="ad-phone">Guardian phone</label>
              <input id="ad-phone" name="guardian_phone" type="tel" maxlength="20" inputmode="tel" value="${esc(student?.guardian_phone || '')}" placeholder="98XXXXXXXX"></div>
            <div class="field"><label for="ad-address">Address</label>
              <input id="ad-address" name="address" maxlength="200" value="${esc(student?.address || '')}" placeholder="Ward, village / town"></div>
            <div class="field"><label for="ad-house">House</label>
              <input id="ad-house" name="house" maxlength="40" value="${esc(student?.house || '')}" placeholder="e.g. Prithvi, Annapurna"></div>
            <div class="field"><label for="ad-blood">Blood group</label>
              <input id="ad-blood" name="blood_group" maxlength="10" value="${esc(student?.blood_group || '')}" placeholder="e.g. O+, A+"></div>
            <div class="field"><label for="ad-scholarship">Scholarship (%)</label>
              <input id="ad-scholarship" name="scholarship_pct" type="number" min="0" max="100" step="0.5" inputmode="decimal" value="${esc(student?.scholarship_pct ?? 0)}">
              <div class="hint">Applied as a discount when invoices are generated with the scholarship option.</div></div>
            <div class="field"><label for="ad-transport">Transport route</label>
              <select id="ad-transport" name="transport_route_id">${routeOptions}</select></div>
            <div class="field span-2"><label for="ad-medical">Medical notes</label>
              <textarea id="ad-medical" name="medical_notes" maxlength="400" placeholder="Allergies, asthma, regular medication or other health notes">${esc(student?.medical_notes || '')}</textarea></div>
          </div>
        </div>
      </div>
    </form>`;

  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="admit-form" id="admit-submit">${icon(isEdit ? 'check' : 'userPlus', 16)} ${isEdit ? 'Save changes' : 'Admit student'}</button>`;

  openModal({
    title: isEdit ? 'Edit student details' : 'Admit a student',
    eyebrow: isEdit ? student.full_name : 'New admission',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#admit-form');
      const errorBox = el.querySelector('#admit-error');
      const submitBtn = el.querySelector('#admit-submit');
      const dobInput = el.querySelector('#ad-dob');
      const dobHint = el.querySelector('#ad-dob-hint');
      el.querySelector('[data-cancel]').addEventListener('click', close);

      let dobTimer = null;
      let dobSeq = 0;
      const checkDob = () => {
        const value = dobInput.value.trim();
        clearTimeout(dobTimer);
        if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) {
          dobInput.classList.remove('is-invalid');
          dobHint.textContent = 'Bikram Sambat, YYYY-MM-DD — converted to AD automatically.';
          return;
        }
        dobTimer = setTimeout(async () => {
          const seq = ++dobSeq;
          try {
            const res = await get(`/api/bs/convert?bs=${encodeURIComponent(value)}`);
            if (seq !== dobSeq) return;
            dobInput.classList.remove('is-invalid');
            dobHint.textContent = `${res.bs_long} BS = ${res.ad} AD (${res.weekday})`;
          } catch (err) {
            if (seq !== dobSeq) return;
            dobInput.classList.add('is-invalid');
            dobHint.textContent = err.message || 'That BS date looks incorrect.';
          }
        }, 260);
      };
      dobInput.addEventListener('input', checkDob);

      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        const fullName = val('full_name');
        if (!fullName) { showFormError(errorBox, 'Please enter the student’s full name.'); el.querySelector('#ad-name').focus(); return; }
        if (!val('gender')) { showFormError(errorBox, 'Please select a gender.'); el.querySelector('#ad-gender').focus(); return; }
        if (!val('class_id')) { showFormError(errorBox, 'Please choose a class.'); el.querySelector('#ad-class').focus(); return; }
        const payload = {
          full_name: fullName,
          full_name_np: val('full_name_np'),
          gender: val('gender'),
          class_id: Number(val('class_id')),
          roll_no: val('roll_no') === '' ? null : Number(val('roll_no')),
          admission_no: val('admission_no'),
          iemis_uid: val('iemis_uid'),
          dob_bs: val('dob_bs'),
          admission_bs: val('admission_bs'),
          caste_ethnicity: val('caste_ethnicity'),
          mother_tongue: val('mother_tongue'),
          disability: val('disability') || 'none',
          guardian_name: val('guardian_name'),
          guardian_relation: val('guardian_relation'),
          guardian_phone: val('guardian_phone'),
          address: val('address'),
          house: val('house'),
          blood_group: val('blood_group'),
          scholarship_pct: val('scholarship_pct') === '' ? 0 : Number(val('scholarship_pct')),
          transport_route_id: val('transport_route_id') ? Number(val('transport_route_id')) : null,
          medical_notes: val('medical_notes')
        };
        if (isEdit) payload.status = val('status') || 'active';
        setBusy(submitBtn, true, isEdit ? 'Saving…' : 'Admitting…');
        try {
          if (isEdit) {
            const res = await api(`/api/students/${student.id}`, { method: 'PATCH', body: payload });
            close();
            ctx.invalidateClasses?.();
            toast(`Updated ${res.data.full_name}.`);
          } else {
            const res = await post('/api/students', payload);
            close();
            ctx.invalidateClasses?.();
            toast(`${res.data.full_name} admitted to ${res.data.class_name || 'class'}.`);
          }
          await ctx.refresh();
        } catch (err) {
          showFormError(errorBox, err.message || (isEdit ? 'Could not update the student.' : 'Could not admit the student.'));
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

// ======================================================================
// Student profile
// ======================================================================
export async function renderProfile(root, ctx, params) {
  const id = params[0];
  const isAdmin = ctx.user.role === 'admin';
  const [res, classes] = await Promise.all([get(`/api/students/${id}`), isAdmin ? ctx.classes() : Promise.resolve([])]);
  const s = res.data;
  const att = res.attendance;
  const reports = res.reports || [];
  const invoices = res.invoices || [];
  const libraryLoans = res.library_loans || [];
  const latestWithMarks = reports.find((r) => r.has_marks);

  const kv = (k, v) => `<div class="kv"><div class="kv__k">${esc(k)}</div><div class="kv__v">${v}</div></div>`;

  const reportRows = reports.length
    ? reports.map((r) => `<tr>
        <td><span class="cell-main">${esc(r.exam_name)}</span>${r.term ? `<div class="cell-user__sub">${esc(r.term)}</div>` : ''}</td>
        <td>${esc(r.exam_date_bs || '—')}</td>
        <td class="num">${r.has_marks ? Number(r.gpa).toFixed(2) : '—'}</td>
        <td class="num">${r.has_marks ? `<span class="grade ${gradeClass(r.grade)}">${esc(r.grade)}</span>` : '—'}</td>
        <td>${r.has_marks ? `<span class="badge badge--${r.result === 'Pass' ? 'pass' : 'fail'}">${esc(r.result)}</span>` : '<span class="badge badge--unmarked">Not recorded</span>'}</td>
        <td class="num">${r.has_marks ? `<button class="btn btn--soft btn--sm" type="button" data-open-report data-exam="${r.exam_id}">${icon('fileCheck', 14)} View</button>` : '<span class="muted small">—</span>'}</td>
      </tr>`).join('')
    : `<tr><td colspan="6">${emptyState('book', 'No examinations yet', 'Exams created by the school will appear here.')}</td></tr>`;

  const loanRows = libraryLoans.length
    ? libraryLoans.map((l) => {
        const overdue = l.status === 'borrowed' && l.due_date_ad < (ctx.meta && ctx.meta.today_ad ? ctx.meta.today_ad : '9999-12-31');
        return `<tr>
        <td><span class="cell-main">${esc(l.book_title)}</span></td>
        <td>${esc(l.issued_date_ad || '—')}</td>
        <td>${esc(l.due_date_ad || '—')}</td>
        <td>${esc(l.returned_date_ad || '—')}</td>
        <td>${l.status === 'returned'
          ? '<span class="badge badge--present">Returned</span>'
          : overdue ? '<span class="badge badge--overdue">Overdue</span>' : '<span class="badge badge--partial">On loan</span>'}</td>
        <td class="num">${Number(l.fine_amount || 0) > 0 ? npr(l.fine_amount) : '—'}</td>
      </tr>`;
      }).join('')
    : `<tr><td colspan="6">${emptyState('library', 'No library loans', 'Books issued to this student will appear here.')}</td></tr>`;

  const invoiceRows = invoices.length
    ? invoices.map((inv) => `<tr>
        <td><span class="cell-main">${esc(inv.title)}</span><div class="cell-user__sub">${inv.period_bs ? `${esc(inv.period_bs)} · ` : ''}${inv.due_date_bs ? `Due ${esc(inv.due_date_bs)} BS` : ''}</div></td>
        <td class="num">${npr(inv.amount)}</td>
        <td class="num">${npr(inv.paid)}</td>
        <td class="num">${inv.balance > 0 ? `<strong>${npr(inv.balance)}</strong>` : '—'}</td>
        <td>${feeBadge(inv)}</td>
      </tr>`).join('')
    : `<tr><td colspan="5">${emptyState('receipt', 'No invoices', 'Fee invoices raised for this student will appear here.')}</td></tr>`;

  root.innerHTML = `<div class="page">
    <a class="back-link" href="#/students">${icon('arrowLeft', 15)} All students</a>

    <section class="card card--pad" style="margin-bottom:18px">
      <div class="profile-head">
        <span class="avatar avatar--lg ${avatarTone(s.full_name)}">${esc(initials(s.full_name))}</span>
        <div class="profile-head__id">
          <div class="eyebrow">Student profile</div>
          <div class="profile-head__name">${esc(s.full_name)}</div>
          ${s.full_name_np ? `<div class="profile-head__np np">${esc(s.full_name_np)}</div>` : ''}
          <div class="profile-head__tags">
            ${statusBadge(s.status)}
            <span class="tag">${esc(s.class_name || 'No class')}</span>
            ${s.class_shift ? `<span class="tag">${esc(SHIFT_LABELS[s.class_shift] || s.class_shift)}</span>` : ''}
            ${s.iemis_uid ? `<span class="tag tag--mono">IEMIS ${esc(s.iemis_uid)}</span>` : '<span class="tag tag--gold">IEMIS UID missing</span>'}
          </div>
        </div>
        <div class="profile-head__tags" style="margin-top:0">
          ${isAdmin ? `<button class="btn btn--soft btn--sm" type="button" id="edit-student-btn">${icon('users', 15)} Edit details</button>` : ''}
          ${latestWithMarks ? `<button class="btn btn--primary btn--sm" type="button" data-open-report>${icon('fileCheck', 15)} View report card</button>` : ''}
        </div>
      </div>
      <div class="form-section">
        <div class="form-section__title">Personal &amp; enrolment details</div>
        <div class="kv-grid">
          ${kv('Gender', esc(GENDER_LABELS[s.gender] || s.gender || '—'))}
          ${kv('Date of birth (BS)', s.dob_bs ? `${esc(s.dob_bs)} <span class="muted small">${s.dob_ad ? `· ${esc(s.dob_ad)} AD` : ''}</span>` : '—')}
          ${kv('Roll number', esc(s.roll_no ?? '—'))}
          ${kv('Admission (BS)', esc(s.admission_bs || '—'))}
          ${kv('Caste / ethnicity', esc(s.caste_ethnicity || '—'))}
          ${kv('Mother tongue', esc(s.mother_tongue || '—'))}
          ${kv('Disability', esc((s.disability || 'none')[0].toUpperCase() + (s.disability || 'none').slice(1)))}
          ${kv('Address', esc(s.address || '—'))}
          ${kv('Guardian', esc(s.guardian_name || '—'))}
          ${kv('Guardian relation', esc(s.guardian_relation || '—'))}
          ${kv('Guardian phone', esc(s.guardian_phone || '—'))}
          ${kv('Admission number', s.admission_no ? `<span class="tag tag--mono">${esc(s.admission_no)}</span>` : '—')}
          ${kv('House', esc(s.house || '—'))}
          ${kv('Blood group', esc(s.blood_group || '—'))}
          ${kv('Scholarship', `${Number(s.scholarship_pct || 0)}%`)}
          ${kv('Transport', esc(s.transport_route_name || 'No school transport'))}
          ${kv('Medical notes', esc(s.medical_notes || '—'))}
        </div>
      </div>
    </section>

    <div class="grid-2" style="margin-bottom:18px">
      <section class="card card--pad">
        <div class="card__head">
          <div><h2 class="card__title">Attendance</h2><div class="card__sub">${num(att.total)} marked ${plural(att.total, 'day')} · year rate ${fmtPct(att.rate)}</div></div>
        </div>
        <div style="display:flex;gap:20px;align-items:center;flex-wrap:wrap;margin-bottom:16px">
          ${ringSvg(att.rate, { label: 'Attendance', size: 118 })}
          <div class="kv-grid" style="flex:1;min-width:190px">
            ${kv('Present', num(att.present))}${kv('Late', num(att.late))}${kv('Absent', num(att.absent))}${kv('Leave', num(att.leave))}
          </div>
        </div>
        ${stripHtml(res.recent_attendance)}
      </section>

      <section class="card card--pad">
        <div class="card__head">
          <div><h2 class="card__title">Fees</h2><div class="card__sub">${npr(res.fees.collected)} collected of ${npr(res.fees.invoiced)}${res.fees.outstanding > 0 ? ` · ${npr(res.fees.outstanding)} outstanding` : ' · fully settled'}</div></div>
        </div>
        <div class="table-wrap table-wrap--flush">
          <table class="table">
            <thead><tr><th>Invoice</th><th class="num">Amount</th><th class="num">Paid</th><th class="num">Balance</th><th>Status</th></tr></thead>
            <tbody>${invoiceRows}</tbody>
          </table>
        </div>
      </section>
    </div>

    <section class="card card--pad" style="margin-bottom:18px">
      <div class="card__head">
        <div><h2 class="card__title">Exams &amp; report cards</h2><div class="card__sub">NEB letter grading with GPA, weighted by credit hours</div></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Examination</th><th>Date (BS)</th><th class="num">GPA</th><th class="num">Grade</th><th>Result</th><th class="num">Report</th></tr></thead>
          <tbody>${reportRows}</tbody>
        </table>
      </div>
    </section>

    <section class="card card--pad">
      <div class="card__head">
        <div><h2 class="card__title">Library loans</h2><div class="card__sub">Books issued to this student · fine NPR 5 per day overdue</div></div>
      </div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr><th>Book</th><th>Issued (AD)</th><th>Due (AD)</th><th>Returned (AD)</th><th>Status</th><th class="num">Fine</th></tr></thead>
          <tbody>${loanRows}</tbody>
        </table>
      </div>
    </section>
  </div>`;

  root.querySelector('#edit-student-btn')?.addEventListener('click', () => {
    openStudentModal(ctx, classes, s);
  });

  root.querySelectorAll('[data-open-report]').forEach((btn) => {
    btn.addEventListener('click', () => openReportCard(ctx, s.id, btn.dataset.exam || undefined));
  });
}

// ======================================================================
// Report card (shared by modal + parent page)
// ======================================================================
export async function openReportCard(ctx, studentId, examId) {
  try {
    const q = examId ? `?exam_id=${encodeURIComponent(examId)}` : '';
    const res = await get(`/api/students/${studentId}/report-card${q}`);
    const data = res.data;
    const examSelect = data.exams.length > 1
      ? `<div class="field no-print" style="max-width:320px;margin-bottom:14px">
          <label for="rc-exam-modal">Examination</label>
          <select id="rc-exam-modal">${options(data.exams.map((e) => ({ value: e.id, label: e.name })), data.exam.id)}</select>
        </div>`
      : '';
    openModal({
      title: 'Report card',
      eyebrow: `${data.student.full_name} · ${data.exam.name}`,
      size: 'lg',
      content: `${examSelect}${reportCardHtml(data)}`,
      footer: `<button class="btn btn--ghost" type="button" data-close-report>Close</button>
        <button class="btn btn--primary" type="button" data-print-report>${icon('print', 16)} Print report card</button>`,
      onMount: (el, close) => {
        el.querySelector('[data-close-report]').addEventListener('click', close);
        el.querySelector('[data-print-report]').addEventListener('click', printArea);
        el.querySelector('#rc-exam-modal')?.addEventListener('change', (e) => {
          openReportCard(ctx, studentId, e.target.value);
        });
      }
    });
  } catch (err) {
    toast(err.message || 'Could not load the report card.', 'error');
  }
}

export function reportCardHtml(data) {
  const { student, school, exam, report, attendance, today_bs } = data;
  const subjects = report.subjects.map((s) => `<tr>
    <td><span class="cell-main">${esc(s.name)}</span><div class="cell-user__sub">${esc(s.code)}</div></td>
    <td class="num">${esc(String(s.credit_hours))}</td>
    <td class="num">${esc(String(s.internal))}</td>
    <td class="num">${esc(String(s.external))}</td>
    <td class="num"><strong>${esc(String(s.obtained))}</strong> / ${esc(String(s.full_marks))}</td>
    <td class="num">${fmtPct(s.percent)}</td>
    <td class="num"><span class="grade ${gradeClass(s.grade)}">${esc(s.grade)}</span></td>
    <td class="small muted">${esc(s.description)}</td>
  </tr>`).join('');

  const kv = (k, v, wide = false) => `<div class="report__kv${wide ? ' report__kv--wide' : ''}"><div class="report__kv-k">${esc(k)}</div><div class="report__kv-v">${v}</div></div>`;
  const scale = FALLBACK_BANDS.map((b) => `${b.grade} ${Number(b.gp).toFixed(1)} ≥${b.min}%`).join(' · ');
  const failed = Number(report.failed_subjects) || 0;

  return `<div class="report print-area">
    <div class="report__head">
      <svg class="report__crest" viewBox="0 0 64 64" aria-hidden="true">
        <circle cx="32" cy="32" r="30" fill="#13241e"/>
        <circle cx="32" cy="32" r="24" fill="none" stroke="#e8a317" stroke-width="1.5"/>
        <circle cx="32" cy="25" r="8" fill="#e8a317"/>
        <path d="M18 44c4-5 9-7 14-7s10 2 14 7" fill="none" stroke="#fffaf0" stroke-width="3" stroke-linecap="round"/>
        <path d="M24 25h16" stroke="#13241e" stroke-width="0" />
      </svg>
      <div>
        <div class="report__school">${esc(school.name)}</div>
        <div class="report__school-np np">${esc(school.name_np || '')}</div>
        <div class="report__meta">${esc(school.palika)} · Ward ${esc(school.ward)} · ${esc(school.district)}, ${esc(school.province)} · School code ${esc(school.code)}</div>
      </div>
      <div class="report__tag">
        <span>Progress report</span>
        <small>${esc(exam.name)}${exam.term ? ` · ${esc(exam.term)}` : ''}</small>
        ${exam.exam_date_bs ? `<small>Exam date: ${esc(exam.exam_date_bs)} BS</small>` : ''}
      </div>
    </div>

    <div class="report__student">
      ${kv('Student', esc(student.full_name), true)}
      ${kv('Nepali name', esc(student.full_name_np || '—'))}
      ${kv('Class & roll', `${esc(student.class_name)} · Roll ${esc(student.roll_no ?? '—')}`)}
      ${kv('Date of birth (BS)', esc(student.dob_bs || '—'))}
      ${kv('IEMIS unique ID', esc(student.iemis_uid || 'Not assigned'))}
      ${kv('Guardian', esc(student.guardian_name || '—'))}
      ${kv('Attendance', `${fmtPct(attendance.rate)} <span class="muted small">(${attendance.attended}/${attendance.total} days)</span>`)}
    </div>

    <div class="table-wrap">
      <table class="table">
        <thead><tr>
          <th>Subject</th><th class="num">Credit</th><th class="num">Internal /25</th><th class="num">External /75</th>
          <th class="num">Obtained</th><th class="num">Percent</th><th class="num">Grade</th><th>Description</th>
        </tr></thead>
        <tbody>${subjects}</tbody>
      </table>
    </div>

    <div class="report__summary">
      <div class="report__gpa">
        <div><small>Grade point average</small><span class="report__gpa-val">${Number(report.gpa).toFixed(2)}</span></div>
        <span class="grade ${gradeClass(report.grade)}">${esc(report.grade)}</span>
      </div>
      <span class="report__stamp${report.result === 'Fail' ? ' report__stamp--fail' : ''}">${esc(report.result)}</span>
      <div class="report__scale">
        <strong>NEB letter grading</strong> (credit-hour weighted)<br>${esc(scale)}
      </div>
    </div>

    ${failed > 0
      ? `<div class="report-note" style="color:var(--crimson)">Failed in ${failed} ${plural(failed, 'subject')} (grade E). A student must pass every subject to be marked Pass.</div>`
      : `<div class="report-note">All subjects passed. Internal assessment (25 marks) and external examination (75 marks) are combined for each subject.</div>`}
    ${report.has_marks === false ? '<div class="report-note" style="color:var(--crimson)">No marks have been recorded for this examination yet — the grades shown above are provisional.</div>' : ''}

    <div class="report__sign">
      <div>Class teacher</div>
      <div>Head teacher</div>
      <div>Parent / guardian</div>
      <div class="report__issued">Issued ${esc(today_bs)} BS<br>Demo · fictional data</div>
    </div>
    <div class="report-note">Generated by Shiksha EMS · This is a demonstration report card; all names and results are fictional.</div>
  </div>`;
}

// ======================================================================
// Parent report card page
// ======================================================================
export async function renderParentReportCard(root, ctx, params, query) {
  if (!ctx.user.student_id) {
    root.innerHTML = `<div class="page">
      <div class="page-head">
        <div><div class="eyebrow">Family portal</div><h1>Report card</h1></div>
      </div>
      <section class="card card--pad">${emptyState('users', 'No child linked to this account', 'Please contact the school office so they can link your child’s record to your login.')}</section>
    </div>`;
    return;
  }
  const examParam = query.get('exam');
  const q = examParam ? `?exam_id=${encodeURIComponent(examParam)}` : '';
  let data = null;
  let notFound = null;
  try {
    const res = await get(`/api/students/${ctx.user.student_id}/report-card${q}`);
    data = res.data;
  } catch (err) {
    if (err.status === 404) notFound = err.message || 'No report card is available yet.';
    else throw err;
  }

  if (!data) {
    root.innerHTML = `<div class="page">
      <div class="page-head">
        <div><div class="eyebrow">Family portal</div><h1>Report card</h1></div>
      </div>
      <section class="card card--pad">${emptyState('fileCheck', 'No report card yet', notFound || 'The school has not published any examination results for your child yet.')}</section>
    </div>`;
    return;
  }

  const examSelect = data.exams.length > 1
    ? `<div class="field no-print" style="min-width:220px">
        <label for="rc-exam">Examination</label>
        <select id="rc-exam">${options(data.exams.map((e) => ({ value: e.id, label: e.name })), data.exam.id)}</select>
      </div>`
    : '';

  root.innerHTML = `<div class="page">
    <div class="page-head no-print">
      <div>
        <div class="eyebrow">Family portal</div>
        <h1>Report card</h1>
        <p class="page-head__sub">${esc(data.student.full_name)} · ${esc(data.student.class_name)} · ${esc(data.school.name)}. Use Print to save a clean A4 PDF copy.</p>
      </div>
      <div class="page-head__actions">
        ${examSelect}
        <button class="btn btn--dark" type="button" data-print-report style="align-self:flex-end">${icon('print', 16)} Print / save PDF</button>
      </div>
    </div>
    ${reportCardHtml(data)}
  </div>`;

  root.querySelector('#rc-exam')?.addEventListener('change', (e) => {
    location.hash = `#/report-card?exam=${encodeURIComponent(e.target.value)}`;
  });
  root.querySelector('[data-print-report]')?.addEventListener('click', printArea);
}

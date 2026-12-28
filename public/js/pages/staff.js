// Shiksha EMS — staff directory and records (teaching and non-teaching).
import {
  get, post, patch, esc, npr, num, initials, avatarTone, plural, ROLE_LABELS
} from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState, options
} from '../ui.js';

const FALLBACK_DEPARTMENTS = ['teaching', 'administration', 'accounts', 'library', 'transport', 'support'];
const FALLBACK_STATUSES = ['active', 'on_leave', 'inactive'];
const DEPARTMENT_LABELS = {
  teaching: 'Teaching', administration: 'Administration', accounts: 'Accounts',
  library: 'Library', transport: 'Transport', support: 'Support'
};
const STATUS_LABELS = { active: 'Active', on_leave: 'On leave', inactive: 'Inactive' };
const STATUS_BADGE = { active: 'badge--present', on_leave: 'badge--leave', inactive: 'badge--muted' };

function statCard({ label, value, iconName, tone = '', sub = '' }) {
  return `<div class="stat">
    <div class="stat__top"><span class="stat__label">${esc(label)}</span>
      <span class="stat__icon${tone ? ` stat__icon--${tone}` : ''}">${icon(iconName, 17)}</span></div>
    <div class="stat__value">${value}</div>
    ${sub ? `<div class="stat__sub">${sub}</div>` : ''}
  </div>`;
}

function openStaffModal(ctx, staff, onDone) {
  const isEdit = Boolean(staff);
  const departments = (ctx.meta && ctx.meta.departments) || FALLBACK_DEPARTMENTS;
  const statuses = (ctx.meta && ctx.meta.staff_statuses) || FALLBACK_STATUSES;
  const content = `<div class="form-error" id="stf-error" role="alert" hidden></div>
    <form id="stf-form" novalidate>
      <div class="form-grid">
        <div class="field"><label for="stf-name">Full name <span class="req">*</span></label>
          <input id="stf-name" name="full_name" maxlength="120" autocomplete="off" required value="${esc(staff?.full_name || '')}" placeholder="e.g. Prakash Bhattarai"></div>
        <div class="field"><label for="stf-np">Nepali name</label>
          <input id="stf-np" name="full_name_np" maxlength="120" lang="ne" value="${esc(staff?.full_name_np || '')}" placeholder="प्रकाश भट्टराई"></div>
        <div class="field"><label for="stf-code">Employee code <span class="req">*</span></label>
          <input id="stf-code" name="employee_code" maxlength="20" autocomplete="off" required value="${esc(staff?.employee_code || '')}" placeholder="e.g. EMP-010"></div>
        <div class="field"><label for="stf-role">Role / title <span class="req">*</span></label>
          <input id="stf-role" name="role_title" maxlength="80" autocomplete="off" required value="${esc(staff?.role_title || '')}" placeholder="e.g. Mathematics Teacher"></div>
        <div class="field"><label for="stf-dept">Department <span class="req">*</span></label>
          <select id="stf-dept" name="department" required>${options(departments.map((d) => ({ value: d, label: DEPARTMENT_LABELS[d] || d })), staff?.department || 'teaching')}</select></div>
        <div class="field"><label for="stf-status">Status</label>
          <select id="stf-status" name="status">${options(statuses.map((s) => ({ value: s, label: STATUS_LABELS[s] || s })), staff?.status || 'active')}</select></div>
        <div class="field"><label for="stf-phone">Phone</label>
          <input id="stf-phone" name="phone" type="tel" maxlength="20" inputmode="tel" value="${esc(staff?.phone || '')}" placeholder="98XXXXXXXX"></div>
        <div class="field"><label for="stf-email">Email</label>
          <input id="stf-email" name="email" type="email" maxlength="120" value="${esc(staff?.email || '')}" placeholder="name@school.example"></div>
        <div class="field"><label for="stf-qual">Qualification</label>
          <input id="stf-qual" name="qualification" maxlength="120" value="${esc(staff?.qualification || '')}" placeholder="e.g. M.Ed. Mathematics"></div>
        <div class="field"><label for="stf-joined">Joined date (BS)</label>
          <input id="stf-joined" name="joined_bs" maxlength="10" inputmode="numeric" value="${esc(staff?.joined_bs || '')}" placeholder="2075-04-15"></div>
        <div class="field"><label for="stf-salary">Monthly salary (NPR)</label>
          <input id="stf-salary" name="monthly_salary" type="number" min="0" max="10000000" step="0.01" inputmode="decimal" value="${esc(staff?.monthly_salary ?? '')}" placeholder="e.g. 35000"></div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Staff with login access are linked from the user accounts. Inactive staff are hidden from attendance marking.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="stf-form" id="stf-submit">${icon(isEdit ? 'check' : 'plus', 16)} ${isEdit ? 'Save changes' : 'Add staff member'}</button>`;

  openModal({
    title: isEdit ? 'Edit staff member' : 'Add a staff member',
    eyebrow: isEdit ? staff.full_name : 'Staff directory',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#stf-form');
      const errorBox = el.querySelector('#stf-error');
      const submitBtn = el.querySelector('#stf-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        if (!val('full_name')) { showFormError(errorBox, 'Please enter the staff member’s full name.'); el.querySelector('#stf-name').focus(); return; }
        if (!val('employee_code')) { showFormError(errorBox, 'Please enter an employee code.'); el.querySelector('#stf-code').focus(); return; }
        if (!val('role_title')) { showFormError(errorBox, 'Please enter a role or title.'); el.querySelector('#stf-role').focus(); return; }
        const payload = {
          full_name: val('full_name'),
          full_name_np: val('full_name_np'),
          employee_code: val('employee_code'),
          role_title: val('role_title'),
          department: val('department'),
          status: val('status') || 'active',
          phone: val('phone'),
          email: val('email'),
          qualification: val('qualification'),
          joined_bs: val('joined_bs'),
          monthly_salary: val('monthly_salary') === '' ? 0 : Number(val('monthly_salary'))
        };
        setBusy(submitBtn, true, isEdit ? 'Saving…' : 'Adding…');
        try {
          if (isEdit) {
            await patch(`/api/staff/${staff.id}`, payload);
            close();
            toast(`Updated ${payload.full_name}.`);
          } else {
            await post('/api/staff', payload);
            close();
            toast(`${payload.full_name} added to the staff directory.`);
          }
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not save the staff record.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx) {
  const res = await get('/api/staff');
  const all = res.data || [];
  const role = ctx.user.role;
  const isAdmin = role === 'admin';
  const canSeeSalary = isAdmin || role === 'accountant';
  const departments = (ctx.meta && ctx.meta.departments) || FALLBACK_DEPARTMENTS;
  const statuses = (ctx.meta && ctx.meta.staff_statuses) || FALLBACK_STATUSES;

  const teaching = all.filter((s) => s.department === 'teaching').length;
  const active = all.filter((s) => s.status === 'active').length;
  const linked = all.filter((s) => s.user_id).length;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Staff</div>
        <h1>Staff directory</h1>
        <p class="page-head__sub">Teaching and non-teaching staff at ${esc((ctx.user.school && ctx.user.school.name) || 'this school')}. ${isAdmin ? 'Add or update records, including employee codes, departments and salaries.' : 'View staff roles, departments, contact details and class-teacher assignments.'}</p>
      </div>
      <div class="page-head__actions">
        ${isAdmin ? `<button class="btn btn--primary" type="button" id="add-staff-btn">${icon('plus', 16)} Add staff</button>` : ''}
      </div>
    </div>

    <div class="stat-grid" style="margin-bottom:16px">
      ${statCard({ label: 'Total staff', value: num(all.length), iconName: 'staff', tone: 'green', sub: `${num(active)} active · ${num(all.length - active)} on leave or inactive` })}
      ${statCard({ label: 'Teaching staff', value: num(teaching), iconName: 'book', tone: 'gold', sub: `${num(all.length - teaching)} non-teaching` })}
      ${statCard({ label: 'With login access', value: num(linked), iconName: 'lock', tone: 'green', sub: 'Roles: admin, teacher, accountant' })}
      ${statCard({ label: 'Departments', value: num(new Set(all.map((s) => s.department)).size), iconName: 'building', sub: departments.map((d) => DEPARTMENT_LABELS[d] || d).join(', ') })}
    </div>

    <section class="card card--pad">
      <div class="filters">
        <div class="field field--grow">
          <label for="stf-search">Search</label>
          <div class="search-wrap">${icon('search', 16)}<input id="stf-search" type="search" placeholder="Name, employee code, role…" autocomplete="off"></div>
        </div>
        <div class="field">
          <label for="stf-f-dept">Department</label>
          <select id="stf-f-dept">${options(departments.map((d) => ({ value: d, label: DEPARTMENT_LABELS[d] || d })), '', { placeholder: 'All departments' })}</select>
        </div>
        <div class="field">
          <label for="stf-f-status">Status</label>
          <select id="stf-f-status">${options(statuses.map((s) => ({ value: s, label: STATUS_LABELS[s] || s })), '', { placeholder: 'All statuses' })}</select>
        </div>
      </div>
      <div class="muted small" id="stf-count" style="margin-bottom:10px" role="status"></div>
      <div class="table-wrap">
        <table class="table">
          <thead><tr>
            <th>Staff member</th><th>Role &amp; department</th><th>Contact</th><th>Class teacher</th>
            <th>Login</th>${canSeeSalary ? '<th class="num">Salary</th>' : ''}<th>Status</th>${isAdmin ? '<th class="num">Action</th>' : ''}
          </tr></thead>
          <tbody id="stf-body"></tbody>
        </table>
      </div>
    </section>
  </div>`;

  const body = root.querySelector('#stf-body');
  const countEl = root.querySelector('#stf-count');
  const searchInput = root.querySelector('#stf-search');
  const deptSelect = root.querySelector('#stf-f-dept');
  const statusSelect = root.querySelector('#stf-f-status');
  const colSpan = 5 + (canSeeSalary ? 1 : 0) + (isAdmin ? 1 : 0);

  const rowHtml = (s) => `<tr>
    <td><div class="cell-user">
      <span class="avatar avatar--sm ${avatarTone(s.full_name)}">${esc(initials(s.full_name))}</span>
      <div><div class="cell-main">${esc(s.full_name)}</div>
        <div class="cell-user__sub">${s.full_name_np ? `<span class="np">${esc(s.full_name_np)}</span> · ` : ''}<span class="tag tag--mono">${esc(s.employee_code)}</span></div></div>
    </div></td>
    <td><span class="cell-main">${esc(s.role_title || '—')}</span>
      <div class="cell-user__sub">${esc(DEPARTMENT_LABELS[s.department] || s.department || '—')}${s.qualification ? ` · ${esc(s.qualification)}` : ''}</div></td>
    <td>${s.phone ? esc(s.phone) : '—'}<div class="cell-user__sub">${esc(s.email || '')}</div></td>
    <td>${s.class_teacher_of ? `<span class="tag tag--green">${esc(s.class_teacher_of)}</span>` : '<span class="muted small">—</span>'}</td>
    <td>${s.user_role ? `<span class="tag">${esc(ROLE_LABELS[s.user_role] || s.user_role)}</span><div class="cell-user__sub">${esc(s.user_email || '')}</div>` : '<span class="muted small">No login</span>'}</td>
    ${canSeeSalary ? `<td class="num">${Number(s.monthly_salary || 0) > 0 ? npr(s.monthly_salary) : '—'}</td>` : ''}
    <td><span class="badge ${STATUS_BADGE[s.status] || 'badge--muted'}">${esc(STATUS_LABELS[s.status] || s.status || '—')}</span></td>
    ${isAdmin ? `<td class="num"><button class="btn btn--soft btn--sm" type="button" data-edit="${s.id}">${icon('users', 14)} Edit</button></td>` : ''}
  </tr>`;

  const applyFilters = () => {
    const q = searchInput.value.trim().toLowerCase();
    const dept = deptSelect.value;
    const status = statusSelect.value;
    const rows = all.filter((s) => {
      if (dept && s.department !== dept) return false;
      if (status && s.status !== status) return false;
      if (!q) return true;
      return [s.full_name, s.full_name_np, s.employee_code, s.role_title, s.email]
        .some((v) => String(v || '').toLowerCase().includes(q));
    });
    countEl.textContent = `Showing ${rows.length} of ${all.length} ${plural(all.length, 'staff member')}`;
    body.innerHTML = rows.length
      ? rows.map(rowHtml).join('')
      : `<tr><td colspan="${colSpan}">${emptyState('staff', 'No staff match these filters', 'Try a different search term or clear the department and status filters.')}</td></tr>`;
  };

  searchInput.addEventListener('input', applyFilters);
  deptSelect.addEventListener('change', applyFilters);
  statusSelect.addEventListener('change', applyFilters);
  applyFilters();

  if (isAdmin) {
    root.querySelector('#add-staff-btn').addEventListener('click', () => {
      openStaffModal(ctx, null, () => ctx.refresh());
    });
    body.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-edit]');
      if (!btn) return;
      const staff = all.find((s) => s.id === Number(btn.dataset.edit));
      if (staff) openStaffModal(ctx, staff, () => ctx.refresh());
    });
  }
}

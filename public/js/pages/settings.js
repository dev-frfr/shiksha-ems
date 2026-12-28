// Shiksha EMS — school profile and settings (single school).
import { get, patch, esc, num } from '../api.js';
import {
  icon, setBusy, showFormError, toast
} from '../ui.js';

const SCHOOL_TYPES = [
  { value: 'community', label: 'Community school (सामुदायिक)' },
  { value: 'institutional', label: 'Institutional school (संस्थागत)' }
];

function detailRow(label, value, mono = false) {
  const shown = value === null || value === undefined || value === '' ? '—' : String(value);
  return `<div class="kv"><span class="kv__k" style="display:block">${esc(label)}</span><span class="kv__v${mono ? ' mono' : ''}">${esc(shown)}</span></div>`;
}

export async function renderPage(root, ctx) {
  const role = ctx.user.role;
  const isAdmin = role === 'admin';
  const res = await get('/api/settings');
  const s = res.data || {};
  const todayBs = res.today_bs || (ctx.meta && ctx.meta.today_bs_short) || '—';
  const typeLabel = (SCHOOL_TYPES.find((t) => t.value === s.type) || {}).label || s.type || '—';

  const intro = `<div class="page-head">
    <div>
      <div class="eyebrow">School settings</div>
      <h1>School profile</h1>
      <p class="page-head__sub">${isAdmin
        ? 'Update the school’s name, address, contact details and academic defaults. Changes apply immediately across report cards, receipts, notices and exports.'
        : 'School identity and academic defaults used on report cards, receipts, notices and IEMIS exports. Only the school admin can change these — contact the office if something needs correcting.'}</p>
    </div>
    <div class="page-head__actions">
      <span class="tag tag--green">${icon('calendar', 13)} Today · ${esc(todayBs)} BS</span>
    </div>
  </div>`;

  const identityCard = `<section class="card card--pad">
    <div class="card__head">
      <div><h2 class="card__title">School identity</h2><div class="card__sub">Shown in the sidebar, report cards, receipts and exported files</div></div>
    </div>
    <div class="stack--sm" style="display:grid;gap:11px">
      ${detailRow('School name (English)', s.name)}
      ${detailRow('School name (Nepali)', s.name_np)}
      ${detailRow('Motto', s.motto)}
      ${detailRow('School type', typeLabel)}
      ${detailRow('Established (BS)', s.established_bs, true)}
      ${detailRow('Principal', s.principal_name)}
      ${detailRow('School code', s.code, true)}
      ${detailRow('Current academic year', s.academic_year_bs ? `${s.academic_year_bs} BS` : '—', true)}
    </div>
  </section>`;

  const contactCard = `<section class="card card--pad">
    <div class="card__head">
      <div><h2 class="card__title">Address &amp; contact</h2><div class="card__sub">Used on official notices, receipts and the public profile</div></div>
    </div>
    <div class="stack--sm" style="display:grid;gap:11px">
      ${detailRow('Street / area', s.address)}
      ${detailRow('Ward', s.ward, true)}
      ${detailRow('Municipality / rural municipality', s.palika)}
      ${detailRow('District', s.district)}
      ${detailRow('Province', s.province)}
      ${detailRow('Phone', s.phone, true)}
      ${detailRow('Email', s.email)}
      ${detailRow('Website', s.website)}
    </div>
  </section>`;

  const numericCard = `<section class="card card--pad">
    <div class="card__head">
      <div><h2 class="card__title">Academic rules</h2><div class="card__sub">Defaults applied to dashboards, attendance alerts and report cards</div></div>
    </div>
    <div class="stack--sm" style="display:grid;gap:11px">
      ${detailRow('Attendance threshold', s.attendance_threshold != null ? `${s.attendance_threshold}%` : '—', true)}
      ${detailRow('Academic year', s.academic_year_bs && s.ay_start_ad ? `${s.academic_year_bs} BS (${s.ay_start_ad} to ${s.ay_end_ad})` : '—', true)}
    </div>
    <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Students below the attendance threshold are flagged on the dashboard and in class lists. Report cards use the NEB letter-grade bands.</span></div>
  </section>`;

  const editCard = `<section class="card card--pad">
    <div class="card__head">
      <div><h2 class="card__title">Edit school profile</h2><div class="card__sub">All changes are written to the activity log</div></div>
    </div>
    <div class="form-error" id="set-error" role="alert" hidden></div>
    <form id="set-form" novalidate>
      <div class="form-grid">
        <div class="field span-2"><label for="set-name">School name (English) <span class="req">*</span></label>
          <input id="set-name" name="name" maxlength="160" required value="${esc(s.name || '')}"></div>
        <div class="field"><label for="set-np">School name (Nepali)</label>
          <input id="set-np" name="name_np" maxlength="160" lang="ne" value="${esc(s.name_np || '')}"></div>
        <div class="field"><label for="set-motto">Motto</label>
          <input id="set-motto" name="motto" maxlength="160" value="${esc(s.motto || '')}" placeholder="e.g. शिक्षा नै ज्ञानको आधार"></div>
        <div class="field"><label for="set-type">School type <span class="req">*</span></label>
          <select id="set-type" name="type">${SCHOOL_TYPES.map((t) => `<option value="${t.value}" ${s.type === t.value ? 'selected' : ''}>${esc(t.label)}</option>`).join('')}</select></div>
        <div class="field"><label for="set-principal">Principal</label>
          <input id="set-principal" name="principal_name" maxlength="120" value="${esc(s.principal_name || '')}"></div>
        <div class="field"><label for="set-est">Established (BS)</label>
          <input id="set-est" name="established_bs" maxlength="10" inputmode="numeric" value="${esc(s.established_bs || '')}" placeholder="2052-01-15"></div>
        <div class="field"><label for="set-threshold">Attendance threshold (%) <span class="req">*</span></label>
          <input id="set-threshold" name="attendance_threshold" type="number" min="50" max="100" step="1" inputmode="numeric" required value="${esc(s.attendance_threshold ?? 85)}"></div>
        <div class="field span-2"><label for="set-address">Address / street</label>
          <input id="set-address" name="address" maxlength="200" value="${esc(s.address || '')}" placeholder="e.g. Ward 4, Banepa–Dhulikhel Road"></div>
        <div class="field"><label for="set-ward">Ward</label>
          <input id="set-ward" name="ward" type="number" min="1" max="99" step="1" inputmode="numeric" value="${esc(s.ward ?? '')}"></div>
        <div class="field"><label for="set-palika">Municipality / rural municipality</label>
          <input id="set-palika" name="palika" maxlength="120" value="${esc(s.palika || '')}"></div>
        <div class="field"><label for="set-district">District</label>
          <input id="set-district" name="district" maxlength="80" value="${esc(s.district || '')}"></div>
        <div class="field"><label for="set-province">Province</label>
          <input id="set-province" name="province" maxlength="80" value="${esc(s.province || '')}"></div>
        <div class="field"><label for="set-phone">Phone</label>
          <input id="set-phone" name="phone" type="tel" maxlength="40" inputmode="tel" value="${esc(s.phone || '')}"></div>
        <div class="field"><label for="set-email">Email</label>
          <input id="set-email" name="email" type="email" maxlength="120" value="${esc(s.email || '')}"></div>
        <div class="field span-2"><label for="set-website">Website</label>
          <input id="set-website" name="website" maxlength="200" value="${esc(s.website || '')}" placeholder="https://…"></div>
      </div>
      <div style="display:flex;gap:10px;justify-content:flex-end;margin-top:18px;flex-wrap:wrap">
        <button class="btn btn--ghost" type="button" id="set-reset">Reset changes</button>
        <button class="btn btn--primary" type="submit" id="set-submit">${icon('check', 16)} Save school profile</button>
      </div>
    </form>
  </section>`;

  root.innerHTML = `<div class="page">
    ${intro}
    <div class="grid-2--wide grid-2">
      <div class="stack">
        ${isAdmin ? editCard : identityCard}
        ${isAdmin ? '' : contactCard}
      </div>
      <div class="stack">
        ${isAdmin ? identityCard : ''}
        ${isAdmin ? '' : numericCard}
        ${isAdmin ? contactCard : ''}
        ${isAdmin ? numericCard : ''}
      </div>
    </div>
  </div>`;

  if (!isAdmin) return;

  const form = root.querySelector('#set-form');
  const errorBox = root.querySelector('#set-error');
  const submitBtn = root.querySelector('#set-submit');
  const resetBtn = root.querySelector('#set-reset');

  resetBtn.addEventListener('click', () => {
    showFormError(errorBox, '');
    form.reset();
    // form.reset restores the server-rendered defaults, which match the loaded profile.
  });

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(errorBox, '');
    const fd = new FormData(form);
    const val = (k) => String(fd.get(k) || '').trim();
    const name = val('name');
    if (!name) { showFormError(errorBox, 'School name is required.'); root.querySelector('#set-name').focus(); return; }
    const threshold = Number(val('attendance_threshold'));
    if (!Number.isInteger(threshold) || threshold < 50 || threshold > 100) {
      showFormError(errorBox, 'Attendance threshold must be a whole number between 50 and 100.'); root.querySelector('#set-threshold').focus(); return;
    }
    const est = val('established_bs');
    if (est && !/^\d{4}-\d{2}-\d{2}$/.test(est)) {
      showFormError(errorBox, 'Established date (BS) must look like 2052-01-15.'); root.querySelector('#set-est').focus(); return;
    }
    const wardRaw = val('ward');
    const payload = {
      name,
      name_np: val('name_np'),
      motto: val('motto'),
      type: val('type'),
      address: val('address'),
      ward: wardRaw === '' ? null : Number(wardRaw),
      palika: val('palika'),
      district: val('district'),
      province: val('province'),
      phone: val('phone'),
      email: val('email'),
      website: val('website'),
      principal_name: val('principal_name'),
      established_bs: est,
      attendance_threshold: threshold
    };
    setBusy(submitBtn, true, 'Saving…');
    try {
      const updated = await patch('/api/settings', payload);
      toast('School profile saved.');
      // Update the signed-in user's cached school header and re-render with fresh data.
      if (updated && updated.data) ctx.updateSchool(updated.data);
      await ctx.refresh();
    } catch (err) {
      showFormError(errorBox, err.message || 'Could not save the school profile.');
      setBusy(submitBtn, false);
    }
  });
}

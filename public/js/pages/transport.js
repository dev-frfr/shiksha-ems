// Shiksha EMS — school bus routes, drivers and assigned students.
import { get, post, patch, esc, npr, num, plural } from '../api.js';
import {
  icon, openModal, setBusy, showFormError, toast, emptyState
} from '../ui.js';

function statCard({ label, value, iconName, tone = '', sub = '' }) {
  return `<div class="stat">
    <div class="stat__top"><span class="stat__label">${esc(label)}</span>
      <span class="stat__icon${tone ? ` stat__icon--${tone}` : ''}">${icon(iconName, 17)}</span></div>
    <div class="stat__value">${value}</div>
    ${sub ? `<div class="stat__sub">${sub}</div>` : ''}
  </div>`;
}

function openRouteModal(route, onDone) {
  const isEdit = Boolean(route);
  const content = `<div class="form-error" id="rt-error" role="alert" hidden></div>
    <form id="rt-form" novalidate>
      <div class="form-grid">
        <div class="field"><label for="rt-name">Route name <span class="req">*</span></label>
          <input id="rt-name" name="route_name" maxlength="120" autocomplete="off" required value="${esc(route?.route_name || '')}" placeholder="e.g. Dhulikhel–Banepa Road"></div>
        <div class="field"><label for="rt-bus">Bus number <span class="req">*</span></label>
          <input id="rt-bus" name="bus_number" maxlength="30" autocomplete="off" required value="${esc(route?.bus_number || '')}" placeholder="e.g. BA 2 KHA 4521"></div>
        <div class="field"><label for="rt-driver">Driver name <span class="req">*</span></label>
          <input id="rt-driver" name="driver_name" maxlength="120" autocomplete="off" required value="${esc(route?.driver_name || '')}" placeholder="Full name"></div>
        <div class="field"><label for="rt-dphone">Driver phone</label>
          <input id="rt-dphone" name="driver_phone" type="tel" maxlength="20" inputmode="tel" value="${esc(route?.driver_phone || '')}" placeholder="98XXXXXXXX"></div>
        <div class="field"><label for="rt-helper">Helper / conductor</label>
          <input id="rt-helper" name="helper_name" maxlength="120" autocomplete="off" value="${esc(route?.helper_name || '')}" placeholder="Optional"></div>
        <div class="field"><label for="rt-depart">Departure time</label>
          <input id="rt-depart" name="departure_time" type="time" value="${esc(route?.departure_time || '')}"></div>
        <div class="field"><label for="rt-fee">Monthly fee (NPR) <span class="req">*</span></label>
          <input id="rt-fee" name="monthly_fee" type="number" min="0" max="100000" step="0.01" inputmode="decimal" required value="${esc(route?.monthly_fee ?? '')}" placeholder="e.g. 1200"></div>
        <div class="field span-2"><label for="rt-stops">Stops <span class="req">*</span></label>
          <textarea id="rt-stops" name="stops" maxlength="400" required placeholder="List the stops in order, separated by commas">${esc(route?.stops || '')}</textarea></div>
      </div>
      <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Students are assigned to this route from their student profile. The monthly fee is shown here for reference and follows the route into fee planning.</span></div>
    </form>`;
  const footer = `<button class="btn btn--ghost" type="button" data-cancel>Cancel</button>
    <button class="btn btn--primary" type="submit" form="rt-form" id="rt-submit">${icon(isEdit ? 'check' : 'plus', 16)} ${isEdit ? 'Save changes' : 'Add route'}</button>`;

  openModal({
    title: isEdit ? 'Edit transport route' : 'Add a transport route',
    eyebrow: isEdit ? route.route_name : 'Transport',
    size: 'lg',
    content,
    footer,
    onMount: (el, close) => {
      const form = el.querySelector('#rt-form');
      const errorBox = el.querySelector('#rt-error');
      const submitBtn = el.querySelector('#rt-submit');
      el.querySelector('[data-cancel]').addEventListener('click', close);
      form.addEventListener('submit', async (e) => {
        e.preventDefault();
        showFormError(errorBox, '');
        const fd = new FormData(form);
        const val = (k) => String(fd.get(k) || '').trim();
        if (!val('route_name')) { showFormError(errorBox, 'Please enter the route name.'); el.querySelector('#rt-name').focus(); return; }
        if (!val('bus_number')) { showFormError(errorBox, 'Please enter the bus number.'); el.querySelector('#rt-bus').focus(); return; }
        if (!val('driver_name')) { showFormError(errorBox, 'Please enter the driver’s name.'); el.querySelector('#rt-driver').focus(); return; }
        if (!val('stops')) { showFormError(errorBox, 'Please list the stops on this route.'); el.querySelector('#rt-stops').focus(); return; }
        const fee = val('monthly_fee') === '' ? 0 : Number(val('monthly_fee'));
        if (!Number.isFinite(fee) || fee < 0) { showFormError(errorBox, 'Monthly fee must be zero or a positive amount.'); el.querySelector('#rt-fee').focus(); return; }
        const payload = {
          route_name: val('route_name'), bus_number: val('bus_number'), driver_name: val('driver_name'),
          driver_phone: val('driver_phone'), helper_name: val('helper_name'), stops: val('stops'),
          departure_time: val('departure_time'), monthly_fee: fee
        };
        setBusy(submitBtn, true, 'Saving…');
        try {
          if (isEdit) {
            await patch(`/api/transport/routes/${route.id}`, payload);
            close();
            toast(`Updated route ${payload.route_name}.`);
          } else {
            await post('/api/transport/routes', payload);
            close();
            toast(`Route ${payload.route_name} added.`);
          }
          await onDone();
        } catch (err) {
          showFormError(errorBox, err.message || 'Could not save the transport route.');
          setBusy(submitBtn, false);
        }
      });
    }
  });
}

export async function renderPage(root, ctx) {
  const role = ctx.user.role;
  const isAdmin = role === 'admin';
  const res = await get('/api/transport/routes');
  const routes = res.data || [];

  const totalStudents = routes.reduce((s, r) => s + Number(r.student_count || 0), 0);
  const totalMonthly = routes.reduce((s, r) => s + Number(r.student_count || 0) * Number(r.monthly_fee || 0), 0);
  const routeStudents = routes.reduce((s, r) => s + (r.students || []).length, 0);

  const cards = routes.length
    ? routes.map((r) => {
        const students = r.students || [];
        return `<section class="card card--pad" data-route="${r.id}">
          <div style="display:flex;flex-wrap:wrap;gap:12px;align-items:flex-start;justify-content:space-between">
            <div>
              <div style="display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-bottom:4px">
                <h2 class="card__title">${esc(r.route_name)}</h2>
                <span class="tag tag--mono">${esc(r.bus_number)}</span>
                ${r.departure_time ? `<span class="tag">${icon('calendar', 12)} ${esc(r.departure_time)}</span>` : ''}
              </div>
              <div class="muted small" style="display:flex;flex-wrap:wrap;gap:4px 12px">
                <span>${icon('users', 13)} Driver: <strong>${esc(r.driver_name)}</strong>${r.driver_phone ? ` · ${esc(r.driver_phone)}` : ''}</span>
                ${r.helper_name ? `<span>Helper: ${esc(r.helper_name)}</span>` : ''}
                <span>Fee: <strong>${npr(r.monthly_fee)}</strong>/month</span>
              </div>
            </div>
            <div style="display:flex;gap:6px;align-items:center;flex-wrap:wrap">
              <span class="badge badge--partial">${num(r.student_count)} ${plural(r.student_count, 'student')}</span>
              ${isAdmin ? `<button class="btn btn--soft btn--sm" type="button" data-edit-route="${r.id}">${icon('bus', 14)} Edit route</button>` : ''}
            </div>
          </div>

          <div class="form-note form-note--info" style="margin:12px 0">${icon('bus', 16)}<span><strong>Stops:</strong> ${esc(r.stops)}</span></div>

          ${students.length
            ? `<div class="table-wrap"><table class="table">
                <thead><tr><th>Student</th><th>Class</th><th class="num">Roll</th><th>Guardian</th><th>Guardian phone</th></tr></thead>
                <tbody>${students.map((s) => `<tr>
                  <td><span class="cell-main">${esc(s.full_name)}</span></td>
                  <td>${esc(s.class_name || '—')}</td>
                  <td class="num">${esc(s.roll_no ?? '—')}</td>
                  <td>${esc(s.guardian_name || '—')}</td>
                  <td>${s.guardian_phone ? `<a href="tel:${esc(s.guardian_phone)}">${esc(s.guardian_phone)}</a>` : '—'}</td>
                </tr>`).join('')}</tbody>
              </table></div>`
            : `<div class="muted small" style="padding:10px 0 2px">No students assigned to this route yet.${isAdmin ? ' Assign a route from a student’s profile.' : ''}</div>`}
        </section>`;
      }).join('')
    : `<section class="card card--pad">${emptyState('bus', 'No transport routes yet', isAdmin ? 'Add the school’s first bus route with its driver, stops and monthly fee.' : 'Bus routes added by the school admin will appear here.')}</section>`;

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Transport</div>
        <h1>School transport</h1>
        <p class="page-head__sub">Bus routes, vehicles, drivers and the students assigned to each route.${isAdmin ? ' Add routes and update driver or fee details here; assign students from their student profile.' : ' Routes, stops and assigned students are maintained by the school admin.'}</p>
      </div>
      <div class="page-head__actions">
        ${isAdmin ? `<button class="btn btn--primary" type="button" id="rt-add">${icon('plus', 16)} Add route</button>` : ''}
      </div>
    </div>

    ${routes.length ? `<div class="stat-grid" style="margin-bottom:16px">
      ${statCard({ label: 'Bus routes', value: num(routes.length), iconName: 'bus', tone: 'green', sub: `${num(new Set(routes.map((r) => r.bus_number)).size)} ${plural(new Set(routes.map((r) => r.bus_number)).size, 'vehicle')}` })}
      ${statCard({ label: 'Students using transport', value: num(totalStudents), iconName: 'users', tone: 'gold', sub: `${num(routeStudents)} assignments across routes` })}
      ${statCard({ label: 'Monthly transport billing', value: npr(totalMonthly), iconName: 'wallet', tone: 'crimson', sub: 'Student count × route monthly fee' })}
      ${statCard({ label: 'Drivers', value: num(new Set(routes.map((r) => r.driver_name)).size), iconName: 'staff', sub: routes.map((r) => r.driver_name).filter((v, i, a) => a.indexOf(v) === i).join(', ') })}
    </div>` : ''}

    <div class="stack">${cards}</div>
  </div>`;

  if (isAdmin) {
    root.querySelector('#rt-add')?.addEventListener('click', () => {
      openRouteModal(null, () => ctx.refresh());
    });
    root.querySelector('.stack').addEventListener('click', (e) => {
      const btn = e.target.closest('[data-edit-route]');
      if (!btn) return;
      const route = routes.find((r) => r.id === Number(btn.dataset.editRoute));
      if (route) openRouteModal(route, () => ctx.refresh());
    });
  }
}

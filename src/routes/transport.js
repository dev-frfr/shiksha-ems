// School bus routes and student assignments.
import { all, get, run } from '../db.js';
import {
  HttpError, requireStr, optionalStr, numberIn, idParam
} from '../http-utils.js';
import { round2 } from '../grades.js';
import { addRoute, requireRole, audit, respond } from '../app-core.js';

function loadRoute(id) {
  const route = get('SELECT * FROM transport_routes WHERE id = ?', id);
  if (!route) throw new HttpError(404, 'Transport route not found');
  return route;
}

function listRoutes() {
  const routes = all('SELECT * FROM transport_routes ORDER BY id');
  const students = all(
    `SELECT s.id, s.full_name, s.guardian_name, s.guardian_phone, s.roll_no,
            c.name AS class_name, s.transport_route_id
     FROM students s LEFT JOIN classes c ON c.id = s.class_id
     WHERE s.transport_route_id IS NOT NULL AND s.status = 'active'
     ORDER BY c.grade, c.section, s.roll_no, s.full_name`
  );
  return routes.map((route) => {
    const assigned = students
      .filter((s) => s.transport_route_id === route.id)
      .map(({ transport_route_id, ...rest }) => rest);
    return { ...route, monthly_fee: round2(route.monthly_fee), students: assigned, student_count: assigned.length };
  });
}

addRoute('GET', '/api/transport/routes', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant', 'parent');
  return { data: listRoutes() };
});

function parseRoutePayload(b, existing = null) {
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const routeName = requireStr(raw('route_name', existing?.route_name), 'Route name', { max: 120 });
  const busNumber = requireStr(raw('bus_number', existing?.bus_number), 'Bus number', { max: 30 });
  const driverName = requireStr(raw('driver_name', existing?.driver_name), 'Driver name', { max: 120 });
  const driverPhone = optionalStr(raw('driver_phone', existing?.driver_phone), 'Driver phone', { max: 20 });
  const helperName = optionalStr(raw('helper_name', existing?.helper_name), 'Helper name', { max: 120 });
  const stops = requireStr(raw('stops', existing?.stops), 'Stops', { max: 400 });
  const departureTime = optionalStr(raw('departure_time', existing?.departure_time), 'Departure time', { max: 10 });
  if (departureTime && !/^([01]\d|2[0-3]):[0-5]\d$/.test(departureTime)) {
    throw new HttpError(400, 'Departure time must look like 07:15');
  }
  const monthlyFee = round2(numberIn(
    raw('monthly_fee', existing?.monthly_fee ?? 0) === '' || raw('monthly_fee', existing?.monthly_fee ?? 0) === null
      ? 0
      : raw('monthly_fee', existing?.monthly_fee ?? 0),
    'Monthly fee', { min: 0, max: 100_000 }
  ));
  const dup = existing
    ? get('SELECT id FROM transport_routes WHERE route_name = ? AND id != ?', routeName, existing.id)
    : get('SELECT id FROM transport_routes WHERE route_name = ?', routeName);
  if (dup) throw new HttpError(409, 'A transport route with this name already exists');
  return { routeName, busNumber, driverName, driverPhone, helperName, stops, departureTime, monthlyFee };
}

addRoute('POST', '/api/transport/routes', async (ctx) => {
  requireRole(ctx, 'admin');
  const p = parseRoutePayload(ctx.body);
  const res = run(
    `INSERT INTO transport_routes (route_name, bus_number, driver_name, driver_phone, helper_name, stops,
       departure_time, monthly_fee)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    p.routeName, p.busNumber, p.driverName, p.driverPhone, p.helperName, p.stops, p.departureTime, p.monthlyFee
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'transport.create', 'transport_route', id, `Added route ${p.routeName} (${p.busNumber})`);
  return respond(201, { data: listRoutes().find((r) => r.id === id) || loadRoute(id) });
});

addRoute('PATCH', '/api/transport/routes/:id', async (ctx) => {
  requireRole(ctx, 'admin');
  const existing = loadRoute(idParam(ctx.params.id));
  const p = parseRoutePayload(ctx.body, existing);
  run(
    `UPDATE transport_routes SET route_name = ?, bus_number = ?, driver_name = ?, driver_phone = ?,
       helper_name = ?, stops = ?, departure_time = ?, monthly_fee = ? WHERE id = ?`,
    p.routeName, p.busNumber, p.driverName, p.driverPhone, p.helperName, p.stops, p.departureTime,
    p.monthlyFee, existing.id
  );
  audit(ctx.user, 'transport.update', 'transport_route', existing.id, `Updated route ${p.routeName}`);
  return { data: listRoutes().find((r) => r.id === existing.id) || loadRoute(existing.id) };
});

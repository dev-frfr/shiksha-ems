// School notices and circulars.
import { get, run } from '../db.js';
import {
  HttpError, requireStr, optionalStr, oneOf, idParam
} from '../http-utils.js';
import { isValidBS } from '../bs.js';
import {
  addRoute, requireRole, audit, respond, NOTICE_CATEGORIES, NOTICE_AUDIENCES
} from '../app-core.js';
import { listNotices } from '../dashboard.js';

function loadNotice(id) {
  const row = get(
    `SELECT n.*, u.name AS created_by_name FROM notices n
     LEFT JOIN users u ON u.id = n.created_by WHERE n.id = ?`,
    id
  );
  if (!row) throw new HttpError(404, 'Notice not found');
  return row;
}

function boolFlag(value, fallback) {
  if (value === undefined || value === null || value === '') return fallback;
  if (value === true || value === 1 || value === '1' || value === 'true') return 1;
  if (value === false || value === 0 || value === '0' || value === 'false') return 0;
  throw new HttpError(400, 'Pinned must be true or false');
}

addRoute('GET', '/api/notices', async (ctx) => {
  requireRole(ctx, 'admin', 'teacher', 'accountant', 'parent');
  return {
    data: listNotices({ audience: ctx.user.role === 'parent' ? 'parent' : null, limit: 100 })
  };
});

addRoute('POST', '/api/notices', async (ctx) => {
  requireRole(ctx, 'admin');
  const b = ctx.body;
  const title = requireStr(b.title, 'Notice title', { max: 160 });
  const category = oneOf(b.category ?? 'general', 'Category', NOTICE_CATEGORIES);
  const audience = oneOf(b.audience ?? 'all', 'Audience', NOTICE_AUDIENCES);
  const eventDateBs = optionalStr(b.event_date_bs, 'Event date (BS)', { max: 10 });
  if (eventDateBs && !isValidBS(eventDateBs)) {
    throw new HttpError(400, 'Event date (BS) must be a real BS date written like 2083-09-20');
  }
  const body = requireStr(b.body, 'Notice body', { max: 2000 });
  const pinned = boolFlag(b.pinned, 0);
  const res = run(
    `INSERT INTO notices (title, category, audience, event_date_bs, body, pinned, created_by)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    title, category, audience, eventDateBs, body, pinned, ctx.user.id
  );
  const id = Number(res.lastInsertRowid);
  audit(ctx.user, 'notice.create', 'notice', id, `Published notice “${title}”`);
  return respond(201, { data: loadNotice(id) });
});

addRoute('PATCH', '/api/notices/:id', async (ctx) => {
  requireRole(ctx, 'admin');
  const existing = loadNotice(idParam(ctx.params.id));
  const b = ctx.body;
  const raw = (key, fallback = undefined) => (key in b ? b[key] : fallback);
  const title = requireStr(raw('title', existing.title), 'Notice title', { max: 160 });
  const category = oneOf(raw('category', existing.category), 'Category', NOTICE_CATEGORIES);
  const audience = oneOf(raw('audience', existing.audience), 'Audience', NOTICE_AUDIENCES);
  const eventDateBs = optionalStr(raw('event_date_bs', existing.event_date_bs), 'Event date (BS)', { max: 10 });
  if (eventDateBs && !isValidBS(eventDateBs)) {
    throw new HttpError(400, 'Event date (BS) must be a real BS date written like 2083-09-20');
  }
  const body = requireStr(raw('body', existing.body), 'Notice body', { max: 2000 });
  const pinned = boolFlag(raw('pinned', existing.pinned), existing.pinned);
  run(
    `UPDATE notices SET title = ?, category = ?, audience = ?, event_date_bs = ?, body = ?, pinned = ?
     WHERE id = ?`,
    title, category, audience, eventDateBs, body, pinned, existing.id
  );
  audit(ctx.user, 'notice.update', 'notice', existing.id, `Updated notice “${title}”`);
  return { data: loadNotice(existing.id) };
});

addRoute('DELETE', '/api/notices/:id', async (ctx) => {
  requireRole(ctx, 'admin');
  const existing = loadNotice(idParam(ctx.params.id));
  run('DELETE FROM notices WHERE id = ?', existing.id);
  audit(ctx.user, 'notice.delete', 'notice', existing.id, `Deleted notice “${existing.title}”`);
  return { ok: true };
});

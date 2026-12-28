// Audit log of administrative actions.
import { all, get } from '../db.js';
import { addRoute, requireRole } from '../app-core.js';

addRoute('GET', '/api/audit', async (ctx) => {
  requireRole(ctx, 'admin');
  const limitRaw = ctx.query.get('limit');
  const limit = Math.min(200, Math.max(1, Number(limitRaw) || 100));
  const data = all(
    `SELECT l.id, l.action, l.entity, l.entity_id, l.detail, l.created_at, u.name AS user_name
     FROM audit_logs l LEFT JOIN users u ON u.id = l.user_id
     ORDER BY l.id DESC LIMIT ?`,
    limit
  );
  return { data, total: Number(get('SELECT COUNT(*) AS c FROM audit_logs').c || 0) };
});

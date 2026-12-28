// Role-aware dashboard endpoint.
import { addRoute } from '../app-core.js';
import { buildSchoolDashboard, buildParentDashboard } from '../dashboard.js';

addRoute('GET', '/api/dashboard', async (ctx) => {
  if (ctx.user.role === 'parent') return buildParentDashboard(ctx.user);
  return buildSchoolDashboard({ includeFees: ctx.user.role !== 'teacher' });
});

// Shiksha EMS — zero-framework Node HTTP server. Static frontend + JSON API.
import http from 'node:http';
import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

import { get, run, db } from './db.js';
import { HttpError, parseCookies, readJsonBody } from './http-utils.js';
import { routes, hydrateUser } from './app-core.js';

// Side-effect imports register every route on the shared registry.
import './routes/auth.js';
import './routes/dashboard.js';
import './routes/classes.js';
import './routes/students.js';
import './routes/attendance.js';
import './routes/staff.js';
import './routes/exams.js';
import './routes/fees.js';
import './routes/finance.js';
import './routes/library.js';
import './routes/transport.js';
import './routes/notices.js';
import './routes/homework.js';
import './routes/timetable.js';
import './routes/messages.js';
import './routes/iemis.js';
import './routes/audit.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = resolve(__dirname, '..', 'public');
const PORT = process.env.PORT !== undefined && process.env.PORT !== '' ? Number(process.env.PORT) : 3000;
const HOST = process.env.HOST || '0.0.0.0';
const SESSION_COOKIE = 'sid';

// ---------- HTTP helpers ----------
function applySecurityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Referrer-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=()');
}

function json(res, status, payload, extraHeaders = {}) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...extraHeaders
  });
  res.end(body);
}

function getSessionUser(req) {
  const token = parseCookies(req)[SESSION_COOKIE];
  if (!token) return null;
  const row = get(
    `SELECT u.id, u.name, u.email, u.phone, u.role, u.staff_id, u.student_id, s.expires_at
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
    token
  );
  if (!row) return null;
  if (row.expires_at <= new Date().toISOString()) {
    run('DELETE FROM sessions WHERE token = ?', token);
    return null;
  }
  return hydrateUser({ ...row, token });
}

// ---------- API dispatcher ----------
const STATE_CHANGING_METHODS = new Set(['POST', 'PATCH', 'PUT', 'DELETE']);

async function handleApi(req, res, url, pathname) {
  if (STATE_CHANGING_METHODS.has(req.method)) {
    // CSRF defence-in-depth: SameSite=Lax cookie + custom header + Origin check.
    if (req.headers['x-requested-with'] !== 'shiksha-ems') {
      throw new HttpError(403, 'Missing X-Requested-With header');
    }
    const origin = req.headers.origin;
    if (origin) {
      let originHost = '';
      try {
        originHost = new URL(origin).host;
      } catch {
        throw new HttpError(403, 'Invalid Origin header');
      }
      if (originHost !== req.headers.host) throw new HttpError(403, 'Cross-origin request blocked');
    }
  }

  const user = getSessionUser(req);
  const body = STATE_CHANGING_METHODS.has(req.method) ? await readJsonBody(req) : {};
  let matched = null;
  let params = {};
  for (const route of routes) {
    if (route.method !== req.method) continue;
    const m = route.regex.exec(pathname);
    if (!m) continue;
    matched = route;
    route.keys.forEach((key, i) => { params[key] = decodeURIComponent(m[i + 1]); });
    break;
  }
  if (!matched) {
    const pathExists = routes.some((r) => r.regex.test(pathname));
    throw new HttpError(pathExists ? 405 : 404, pathExists ? 'Method not allowed' : 'API endpoint not found');
  }
  if (!matched.public && !user) throw new HttpError(401, 'Please sign in to continue');

  const ctx = { req, res, url, query: url.searchParams, params, body, user };
  const result = await matched.handler(ctx);
  if (res.writableEnded) return;
  if (result === null || result === undefined) {
    res.writeHead(204);
    res.end();
    return;
  }
  if (result && result.__status) json(res, result.__status, result.body);
  else json(res, 200, result);
}

// ---------- static files ----------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.mjs': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.csv': 'text/csv; charset=utf-8',
  '.webmanifest': 'application/manifest+json'
};
const HTML_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
  "font-src 'self' https://fonts.gstatic.com",
  "img-src 'self' data: blob:",
  "connect-src 'self'",
  "object-src 'none'",
  "base-uri 'none'",
  "frame-ancestors 'none'",
  "form-action 'self'"
].join('; ');

async function serveStatic(req, res, pathname) {
  let decoded;
  try {
    decoded = decodeURIComponent(pathname);
  } catch {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }
  if (decoded.includes('\0') || decoded.includes('\\')) {
    res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Bad request');
    return;
  }
  if (decoded === '/' || decoded === '') decoded = '/index.html';
  const filePath = resolve(PUBLIC_DIR, `.${decoded}`);
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Forbidden');
    return;
  }
  let info;
  try {
    info = await stat(filePath);
  } catch {
    info = null;
  }
  if (!info || !info.isFile()) {
    res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Not found');
    return;
  }
  const ext = extname(filePath).toLowerCase();
  const headers = {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': info.size,
    'Cache-Control': 'no-cache'
  };
  if (ext === '.html') headers['Content-Security-Policy'] = HTML_CSP;
  res.writeHead(200, headers);
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  createReadStream(filePath).on('error', () => res.destroy()).pipe(res);
}

// ---------- server ----------
const server = http.createServer(async (req, res) => {
  applySecurityHeaders(res);
  try {
    const url = new URL(req.url, 'http://localhost');
    const pathname = url.pathname;
    if (pathname === '/api' || pathname.startsWith('/api/')) {
      await handleApi(req, res, url, pathname);
      return;
    }
    if (req.method === 'GET' || req.method === 'HEAD') {
      await serveStatic(req, res, pathname);
      return;
    }
    json(res, 405, { error: 'Method not allowed' });
  } catch (err) {
    if (res.headersSent) {
      res.end();
      return;
    }
    if (err instanceof HttpError) {
      json(res, err.status, { error: err.message });
      return;
    }
    console.error('[shiksha-ems] Unexpected error:', err);
    json(res, 500, { error: 'An unexpected error occurred. Please try again.' });
  }
});

server.listen(PORT, HOST, () => {
  const addr = server.address();
  const actualPort = typeof addr === 'object' && addr ? addr.port : PORT;
  console.log(`Shiksha EMS running at http://localhost:${actualPort}`);
  console.log('Demo accounts use password: demo1234 (see README.md)');
});

function shutdown() {
  server.close(() => {
    try { db.close(); } catch { /* ignore */ }
    process.exit(0);
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

export { server };

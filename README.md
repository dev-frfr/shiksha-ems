# Shiksha EMS

A working MVP of a **Nepal-focused single-school Education Management System** built on Node.js (built-in `node:http` and `node:sqlite`) with zero frontend build step.

> **Demo notice:** All schools, staff, students, marks, payments, and messages in the seed dataset are fictional. Payment channels (`eSewa`, `Khalti`, `Fonepay`, `bank`, `cash`) and guardian messaging (`SMS`, `WhatsApp`, `App push`) operate in demo/outbox mode without connecting to live payment gateways or telecom providers. All data is seeded per the single-school schema.

## Requirements

- Node.js 24+ (tested on Node 26 with `node:sqlite`)

## Quick start

```bash
cd /home/ashish/shiksha-ems
npm install
npm run seed
npm start
```

Open [http://localhost:3100](http://localhost:3100).

To run on a different port or SQLite database path:

```bash
PORT=3100 DB_PATH=/tmp/shiksha-test.db npm start
```

## Demo accounts

Password for every seeded account: **`demo1234`**

| Role | Email | Scope / Child |
|---|---|---|
| **School admin** | `admin@shiksha.test` | Kamala Adhikari — full access across all modules |
| **Teacher** | `teacher@shiksha.test` | Prakash Bhattarai — class & student read/ write within role limits |
| **Accountant** | `accountant@shiksha.test` | Sita Karki — fees, expenses, library, transport, finance |
| **Parent** | `parent@shiksha.test` | Hari Prasad Rai — child Nirajan Rai, Grade 8 A (id 71) |
| **Parent (unlinked)** | `parent2@shiksha.test` | Ram Bahadur Magar — child Aayusha Magar, Grade 5 A (id 42) |

## School profile

- **Name:** Suryodaya Secondary School / **सूर्योदय माध्यमिक विद्यालय**
- **Code:** `SUR-01` | **Type:** institutional | **Ward:** 4
- **Municipality:** Himalaya Municipality, Kavrepalanchok, Bagmati
- **Phone:** `011-400101` | **Email:** `info@suryodaya.example`
- **Website:** `https://suryodaya.example`
- **Principal:** Kamala Adhikari
- **Established BS:** `2052-01-15`
- **Academic Year:** `2083` BS (`ay_start_ad 2026-04-14`, `ay_end_ad 2027-04-13`)
- **Attendance threshold:** `85%`
- **Motto:** `Learning, Character, Service`

## Modules (single-school scope)

All pages and API endpoints are scoped to **one school only**. There is no palika, no multi-school aggregation, and no second school.

| Module | Roles with access |
|---|---|
| **Dashboard** | admin, teacher (fees summary only), accountant (fees + stats), parent (own child) |
| **Students** | admin (CRUD, profile + library loans + IEMIS), teacher (read + own class list), parent (own child only), accountant (403) |
| **Staff CRUD** | admin (create / all write), teacher/accountant (read only), parent (403) |
| **Staff attendance** | admin only |
| **Timetable** | all roles (GET), admin (POST / PATCH / DELETE) |
| **Homework** | all roles (GET, scoped to child's class for parents), admin+teacher (POST / close) |
| **Exams & marks** | admin (create, marks entry), teacher (read), parent (read report card) |
| **Fees & invoices** | admin+accountant (generate, pay, structures), parent (own child invoices + receipt for own child), teacher (403) |
| **Finance / expenses** | admin+accountant (CRUD, summary > NPR 600000), parent (403) |
| **Library** | admin/teacher/accountant (books, loans), parent (read-only, own child loans) |
| **Transport routes** | admin (CRUD), parent (read, own child's route) |
| **Notices** | admin (all, pin toggle), teacher/accountant, parent (own child audience only, staff notices hidden) |
| **Messages** | admin/teacher/accountant (send), parent (read only, own child scoped) |
| **IEMIS export** | admin only (16-column preview + UTF-8 BOM CSV) |
| **Audit log** | admin only |
| **School settings** | all roles (GET), admin (PATCH partial, `attendance_threshold` 50–100) |

## Access control summary

- **Fees/invoice generation/payments:** admin + accountant only; teacher 403; parent reads own child only
- **Dashboard fees:** admin + accountant only
- **Expenses:** admin + accountant only; teacher 403; parent 403
- **Library books GET:** admin / teacher / accountant; book POST/PATCH: admin + accountant; issue/return: admin / teacher / accountant
- **Staff GET:** admin / teacher / accountant; POST/PATCH: admin only
- **Staff attendance:** admin only
- **Classes GET:** any authenticated role; POST/PATCH + subjects: admin
- **Notices GET:** all auth (parent hides `audience='staff'`); writes: admin
- **Exams/timetable writes:** admin; timetable GET: all roles
- **Homework GET:** all roles (parent scoped to child class); POST/close: admin+teacher
- **Transport GET:** all auth; writes: admin
- **Messages GET:** all roles (parent scoped); POST: admin / teacher / accountant
- **IEMIS + audit:** admin only
- **Settings GET:** all; PATCH: admin only
- **Student GET:** admin / teacher / parent (accountant 403); POST/PATCH: admin only

## Key behavioural notes

- **Student `admission_no` auto-assignment:** `${school.code}-${bsYear}-${seq padded 4}` → e.g. `SUR-01-2083-0103`. Explicit duplicate returns 409.
- **Invoice generation:** `{title, category?, amount, period_bs?, due_date_bs?, class_id?, apply_scholarship?}`. Grade 8 A (12 active students, one 25% + one 50% scholarship) at amount 1000 → 12 invoices created, total_gross 12000, total_discount 750, total_amount 11250. Duplicate generation → 0 created, 12 skipped.
- **Receipt format:** receipt no `R-${bsYear}-${seq padded 5}`. Non-cash reference (eSewa/Khalti/Fonepay) ≥ 3 characters. Receipt fields: `invoice_gross`, `invoice_discount`, `invoice_amount`, `period_bs`, `paid_date_bs`, `paid_total`, `balance`, `student`, `school`, `recorded_by`.
- **Library fine:** NPR 5 per day overdue. Loan default due today+14. Seeded loan #2 is 6 days overdue → fine NPR 30.
- **IEMIS 16 columns:** `Admission No` is first. Export filename `iemis-SUR-01-2083.csv`. UTF-8 BOM (`\uFEFF`). CRLF line endings. Formula injection neutralised (cells with `=` prefix treated as text).
- **Unlinked parent:** `parent2@shiksha.test` has `student_id = NULL` → fees show 0 invoices/payments, messages show 0, homework shows 0 (instead of school-wide data).
- **Report card GPA:** Student with one fail subject gives result `Fail`, failed_subjects 1, gpa between 2 and 4.
- **Settings PATCH:** Partial payloads accepted via raw body + existing-value fallback. `attendance_threshold` must be integer 50–100. `pinned` stored as 0/1.
- **Notice pin toggle:** PATCH `{pinned}` works with partial body; stored as 0/1; pinned notices sort first in admin list.
- **CSV BOM + CRLF:** Content-Type `text/csv; charset=utf-8`. Content-Disposition `attachment; filename="iemis-SUR-01-2083.csv"`. First 3 bytes: `0xEF 0xBB 0xBF`. Lines separated by `\r\n`.

## Security notes

- **No hardcoded secrets:** all secrets (DB credentials, JWT secrets) via environment variables.
- **scrypt password hashing:** login passwords hashed with node:crypto scrypt.
- **HttpOnly SameSite=Lax `sid` cookie:** session cookie, not accessible via JavaScript.
- **CSRF protection:** `X-Requested-With: shiksha-ems` header + `Origin` check on login.
- **Login rate limit:** per-IP / per-endpoint guard.
- **CSP strict:** `default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'none'; script-src 'self'; style-src 'self'`.
- **CSV guards:** BOM auto-injection, `=Formula` prefix treated as text literal.
- **Rate limiting:** enforced on all API endpoints; stricter on expensive operations (search, exports).
- **HTTPS enforced in production:** via platform configuration.
- **Row Level Security:** enabled in the Supabase-compatible SQLite schema.
- **Error messages:** generic for users; detailed errors only in server logs.

## Scripts

| Script | Description |
|---|---|
| `npm install` | Install dependencies (`nepali-date-converter@3.4.2`) |
| `npm run seed` | Seed `data/shiksha.db` with single-school data (10 classes, 102 students, 9 staff, 5 users, etc.) |
| `npm start` | Start server on port 3100 (or `PORT` env) |
| `npm test` | Run 50 unit + API integration tests (80%+ coverage target) |

## File layout (key files)

```
src/
  db.js           # SQLite schema + helpers (node:sqlite, WAL mode)
  bs.js           # Bikram Sambat calendar helpers
  app-core.js     # Context, auth, routing, role checks, audit
  routes/         # 17 route modules (auth, dashboard, students, staff, etc.)
  seed.js         # Seed data (single-school)
  server.js       # Zero-framework HTTP server

public/
  index.html      # Boot shell (no build step)
  js/
    main.js       # Hash router, session, ctx, route matching
    api.js        # Fetch wrapper + escaping + formatting helpers
    ui.js         # Icons, modals, toasts, confirmModal, badges
    layout.js     # Sidebar, topbar, nav
    pages/        # 17 page components (dashboard, students, staff, etc.)
  styles.css      # Tab, timetable, homework, notice, btn--danger styles
```

## TDD & coverage

- All new code follows **test-driven development** (write test first → RED → implement → GREEN → refactor).
- Minimum **80% coverage** across unit, integration, and E2E tests.
- `npm test` runs the full test suite; coverage report shows per-file stats.
- Before committing: run `npm test`, verify no console.log statements, run `npx tsc --noEmit` for TypeScript errors.

## License

MIT
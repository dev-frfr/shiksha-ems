// Shiksha EMS — role dashboards: school staff, accounts and parents.
import {
  get, esc, npr, npr2, num, fmtPct, initials, avatarTone, plural, fmtWhen, gradeClass, rateBarHtml,
  CHANNEL_LABELS, METHOD_LABELS, STATUS_LABELS
} from '../api.js';
import {
  icon, ringSvg, trendChartSvg, emptyState, feeBadge, channelTag
} from '../ui.js';

const SHIFT_LABELS = { day: 'Day shift', morning: 'Morning shift' };
const NOTICE_CATEGORY_LABELS = { general: 'General', exam: 'Exam', holiday: 'Holiday', event: 'Event', ptm: 'PTM' };
const greet = () => {
  const h = Number(new Intl.DateTimeFormat('en-GB', { timeZone: 'Asia/Kathmandu', hour: '2-digit', hour12: false }).format(new Date()));
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
};
const firstName = (name) => String(name || '').trim().split(/\s+/)[0] || 'there';

function statCard({ label, value, iconName, tone = '', sub = '', alert = false, money = false }) {
  return `<div class="stat${alert ? ' stat--alert' : ''}">
    <div class="stat__top"><span class="stat__label">${esc(label)}</span>
      <span class="stat__icon${tone ? ` stat__icon--${tone}` : ''}">${icon(iconName, 17)}</span></div>
    <div class="stat__value${money ? ' stat__value--money' : ''}">${value}</div>
    ${sub ? `<div class="stat__sub">${sub}</div>` : ''}
  </div>`;
}

function messagesMini(messages) {
  if (!messages || !messages.length) {
    return emptyState('chat', 'No messages yet', 'Notices sent to guardians will appear here.');
  }
  return `<div class="messages-mini">${messages.map((m) => `
    <div class="list__row">
      <div class="list__body">
        <div class="list__title" style="display:flex;gap:6px;align-items:center">${channelTag(m.channel)}<span>${esc(m.student_name || m.recipient)}</span></div>
        <div class="msg-body">${esc(m.body)}</div>
      </div>
      <div class="list__meta">${esc(fmtWhen(m.created_at).split(' · ')[0])}</div>
    </div>`).join('')}</div>`;
}

function noticesMini(notices) {
  if (!notices || !notices.length) {
    return emptyState('megaphone', 'No notices yet', 'Notices published by the school will appear here.');
  }
  return `<div class="list">${notices.map((n) => `
    <div class="list__row">
      <div class="list__body">
        <div class="list__title">${n.pinned ? '<span class="tag tag--gold">Pinned</span> ' : ''}${esc(n.title)}</div>
        <div class="list__sub">${esc(NOTICE_CATEGORY_LABELS[n.category] || n.category)}${n.event_date_bs ? ` · ${esc(n.event_date_bs)} BS` : ''}${n.created_by_name ? ` · ${esc(n.created_by_name)}` : ''}</div>
      </div>
      <div class="list__meta">${esc(fmtWhen(n.created_at).split(' · ')[0])}</div>
    </div>`).join('')}</div>`;
}

// ======================================================================
// School dashboard (admin + teacher + accountant)
// ======================================================================
export async function renderSchool(root, ctx) {
  const d = await get('/api/dashboard');
  ctx.rememberClasses(d.classes);
  const user = ctx.user;
  const isAdmin = user.role === 'admin';
  const isAccountant = user.role === 'accountant';
  const canMark = isAdmin || user.role === 'teacher';
  const s = d.stats;
  const school = d.school;
  const fees = d.fees || null;
  const staffToday = s.staff_today || { marked: 0, attended: 0, absent: 0 };

  const cards = [
    statCard({
      label: 'Students', iconName: 'users', tone: 'green',
      value: `${num(s.students)}`,
      sub: `<strong>${num(s.classes)}</strong> ${plural(s.classes, 'class', 'classes')} · <strong>${num(s.teachers)}</strong> ${plural(s.teachers, 'teacher')}`
    }),
    statCard({
      label: 'Attendance overall', iconName: 'clipboard', tone: 'gold',
      value: fmtPct(s.attendance_rate),
      sub: `<strong>${num(s.attendance_days)}</strong> records across the year`
    })
  ];
  if (fees) {
    cards.push(statCard({
      label: 'Fees collected', iconName: 'wallet', tone: 'green', money: true,
      value: npr(fees.collected),
      sub: `of ${npr(fees.invoiced)} invoiced · <strong>${fees.paid_count}/${fees.count}</strong> fully paid`
    }));
    cards.push(statCard({
      label: 'Outstanding', iconName: 'receipt', tone: 'crimson', money: true,
      alert: fees.outstanding > 0.005,
      value: npr(fees.outstanding),
      sub: fees.overdue > 0.005
        ? `<strong style="color:var(--crimson)">${npr(fees.overdue)}</strong> overdue (${fees.unpaid_count + fees.partial_count} ${plural(fees.unpaid_count + fees.partial_count, 'invoice')})`
        : fees.outstanding > 0.005 ? `${fees.unpaid_count + fees.partial_count} open ${plural(fees.unpaid_count + fees.partial_count, 'invoice')}` : 'All invoices are settled'
    }));
  } else {
    cards.push(statCard({
      label: 'Marked today', iconName: 'check', tone: 'green',
      value: `${num(s.today_marked)}<small> / ${num(s.students)}</small>`,
      sub: s.today_marked ? `<strong>${fmtPct(s.today_rate)}</strong> attended today` : 'No classes marked yet today'
    }));
    cards.push(statCard({
      label: 'Absent today', iconName: 'alert', tone: 'crimson',
      alert: s.today_absent > 0,
      value: `${num(s.today_absent)}`,
      sub: s.today_absent ? 'Guardian absence alerts sent' : 'No absences recorded today'
    }));
  }

  const moduleCards = [
    statCard({
      label: 'Homework open', iconName: 'notebook', tone: 'gold', value: num(s.homework_open),
      sub: `<a class="card__link" href="#/homework">Open homework →</a>`
    }),
    statCard({
      label: 'Library on loan', iconName: 'library', tone: 'green', value: num(s.library_borrowed),
      sub: `${s.library_overdue > 0 ? `<strong style="color:var(--crimson)">${num(s.library_overdue)} overdue</strong>` : 'Nothing overdue'} · <a class="card__link" href="#/library">Library →</a>`
    }),
    statCard({
      label: 'Transport routes', iconName: 'bus', tone: 'gold', value: num(s.transport_routes),
      sub: `<a class="card__link" href="#/transport">Routes →</a>`
    }),
    statCard({
      label: 'Staff today', iconName: 'staff', tone: 'green',
      value: `${num(staffToday.marked)}<small> / ${num(s.staff)}</small>`,
      sub: staffToday.marked
        ? `${num(staffToday.attended)} present · ${num(staffToday.absent)} absent`
        : (isAdmin ? `<a class="card__link" href="#/attendance?tab=staff">Mark staff attendance →</a>` : 'Staff attendance not marked yet')
    })
  ];

  const classRows = d.classes.map((c) => {
    const t = c.today;
    const fully = t.marked >= c.students && c.students > 0;
    const badge = fully
      ? `<span class="badge badge--present">Marked today</span>`
      : t.marked > 0
        ? `<span class="badge badge--partial">${t.pending} pending</span>`
        : `<span class="badge badge--unmarked">Not marked</span>`;
    const verb = t.marked > 0 ? 'Review' : 'Mark attendance';
    return `<div class="class-row">
      <div>
        <div class="class-row__name">${esc(c.name)}
          <span class="tag">${esc(SHIFT_LABELS[c.shift] || c.shift)}</span>${badge}</div>
        <div class="class-row__meta">
          <span>${esc(c.students)} ${plural(c.students, 'student')}</span>
          <span class="dot-sep">·</span><span>Room ${esc(c.room || '—')}</span>
          <span class="dot-sep">·</span><span>Year rate ${fmtPct(c.attendance_rate)}</span>
        </div>
      </div>
      <div class="class-row__side">
        ${rateBarHtml(t.marked ? t.rate : c.attendance_rate)}
        ${canMark ? `<a class="btn btn--soft btn--sm" href="#/attendance?class=${c.id}">${icon('clipboard', 14)} ${verb}</a>` : ''}
      </div>
    </div>`;
  }).join('');

  const watch = d.at_risk.length
    ? `<div class="list">${d.at_risk.map((a) => `
        <div class="list__row">
          <span class="avatar avatar--sm ${avatarTone(a.full_name)}">${esc(initials(a.full_name))}</span>
          <div class="list__body">
            <div class="list__title">${canMark ? `<a class="cell-main" href="#/students/${a.id}">${esc(a.full_name)}</a>` : `<span class="cell-main">${esc(a.full_name)}</span>`}</div>
            <div class="list__sub">${esc(a.class_name)} · ${a.absences} ${plural(a.absences, 'absence')} of ${a.total_days} days</div>
          </div>
          <div class="list__meta" style="min-width:96px">${rateBarHtml(a.rate)}</div>
        </div>`).join('')}</div>`
    : emptyState('check', 'No attendance concerns', 'Every student with attendance records is above the 85% threshold.');

  const payments = fees && d.recent_payments
    ? (d.recent_payments.length
        ? `<div class="list">${d.recent_payments.map((p) => `
            <div class="list__row">
              <div class="list__body">
                <div class="list__title">${esc(p.student_name)}</div>
                <div class="list__sub">${esc(p.class_name || '—')} · ${esc(METHOD_LABELS[p.method] || p.method)} · ${esc(p.receipt_no)}</div>
              </div>
              <div class="list__meta"><span class="pay-row__amt">${npr(p.amount)}</span><span>${esc(fmtWhen(p.paid_at).split(' · ')[0])}</span></div>
            </div>`).join('')}</div>`
        : emptyState('receipt', 'No payments yet', 'Payments recorded at the counter will show up here.'))
    : '';

  root.innerHTML = `<div class="page">
    <section class="hero">
      <div class="hero__main">
        <div class="eyebrow eyebrow--light">${esc(greet())}, ${esc(firstName(user.name))}</div>
        <h1>${esc(school.name)}</h1>
        <p class="hero__sub">${esc(school.name_np || '')}${school.name_np ? ' · ' : ''}Ward ${esc(school.ward)}, ${esc(school.palika)}, ${esc(school.district)}. Here is how ${isAdmin || isAccountant ? 'your school' : 'your classes'} stand today.</p>
        <div class="hero__chips">
          <span class="pill">${icon('calendar', 14)} ${esc(d.today_bs)}</span>
          <span class="pill">${icon('home', 14)} AY ${esc(ctx.meta.bs_year)} BS</span>
          <span class="pill">${icon('users', 14)} ${num(s.students)} students</span>
          <span class="pill">${icon('book', 14)} ${num(s.classes)} ${plural(s.classes, 'class', 'classes')}</span>
        </div>
      </div>
      <div class="hero__today">
        ${ringSvg(s.today_rate, { onDark: true, label: 'Today', size: 122 })}
        <div class="hero__today-info">
          <strong>Today · ${esc(ctx.meta.weekday_en)}</strong>
          <span>${s.today_marked ? `${num(s.today_attended)} of ${num(s.today_marked)} marked present` : 'Attendance not marked yet'}</span>
          <div class="hero__legend">
            ${canMark ? `<a class="badge badge--dark" href="#/attendance" style="text-decoration:none">Open attendance</a>` : ''}
            ${isAdmin || isAccountant ? `<a class="badge badge--dark" href="#/fees" style="text-decoration:none">Open fees</a>` : ''}
          </div>
        </div>
      </div>
    </section>

    <div class="stat-grid">${cards.join('')}</div>

    <div class="stat-grid" style="margin-top:14px">${moduleCards.join('')}</div>

    <div class="grid-2--wide grid-2">
      <div class="stack">
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Attendance trend</h2><div class="card__sub">Daily attendance rate over the last 14 days · today's rate is live</div></div>
          </div>
          ${trendChartSvg(d.trend)}
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Classes today</h2><div class="card__sub">${num(d.classes.length)} ${plural(d.classes.length, 'class', 'classes')} · ${s.today_marked ? `${num(s.today_marked)} marked so far` : 'nothing marked yet'}</div></div>
            ${canMark ? `<a class="card__link" href="#/attendance">Open attendance →</a>` : ''}
          </div>
          ${d.classes.length ? classRows : emptyState('book', 'No classes set up', 'Classes configured for this school will be listed here.')}
        </section>
      </div>

      <div class="stack">
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Attendance watchlist</h2><div class="card__sub">Students below 85% attendance</div></div>
          </div>
          ${watch}
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Recent messages</h2><div class="card__sub">Latest notices to guardians</div></div>
            <a class="card__link" href="#/messages">Open messages →</a>
          </div>
          ${messagesMini(d.recent_messages)}
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Latest notices</h2><div class="card__sub">Pinned and recent announcements</div></div>
            <a class="card__link" href="#/notices">All notices →</a>
          </div>
          ${noticesMini(d.notices)}
        </section>

        ${fees ? `<section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Recent payments</h2><div class="card__sub">Counter, eSewa, Khalti &amp; Fonepay receipts</div></div>
            <a class="card__link" href="#/fees">Open fees →</a>
          </div>
          ${payments}
        </section>` : ''}
      </div>
    </div>
  </div>`;
}

// ======================================================================
// Parent overview
// ======================================================================
export async function renderParent(root, ctx) {
  const d = await get('/api/dashboard');
  const child = d.child;
  if (!child) {
    root.innerHTML = `<div class="page">
      <div class="page-head"><div><div class="eyebrow">Family portal</div><h1>Overview</h1></div></div>
      <section class="card card--pad">${emptyState('users', 'No child linked to this account', 'Please contact the school office so they can link your child’s record to your login.')}</section>
    </div>`;
    return;
  }
  const att = d.attendance;
  const fees = d.fees;
  const report = d.report;
  const hasReport = report && report.has_marks;
  const school = d.school;
  const homework = d.homework || [];
  const notices = d.notices || [];

  const reportRows = hasReport
    ? report.subjects.map((s) => `<tr>
        <td><span class="cell-main">${esc(s.name)}</span><div class="cell-user__sub">${esc(s.code)} · ${s.credit_hours} cr</div></td>
        <td class="num">${esc(String(s.internal))}</td>
        <td class="num">${esc(String(s.external))}</td>
        <td class="num"><strong>${esc(String(s.obtained))}</strong><span class="muted small"> / ${esc(String(s.full_marks))}</span></td>
        <td class="num">${fmtPct(s.percent)}</td>
        <td class="num"><span class="grade ${gradeClass(s.grade)}">${esc(s.grade)}</span></td>
      </tr>`).join('')
    : '';

  const strip = d.recent_attendance.length
    ? `<div class="att-strip">${d.recent_attendance.slice().reverse().map((a) => `
        <div class="att-strip__day" title="${esc(a.date_bs_long)} · ${esc(STATUS_LABELS[a.status] || a.status)}">
          <span class="att-strip__dot att-strip__dot--${esc(a.status)}"></span>
          <strong class="small">${esc(a.date_bs.slice(5))}</strong>
          <small>${esc(STATUS_LABELS[a.status] || a.status)}</small>
        </div>`).join('')}</div>
    <div class="muted small" style="margin-top:8px">Last ${d.recent_attendance.length} marked days · dates shown as BS month-day</div>`
    : `<p class="muted small">No attendance has been marked yet.</p>`;

  const invoiceRows = d.invoices.length
    ? `<div class="list">${d.invoices.map((inv) => `
        <div class="list__row">
          <div class="list__body">
            <div class="list__title">${esc(inv.title)}</div>
            <div class="list__sub">${inv.period_bs ? `${esc(inv.period_bs)} · ` : ''}${inv.due_date_bs ? `Due ${esc(inv.due_date_bs)} BS · ` : ''}Paid ${npr2(inv.paid)} of ${npr2(inv.amount)}</div>
          </div>
          <div class="list__meta"><strong>${inv.balance > 0 ? npr(inv.balance) : 'Settled'}</strong>${feeBadge(inv)}</div>
        </div>`).join('')}</div>`
    : emptyState('receipt', 'No fee invoices yet', 'Invoices raised by the school will appear here.');

  const homeworkRows = homework.length
    ? `<div class="list">${homework.map((h) => `
        <div class="list__row">
          <div class="list__body">
            <div class="list__title">${esc(h.title)} ${h.status === 'open' ? (h.is_overdue ? '<span class="badge badge--overdue">Overdue</span>' : '<span class="badge badge--present">Open</span>') : '<span class="badge badge--muted">Closed</span>'}</div>
            <div class="list__sub">${esc(h.subject_name)} · Due ${esc(h.due_date_bs)} BS${h.teacher_name ? ` · ${esc(h.teacher_name)}` : ''}</div>
          </div>
        </div>`).join('')}</div>`
    : emptyState('notebook', 'No homework yet', 'Homework assigned to your child’s class will appear here.');

  const noticesRows = notices.length
    ? `<div class="list">${notices.map((n) => `
        <div class="list__row">
          <div class="list__body">
            <div class="list__title">${n.pinned ? '<span class="tag tag--gold">Pinned</span> ' : ''}${esc(n.title)}</div>
            <div class="list__sub">${esc(NOTICE_CATEGORY_LABELS[n.category] || n.category)}${n.event_date_bs ? ` · ${esc(n.event_date_bs)} BS` : ''}</div>
          </div>
          <div class="list__meta">${esc(fmtWhen(n.created_at).split(' · ')[0])}</div>
        </div>`).join('')}</div>`
    : emptyState('megaphone', 'No notices yet', 'Notices published by the school will appear here.');

  const messagesHtml = d.messages.length
    ? d.messages.map((m) => `
        <div class="msg-item">
          <div class="msg-item__top">${channelTag(m.channel)}<span class="msg-item__to">${esc(CHANNEL_LABELS[m.channel] || m.channel)} · ${esc(fmtWhen(m.created_at))}</span></div>
          <div class="msg-item__text">${esc(m.body)}</div>
        </div>`).join('')
    : emptyState('chat', 'No messages yet', 'Notices from the school will appear here.');

  root.innerHTML = `<div class="page">
    <section class="hero">
      <div class="hero__main">
        <div class="parent-hero__child">
          <span class="avatar avatar--lg">${esc(initials(child.full_name))}</span>
          <div>
            <div class="eyebrow eyebrow--light">Family portal · ${esc(greet())}, ${esc(firstName(ctx.user.name))}</div>
            <h1 style="margin-top:6px">${esc(child.full_name)}</h1>
            <p class="hero__sub">${esc(child.class_name)} · Roll ${esc(child.roll_no ?? '—')} · ${esc(school.name)}${child.class_shift ? ` · ${esc(SHIFT_LABELS[child.class_shift] || child.class_shift)}` : ''}${child.transport_route_name ? ` · Bus: ${esc(child.transport_route_name)}` : ''}</p>
          </div>
        </div>
        <div class="hero__chips">
          <span class="pill">${icon('calendar', 14)} ${esc(d.today_bs)}</span>
          <span class="pill">${icon('home', 14)} AY ${esc(ctx.meta.bs_year)} BS</span>
          ${child.iemis_uid ? `<span class="pill">${icon('fileCheck', 14)} IEMIS ${esc(child.iemis_uid)}</span>` : ''}
        </div>
      </div>
      <div class="hero__today">
        ${ringSvg(att.rate, { onDark: true, label: 'Attendance', size: 122 })}
        <div class="hero__today-info">
          <strong>${esc(ctx.meta.weekday_en)} · ${esc(ctx.meta.today_bs_short)} BS</strong>
          <span>${num(att.attended)} of ${num(att.total)} marked days attended</span>
        </div>
      </div>
    </section>

    <div class="stat-grid">
      ${statCard({ label: 'Attendance', iconName: 'clipboard', tone: 'green', value: fmtPct(att.rate), sub: `${num(att.absent)} absent · ${num(att.late)} late · ${num(att.leave)} leave` })}
      ${statCard({ label: 'Latest GPA', iconName: 'book', tone: 'gold', value: hasReport ? Number(report.gpa).toFixed(2) : '—', sub: hasReport ? `<strong>${esc(report.grade)}</strong> · ${esc(report.result)}${d.exam ? ` · ${esc(d.exam.name)}` : ''}` : 'Results not published yet' })}
      ${statCard({ label: 'Fees due', iconName: 'wallet', tone: 'crimson', alert: fees.outstanding > 0.005, money: true, value: npr(fees.outstanding), sub: fees.outstanding > 0.005 ? `${npr(fees.collected)} paid of ${npr(fees.invoiced)}${fees.overdue > 0.005 ? ` · <strong style="color:var(--crimson)">${npr(fees.overdue)} overdue</strong>` : ''}` : 'All invoices are settled' })}
      ${statCard({ label: 'Messages', iconName: 'chat', tone: 'green', value: num(d.messages.length), sub: 'Recent notices from the school' })}
    </div>

    <div class="grid-2--wide grid-2">
      <div class="stack">
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Latest result</h2><div class="card__sub">${d.exam ? `${esc(d.exam.name)}${d.exam.term ? ` · ${esc(d.exam.term)}` : ''}${d.exam.exam_date_bs ? ` · ${esc(d.exam.exam_date_bs)} BS` : ''}` : 'No examination published yet'}</div></div>
            <a class="card__link" href="#/report-card">Open report card →</a>
          </div>
          ${hasReport ? `
            <div class="table-wrap">
              <table class="table">
                <thead><tr><th>Subject</th><th class="num">Int. /25</th><th class="num">Ext. /75</th><th class="num">Total</th><th class="num">Percent</th><th class="num">Grade</th></tr></thead>
                <tbody>${reportRows}</tbody>
              </table>
            </div>
            <div class="report__summary" style="margin-top:14px">
              <div class="report__gpa"><div><small>GPA</small><span class="report__gpa-val">${Number(report.gpa).toFixed(2)}</span></div>
                <span class="grade ${gradeClass(report.grade)}">${esc(report.grade)}</span></div>
              <span class="report__stamp${report.result === 'Fail' ? ' report__stamp--fail' : ''}">${esc(report.result)}</span>
              ${report.failed_subjects ? `<span class="muted small">${report.failed_subjects} ${plural(report.failed_subjects, 'subject')} below passing grade</span>` : ''}
              <a class="btn btn--primary btn--sm" href="#/report-card" style="margin-left:auto">${icon('fileCheck', 15)} View full report card</a>
            </div>` : emptyState('book', 'No results published yet', 'Once the school records marks for the latest examination, the report card will be available here.', `<a class="btn btn--soft btn--sm" href="#/report-card" style="margin-top:8px">Open report card page</a>`)}
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Homework</h2><div class="card__sub">Assigned to ${esc(child.class_name)}</div></div>
            <a class="card__link" href="#/homework">All homework →</a>
          </div>
          ${homeworkRows}
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Notices</h2><div class="card__sub">Latest announcements from the school</div></div>
            <a class="card__link" href="#/notices">All notices →</a>
          </div>
          ${noticesRows}
        </section>
      </div>

      <div class="stack">
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Fee status</h2><div class="card__sub">${fees.count} ${plural(fees.count, 'invoice')} this year</div></div>
            <a class="card__link" href="#/fees">Fees &amp; receipts →</a>
          </div>
          ${invoiceRows}
          <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Pay at the school counter (cash) or via <strong>eSewa, Khalti or Fonepay</strong>. The school office records each payment and issues a numbered receipt.</span></div>
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Recent attendance</h2><div class="card__sub">Present, late, absent and leave days</div></div>
          </div>
          ${strip}
        </section>

        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">Messages from school</h2><div class="card__sub">Notices and absence alerts for your child</div></div>
            <a class="card__link" href="#/messages">All messages →</a>
          </div>
          ${messagesHtml}
        </section>
      </div>
    </div>
  </div>`;
}

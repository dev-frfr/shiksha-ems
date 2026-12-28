// Shiksha EMS — guardian messaging outbox and composer (mock SMS / WhatsApp / push gateway).
import { get, post, esc, fmtWhen, num, plural, CHANNEL_LABELS } from '../api.js';
import {
  icon, toast, emptyState, channelTag, setBusy, showFormError, options
} from '../ui.js';

const CHANNELS = ['sms', 'whatsapp', 'push'];

function messageItem(m, { showRecipient = true } = {}) {
  const who = showRecipient
    ? `<span class="msg-item__to"><strong>${esc(m.recipient || 'Guardian')}</strong>${m.student_name ? ` · ${esc(m.student_name)}` : ''}</span>`
    : `<span class="msg-item__to">${m.student_id ? `For ${esc(m.student_name || 'your child')}` : 'To all parents'}</span>`;
  return `<div class="msg-item">
    <div class="msg-item__top">
      ${channelTag(m.channel)}
      ${who}
      <span class="tag tag--${m.status === 'sent' ? 'green' : 'gold'}">${esc(m.status === 'sent' ? 'Sent' : (m.status || 'Queued'))}</span>
    </div>
    <div class="msg-item__text">${esc(m.body)}</div>
    <div class="msg-item__foot">
      <span>${esc(fmtWhen(m.created_at))}</span>
      <span class="dot-sep">·</span>
      <span>${esc(m.created_by_name ? `by ${m.created_by_name}` : 'School office')}</span>
    </div>
  </div>`;
}

// ======================================================================
// Parent read-only view
// ======================================================================
async function renderParent(root, ctx) {
  const res = await get('/api/messages');
  const msgs = res.data || [];

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Family portal</div>
        <h1>Messages from school</h1>
        <p class="page-head__sub">Notices and alerts sent to your family — absence alerts, fee reminders, exam notices and holiday announcements. Messages addressed to all parents appear here alongside notes about your child.</p>
      </div>
    </div>

    <div class="grid-2--wide grid-2">
      <section class="card card--pad">
        <div class="card__head">
          <div>
            <h2 class="card__title">Notices &amp; alerts</h2>
            <div class="card__sub">${num(msgs.length)} ${plural(msgs.length, 'message')} · newest first</div>
          </div>
          <span class="tag">${icon('chat', 13)} ${esc(ctx.meta && ctx.meta.today_bs ? ctx.meta.today_bs : '')}</span>
        </div>
        ${msgs.length
          ? msgs.map((m) => messageItem(m, { showRecipient: false })).join('')
          : emptyState('chat', 'No messages yet', 'Notices from the school — including absence alerts and fee reminders — will appear here.')}
      </section>

      <div class="stack">
        <section class="card card--pad">
          <div class="card__head">
            <div><h2 class="card__title">How alerts reach you</h2><div class="card__sub">Channels used by the school office</div></div>
          </div>
          <div class="stack stack--sm">
            ${CHANNELS.map((ch) => `<div class="list__row">
              <div class="list__body"><div class="list__title">${channelTag(ch)}</div>
                <div class="list__sub">${ch === 'sms' ? 'Absence alerts and important notices to the guardian phone number on file.' : ch === 'whatsapp' ? 'Notices and documents shared through the class WhatsApp group.' : 'Short announcements inside the school app.'}</div>
              </div>
            </div>`).join('')}
          </div>
          <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>This demo records messages in the outbox only — no real SMS, WhatsApp or push notification is delivered. In a live deployment the school connects a Nepali SMS/WhatsApp gateway and obtains consent under the Privacy Act, 2075.</span></div>
        </section>
      </div>
    </div>
  </div>`;
}

// ======================================================================
// Admin / teacher view — composer + outbox
// ======================================================================
async function renderStaff(root, ctx) {
  const [msgsRes, templatesRes, studentsRes, classes] = await Promise.all([
    get('/api/messages'),
    get('/api/message-templates'),
    get('/api/students'),
    ctx.classes()
  ]);
  let msgs = msgsRes.data || [];
  const templates = templatesRes.data || [];
  const students = (studentsRes.data || []).filter((s) => s.status === 'active');
  const channels = (ctx.meta && Array.isArray(ctx.meta.channels) && ctx.meta.channels.length)
    ? ctx.meta.channels
    : CHANNELS;

  const channelOptions = channels.map((ch, i) => `<label class="seg-option">
      <input type="radio" name="channel" value="${esc(ch)}"${i === 0 ? ' checked' : ''}>
      <span>${esc(CHANNEL_LABELS[ch] || ch)}</span>
    </label>`).join('');

  const classOptions = options(classes.map((c) => ({ value: c.id, label: c.name })), '', { placeholder: null });
  const studentOptions = options(
    students.map((s) => ({
      value: s.id,
      label: `${s.full_name} — ${s.class_name || 'No class'}${s.roll_no ? ` (Roll ${s.roll_no})` : ''}`
    })),
    '',
    { placeholder: 'Select a student…' }
  );

  const templateChips = templates.length
    ? templates.map((t, i) => `<button class="template-chip" type="button" data-template-index="${i}" aria-pressed="false" title="${esc(CHANNEL_LABELS[t.channel] || t.channel)} template">${esc(t.label)}</button>`).join('')
    : '<span class="muted small">No templates available.</span>';

  root.innerHTML = `<div class="page">
    <div class="page-head">
      <div>
        <div class="eyebrow">Messages</div>
        <h1>Guardian messaging</h1>
        <p class="page-head__sub">Send notices to all parents, a whole class or one student's guardian over SMS, WhatsApp or app push. Absence alerts are queued automatically when attendance is marked absent, and every message is kept in the outbox for auditing.</p>
      </div>
    </div>

    <div class="grid-2--wide grid-2">
      <section class="card card--pad">
        <div class="card__head">
          <div>
            <h2 class="card__title">Compose a message</h2>
            <div class="card__sub">Pick a template to start, then adjust the text for your audience</div>
          </div>
          <span class="tag">${icon('chat', 13)} ${esc(ctx.user.school ? ctx.user.school.name : 'School')}</span>
        </div>

        <div class="form-error" id="msg-error" role="alert" hidden></div>
        <form id="msg-form" novalidate>
          <div class="form-grid">
            <div class="field span-2">
              <span class="field__label">Template</span>
              <div class="template-pick">${templateChips}</div>
              <div class="hint">Templates fill the channel and message text — edit the placeholders in [brackets] before sending.</div>
            </div>

            <div class="field">
              <span class="field__label">Channel <span class="req">*</span></span>
              <div class="seg-options" role="radiogroup" aria-label="Message channel">${channelOptions}</div>
            </div>

            <div class="field">
              <label for="msg-audience">Audience <span class="req">*</span></label>
              <select id="msg-audience" name="audience">
                <option value="all" selected>All parents (whole school)</option>
                <option value="class">One class</option>
                <option value="student">One student's guardian</option>
              </select>
            </div>

            <div class="field" id="msg-class-wrap" hidden>
              <label for="msg-class">Class <span class="req">*</span></label>
              <select id="msg-class" name="class_id">${classOptions}</select>
              <div class="hint">Sent to the guardian phone of every active student in the class.</div>
            </div>

            <div class="field" id="msg-student-wrap" hidden>
              <label for="msg-student">Student <span class="req">*</span></label>
              <select id="msg-student" name="student_id">${studentOptions}</select>
              <div class="hint">Sent only to this student's guardian.</div>
            </div>

            <div class="field span-2">
              <label for="msg-body"><span>Message <span class="req">*</span></span><span class="counter" id="msg-count">0 / 500</span></label>
              <textarea id="msg-body" name="body" maxlength="500" rows="5" placeholder="Write the notice for guardians — e.g. प्रिय अभिभावक, भोलि विद्यालय बिदा रहनेछ।"></textarea>
              <div class="hint">Keep SMS notices short (about 160 characters per part). Unicode Nepali text is supported.</div>
            </div>
          </div>

          <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span><strong>Demo gateway:</strong> messages are saved to the outbox and marked as sent — no real handset receives them. Guardian phone numbers are shown only to school staff.</span></div>

          <div class="marks-actions" style="margin-top:14px">
            <span class="muted small">Every send is recorded in the activity log with your name.</span>
            <button class="btn btn--primary" type="submit" id="msg-submit">${icon('chat', 16)} Send message</button>
          </div>
        </form>
      </section>

      <section class="card card--pad">
        <div class="card__head">
          <div>
            <h2 class="card__title">Message outbox</h2>
            <div class="card__sub" id="outbox-count">${num(msgs.length)} ${plural(msgs.length, 'message')} · newest first</div>
          </div>
          <span class="tag">${icon('mail', 13)} Outbox</span>
        </div>
        <div id="outbox-list">
          ${msgs.length
            ? msgs.map((m) => messageItem(m)).join('')
            : emptyState('chat', 'No messages sent yet', 'Use the composer on the left to send the first notice to guardians.')}
        </div>
        <div class="form-note form-note--info" style="margin-top:14px">${icon('info', 16)}<span>Absence alerts are queued automatically when a student is marked absent on the Attendance page — one message per newly absent student each day.</span></div>
      </section>
    </div>
  </div>`;

  const form = root.querySelector('#msg-form');
  const errorBox = root.querySelector('#msg-error');
  const submitBtn = root.querySelector('#msg-submit');
  const bodyInput = root.querySelector('#msg-body');
  const countEl = root.querySelector('#msg-count');
  const audienceSelect = root.querySelector('#msg-audience');
  const classWrap = root.querySelector('#msg-class-wrap');
  const studentWrap = root.querySelector('#msg-student-wrap');
  const classSelect = root.querySelector('#msg-class');
  const studentSelect = root.querySelector('#msg-student');
  const outboxList = root.querySelector('#outbox-list');
  const outboxCount = root.querySelector('#outbox-count');
  const chips = [...root.querySelectorAll('.template-chip')];

  const selectedChannel = () => (form.querySelector('input[name="channel"]:checked') || {}).value || channels[0] || 'sms';

  const syncCounter = () => {
    countEl.textContent = `${bodyInput.value.length} / 500`;
  };

  const syncAudience = () => {
    const aud = audienceSelect.value;
    classWrap.hidden = aud !== 'class';
    studentWrap.hidden = aud !== 'student';
  };

  const clearTemplateChips = () => chips.forEach((c) => c.setAttribute('aria-pressed', 'false'));

  chips.forEach((chip) => {
    chip.addEventListener('click', () => {
      const tpl = templates[Number(chip.dataset.templateIndex)];
      if (!tpl) return;
      bodyInput.value = tpl.body;
      const radio = form.querySelector(`input[name="channel"][value="${tpl.channel}"]`);
      if (radio) radio.checked = true;
      clearTemplateChips();
      chip.setAttribute('aria-pressed', 'true');
      syncCounter();
      showFormError(errorBox, '');
      bodyInput.focus();
    });
  });

  bodyInput.addEventListener('input', () => {
    syncCounter();
    clearTemplateChips();
  });
  audienceSelect.addEventListener('change', syncAudience);
  syncAudience();
  syncCounter();

  const loadOutbox = async () => {
    const res = await get('/api/messages');
    msgs = res.data || [];
    outboxCount.textContent = `${num(msgs.length)} ${plural(msgs.length, 'message')} · newest first`;
    outboxList.innerHTML = msgs.length
      ? msgs.map((m) => messageItem(m)).join('')
      : emptyState('chat', 'No messages sent yet', 'Use the composer on the left to send the first notice to guardians.');
  };

  form.addEventListener('submit', async (e) => {
    e.preventDefault();
    showFormError(errorBox, '');
    const channel = selectedChannel();
    const audience = audienceSelect.value;
    const body = bodyInput.value.trim();

    if (!body) {
      showFormError(errorBox, 'Please write a message before sending.');
      bodyInput.focus();
      return;
    }
    if (body.length > 500) {
      showFormError(errorBox, 'Message must be 500 characters or fewer.');
      bodyInput.focus();
      return;
    }
    if (audience === 'class' && !classSelect.value) {
      showFormError(errorBox, 'Select the class that should receive this message.');
      classSelect.focus();
      return;
    }
    if (audience === 'student' && !studentSelect.value) {
      showFormError(errorBox, 'Select the student whose guardian should receive this message.');
      studentSelect.focus();
      return;
    }

    const payload = { channel, audience, body };
    if (audience === 'class') payload.class_id = Number(classSelect.value);
    if (audience === 'student') payload.student_id = Number(studentSelect.value);

    setBusy(submitBtn, true, 'Sending…');
    try {
      const res = await post('/api/messages', payload);
      toast(`Message queued for ${num(res.sent)} ${plural(res.sent, 'recipient')} via ${CHANNEL_LABELS[channel] || channel}.`);
      bodyInput.value = '';
      syncCounter();
      clearTemplateChips();
      showFormError(errorBox, '');
      await loadOutbox();
      setBusy(submitBtn, false);
    } catch (err) {
      showFormError(errorBox, err.message || 'Could not send the message.');
      setBusy(submitBtn, false);
    }
  });
}

export async function renderPage(root, ctx, params, query) {
  void params;
  void query;
  if (ctx.user.role === 'parent') return renderParent(root, ctx);
  return renderStaff(root, ctx);
}

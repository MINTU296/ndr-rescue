const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => {
  const e = Object.assign(document.createElement(tag), props);
  e.append(...kids.flat().filter((k) => k !== null && k !== undefined && k !== false));
  return e;
};
const REASON = {
  CUSTOMER_NOT_REACHABLE: 'Not reachable',
  ADDRESS_ISSUE: 'Address issue',
  FUTURE_DELIVERY_REQUESTED: 'Asked for later',
  COD_NOT_READY: 'Cash not ready',
  CUSTOMER_REFUSED: 'Refused',
};
const STATUS = {
  needs_ops: 'Needs you',
  human: 'With the desk',
  active: 'With agent',
  waiting_tms: 'Saving to TMS',
  resolved: 'Resolved',
  closed: 'Closed',
  opted_out: 'Opted out',
};
const OUTCOME = {
  reattempt: 'Delivery booked',
  rto: 'Being returned',
  opted_out: 'Opted out',
  already_booked: 'Already booked',
  abusive: 'Closed politely',
  superseded: 'Replaced by a newer chat',
  failed_again: 'Booked, but failed again',
  closed_by_desk: 'Closed by the desk',
};
/** "You have it", "Fatima has it", or "With the desk" when nobody gave a name. */
const holder = (c) => (!c.desk ? STATUS.human : c.desk === M?.me ? 'You have it' : `${c.desk} has it`),
  tagText = (c) =>
    c.status === 'resolved' || c.status === 'closed' ? (OUTCOME[c.outcome] ?? STATUS[c.status]) : c.status === 'human' ? holder(c) : STATUS[c.status];
const LANG = { en: 'English', hinglish: 'Hinglish', hi: 'Hindi', ta: 'Tamil' },
  ACTION = { reattempt: 'Book delivery', address: 'Correct address', prepaid: 'Switch to online payment', rto: 'Confirm return' };
const WRITE = { reattempt: 'delivery', address: 'address', 'payment-mode': 'online payment', rto: 'return', 'opt-out': 'opt-out' },
  SLOT = { morning: 'Morning', afternoon: 'Afternoon', evening: 'Evening' };
const CALL = {
  booked: 'booked a delivery',
  returned: 'confirmed the return',
  waiting: 'confirmed, the TMS was slow',
  person: 'asked for a person',
  stopped: 'asked us to stop',
  settled: 'was already settled',
  no_choice: 'picked up but chose nothing',
  no_answer: 'did not pick up',
  failed: 'the call could not be placed',
  unknown: 'we do not know if it got through',
};
const PRESSED = { deliver: 'new delivery', rto: 'return', person: 'a person', stop: 'stop all contact', menu: 'back', yes: 'confirm' };
const inr = (n) => '₹' + Number(n).toLocaleString('en-IN', { maximumFractionDigits: 0 }),
  num = (n) => Number(n).toLocaleString('en-IN');
const time = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }),
  clock = (t) => new Date(t).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });
const dayName = (iso) =>
  new Date(iso + 'T00:00:00Z').toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
const span = (min) =>
  min < 1
    ? 'under 1 min'
    : min < 60
      ? `${Math.round(min)} min`
      : min < 2880
        ? `${(min / 60).toFixed(min < 600 ? 1 : 0).replace(/\.0$/, '')} h`
        : `${Math.round(min / 1440)} days`;
const since = (t) => span(Math.max(0, Date.now() - new Date(t)) / 60000);
const LATE_MIN = 30;

let limit = 200,
  tab = 'queue',
  cur = null,
  view = 'desk',
  viewPicked = false,
  offset = 0,
  dim = 'reason',
  M = null,
  C = null;
let toastT;
const toast = (s) => {
  $('toast').textContent = s;
  $('toast').classList.add('on');
  clearTimeout(toastT);
  toastT = setTimeout(() => $('toast').classList.remove('on'), 5000);
};
const confirmBox = (title, text, yes, danger) =>
  new Promise((done) => {
    const d = $('ask'),
      [no, ok] = d.querySelectorAll('button');
    d.querySelector('h2').textContent = title;
    d.querySelector('p').textContent = text;
    ok.textContent = yes;
    ok.className = danger ? 'danger' : 'primary';
    d.returnValue = '';
    d.onclose = () => done(d.returnValue === 'yes');
    d.showModal();
    no.focus();
  });
class ApiError extends Error {
  constructor(m, status, code) {
    super(m);
    this.status = status;
    this.code = code;
  }
}
async function api(path, method = 'GET', body) {
  let r;
  try {
    r = await fetch('/api/ops' + path, {
      method,
      headers: body ? { 'content-type': 'application/json' } : {},
      body: body ? JSON.stringify(body) : undefined,
    });
  } catch {
    throw new ApiError('No connection to the server.', 0);
  }
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') signedOut();
  if (!r.ok) throw new ApiError(j.error || 'Something went wrong.', r.status, j.code);
  return j;
}
const act = async (btn, fn) => {
  if (btn.disabled) return;
  btn.disabled = true;
  try {
    await fn();
  } catch (e) {
    if (e.status !== 401) toast(e.message);
  } finally {
    btn.disabled = false;
  }
};
/** Runs only the newest of several overlapping loads, so a slow old answer never replaces a newer one. */
const latest = (load, draw) => {
  let n = 0;
  return async (...a) => {
    const mine = ++n,
      r = await load(...a);
    if (mine === n) draw(r, ...a);
  };
};
/** Redraws a part of the page only when its data changed, so typing, focus and open menus survive the polling. */
const drawn = new WeakMap();
const part = (node, data, make) => {
  const sig = JSON.stringify(data);
  if (drawn.get(node) === sig) return false;
  drawn.set(node, sig);
  node.replaceChildren(...[make()].flat().filter(Boolean));
  return true;
};

/** The labels the agent gives a message, in words the desk uses. */
const MEANS = {
  stop: 'wants no more messages',
  stop_maybe: 'may want no more messages',
  abuse: 'an insult',
  promise: 'asks for money off or back',
  rto: 'wants to return it',
  want: 'wants the parcel',
  keep: 'does not want to return it',
  prepaid: 'wants to pay online',
  no_prepaid: 'does not want to pay online',
  cash: 'pays cash',
  no_cash: 'has no cash',
  small_change: 'the courier had no change',
  human: 'wants a person',
  who: 'asks who we are',
  which: 'asks which order',
  amount: 'asks how much to pay',
  status: 'asks when it comes',
  where: 'asks where the parcel is',
  why: 'asks why we need the address',
  slots: 'asks for the free days',
  exact: 'asks for an exact hour',
  huh: 'did not understand us',
  complaint: 'a complaint',
  grievance: 'a serious complaint',
  later: 'not now',
  busy: 'not that day',
  dont_know: 'does not know',
  wrong_person: 'wrong person',
  not_ordered: 'did not order it',
  received: 'says it has arrived',
  damaged: 'says it is damaged or wrong',
  missed: 'missed the courier',
  paid: 'says it is paid',
  refused: 'refused it at the door',
  address_ok: 'the address is right',
  address_bad: 'the address is wrong',
  pin_same: 'the pincode is right',
  no_landmark: 'knows no landmark',
  handover: 'somebody else takes it',
  call_first: 'wants a call first',
  offtopic: 'about something else',
  thanks: 'thanks',
  greeting: 'a greeting',
};
const EVENTS = {
  ndr_received: (d) => `Delivery attempt ${d.attempt_no} failed: ${d.remark}`,
  conversation_started: (d) => `Agent started the chat in ${LANG[d.language]}`,
  customer_message: () => 'Customer wrote',
  understood: (d) => {
    const x = [
      ...d.flags.map((f) => MEANS[f] ?? f.replaceAll('_', ' ')),
      d.date && dayName(d.date),
      d.slot,
      d.yes && 'yes',
      d.no && 'no',
      d.address && 'an address',
    ].filter(Boolean);
    return `Agent understood: ${x.join(', ') || 'unclear'}${d.by === 'llm' ? ' (AI model)' : ''}`;
  },
  pincode_checked: (d) => `Pincode ${d.pincode}: ${d.serviceable ? 'we deliver there' : d.valid ? 'we do not deliver there' : 'not valid'}`,
  customer_confirmed: (d) => `Customer confirmed${d.by === 'phone' ? ' on the phone' : ''}`,
  call_started: (d) => `${d.by === 'desk' ? 'Desk started a phone call' : 'No reply, so we call the customer'}${d.test ? ' (test number)' : ''}`,
  call_answered: () => 'Picked up the phone',
  call_key: (d) => `Pressed a key: ${PRESSED[d.pick] ?? (SLOT[d.pick] ? d.pick : dayName(d.pick))}`,
  call_ended: (d) => `Phone call over: ${CALL[d.result] ?? d.result}${d.why ? ` (${d.why})` : ''}${d.seconds ? `, ${d.seconds} seconds` : ''}`,
  tms_write_started: (d) => `Saving the ${WRITE[d.action]} in the TMS`,
  tms_write_retry: () => 'TMS did not answer. Sent again with the same key, so it cannot double-book',
  tms_write_done: (d) =>
    d.late
      ? `The TMS had already saved the ${WRITE[d.action]} that was taken back${d.date ? `: ${dayName(d.date)}, ${d.slot}` : ''}`
      : `TMS saved the ${WRITE[d.action]}${d.date ? `: ${dayName(d.date)}, ${d.slot}` : ''}${d.note ? ` (${d.note})` : ''}`,
  tms_write_queued: (d) => `TMS is down. The ${WRITE[d.action]} will be retried`,
  tms_write_rejected: (d) =>
    d.code === 'GAVE_UP'
      ? `The TMS did not answer for hours, so we stopped trying to save the ${WRITE[d.action]}. Check the TMS`
      : d.code === 'ADDRESS_NOT_SAVED'
        ? 'No delivery booked, because the new address was not saved'
        : `TMS rejected the ${WRITE[d.action]}: ${d.code}`,
  tms_write_skipped: (d) =>
    d.tms_address ? `Not saved: somebody has changed the address in the TMS to ${d.tms_address}` : `Not saved: TMS already says ${d.tms_status}`,
  tms_write_held: (d) =>
    `${d.who ? `${d.who} stopped` : 'The customer took back'} the ${WRITE[d.action]}${d.date ? ` for ${dayName(d.date)}, ${d.slot}` : ''}${d.sent ? '. An earlier try may have reached the TMS, so we look there' : ', before it was sent'}`,
  tms_write_withdrawn: (d) => `Checked: the TMS does not have the ${WRITE[d.action]} that was taken back`,
  reminder_sent: () => 'Reminder sent',
  handed_to_ops: (d) => `Handed to the desk: ${d.why}`,
  asked_desk_again: (d) => `Still waiting for the desk: ${d.why}`,
  tms_write_replaced: (d) =>
    `Replaced${d.by?.date ? ` by ${dayName(d.by.date)}, ${d.by.slot}` : ''} before the TMS confirmed the ${WRITE[d.action]}. The first one may have arrived, and the new one corrects it`,
  other_city: (d) => `The new address is in ${d.to}. The parcel is in ${d.from}`,
  courier_complaint: () => 'Customer complained about the courier',
  booking_checked: (d) => `${d.who ?? 'Desk'} checked the booking`,
  closed_by_desk: (d) => `${d.who ?? 'Desk'} closed the chat`,
  resolved: (d) => `Resolved: ${OUTCOME[d.outcome] ?? d.outcome}`,
  closed_politely: () => 'Closed politely',
  opted_out: (d) =>
    `Customer opted out${d.source === 'desk' ? ', recorded by the desk' : d.source === 'phone' ? ' on the phone' : d.source === 'another chat' ? ' in another chat' : ''}`,
  not_contacted: (d) => `Not contacted: ${d.why}`,
  tms_changed: (d) => `The TMS had changed: ${d.next_attempt ? `${dayName(d.next_attempt.date)}, ${d.next_attempt.slot}` : d.tms_status}`,
  stop_checked: () => 'Asked if the customer wants no more messages',
  message_recovered: () => 'Message picked up again after a restart',
  taken_over: (d) => `${d.who ?? 'A person'} took over${d.from ? ` from ${d.from}` : ''}`,
  released_to_agent: (d) => `${d.who ? `${d.who} gave it` : 'Given'} back to the agent`,
  ops_message: (d) => `${d.who ?? 'Desk'} wrote${d.warned ? ' about money, after a warning' : ''}`,
  ops_action: (d) => `${d.who ?? 'Desk'} fixed it: ${WRITE[d.action]}${d.over ? `, replacing ${dayName(d.over.date)}, ${d.over.slot}` : ''}`,
  phone_shown: (d) => `${d.who ?? 'Desk'} looked up the phone number`,
  confirmed_not_saved: (d) => `The customer confirmed the ${WRITE[d.action]} before opting out, but the TMS did not save it`,
  failed_again: () => 'Failed again while a person has this chat',
  superseded: () => 'Failed again. A new chat replaces this one',
};
const TMS_EVENT = {
  DELIVERY_FAILED: 'Delivery failed',
  REATTEMPT_SCHEDULED: 'New delivery booked',
  ADDRESS_UPDATED: 'Address changed',
  PAYMENT_LINK_SENT: 'Payment link sent',
  RTO_CONFIRMED: 'Return confirmed',
  CUSTOMER_OPTED_OUT: 'Customer opted out',
};
const KEY = new Set(['resolved', 'tms_write_done', 'conversation_started', 'customer_confirmed', 'call_answered', 'booking_checked']),
  WARN = new Set([
    'ndr_received',
    'handed_to_ops',
    'tms_write_queued',
    'tms_write_rejected',
    'tms_write_skipped',
    'tms_write_retry',
    'opted_out',
    'failed_again',
    'confirmed_not_saved',
    'tms_changed',
    'tms_write_held',
    'other_city',
    'courier_complaint',
  ]);

const eventRow = (e) =>
  el(
    'li',
    { className: KEY.has(e.type) ? 'key' : WARN.has(e.type) ? 'warn' : '' },
    (EVENTS[e.type] ?? (() => e.type.replaceAll('_', ' ')))(e.detail),
    el('div', { className: 'meta', textContent: time((e.type === 'ndr_received' && Date.parse(e.detail.attempted_at)) || e.at) }),
  );
/** What the TMS wrote down about a parcel next to what we did, also for a parcel nobody has written to. */
async function showHistory(awb, chat) {
  const h = await api(`/shipments/${encodeURIComponent(awb)}/history${chat ? `?chat=${chat}` : ''}`),
    d = $('history'),
    [tms, ours] = d.querySelectorAll('ol'),
    words = (s) => s[0] + s.slice(1).toLowerCase().replaceAll('_', ' ');
  d.querySelector('h2').textContent = h.name;
  d.querySelector('p').textContent = `${h.awb}, status in the TMS: ${h.status === 'NDR' ? 'delivery failed' : words(h.status).toLowerCase()}`;
  tms.replaceChildren(
    ...(h.tms.length
      ? h.tms
          .toReversed()
          .map((e) =>
            el(
              'li',
              { className: e.event === 'DELIVERY_FAILED' ? 'warn' : 'key' },
              (TMS_EVENT[e.event] ?? words(e.event)) +
                (e.detail && !/^https?:/.test(e.detail) ? `: ${REASON[e.detail] ?? e.detail.replace(/\d{4}-\d\d-\d\d/, dayName)}` : ''),
              el('div', { className: 'meta', textContent: time(e.at) }),
            ),
          )
      : [el('li', { textContent: 'Nothing recorded.' })]),
  );
  ours.replaceChildren(...(h.ours.length ? h.ours.toReversed().map(eventRow) : [el('li', { textContent: 'Nothing yet.' })]));
  d.showModal();
  d.scrollTop = 0;
}

// ---------- Alerts ----------
let heard = null,
  audio = null;
const soundOn = () => localStorage.getItem('desk-alerts') !== 'off';
const drawSound = () => {
  $('sound').textContent = soundOn() ? 'Alerts are on: turn off' : 'Alerts are off: turn on';
};
$('sound').onclick = async () => {
  localStorage.setItem('desk-alerts', soundOn() ? 'off' : 'on');
  drawSound();
  if (soundOn()) {
    beep();
    if (window.Notification?.permission === 'default') await Notification.requestPermission();
  }
};
function beep() {
  try {
    audio ??= new AudioContext();
    const o = audio.createOscillator(),
      g = audio.createGain(),
      t = audio.currentTime;
    o.frequency.value = 740;
    g.gain.setValueAtTime(0.12, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + 0.35);
    o.connect(g).connect(audio.destination);
    o.start(t);
    o.stop(t + 0.35);
  } catch {
    /* no sound on this computer */
  }
}
/** Somebody new waits for this person: a sound, a line at the bottom, and a pop-up when the page is in the background. */
function ring(p) {
  const key = p ? `${p.id}:${p.since}` : '',
    first = heard === null,
    known = heard?.at ?? 0;
  if (first || (p && p.since > known)) heard = { at: p?.since ?? 0, key };
  if (first || !p || p.since <= known || !soundOn() || (p.id === cur && !document.hidden)) return;
  beep();
  toast(`${p.name} is waiting for a person.`);
  if (document.hidden && window.Notification?.permission === 'granted') {
    const n = new Notification('NDR desk', { body: `${p.name} is waiting for a person.`, tag: 'desk' });
    n.onclick = () => {
      focus();
      location.hash = 'queue/' + p.id;
      n.close();
    };
  }
}

// ---------- Side rail ----------
async function loadMetrics() {
  M = await api('/metrics');
  const p = M.pilot;
  ring(M.ping);
  $('mine-row').hidden = !M.me;
  const badge = (id, n) => {
    $(id).hidden = !n;
    $(id).textContent = num(n);
  };
  $('me').textContent = M.me ? `Signed in as ${M.me}` : '';
  badge('n-desk', M.with_desk);
  badge('n-waiting', M.waiting);
  document.title = M.with_desk ? `(${M.with_desk}) NDR desk` : 'NDR desk';
  $('outreach-state').textContent = !p.on
    ? ''
    : !p.auto
      ? 'Automatic outreach is off'
      : M.quiet
        ? `Outreach paused until ${M.quiet_hours[1]}:00`
        : 'Automatic outreach is on';
  $('phone-state').textContent = !M.phone.on
    ? ''
    : M.phone.test
      ? `Phone calls ring the test number ••${M.phone.test}`
      : M.phone.auto
        ? 'Automatic phone calls are on'
        : 'Phone calls: only when you start one';
  $('sync').className = p.error || !p.on ? 'bad' : '';
  $('sync').textContent = !p.on
    ? 'No TMS key set, so no failed deliveries come in'
    : p.error
      ? `The TMS does not answer (${p.error}). Last read ${p.last_sync ? `${since(p.last_sync)} ago` : 'never'}, trying again`
      : p.last_sync
        ? `TMS checked ${since(p.last_sync)} ago`
        : `Loading failed deliveries: ${num(p.seen)}${p.total ? ` of ${num(p.total)}` : ''}`;
  $('paused').hidden = !p.paused;
  $('paused').firstElementChild.textContent = `${p.paused === M.me ? 'You have' : `${p.paused} has`} paused the agent.`;
  $('pause').hidden = Boolean(p.paused);
  $('waiting-note').textContent = !p.on
    ? 'Set TMS_API_KEY to load failed deliveries.'
    : p.auto
      ? `The agent messages these on its own, newest failure first${M.quiet_hours[0] === M.quiet_hours[1] ? '.' : `, but never between ${M.quiet_hours[0]}:00 and ${M.quiet_hours[1]}:00.`}`
      : 'Automatic outreach is off. Turn it on, or start chats one by one.';
  $('outreach').textContent = p.auto ? 'Turn off automatic outreach' : 'Turn on automatic outreach';
  $('outreach').className = p.auto ? '' : 'primary';
  $('outreach').disabled = !p.on;
  for (const id of ['f-brand', 'w-brand', 'p-brand']) {
    const s = $(id),
      v = s.value;
    part(s, M.brands, () => [
      el('option', { value: '', textContent: 'All brands' }),
      ...M.brands.map((b) => el('option', { value: b, textContent: b })),
    ]);
    s.value = v;
  }
}
$('pause').onclick = () =>
  act($('pause'), async () => {
    if (
      !(await confirmBox(
        'Pause the agent?',
        'It stops at once: no messages, no calls, nothing saved in the TMS. Customers who write get you instead, and STOP still works. What they have confirmed already waits until you turn it on again, and you can stop it chat by chat.',
        'Pause it',
        true,
      ))
    )
      return;
    await api('/pause', 'POST', { on: true });
    await loadMetrics();
  });
$('resume').onclick = () =>
  act($('resume'), async () => {
    if (
      !(await confirmBox(
        'Turn the agent on again?',
        'It answers customers again, and sends to the TMS what has been waiting. Chats that came to the desk stay there until you give them back.',
        'Turn it on',
      ))
    )
      return;
    await api('/pause', 'POST', { on: false });
    toast('The agent is on.');
    await loadMetrics();
  });
$('outreach').onclick = () =>
  act($('outreach'), async () => {
    const on = !M.pilot.auto;
    if (
      on &&
      !(await confirmBox(
        'Turn on automatic outreach?',
        `The agent will message ${num(M.waiting)} customers, newest failure first, about 15 a minute. You can turn it off at any time.`,
        'Turn on',
      ))
    )
      return;
    await api('/outreach', 'POST', { on });
    toast(on ? 'Automatic outreach is on.' : 'Automatic outreach is off. Open chats carry on.');
    await loadMetrics();
  });

// ---------- Chat list ----------
const query = () => {
  const p = new URLSearchParams({ q: $('q').value, view });
  for (const k of ['reason', 'brand', 'lang', 'channel']) p.set(k, $('f-' + k).value);
  if ($('mine').checked) p.set('mine', 1);
  p.set('limit', limit);
  return p;
};
const loadList = latest(
  () => api('/conversations?' + query()),
  ({ rows, counts }) => {
    if (!viewPicked && view === 'desk' && !counts.desk && counts.every) {
      view = counts.agent ? 'agent' : '';
      viewPicked = true;
      return loadList();
    } // nothing needs a person: show what is going on instead
    document.querySelectorAll('.views button').forEach((b) => {
      b.setAttribute('aria-pressed', b.dataset.view === view);
      b.lastElementChild.textContent = num(counts[b.dataset.view || 'every']);
    });
    const n = ['reason', 'brand', 'lang'].filter((k) => $('f-' + k).value).length + ($('f-channel').value !== 'web');
    $('n-filters').textContent = n ? `(${n})` : '';
    $('export').href = '/api/ops/export.csv?' + query();
    const focus = document.activeElement?.dataset?.id;
    const total = counts[view || 'every'],
      more =
        rows.length < total &&
        el(
          'li',
          { className: 'more' },
          el('p', { className: 'meta', textContent: `Showing ${num(rows.length)} of ${num(total)}.` }),
          el('button', {
            textContent: 'Show more',
            onclick: () => {
              limit += 200;
              loadList().catch((e) => toast(e.message));
            },
          }),
        );
    part($('list'), [rows, total, cur, M?.me, Math.floor(Date.now() / 60000)], () =>
      rows.length
        ? [
            ...rows.map((c) => {
              // Without a "since" the desk has replied, and it is the customer's turn.
              const desk = view !== 'check' && (c.status === 'needs_ops' || c.status === 'human') && c.since !== null,
                mins = (Date.now() - c.since) / 60000,
                reply = c.status === 'human' && c.last_role === 'customer',
                news = desk && (reply ? c.last_text : c.new_text);
              const b = el(
                'button',
                {},
                el(
                  'div',
                  { className: 'row' },
                  el('b', { textContent: c.customer_name }),
                  el('span', {
                    className: (desk && mins >= LATE_MIN) || c.other_city ? 'late' : 'meta',
                    textContent:
                      view === 'check'
                        ? c.other_city
                          ? 'other city'
                          : ''
                        : desk
                          ? `waiting ${span(mins)}`
                          : c.status === 'human'
                            ? `replied ${since(c.updated_at)} ago`
                            : `${since(c.updated_at)} ago`,
                  }),
                ),
                el('div', {
                  className: 'clip',
                  textContent:
                    view === 'check'
                      ? c.booked_date
                        ? `${dayName(c.booked_date)}, ${c.booked_slot}`
                        : 'Goes back to the seller'
                      : news
                        ? `“${news}”`
                        : c.needs_ops && (desk || c.status !== 'human')
                          ? c.needs_ops[0].toUpperCase() + c.needs_ops.slice(1)
                          : (c.last_role === 'customer' ? '' : 'Us: ') + (c.last_text ?? 'No messages'),
                }),
                el(
                  'div',
                  { className: 'row' },
                  el('span', {
                    className: 'meta clip',
                    textContent: `${c.brand}, ${REASON[c.reason] ?? c.reason}${c.channel === 'eval' ? ', test' : ''}`,
                  }),
                  el('span', { className: 'tag ' + c.status, textContent: reply && (!c.desk || c.desk === M?.me) ? 'New reply' : tagText(c) }),
                ),
              );
              b.dataset.id = c.id;
              b.setAttribute('aria-current', c.id === cur);
              b.onclick = () => {
                location.hash = 'queue/' + c.id;
              };
              return el('li', {}, b);
            }),
            more,
          ]
        : [el('li', { className: 'empty' }, ...nothing(counts))],
    );
    if (focus) $('list').querySelector(`[data-id="${focus}"]`)?.focus();
  },
);
function nothing(counts) {
  if (counts.every)
    return [
      el('p', {
        textContent:
          view === 'desk'
            ? 'Nobody is waiting for you. The agent hands a chat over when a customer asks for a person or it is stuck.'
            : view === 'check'
              ? 'Everything the agent has booked has been checked.'
              : 'No chats here.',
      }),
    ];
  if ($('mine').checked) return [el('p', { textContent: 'You have not taken over any chat.' })];
  if ($('q').value || $('n-filters').textContent) return [el('p', { textContent: 'No chats match your search and filters.' })];
  return [
    el('p', { textContent: 'No chats yet. Pick a failed delivery and start one.' }),
    el('a', { href: '#waiting', textContent: 'See failed deliveries' }),
  ];
}

// ---------- One chat ----------
const box = { bar: el('div', { className: 'bar' }), why: el('div'), log: el('div', { className: 'log', tabIndex: 0 }), compose: el('div') },
  side = {
    wait: el('section', { className: 'stops' }),
    brief: el('section'),
    ship: el('section'),
    phone: el('section'),
    acts: el('section'),
    tl: el('section'),
  };
box.log.setAttribute('aria-label', 'Messages');
const drafts = new Map(); // what somebody has typed and not sent, by chat
const checked = new Map(); // when we last asked the TMS about a chat: it allows only 30 calls a minute
const loadConv = latest(
  (id) => (id ? api('/conversations/' + id) : null),
  (c, id) => {
    if (id !== cur) return;
    C = c;
    $('queue').classList.toggle('open', Boolean(c));
    if (!c) {
      const stat = (k, v) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }));
      $('side').replaceChildren();
      return part($('conv'), ['idle', M.contacted, M.replied, M.rescued, M.cost_per_rescue_inr, M.median_minutes], () =>
        el(
          'div',
          { className: 'idle' },
          M.contacted
            ? el(
                'dl',
                {},
                stat('Contacted', num(M.contacted)),
                stat('Replied', num(M.replied)),
                stat('Rescued', `${num(M.rescued)} (${Math.round(M.rescued_pct)}%)`),
                stat('Cost per rescue', M.cost_inr && M.cost_per_rescue_inr !== null ? `₹${M.cost_per_rescue_inr.toFixed(2)}` : '–'),
              )
            : null,
          el('p', { textContent: 'Pick a chat to read it, step in, or fix the delivery yourself.' }),
        ),
      );
    }
    const fresh = !box.log.isConnected || box.log.dataset.id !== id;
    if (fresh) {
      box.log.dataset.id = id;
      drawn.delete($('conv'));
      $('conv').replaceChildren(...Object.values(box));
      $('side').replaceChildren(...Object.values(side));
    }
    // Opened for the first time: has somebody changed the booking in the TMS itself?
    if (fresh && (c.booked || c.returning) && Date.now() - (checked.get(id) ?? 0) > 120_000)
      (checked.set(id, Date.now()),
        api(`/conversations/${id}/tms`)
          .then(() => loadConv(cur))
          .catch(() => {}));
    const human = c.status === 'human',
      other = human && c.desk && c.desk !== M?.me ? c.desk : null,
      out = c.status === 'opted_out',
      path = `/conversations/${id}`,
      again = () => Promise.all([loadConv(id), loadList(), loadMetrics()]);

    const atEnd = fresh || box.log.scrollHeight - box.log.scrollTop - box.log.clientHeight < 60; // measured before anything below changes the height
    part(box.bar, [id, c.status, c.outcome, c.lang, c.desk, c.to_check, M?.me], () => {
      const mine = human && !other,
        close = el('button', { textContent: 'Close chat' }),
        fine = el('button', { className: 'primary', textContent: 'Checked, it is right' }),
        take = el('button', {
          className: mine || other || c.to_check ? '' : 'primary',
          textContent: mine ? 'Give back to agent' : other ? `Take over from ${other}` : 'Take over',
        });
      take.onclick = () =>
        act(take, async () => {
          if (
            other &&
            !(await confirmBox(
              `Take this chat from ${other}?`,
              `${other} may be writing to this customer right now. Ask first if you can.`,
              'Take over',
            ))
          )
            return;
          await api(`${path}/${mine ? 'release' : 'takeover'}`, 'POST', { force: Boolean(other) });
          await again();
          if (!mine) $('reply')?.focus();
        });
      close.onclick = () =>
        act(close, async () => {
          if (!(await confirmBox('Close this chat?', 'The customer gets no message about it. If they write again, the agent answers.', 'Close chat')))
            return;
          await api(`${path}/close`, 'POST', {});
          toast('Closed.');
          await again();
        });
      fine.onclick = () =>
        act(fine, async () => {
          const next = view === 'check' && $('list').querySelector(`[data-id="${id}"]`)?.closest('li').nextElementSibling?.querySelector('[data-id]');
          await api(`${path}/checked`, 'POST', {});
          await again();
          if (next) location.hash = 'queue/' + next.dataset.id;
        });
      const back = el('button', { id: 'back', textContent: 'Back' });
      back.onclick = () => {
        location.hash = 'queue';
      };
      return [
        back,
        el(
          'div',
          { className: 'grow' },
          el('h2', { textContent: c.customer.name }),
          el('div', { className: 'meta', textContent: `${c.brand}, ${REASON[c.reason] ?? c.reason}, ${LANG[c.lang]}` }),
        ),
        el('span', { className: 'tag ' + c.status, textContent: tagText(c) }),
        el('div', { className: 'acts' }, c.to_check && fine, !out && take, (mine || c.status === 'needs_ops') && close),
      ];
    });
    part(box.why, [c.needs_ops, human], () =>
      c.needs_ops ? el('p', { className: 'why' }, el('b', { textContent: human ? 'Handed over because: ' : 'Needs you: ' }), c.needs_ops) : [],
    );
    part(box.log, [id, c.messages], () => {
      let d = '';
      return c.messages.flatMap((m) => {
        const x = new Date(m.at).toLocaleDateString('en-IN', { weekday: 'short', day: 'numeric', month: 'short' }),
          mark = x !== d && el('div', { className: 'daymark', textContent: x });
        d = x;
        return [
          mark,
          el(
            'div',
            { className: 'msg ' + m.role },
            m.text,
            el('small', { textContent: `${{ customer: 'Customer', agent: 'Agent', ops: m.who ?? 'Desk' }[m.role]}, ${clock(m.at)}` }),
          ),
        ].filter(Boolean);
      });
    });
    part(box.compose, [id, human, out, other], () => compose(path, human, out, again, other));
    if (atEnd) box.log.scrollTop = 1e9; // last, because the reply box makes the messages area shorter

    const d = c.draft,
      a = c.address,
      facts = (rows) =>
        el('dl', { className: 'facts' }, ...rows.filter((r) => r && r[1]).flatMap(([k, v]) => [el('dt', { textContent: k }), el('dd', {}, v)]));
    const known = [
      c.booked && ['Booked', `${dayName(c.booked.date)}, ${c.booked.slot}`],
      c.returning && ['Return', 'Confirmed in the TMS'],
      (d.date || d.slot) && ['Wants', [d.date && dayName(d.date), d.slot].filter(Boolean).join(', ')],
      (d.line1 || d.pincode) && ['Address', [d.line1, d.landmark && `near ${d.landmark}`, d.pincode].filter(Boolean).join(', ')],
      d.rto && ['Return', d.rto],
      (d.prepaid || c.prepaid_done) && ['Payment', c.prepaid_done ? 'Payment link sent' : 'Wants to pay online'],
      d.prepaid === false && ['Payment', 'Will pay cash'],
      c.address_done && ['Address', 'Corrected in the TMS'],
      d.call_first && ['Note', 'Call before delivery'],
    ].filter(Boolean);
    side.wait.hidden = !c.waiting.length;
    part(side.wait, [id, c.waiting, M?.pilot.paused], () => {
      const b = el('button', { className: 'danger', textContent: 'Do not save this' });
      b.onclick = () =>
        act(b, async () => {
          if (
            !(await confirmBox(
              'Stop it before it is saved?',
              'The customer has heard that it is being saved, so you get this chat and should write to them.',
              'Stop it',
              true,
            ))
          )
            return;
          await api(`${path}/stop`, 'POST', {});
          toast('Stopped. You have this chat now.');
          await again();
          $('reply')?.focus();
        });
      return [
        el('h3', { textContent: 'Not in the TMS yet' }),
        el(
          'ul',
          {},
          ...c.waiting.map((w) =>
            el('li', {
              textContent: `${ACTION[w.action === 'payment-mode' ? 'prepaid' : w.action]}${w.date ? `: ${dayName(w.date)}, ${w.slot}` : w.line1 ? `: ${w.line1}, ${w.pincode}` : ''}`,
            }),
          ),
        ),
        el('p', {
          className: 'meta',
          textContent: M?.pilot.paused ? 'It waits because the agent is paused.' : 'The TMS has not confirmed it, and we keep trying.',
        }),
        !other && b,
      ].filter(Boolean);
    });
    part(side.brief, [id, known], () => [
      el('h3', { textContent: 'So far' }),
      known.length ? facts(known) : el('p', { className: 'meta', textContent: 'Nothing yet.' }),
    ]);
    part(side.ship, [id, a, c.attempt_no, out, c.prepaid_done], () => {
      const show = el('button', { className: 'plain', textContent: 'Show number' }),
        phone = el('span', { textContent: c.customer.phone + ' ' });
      show.onclick = () =>
        act(show, async () => {
          const p = (await api(path + '/phone', 'POST', {})).phone;
          phone.replaceChildren(el('a', { href: 'tel:' + p.replace(/[^\d+]/g, ''), textContent: p }));
          show.hidden = true;
        });
      const copy = el('button', { className: 'plain', textContent: 'Copy link' });
      copy.onclick = () =>
        act(copy, async () => {
          await navigator.clipboard.writeText(new URL(c.chat_url, location.href).href);
          toast('Link copied. Anyone who has it can read this chat, so send it only to the customer.');
        });
      return [
        el('h3', { textContent: 'Shipment' }),
        facts([
          ['AWB', c.awb],
          ['Order', c.items.map((i) => i.name + (i.qty > 1 ? ` × ${i.qty}` : '')).join(', ')],
          c.prepaid_done ? ['To pay', `${inr(c.amount)}, by payment link`] : ['To collect', inr(c.amount)],
          ['Failed', `Attempt ${c.attempt_no}, ${time(c.attempted_at)}`],
          ['Courier says', c.remark],
          ['Address', [a.line1, a.landmark, a.city, a.pincode].filter(Boolean).join(', ')],
          ['Phone', el('span', {}, phone, !out && show)],
          c.channel === 'web' && [
            'Chat',
            el('span', {}, el('a', { href: c.chat_url, target: '_blank', rel: 'noopener', textContent: 'Open' }), ' or ', copy),
          ],
        ]),
      ];
    });
    side.phone.hidden = !c.call.live && !c.call.last && !c.call.possible;
    part(side.phone, [id, c.call], () => {
      const k = c.call,
        b = el('button', { textContent: 'Call the customer' }),
        text = (t) => el('p', { className: 'meta', textContent: t });
      b.onclick = () =>
        act(b, async () => {
          if (
            !(await confirmBox(
              'Call this customer now?',
              `${k.test ? `This rings the test number ending in ${k.test}, not the customer. ` : ''}An automated voice offers a new delivery, a return or help from a person. They answer with the phone keys.`,
              'Call now',
            ))
          )
            return;
          try {
            await api(path + '/call', 'POST', {});
            toast('Calling now.');
          } finally {
            await again();
          }
        });
      return [
        el('h3', { textContent: 'Phone call' }),
        k.live ? el('p', { className: 'calling', role: 'status', textContent: 'Calling now. The keys they press show up in the timeline.' }) : null,
        k.last && !k.live
          ? text(`Last call, ${time(k.last.at)}: ${CALL[k.last.result]}${k.last.seconds ? `, ${k.last.seconds} seconds` : ''}.`)
          : null,
        !k.live && k.possible ? (k.off ? text(k.off) : b) : null,
      ];
    });
    part(side.acts, [id, out, c.returning, c.open_slots], () =>
      out
        ? [
            el('h3', { textContent: 'Customer opted out' }),
            el('p', { className: 'meta', textContent: 'Do not message or book anything for this customer.' }),
          ]
        : actions(c, path, again),
    );
    part(side.tl, [id, c.timeline], () => {
      const h = el('button', { className: 'plain', textContent: 'See what the TMS recorded' });
      h.onclick = () => act(h, () => showHistory(c.awb, id));
      return [
        el('div', { className: 'row' }, el('h3', { textContent: 'Timeline' }), h),
        el('ol', { className: 'tl' }, ...c.timeline.toReversed().map(eventRow)),
      ];
    });
  },
);
function compose(path, human, out, again, other) {
  if (out) return [];
  if (other) return el('div', { className: 'compose' }, el('div', { className: 'hand', textContent: `${other} is answering this customer.` }));
  if (!human)
    return el(
      'div',
      { className: 'compose' },
      el('div', {
        className: 'hand',
        textContent:
          C.status === 'needs_ops'
            ? 'This customer is waiting for a person. Take over to write to them.'
            : 'The agent answers this chat. Take over to write yourself.',
      }),
    );
  const t = el('textarea', { id: 'reply', rows: 2, maxLength: 2000, placeholder: 'Write to the customer' }),
    b = el('button', { className: 'primary', textContent: 'Send' }),
    s = el(
      'select',
      {},
      el('option', { value: '', textContent: 'Ready answers in the customer’s language' }),
      ...C.canned.map((x) => el('option', { value: x.label, textContent: x.label })),
    );
  t.value = drafts.get(path) ?? '';
  const keep = () => (t.value.trim() ? drafts.set(path, t.value) : drafts.delete(path));
  t.oninput = keep;
  t.setAttribute('aria-label', 'Write to the customer');
  s.setAttribute('aria-label', 'Ready answers');
  s.onchange = () => {
    const x = C.canned.find((k) => k.label === s.value);
    if (x) t.value = (t.value.trim() + '\n' + x.text).trim();
    keep();
    s.value = '';
    t.focus();
  };
  const send = () =>
    act(b, async () => {
      if (!t.value.trim()) return;
      const text = t.value;
      try {
        await api(path + '/message', 'POST', { text });
      } catch (e) {
        if (e.code !== 'MONEY') throw e;
        if (!(await confirmBox('Does this promise anything?', e.message, 'It promises nothing, send it'))) return;
        await api(path + '/message', 'POST', { text, sure: true });
      }
      t.value = '';
      keep();
      await again();
    });
  b.onclick = send;
  t.onkeydown = (e) => {
    if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
      e.preventDefault();
      send();
    }
  };
  return el('div', { className: 'compose' }, s, el('div', {}, t, b));
}
function actions(c, path, again) {
  const go = async (body) => {
    const { result: r, tms: has } = await api(path + '/action', 'POST', body);
    if (
      r === 'conflict' &&
      has &&
      body.action === 'reattempt' &&
      (await confirmBox(
        'Replace the booking in the TMS?',
        `Somebody has booked ${dayName(has.date)}, ${has.slot} for this customer in the TMS. Your booking for ${dayName(body.date)}, ${body.slot} would replace it.`,
        'Replace it',
      ))
    )
      return go({ ...body, over: has });
    toast(
      {
        done:
          body.action === 'opt-out'
            ? 'Opted out. We will not message this customer again.'
            : C?.status === 'human'
              ? 'Saved in the TMS. The chat stays with you until you give it back.'
              : 'Saved in the TMS.',
        queued: 'The TMS is slow. It will be saved as soon as it answers.',
        conflict: 'Not saved: the TMS already has something else for this shipment, or it is going back. Check the TMS.',
        opted_out: 'Not saved: the customer has opted out.',
      }[r] ?? `Not saved: ${r}`,
    );
    await again();
  };
  const form = (title, button, cls, fields, body, sure) => {
    const b = el('button', { className: cls, textContent: button }),
      f = el('form', {}, ...fields, b);
    f.onsubmit = (e) => {
      e.preventDefault();
      act(b, async () => {
        if (!sure || (await confirmBox(...sure))) await go(body());
      });
    };
    const x = el('details', { className: 'act' }, el('summary', { textContent: title }), f);
    x.name = 'act';
    return x;
  };
  const lab = (t, i) => el('label', {}, t, i),
    inp = (value, o = {}) => el('input', { value: value ?? '', required: true, maxLength: 200, ...o }),
    note = (t) => el('p', { className: 'meta', textContent: t }),
    d = c.draft,
    a = c.address;
  const day = el('select', {}, ...c.open_slots.map((s) => el('option', { value: s.date, textContent: dayName(s.date) }))),
    slot = el('select');
  const slots = () => {
    const v = slot.value || d.slot;
    slot.replaceChildren(
      ...(c.open_slots.find((s) => s.date === day.value)?.slots ?? []).map((s) => el('option', { value: s, textContent: SLOT[s] })),
    );
    if ([...slot.options].some((o) => o.value === v)) slot.value = v;
  };
  if (c.open_slots.some((s) => s.date === d.date)) day.value = d.date;
  slots();
  day.onchange = slots;
  const line = inp(d.line1 ?? a.line1, { minLength: 5 }),
    mark = inp(d.landmark ?? a.landmark, { required: false }),
    city = inp(a.city),
    pin = inp(d.pincode ?? a.pincode, { pattern: '[1-9][0-9]{5}', inputMode: 'numeric', title: '6 digits' });
  const tms = el('p', { className: 'meta' }),
    chk = el('button', { textContent: 'Check the TMS now' });
  chk.onclick = () =>
    act(chk, async () => {
      const s = await api(path + '/tms');
      tms.textContent = `${s.status.replaceAll('_', ' ').toLowerCase()}${s.next_attempt ? `, ${dayName(s.next_attempt.date)} ${s.next_attempt.slot}` : ''}, ${s.payment_mode.replaceAll('_', ' ').toLowerCase()}, ${s.address.line1}, ${s.address.pincode}`;
      await again();
    });
  return [
    el('h3', { textContent: 'Fix it yourself' }),
    note('Each one is saved in the TMS, and the customer is told.'),
    el('div', { style: 'height:8px' }),
    !c.returning &&
      form('Book a delivery', 'Book delivery', 'primary', [el('div', { className: 'two' }, lab('Day', day), lab('Time', slot))], () => ({
        action: 'reattempt',
        date: day.value,
        slot: slot.value,
      })),
    !c.returning &&
      form(
        'Correct the address',
        'Save address',
        'primary',
        [lab('House number and street', line), lab('Landmark', mark), el('div', { className: 'two' }, lab('City', city), lab('Pincode', pin))],
        () => ({ action: 'address', line1: line.value, landmark: mark.value, city: city.value, pincode: pin.value.trim() }),
      ),
    !c.returning &&
      !c.prepaid_done &&
      form('Switch to online payment', 'Send payment link', 'primary', [note(`The customer gets a link to pay ${inr(c.amount)}.`)], () => ({
        action: 'prepaid',
      })),
    !c.returning &&
      form(
        'Return to the seller',
        'Return this order',
        'danger',
        [note('The delivery is cancelled. This cannot be undone here.')],
        () => ({ action: 'rto' }),
        ['Return this order?', `${c.customer.name}’s order goes back to ${c.brand}. This cannot be undone here.`, 'Return order', true],
      ),
    form(
      'Stop all messages',
      'Opt customer out',
      'danger',
      [note('For a customer who told you to stop, for example on a call.')],
      () => ({ action: 'opt-out' }),
      [
        'Opt this customer out?',
        'We will never message them again, about this or any other order. This cannot be undone. No goodbye is sent.',
        'Opt out',
        true,
      ],
    ),
    el('div', { style: 'height:6px' }),
    chk,
    tms,
  ].filter(Boolean);
}

// ---------- Not contacted ----------
const loadWaiting = latest(
  () =>
    api(
      '/waiting?' +
        new URLSearchParams({ q: $('wq').value, reason: $('w-reason').value, brand: $('w-brand').value, state: $('w-state').value, offset }),
    ),
  ({ rows, total }) => {
    if (!rows.length && total && offset) {
      offset = 0;
      return loadWaiting();
    }
    $('waiting-count').textContent = total ? `${num(offset + 1)} to ${num(offset + rows.length)} of ${num(total)}` : '';
    $('w-prev').disabled = !offset;
    $('w-next').disabled = offset + rows.length >= total;
    part($('waiting-rows'), [rows, $('w-state').value], () =>
      rows.length
        ? rows.map((r) => {
            const b = el('button', { textContent: 'Start chat' });
            b.setAttribute('aria-label', `Start chat with ${r.customer_name}`);
            b.onclick = () =>
              act(b, async () => {
                const start = (force) => api('/contact/' + encodeURIComponent(r.awb), 'POST', { force });
                let c;
                try {
                  c = await start(false);
                } catch (e) {
                  if (e.code !== 'QUIET' || !(await confirmBox('Message this customer now?', e.message, 'Message now'))) {
                    if (e.code !== 'QUIET') {
                      loadWaiting();
                      throw e;
                    }
                    return;
                  }
                  c = await start(true);
                }
                location.hash = 'queue/' + c.id;
              });
            const h = el('button', { className: 'plain', textContent: 'History' });
            h.setAttribute('aria-label', `History of ${r.customer_name}’s parcel`);
            h.onclick = () => act(h, () => showHistory(r.awb));
            return el(
              'tr',
              {},
              el('td', {}, el('b', { textContent: r.customer_name }), el('div', { className: 'meta' }, `${r.awb}, ${r.city}. `, h)),
              el('td', { textContent: r.brand }),
              el('td', {}, REASON[r.reason] ?? r.reason, el('div', { className: 'meta', textContent: r.remark })),
              el('td', { className: 'num', textContent: inr(r.amount) }),
              el('td', {}, `${since(r.attempted_at)} ago`, el('div', { className: 'meta', textContent: `attempt ${r.attempt_no}` })),
              el(
                'td',
                { className: 'num' },
                $('w-state').value ? el('span', { className: 'meta skipwhy', textContent: r.why ?? 'Not contacted' }) : b,
              ),
            );
          })
        : [
            el(
              'tr',
              {},
              el(
                'td',
                { colSpan: 6 },
                el('p', {
                  className: 'empty',
                  textContent:
                    M?.pilot.on === false
                      ? 'No TMS key is set.'
                      : $('wq').value || $('w-reason').value || $('w-brand').value
                        ? 'Nothing matches your search and filters.'
                        : $('w-state').value
                          ? 'Nobody was skipped.'
                          : 'Every failed delivery has been contacted.',
                }),
              ),
            ),
          ],
    );
  },
);

// ---------- Performance ----------
const loadReport = latest(
  () => api('/report?' + new URLSearchParams({ days: $('p-days').value, brand: $('p-brand').value })),
  (r) => {
    $('report').removeAttribute('aria-busy');
    part($('report'), [r, dim], () => {
      if (!r.contacted)
        return el(
          'div',
          { className: 'empty' },
          el('p', { textContent: 'No customers were contacted in this period.' }),
          el('a', { href: '#waiting', textContent: 'See failed deliveries' }),
        );
      const pct = (n, of) => (of ? Math.round((100 * n) / of) : 0),
        bar = (n, max, text) => {
          const f = el('span', { className: 'fill' });
          f.style.width = `calc((100% - 90px) * ${max ? n / max : 0})`;
          return [f, text];
        };
      const target = (name, now, goal, ok) =>
        el(
          'tr',
          {},
          el('th', { scope: 'row', textContent: name }),
          el('td', { className: 'num', textContent: now ?? '–' }),
          el('td', { className: 'num', textContent: goal }),
          el(
            'td',
            {},
            el('span', {
              className: 'state ' + (ok === null ? 'none' : ok ? 'good' : 'behind'),
              textContent: ok === null ? 'No data yet' : ok ? '✓ On target' : '▲ Behind',
            }),
          ),
        );
      const head = (...h) =>
          el('thead', {}, el('tr', {}, ...h.map(([t, n]) => el('th', { textContent: t, className: n ? 'num' : '', scope: 'col' })))),
        names = { reason: REASON, lang: LANG, brand: {} };
      const seg = el(
        'div',
        { className: 'seg', role: 'group' },
        ...Object.entries({ reason: 'By reason', brand: 'By brand', lang: 'By language' }).map(([k, t]) => {
          const b = el('button', { textContent: t });
          b.setAttribute('aria-pressed', k === dim);
          b.onclick = () => {
            dim = k;
            loadReport();
          };
          return b;
        }),
      );
      seg.setAttribute('aria-label', 'Split');
      const top = r.handoffs[0]?.n;
      return [
        el(
          'div',
          { className: 'lead' },
          el(
            'div',
            { className: 'hero' },
            el('b', { textContent: num(r.rescued) }),
            el('p', { textContent: r.rescued === 1 ? 'delivery rescued' : 'deliveries rescued' }),
            el('p', {
              textContent: `Orders worth ${inr(r.order_value_inr)}. If they arrive, brands avoid about ${inr(r.freight_inr)} in return freight.`,
            }),
          ),
          el(
            'div',
            {},
            el('h3', { textContent: 'From first message to rescue' }),
            el(
              'dl',
              { className: 'steps' },
              ...[
                ['Contacted', r.contacted],
                ['Replied', r.replied],
                ['Resolved', r.resolved],
                ['Rescued', r.rescued],
              ].map(([k, n]) =>
                el(
                  'div',
                  {},
                  el('dt', { textContent: k }),
                  el('dd', {}, ...bar(n, r.contacted, k === 'Contacted' ? num(n) : `${num(n)} (${pct(n, r.contacted)}%)`)),
                ),
              ),
            ),
            el('p', {
              className: 'note',
              textContent: `Confirmed returns: ${num(r.rto)}. Opt-outs: ${num(r.opted_out)}. With the desk now: ${num(r.with_desk)}.${r.failed_again ? ` Booked, but failed again (not counted as rescued): ${num(r.failed_again)}.` : ''}`,
            }),
          ),
        ),
        el(
          'div',
          {},
          el('h3', { textContent: 'Pilot targets' }),
          el(
            'div',
            { className: 'scroll' },
            el(
              'table',
              { className: 'targets' },
              head(['Measure'], ['Now', 1], ['Target', 1], ['Status']),
              el(
                'tbody',
                {},
                target(
                  'First message within 30 minutes of the failure' +
                    (M.quiet_hours[0] === M.quiet_hours[1] ? '' : `, or by ${M.quiet_hours[1]}:30 after a failure at night`) +
                    (r.late_not_contacted ? ` (${num(r.late_not_contacted)} are late and still waiting)` : ''),
                  r.contacted_in_time_pct === null ? null : `${Math.round(r.contacted_in_time_pct)}%`,
                  '100%',
                  r.contacted_in_time_pct === null ? null : r.contacted_in_time_pct >= 99.5,
                ),
                target('Customers who reply', `${pct(r.replied, r.contacted)}%`, 'above 50% (desk by phone: 35%)', r.replied / r.contacted > 0.5),
                target(
                  'First message to a booked delivery or return, median',
                  r.median_minutes === null ? null : span(r.median_minutes),
                  'under 2 h',
                  r.median_minutes === null ? null : r.median_minutes < 120,
                ),
                target(
                  `Cost per rescue${r.cost_inr ? '' : ' (no AI or phone cost so far, and no message price is set)'}`,
                  r.cost_inr && r.cost_per_rescue_inr !== null ? `₹${r.cost_per_rescue_inr.toFixed(2)}` : null,
                  'under ₹10',
                  r.cost_inr && r.cost_per_rescue_inr !== null ? r.cost_per_rescue_inr < 10 : null,
                ),
              ),
            ),
          ),
          r.since_failure_median_minutes === null
            ? null
            : el('p', {
                className: 'note',
                textContent: `Counted from the failed delivery instead of our first message, the median is ${span(r.since_failure_median_minutes)}. Numbers count parcels: one that failed twice is one parcel.`,
              }),
          r.calls.made
            ? el('p', {
                className: 'note',
                textContent: `Phone calls: ${num(r.calls.made)} made, ${num(r.calls.answered)} picked up, ${num(r.calls.booked)} booked a delivery, ${num(r.calls.returned)} confirmed a return. They cost ${inr(r.calls.cost_inr)}.`,
              })
            : null,
          el('p', {
            className: 'note',
            textContent:
              'Rescued means a new delivery is booked. The RTO rate (target below 24%) and delivered re-attempts (target above 70%) cannot be shown until the TMS sends a “delivered” event.',
          }),
        ),
        el(
          'div',
          {},
          seg,
          el(
            'div',
            { className: 'scroll' },
            el(
              'table',
              {},
              head(
                [{ reason: 'Reason', brand: 'Brand', lang: 'Language' }[dim]],
                ['Contacted', 1],
                ['Replied', 1],
                ['Returned', 1],
                ['With desk', 1],
                ['Rescued'],
              ),
              el(
                'tbody',
                {},
                ...r.by[dim].map((x) => {
                  const m = el('i');
                  m.style.width = `${pct(x.rescued, x.contacted)}%`;
                  return el(
                    'tr',
                    {},
                    el('th', { scope: 'row', textContent: names[dim][x.name] ?? x.name }),
                    ...[x.contacted, x.replied, x.rto, x.with_desk].map((n) => el('td', { className: 'num', textContent: num(n) })),
                    el('td', { className: 'state' }, el('span', { className: 'meter' }, m), `${num(x.rescued)} (${pct(x.rescued, x.contacted)}%)`),
                  );
                }),
              ),
            ),
          ),
        ),
        top
          ? el(
              'div',
              {},
              el('h3', { textContent: 'Why chats went to the desk' }),
              el(
                'dl',
                { className: 'why-list' },
                ...r.handoffs.map((h) =>
                  el('div', {}, el('dt', { textContent: h.why[0].toUpperCase() + h.why.slice(1) }), el('dd', {}, ...bar(h.n, top, num(h.n)))),
                ),
              ),
            )
          : null,
      ];
    });
  },
);

// ---------- Brand rules ----------
const loadBrands = latest(
  () => api('/brands'),
  (all) => {
    $('brand-rows').replaceChildren(
      ...(Object.keys(all).length
        ? Object.entries(all).map(([name, b]) => {
            const tone = el(
              'select',
              {},
              ...['formal', 'friendly'].map((t) => el('option', { value: t, textContent: t[0].toUpperCase() + t.slice(1), selected: t === b.tone })),
            );
            const boxes = (title, o, on) =>
              el(
                'fieldset',
                {},
                el('legend', { textContent: title }),
                ...Object.entries(o).map(([v, t]) => el('label', {}, el('input', { type: 'checkbox', value: v, checked: on.includes(v) }), t)),
              );
            const l = boxes('Languages', LANG, b.languages),
              a = boxes('Agent may', ACTION, b.actions),
              s = el('button', { textContent: 'Save', disabled: true }),
              vals = (n) => [...n.querySelectorAll('input:checked')].map((x) => x.value);
            const row = el(
              'section',
              { className: 'brandrow' },
              el('h3', { textContent: name }),
              el('label', {}, el('span', { className: 'lbl', textContent: 'Tone' }), tone),
              l,
              a,
              s,
            );
            row.onchange = () => {
              s.disabled = false;
              s.className = 'primary';
            };
            s.onclick = async () => {
              s.disabled = true;
              try {
                await api('/brands/' + encodeURIComponent(name), 'PUT', { tone: tone.value, languages: vals(l), actions: vals(a) });
                s.className = '';
                toast(`Saved the rules for ${name}.`);
              } catch (e) {
                s.disabled = false;
                toast(e.message);
              }
            };
            return row;
          })
        : [el('p', { className: 'empty', textContent: 'Brands appear here once the first failed deliveries are loaded.' })]),
    );
  },
);

// ---------- Routing and polling ----------
const TABS = ['queue', 'waiting', 'performance', 'brands'],
  LOAD = {
    queue: () => Promise.all([loadList(), loadConv(cur)]),
    waiting: () => loadWaiting(),
    performance: () => loadReport(),
    brands: () => loadBrands(),
  };
async function route() {
  const [t, id] = location.hash.slice(1).split('/');
  tab = TABS.includes(t) ? t : 'queue';
  if (tab === 'queue') {
    cur = id || null;
    if (cur !== C?.id) $('queue').classList.toggle('open', Boolean(cur));
  }
  if ($(tab).hidden) scrollTo(0, 0);
  for (const x of TABS) $(x).hidden = x !== tab;
  document
    .querySelectorAll('nav a')
    .forEach((a) => (a.dataset.tab === tab ? a.setAttribute('aria-current', 'page') : a.removeAttribute('aria-current')));
  try {
    await LOAD[tab]();
  } catch (e) {
    if (e.status === 404 && cur) {
      toast('That chat does not exist.');
      location.hash = 'queue';
    } else if (e.status !== 401) toast(e.message);
  }
}
async function poll() {
  if ($('app').hidden) return;
  if (document.hidden) return soundOn() ? loadMetrics().catch(() => {}) : undefined; // in the background only the alerts go on
  try {
    await loadMetrics();
    if (tab !== 'brands') await LOAD[tab]();
  } catch (e) {
    if (e.status !== 401) {
      $('sync').className = 'bad';
      $('sync').textContent = e.status === 0 ? 'No connection to the server. Trying again.' : e.message;
    }
  }
}
function signedOut() {
  $('app').hidden = true;
  $('login').hidden = false;
  $('who').value ||= localStorage.getItem('desk-name') ?? '';
  $($('who').value ? 'pw' : 'who').focus();
}
for (const [s, o] of [
  ['f-reason', REASON],
  ['w-reason', REASON],
  ['f-lang', LANG],
])
  $(s).append(...Object.entries(o).map(([v, t]) => el('option', { value: v, textContent: t })));
const later = (fn) => {
  let t;
  return () => {
    clearTimeout(t);
    t = setTimeout(() => fn().catch((e) => toast(e.message)), 200);
  };
};
document.querySelectorAll('.views button').forEach(
  (b) =>
    (b.onclick = () => {
      view = b.dataset.view;
      viewPicked = true;
      limit = 200;
      loadList().catch((e) => toast(e.message));
    }),
);
for (const id of ['f-reason', 'f-brand', 'f-lang', 'f-channel', 'mine']) $(id).onchange = later(loadList);
$('q').oninput = later(loadList);
const fromStart = later(() => {
  offset = 0;
  return loadWaiting();
});
$('wq').oninput = $('w-reason').onchange = $('w-brand').onchange = $('w-state').onchange = fromStart;
const page = (n) => {
  offset = Math.max(0, offset + n);
  $('waiting').scrollTop = 0;
  loadWaiting().catch((e) => toast(e.message));
};
$('w-prev').onclick = () => page(-50);
$('w-next').onclick = () => page(50);
$('p-days').onchange = $('p-brand').onchange = () => {
  $('report').setAttribute('aria-busy', 'true');
  loadReport().catch((e) => toast(e.message));
};
$('login').onsubmit = async (e) => {
  e.preventDefault();
  $('login-err').textContent = '';
  try {
    const name = $('who').value.trim();
    await api('/login', 'POST', { password: $('pw').value, name });
    localStorage.setItem('desk-name', name);
    $('pw').value = '';
    await boot();
  } catch (x) {
    $('login-err').textContent = x.message;
  }
};
$('logout').onclick = () =>
  act($('logout'), async () => {
    await api('/logout', 'POST', {});
    location.hash = '';
    signedOut();
  });
addEventListener('hashchange', () => {
  if (!$('app').hidden) route();
});
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) poll();
});
async function boot() {
  try {
    await loadMetrics();
    $('login').hidden = true;
    $('app').hidden = false;
    await route();
  } catch (e) {
    if (e.status !== 401) {
      signedOut();
      $('login-err').textContent = e.message;
    }
  }
}
drawSound();
boot();
(async function loop() {
  await new Promise((r) => setTimeout(r, 3000));
  await poll();
  loop();
})();

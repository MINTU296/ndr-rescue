import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, type World } from '../eval/harness.ts';

let w: World;
let db: typeof import('../src/db.ts');
let wb: typeof import('../src/agent/writeback.ts');
let cfg: any;
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  wb = await import('../src/agent/writeback.ts');
  cfg = (await import('../src/config.ts')).config;
});
beforeEach(() => {
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0 });
});
after(() => w.close());

const chat = async (o: any, ...turns: string[]) => {
  const ndr = w.tms.addNdr({ language: 'en', ...o });
  const id = (await w.start(ndr.awb)).conversation_id;
  let last: string[] = [];
  for (const t of turns) last = await w.send(id, t);
  const sh = w.tms.shipments.get(ndr.awb);
  return {
    id,
    awb: ndr.awb as string,
    sh,
    last: last.join('\n'),
    conv: () => w.engine.loadConv(id)!,
    texts: () =>
      w.engine
        .messagesOf(id)
        .filter((m) => m.role === 'agent')
        .map((m) => m.text),
    count: (e: string) => sh.timeline.filter((x: any) => x.event === e).length,
  };
};
/** What a crash leaves behind: the customer's message is saved, the answer is not. */
const unanswered = (id: string, text: string) =>
  db.run('INSERT INTO messages (conv, role, text, at, handled) VALUES (?,?,?,?,0)', id, 'customer', text, w.t.now);
const retryNow = () => db.run('UPDATE writes SET next_try_at = 0');
/** Every call fails for one turn. Two attempts are enough here; the full retry ladder is covered in tms.test.ts. */
const duringOutage = async (id: string, text: string) => {
  const n = cfg.tmsMaxAttempts;
  cfg.tmsMaxAttempts = 2;
  w.tms.faults.error5xx = 1;
  await w.send(id, text);
  cfg.tmsMaxAttempts = n;
  w.tms.faults.error5xx = 0;
  retryNow();
};

test('crash after the TMS accepted a queued booking: the customer is still told, once', async () => {
  const r = await chat({}, 'tomorrow evening');
  await duringOutage(r.id, 'yes');
  await wb.settlePending(); // the process dies here, before the conversation is updated
  assert.equal(r.conv().status, 'waiting_tms');
  await w.orch.drainOutbox();
  await w.orch.drainOutbox();
  assert.equal(r.conv().status, 'resolved');
  assert.equal(r.count('REATTEMPT_SCHEDULED'), 1);
  assert.equal(r.texts().filter((t) => /is booked for Wednesday/.test(t)).length, 1);
});
test('crash before answering: the message is answered after a restart, once', async () => {
  const r = await chat({});
  unanswered(r.id, 'tomorrow evening');
  await w.engine.recover();
  await w.engine.recover();
  assert.equal(r.texts().length, 2);
  assert.match(r.texts()[1]!, /Wednesday, 23 Dec, evening/);
});
test('crash between booking and answering: no second booking', async () => {
  const r = await chat({}, 'tomorrow evening');
  unanswered(r.id, 'yes');
  await wb.executeWrite(r.conv().tenant, r.awb, r.id, 'reattempt', { date: '2026-12-23', slot: 'evening', note: 'Confirmed on chat.' });
  await Promise.all([w.engine.recover(), w.orch.drainOutbox()]);
  await w.orch.drainOutbox();
  assert.equal(r.count('REATTEMPT_SCHEDULED'), 1);
  assert.equal(r.conv().status, 'resolved');
  assert.equal(r.texts().filter((t) => /booked for Wednesday/.test(t)).length, 1);
});
test('crash during STOP: the opt-out still reaches the TMS', async () => {
  const r = await chat({});
  unanswered(r.id, 'STOP');
  db.run(`UPDATE conversations SET status='opted_out', outcome='opted_out' WHERE id=?`, r.id);
  await w.engine.recover();
  assert.equal(r.sh.opted_out, true);
  assert.equal(r.texts().length, 1);
});
test('an error in a turn goes to the desk instead of failing', async () => {
  const r = await chat({ reason_code: 'ADDRESS_ISSUE' });
  db.run(`UPDATE shipments SET ndr = json_remove(ndr, '$.address') WHERE awb = ?`, r.awb);
  db.run(`UPDATE conversations SET state = json_remove(state, '$.seen') WHERE id = ?`, r.id);
  const out = await w.send(r.id, 'the pincode is 400021');
  assert.match(out.join(), /passing this to our team/);
  assert.equal(r.conv().status, 'needs_ops');
});
test('a slow TMS: the customer gets an answer quickly and the result later, once', async () => {
  const r = await chat({}, 'tomorrow evening');
  db.run(`UPDATE conversations SET channel='web' WHERE id=?`, r.id);
  const cap = cfg.replyCapSec;
  cfg.replyCapSec = 1;
  w.tms.faults.hang = 1;
  const t = Date.now();
  const [said] = await w.engine.handleCustomer(r.id, 'yes');
  assert.ok(Date.now() - t < 2500);
  assert.match(said!, /noted this/);
  assert.match((await w.engine.handleCustomer(r.id, 'ok')).join(), /noted this/); // not a second question
  w.tms.faults.hang = 0;
  cfg.replyCapSec = cap;
  for (let i = 0; i < 60 && r.conv().status !== 'resolved'; i++) {
    await new Promise((y) => setTimeout(y, 100));
    await w.orch.drainOutbox();
  }
  assert.equal(r.conv().status, 'resolved');
  assert.equal(r.count('REATTEMPT_SCHEDULED'), 1);
  assert.equal(r.texts().filter((x) => /is booked for Wednesday/.test(x)).length, 1);
});
test('address and slot queued together: both saved in order, no needless question', async () => {
  const r = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'Flat 2, Hill Road, near SBI ATM, 400021. Come tomorrow evening');
  await duringOutage(r.id, 'yes');
  await w.orch.drainOutbox();
  await w.orch.drainOutbox();
  assert.deepEqual(
    r.sh.timeline.map((e: any) => e.event),
    ['DELIVERY_FAILED', 'ADDRESS_UPDATED', 'REATTEMPT_SCHEDULED'],
  );
  assert.equal(r.conv().status, 'resolved');
  assert.ok(!r.texts().at(-1)!.includes('Which day'));
});
test('the desk moved the booking: the agent says the new slot and does not overwrite it', async () => {
  const r = await chat({}, 'tomorrow evening', 'yes');
  r.sh.next_attempt = { date: '2026-12-24', slot: 'morning' };
  const again = await wb.executeWrite(r.conv().tenant, r.awb, null, 'reattempt', { date: '2026-12-23', slot: 'evening', note: 'Confirmed on chat.' });
  assert.equal(again.kind, 'conflict');
  assert.match((await w.send(r.id, 'when is it coming?')).join(), /Thursday, 24 Dec, morning/);
  assert.deepEqual(r.sh.next_attempt, { date: '2026-12-24', slot: 'morning' });
});
test('a brand without re-attempts never gets one booked', async () => {
  const { saveBrand } = await import('../src/brands.ts');
  saveBrand('NoSlots', { tone: 'formal', languages: ['en'], actions: ['address', 'rto'] });
  const r = await chat({ brand: 'NoSlots' }, 'tomorrow evening', 'yes');
  assert.equal(r.sh.next_attempt, null);
  assert.equal(r.conv().status, 'needs_ops');
  const a = await chat({ brand: 'NoSlots', reason_code: 'ADDRESS_ISSUE' }, 'Flat 2, Hill Road, near SBI ATM, 400021', 'yes');
  assert.equal(a.count('ADDRESS_UPDATED'), 1);
  assert.equal(a.conv().status, 'needs_ops');
});
test('opt-outs in ordinary words', async () => {
  for (const s of [
    'quit messaging me',
    'Leave me alone and take me off your list',
    'आगे से मुझे मैसेज न भेजें',
    "I don't want to receive any more messages",
    'mera number hata do',
    'என் நம்பரை நீக்குங்கள்',
  ])
    assert.equal((await chat({}, s)).sh.opted_out, true, s);
});
test('talk about messages and calls that is not an opt-out', async () => {
  for (const s of [
    'I never got a message from the courier',
    "I don't have whatsapp on this phone, come tomorrow morning",
    'courier never contacted me',
    'mujhe koi message nahi aaya',
    'is this spam?',
    "don't disturb my parents, come tomorrow evening",
  ]) {
    const r = await chat({}, s);
    assert.equal(r.sh.opted_out, false, s);
    assert.ok(!r.conv().st.stopAsked, s);
  }
});
test('unclear opt-outs are asked about, and a yes is enough', async () => {
  const r = await chat({}, 'leave me alone');
  assert.match(r.last, /Reply STOP/);
  assert.equal(r.sh.opted_out, false);
  await w.send(r.id, 'yes');
  assert.equal(r.sh.opted_out, true);
  const k = await chat({}, "don't disturb me", 'come tomorrow evening', 'yes');
  assert.equal(k.sh.opted_out, false);
  assert.equal(k.sh.next_attempt?.slot, 'evening');
});
test('a thumbs-up confirms, a thumbs-down does not', async () => {
  assert.equal((await chat({}, 'tomorrow evening', '👍🏽')).sh.next_attempt?.slot, 'evening');
  assert.equal((await chat({}, 'tomorrow evening', '👎')).sh.next_attempt, null);
});
test('a yes with something unexplained in it books nothing', async () => {
  const r = await chat({}, 'tomorrow evening', 'yes but wait, make it 25');
  assert.equal(r.sh.next_attempt, null);
  const k = await chat({ language: 'hi' }, '24 तारीख को सुबह', 'रुकिए 24 को शादी में जाना है, 25 को कर दीजिए, टाइम वही सुबह का');
  assert.equal(k.sh.next_attempt, null);
  await w.send(k.id, 'जी पक्का');
  assert.deepEqual(k.sh.next_attempt, { date: '2026-12-25', slot: 'morning' });
});
test('refusing cash is not refusing the parcel', async () => {
  const r = await chat({ reason_code: 'COD_NOT_READY', language: 'hi' }, 'कैश का झंझट नहीं चाहिए, पहले ही ऑनलाइन पैसे भर देता हूं', 'हां सही है');
  assert.equal(r.sh.payment_mode, 'PREPAID_PENDING');
  assert.equal(r.sh.status, 'NDR');
  assert.equal((await chat({ reason_code: 'CUSTOMER_REFUSED' }, "I don't want it, cancel", 'yes')).sh.status, 'RTO_CONFIRMED');
});
test('lead-in words do not end up in the address', async () => {
  const r = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'We moved. New place is 14/2 Lake View Road, behind City Hospital, 400021', 'yes');
  assert.equal(r.sh.address.line1, '14/2 Lake View Road');
});
test('confirmed bookings go before other waiting calls', async () => {
  const { RateLimiter } = await import('../src/tms/limiter.ts');
  const l = new RateLimiter(1, 100, 0);
  const order: string[] = [];
  await Promise.all(
    (['background', 'customer', 'customer', 'write'] as const).map((p) =>
      l.acquire(p).then(() => {
        order.push(p);
      }),
    ),
  );
  assert.deepEqual(order, ['background', 'write', 'customer', 'customer']); // the first one was already on its way
});
test('wrong passwords lock out only the address they came from', async () => {
  const login = (ip: string, password: string) =>
    fetch(w.base + '/api/ops/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json', 'x-forwarded-for': ip },
      body: JSON.stringify({ password }),
    }).then((r) => r.status);
  for (let i = 0; i < 10; i++) assert.equal(await login('203.0.113.9', 'x'), 401);
  assert.equal(await login('203.0.113.9', 'test-ops'), 429);
  assert.equal(await login('198.51.100.4', 'test-ops'), 200);
});

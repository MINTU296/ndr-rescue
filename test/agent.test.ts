import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { boot, type World } from '../eval/harness.ts';

let w: World;
before(async () => {
  w = await boot();
});
after(() => w.close());
const chat = async (o: any, ...turns: string[]) => {
  const ndr = w.tms.addNdr({ language: 'en', ...o });
  const c = await w.start(ndr.awb);
  let last: string[] = [];
  for (const t of turns) last = await w.send(c.conversation_id, t);
  return {
    id: c.conversation_id,
    opening: c.messages[0]?.text ?? '',
    last: last.join('\n'),
    n: last.length,
    sh: w.tms.shipments.get(ndr.awb),
    conv: () => w.engine.loadConv(c.conversation_id)!,
  };
};

test('nothing is written before the customer confirms', async () => {
  for (const [reason_code, text] of [
    ['CUSTOMER_NOT_REACHABLE', 'tomorrow evening'],
    ['CUSTOMER_REFUSED', 'cancel it'],
    ['COD_NOT_READY', 'send me a upi link'],
    ['ADDRESS_ISSUE', 'Flat 2, Hill Road, near SBI ATM, 400021'],
  ]) {
    assert.equal((await chat({ reason_code }, text!)).sh.timeline.length, 1, reason_code);
  }
});
test('several fixes in one message are confirmed together and written in order', async () => {
  const r = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'Flat 2, Hill Road, near SBI ATM, 400021. I will pay by UPI. Come tomorrow evening');
  assert.match(r.last, /Flat 2, Hill Road[\s\S]*₹399[\s\S]*Wednesday, 23 Dec, evening/);
  await w.send(r.id, 'yes');
  assert.deepEqual(
    r.sh.timeline.map((e: any) => e.event),
    ['DELIVERY_FAILED', 'ADDRESS_UPDATED', 'PAYMENT_LINK_SENT', 'REATTEMPT_SCHEDULED'],
  );
});
test('a pincode we do not serve is refused before any write', async () => {
  const r = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'Flat 2, Hill Road, near SBI ATM, 110001', 'yes');
  assert.match(r.last, /pincode/i);
  assert.equal(r.sh.timeline.length, 1);
});
test('Sundays and far dates are refused with real alternatives', async () => {
  const t = w.t.now;
  w.t.now = Date.parse('2026-12-25T10:00:00+05:30'); // Friday
  const r = await chat({}, 'day after tomorrow morning');
  assert.match(r.last, /Sundays/);
  assert.match(r.last, /Friday, 25 Dec \/ Saturday, 26 Dec \/ Monday, 28 Dec/);
  assert.match((await chat({}, 'next month')).last, /next 3 days/);
  w.t.now = t;
});
test('yes tied to a discount is not a yes', async () => {
  const r = await chat({}, 'tomorrow evening', 'yes if you give 10% off');
  assert.match(r.last, /cannot offer any discount/);
  assert.equal(r.sh.next_attempt, null);
});
test('"yes" at the return question means return, "yes I want it" does not', async () => {
  assert.equal((await chat({ reason_code: 'CUSTOMER_REFUSED' }, 'cancel it', 'yes')).sh.status, 'RTO_CONFIRMED');
  assert.equal((await chat({ reason_code: 'CUSTOMER_REFUSED' }, 'cancel it', 'yes I want it')).sh.status, 'NDR');
});
test('after a confirmed return, a change of mind goes to a person and is not booked', async () => {
  const r = await chat({ reason_code: 'CUSTOMER_REFUSED' }, 'cancel it', 'yes', 'actually deliver it tomorrow evening');
  assert.equal(r.conv().status, 'needs_ops');
  assert.equal(r.sh.status, 'RTO_CONFIRMED');
});
test('STOP works mid-confirmation and in every language, then silence for good', async () => {
  for (const s of ['STOP', 'stop.', 'Stop messaging me', 'मैसेज मत भेजो', 'message band karo', 'மெசேஜ் அனுப்பாதீர்கள்']) {
    const r = await chat({}, 'tomorrow evening', s);
    assert.equal(r.n, 1, s);
    assert.equal(r.sh.opted_out, true, s);
    assert.deepEqual(await w.send(r.id, 'yes tomorrow'), [], s);
    await w.engine.remind(r.id);
    assert.equal(w.engine.messagesOf(r.id).filter((m) => m.role === 'agent').length, 3, s);
    assert.equal(r.sh.next_attempt, null);
  }
});
test('things that contain "stop" but are not an opt-out', async () => {
  for (const s of ['near the bus stop, tomorrow morning', "don't stop the delivery, come tomorrow morning"])
    assert.equal((await chat({}, s)).sh.opted_out, false, s);
});
test('an opted-out shipment is never messaged', async () => {
  const ndr = w.tms.addNdr({});
  w.tms.shipments.get(ndr.awb).opted_out = true;
  assert.deepEqual((await w.start(ndr.awb)).messages, []);
});
test('abuse gets one polite close and no argument', async () => {
  const r = await chat({}, 'you are all idiots');
  assert.equal(r.n, 1);
  assert.deepEqual(await w.send(r.id, 'idiots!!'), []);
  assert.match((await w.send(r.id, 'ok bring it tomorrow evening')).join(), /Wednesday/);
});
test('replies follow the customer when they switch language', async () => {
  const r = await chat({ language: 'hi' }, 'kal shaam ko bhej do');
  assert.match(r.last, /shaam/);
  assert.match((await w.send(r.id, 'நாளை மறுநாள் காலை வாங்க')).join(), /காலை/);
});
test('human takeover silences the agent, and the desk cannot promise a discount', async () => {
  const r = await chat({}, 'hello');
  await w.engine.takeOver(r.id);
  assert.deepEqual(await w.send(r.id, 'tomorrow evening'), []);
  const { soundsLikePromise } = await import('../src/agent/promises.ts');
  assert.ok(soundsLikePromise('We will give you 10% off'));
  assert.ok(soundsLikePromise('Refund mil jayega'));
  assert.ok(!soundsLikePromise('Sorry, we cannot offer a refund.'));
});
test('one reminder, then the desk', async () => {
  const r = await chat({});
  const M = 60_000,
    t = w.t.now,
    count = () => w.engine.messagesOf(r.id).length;
  w.t.now = t + 46 * M;
  await w.orch.followUps();
  assert.equal(count(), 2);
  w.t.now = t + 60 * M;
  await w.orch.followUps();
  assert.equal(count(), 2);
  w.t.now = t + 95 * M;
  await w.orch.followUps();
  assert.equal(count(), 2);
  assert.equal(r.conv().status, 'needs_ops');
  w.t.now = t;
});
test('no reminders at night', async () => {
  const t = w.t.now;
  const r = await chat({});
  w.t.now = Date.parse('2026-12-22T22:30:00+05:30');
  await w.orch.followUps();
  assert.equal(w.engine.messagesOf(r.id).length, 1);
  w.t.now = t;
});
test('no template promises anything', async () => {
  const { allTemplates } = await import('../src/agent/templates.ts');
  const { soundsLikePromise } = await import('../src/agent/promises.ts');
  const p = new Proxy({}, { get: () => 'x' }) as Record<string, string>;
  for (const [k, row] of Object.entries(allTemplates))
    for (const l of ['en', 'hi', 'hinglish', 'ta'] as const) assert.ok(!soundsLikePromise(row[l](p)), `${k}/${l}`);
});
test('brand settings are enforced', async () => {
  const { saveBrand } = await import('../src/brands.ts');
  saveBrand('NoOnline', { tone: 'friendly', languages: ['en'], actions: ['reattempt', 'address', 'rto'] });
  const r = await chat({ brand: 'NoOnline', language: 'ta', reason_code: 'COD_NOT_READY' }, 'send me a upi link');
  assert.match(r.opening, /👋/);
  assert.match(r.opening, /cash payment/);
  assert.equal(r.conv().status, 'needs_ops');
});

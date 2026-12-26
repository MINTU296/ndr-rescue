import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';
import { startMockPhone, type Phone, type Ringing } from '../mock/phone.ts';

/** Phone calls, played against a stand-in for Twilio that checks every request and every spoken command. */
let w: World;
let db: typeof import('../src/db.ts');
let calls: typeof import('../src/voice/calls.ts');
let script: typeof import('../src/voice/script.ts');
let tw: typeof import('../src/voice/twilio.ts');
let cfg: any;
let phone: Phone;
let T = '';
let cookie = '';
const M = 60_000;
let n = 9300000000;
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  calls = await import('../src/voice/calls.ts');
  script = await import('../src/voice/script.ts');
  tw = await import('../src/voice/twilio.ts');
  cfg = (await import('../src/config.ts')).config;
  phone = await startMockPhone();
  const { TmsClient } = await import('../src/tms/client.ts');
  const c = new TmsClient('pilot-key');
  db.saveTenant(c.keyHash, 'pilot-key');
  w.orch.pilot.tenant = T = c.keyHash;
  const r = await fetch(w.base + '/api/ops/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'test-ops' }),
  });
  cookie = r.headers.get('set-cookie')!.split(';')[0]!;
});
beforeEach(() => {
  w.t.now = NOW;
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0 });
  Object.assign(phone.faults, { loseAnswer: false, refuse: 0, plainOnly: false, loseStatus: false, twice: false });
  phone.calls.length = 0;
  db.run('DELETE FROM calls');
  db.run(`UPDATE conversations SET status = 'closed' WHERE status IN ('active','needs_ops','human')`);
  Object.assign(cfg, {
    twilioSid: phone.account.sid,
    twilioToken: phone.account.token,
    twilioFrom: '+15005550006',
    twilioBaseUrl: phone.url,
    publicUrl: w.base,
    callTestNumber: '',
    callCustomers: true,
    autoCalls: true,
    callsPerDay: 100,
  });
});
after(async () => {
  await w.close();
  await phone.close();
});

const chat = async (o: any = {}) => {
  const ndr = w.tms.addNdr({ language: 'en', phone: String(++n), ...o });
  db.upsertShipment(T, ndr);
  const c = (await w.orch.contact(T, ndr.awb))!,
    sh = w.tms.shipments.get(ndr.awb);
  return {
    ndr,
    id: c.id,
    token: c.token,
    sh,
    conv: () => w.engine.loadConv(c.id)!,
    texts: () => w.engine.messagesOf(c.id).map((m) => m.text),
    call: () => db.get('SELECT * FROM calls WHERE conv = ?', c.id),
    count: (e: string) => sh.timeline.filter((x: any) => x.event === e).length,
    events: () =>
      db.all('SELECT type, detail FROM events WHERE conv = ? ORDER BY id', c.id).map((e) => ({ type: e.type as string, ...JSON.parse(e.detail) })),
  };
};
/** No reply to the chat, and none to the reminder: 92 minutes later. */
const silent = async (...ids: unknown[]) => {
  void ids;
  w.t.now += 46 * M;
  await w.orch.followUps();
  w.t.now += 46 * M;
  await w.orch.followUps();
};
const play = async (...keys: string[]) => {
  const c = await phone.ring();
  const heard = [await phone.pickUp(c)];
  for (const k of keys) heard.push(await phone.press(c, k));
  return { c, heard, last: heard.at(-1)! };
};
const ops = async (path: string, body?: unknown) => {
  const r = await fetch(w.base + '/api/ops' + path, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: (await r.json()) as any };
};

test('no reply to the chat and the reminder: one call, and keys book the slot', async () => {
  const x = await chat();
  w.t.now += 46 * M;
  await w.orch.followUps();
  assert.equal(phone.calls.length, 0, 'the reminder comes first');
  w.t.now += 46 * M;
  await w.orch.followUps();
  await w.orch.followUps();
  assert.equal(phone.calls.length, 1);
  assert.equal(x.conv().status, 'active', 'not with the desk while it rings');
  const { c, heard } = await play('1', '2', '3', '1');
  assert.equal(c.to, '+91' + x.ndr.customer.phone);
  assert.match(
    heard[0]!,
    /automated call from Dellivery about your Wakefit order.*could not reach you.*new delivery, press 1.*send it back, press 2.*person, press 3.*stop all our calls and messages, press 9/,
  );
  assert.match(heard[1]!, /For today, Tuesday, 22 December, press 1\. For tomorrow, Wednesday, 23 December, press 2/);
  assert.match(heard[2]!, /morning, press 1\. For afternoon, press 2\. For evening, press 3/);
  assert.match(heard[3]!, /Your new delivery: tomorrow, Wednesday, 23 December, in the evening\. To confirm, press 1/);
  assert.match(heard[4]!, /booked for .*23 December, in the evening.*Goodbye/);
  assert.deepEqual(x.sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
  assert.equal(x.count('REATTEMPT_SCHEDULED'), 1);
  assert.equal(x.conv().status, 'resolved');
  assert.equal(x.conv().outcome, 'reattempt');
  assert.match(x.texts().at(-1)!, /booked for Wednesday, 23 Dec, evening/, 'the chat has it in writing');
  assert.equal(c.status, 'completed');
  assert.equal(x.call()!.result, 'booked');
  assert.ok(x.call()!.ended_at);
  await w.orch.followUps(w.t.now + 999 * M);
  assert.equal(phone.calls.length, 1);
});
test('nothing is booked before the last key, and "change" asks for the day again', async () => {
  const x = await chat();
  await silent();
  const c = await phone.ring();
  await phone.pickUp(c);
  for (const k of ['1', '2', '1']) await phone.press(c, k);
  assert.equal(x.sh.next_attempt, null);
  assert.match(await phone.press(c, '2'), /Which day/);
  for (const k of ['3', '2', '1']) await phone.press(c, k);
  assert.deepEqual(x.sh.next_attempt, { date: '2026-12-24', slot: 'afternoon' });
  assert.equal(x.count('REATTEMPT_SCHEDULED'), 1);
});
test('a return needs a second key, and "back" returns nothing', async () => {
  const x = await chat({ reason_code: 'CUSTOMER_REFUSED' });
  await silent();
  const c = await phone.ring();
  assert.match(await phone.pickUp(c), /marked this order as refused/);
  assert.match(await phone.press(c, '2'), /cannot be undone/);
  assert.match(await phone.press(c, '2'), /new delivery, press 1/);
  assert.equal(x.sh.status, 'NDR');
  await phone.press(c, '2');
  assert.match(await phone.press(c, '1'), /go back to the seller/);
  assert.equal(x.sh.status, 'RTO_CONFIRMED');
  assert.equal(x.conv().outcome, 'rto');
});
test('9 stops everything at any step: this parcel, the phone number, and later calls', async () => {
  for (const keys of [['9'], ['1', '9'], ['1', '2', '9'], ['1', '2', '1', '9'], ['2', '9']]) {
    phone.calls.length = 0;
    w.t.now = NOW;
    const x = await chat();
    await silent();
    const said = x.texts().length,
      { last } = await play(...keys);
    assert.match(last, /not get any more calls or messages/, keys.join());
    assert.equal(x.sh.opted_out, true);
    assert.equal(x.conv().status, 'opted_out');
    assert.equal(x.texts().length, said, 'no goodbye in the chat');
    assert.equal(x.sh.next_attempt, null);
    await w.engine.handleCustomer(x.id, 'hello');
    assert.equal(x.texts().length, said + 1, 'only their own message');
    const again = w.tms.addNdr({ language: 'en', phone: x.ndr.customer.phone });
    db.upsertShipment(T, again);
    assert.equal(await w.orch.contact(T, again.awb), null);
    assert.equal((await ops(`/conversations/${x.id}/call`, {})).status, 409);
  }
});
test('3 hands over to the desk, and the chat says so', async () => {
  const x = await chat();
  await silent();
  assert.match((await play('3')).last, /person from our team will contact you/);
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(x.conv().needs_ops!, /asked for a person on the phone/);
  assert.match(x.texts().at(-1)!, /A person will reply/);
});
test('an address is never taken by phone, and no slot is booked to an address that was not found', async () => {
  const x = await chat({ reason_code: 'ADDRESS_ISSUE' });
  await silent();
  const c = await phone.ring(),
    hello = await phone.pickUp(c);
  assert.doesNotMatch(hello, /new delivery/);
  assert.match(hello, /give your address to a person from our team, press 3/);
  assert.match(await phone.press(c, '1'), /does not work here/);
  await phone.press(c, '3');
  assert.match(x.conv().needs_ops!, /address/);
  assert.equal(x.sh.next_attempt, null);
});
test('nobody picks up, or it is busy: the desk gets the chat, and the phone rings only once', async () => {
  for (const how of ['no-answer', 'busy', 'failed'] as const) {
    phone.calls.length = 0;
    w.t.now = NOW;
    const x = await chat();
    await silent();
    await phone.decline(await phone.ring(), how);
    assert.equal(x.conv().status, 'needs_ops', how);
    assert.match(x.conv().needs_ops!, /our call/);
    assert.equal(x.conv().last_customer_at, null);
    await w.orch.followUps(w.t.now + 200 * M);
    assert.equal(phone.calls.length, 1);
    await w.engine.handleCustomer(x.id, 'tomorrow evening');
    assert.equal(x.conv().status, 'active', 'a late reply in the chat still works');
  }
});
test('picked up but no choice: asked three times, then the desk', async () => {
  const x = await chat();
  await silent();
  const { heard, c } = await play('', '7', '');
  assert.match(heard[1]!, /did not hear a key.*press 1/);
  assert.match(heard[2]!, /does not work here.*press 1/);
  assert.match(heard[3]!, /reply to our message at any time/);
  assert.equal(c.status, 'completed');
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(x.conv().needs_ops!, /chose nothing/);
  assert.equal(x.call()!.result, 'no_choice');
});
test('hanging up in the middle books nothing', async () => {
  const x = await chat();
  await silent();
  const { c } = await play('1', '2', '3');
  await phone.hangUp(c);
  assert.equal(x.sh.next_attempt, null);
  assert.equal(x.conv().status, 'needs_ops');
  assert.ok(x.conv().last_customer_at, 'pressing keys counts as an answer');
});
test('Twilio sends every request twice: one booking, one of each event', async () => {
  phone.faults.twice = true;
  const x = await chat();
  await silent();
  await play('1', '2', '3', '1');
  assert.equal(x.count('REATTEMPT_SCHEDULED'), 1);
  assert.equal(x.conv().st.changes, 0);
  const e = x.events().map((v) => v.type);
  for (const t of ['call_answered', 'customer_confirmed', 'call_ended']) assert.equal(e.filter((v) => v === t).length, 1, t);
  assert.equal(e.filter((v) => v === 'call_key').length, 4);
});
test('the TMS loses the answer to the write: still one booking', async () => {
  const x = await chat();
  await silent();
  const c = await phone.ring();
  await phone.pickUp(c);
  for (const k of ['1', '2', '3']) await phone.press(c, k);
  w.tms.faults.loseResponse = 1;
  const p = phone.press(c, '1');
  setTimeout(() => {
    w.tms.faults.loseResponse = 0;
  }, 400);
  assert.match(await p, /booked for|noted this/);
  for (let i = 0; i < 80 && x.conv().status !== 'resolved'; i++) {
    db.run('UPDATE writes SET next_try_at = 0');
    await w.orch.drainOutbox();
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(x.count('REATTEMPT_SCHEDULED'), 1);
  assert.equal(x.conv().status, 'resolved');
});
test('the TMS is down when they confirm: "noted" on the phone, and the result in the chat later', async () => {
  const x = await chat();
  await silent();
  const c = await phone.ring();
  await phone.pickUp(c);
  for (const k of ['1', '2', '3']) await phone.press(c, k);
  w.tms.faults.error5xx = 1;
  const t = Date.now();
  assert.match(await phone.press(c, '1'), /noted this.*message once it is confirmed/);
  assert.ok(Date.now() - t < 5000, 'a caller cannot wait longer');
  assert.equal(x.conv().status, 'waiting_tms');
  assert.equal(x.call()!.result, 'waiting');
  w.tms.faults.error5xx = 0;
  for (let i = 0; i < 200 && x.conv().status !== 'resolved'; i++) {
    db.run('UPDATE writes SET next_try_at = 0');
    await w.orch.drainOutbox();
    await new Promise((r) => setTimeout(r, 50));
  }
  assert.equal(x.count('REATTEMPT_SCHEDULED'), 1);
  assert.match(x.texts().at(-1)!, /booked for Wednesday/);
});
test('the app needs longer than Twilio waits: Twilio is asked to come back, and the key counts once', async () => {
  const { withLock } = await import('../src/agent/writeback.ts');
  const x = await chat();
  await silent();
  const c = await phone.ring();
  await phone.pickUp(c);
  const busy = withLock(`c:${x.id}`, () => new Promise((r) => setTimeout(r, 4600)));
  const t = Date.now();
  assert.match(await phone.press(c, '3'), /person from our team/);
  assert.ok(Date.now() - t >= 4000);
  await busy;
  assert.equal(x.events().filter((e) => e.type === 'handed_to_ops').length, 1);
  assert.equal(x.conv().status, 'needs_ops');
});
test('Twilio takes the call but its answer is lost: we do not call a second time', async () => {
  phone.faults.loseAnswer = true;
  const x = await chat();
  await silent();
  phone.faults.loseAnswer = false;
  await w.orch.followUps();
  await w.orch.followUps(w.t.now + 5 * M);
  assert.equal(phone.calls.length, 1);
  assert.equal(x.conv().status, 'active');
  await play('1', '2', '3', '1');
  assert.equal(x.conv().status, 'resolved', 'the call itself works all the same');
  assert.ok(x.call()!.sid);
});
test('no word from Twilio at all: after a while the desk gets the chat', async () => {
  phone.faults.loseAnswer = phone.faults.loseStatus = true;
  const x = await chat();
  await silent();
  await calls.sweepCalls();
  assert.equal(x.call()!.ended_at, null, 'too early to give up');
  w.t.now += 7 * M;
  await calls.sweepCalls();
  assert.equal(x.call()!.result, 'unknown');
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(x.conv().needs_ops!, /do not know/);
});
test('the last report from Twilio got lost: we ask for it', async () => {
  phone.faults.loseStatus = true;
  const x = await chat();
  await silent();
  await phone.decline(await phone.ring());
  assert.equal(x.call()!.ended_at, null);
  w.t.now += 7 * M;
  await calls.sweepCalls();
  assert.equal(x.call()!.result, 'no_answer');
  assert.equal(x.conv().status, 'needs_ops');
});
test('Twilio refuses the call: the desk gets the chat with the reason, without the phone number', async () => {
  phone.faults.refuse = 21219;
  const x = await chat();
  await silent();
  assert.equal(x.conv().status, 'needs_ops');
  const e = x.events().find((v) => v.type === 'call_ended')!;
  assert.equal(e.result, 'failed');
  assert.match(e.why, /only call verified numbers/);
  assert.doesNotMatch(JSON.stringify(x.events()), /93000\d+/);
  const r = await ops(`/conversations/${x.id}/call`, {});
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Not called: a Twilio trial account can only call verified numbers/);
});
test('no calls at night: the chat waits for the morning', async () => {
  const x = await chat();
  w.t.now = NOW + 10.5 * 60 * M;
  await w.orch.followUps();
  assert.ok(x.conv().reminded_at);
  w.t.now += 46 * M;
  await w.orch.followUps();
  assert.equal(phone.calls.length, 0);
  assert.equal(x.conv().status, 'active');
  assert.equal((await ops(`/conversations/${x.id}/call`, {})).status, 409);
  w.t.now = NOW + 23.1 * 60 * M;
  await w.orch.followUps();
  assert.equal(phone.calls.length, 1);
});
test('the customer answers in the chat while it rings: booked there, so the call only says so', async () => {
  const x = await chat();
  await silent();
  const c = await phone.ring();
  await w.engine.handleCustomer(x.id, 'tomorrow evening');
  await w.engine.handleCustomer(x.id, 'yes');
  assert.match(await phone.pickUp(c), /already booked for .*23 December/);
  assert.equal(x.count('REATTEMPT_SCHEDULED'), 1);
  assert.equal(x.conv().status, 'resolved');
  phone.calls.length = 0;
  w.t.now = NOW;
  const y = await chat();
  await silent();
  const d = await phone.ring();
  await w.engine.handleCustomer(y.id, 'tomorrow');
  await phone.decline(d);
  assert.equal(y.conv().status, 'active', 'the agent keeps a chat that is alive');
  phone.calls.length = 0;
  w.t.now = NOW;
  const z = await chat();
  await silent();
  const e = await phone.ring();
  await w.engine.handleCustomer(z.id, 'STOP');
  assert.equal(await phone.pickUp(e), '', 'not a word after STOP');
  assert.equal(e.status, 'completed');
});
test('booked or opted out in the TMS meanwhile: no call', async () => {
  const x = await chat();
  w.t.now += 46 * M;
  await w.orch.followUps();
  x.sh.opted_out = true;
  w.t.now += 46 * M;
  await w.orch.followUps();
  assert.equal(phone.calls.length, 0);
  assert.equal(x.conv().status, 'opted_out');
  w.t.now = NOW;
  const y = await chat();
  w.t.now += 46 * M;
  await w.orch.followUps();
  Object.assign(y.sh, { status: 'REATTEMPT_SCHEDULED', next_attempt: { date: '2026-12-23', slot: 'morning' } });
  w.t.now += 46 * M;
  await w.orch.followUps();
  assert.equal(phone.calls.length, 0);
  assert.equal(y.conv().status, 'resolved');
});
test('the desk booked it while the customer was choosing: nothing is overwritten', async () => {
  const x = await chat();
  await silent();
  const c = await phone.ring();
  await phone.pickUp(c);
  for (const k of ['1', '2', '3']) await phone.press(c, k);
  Object.assign(x.sh, { status: 'REATTEMPT_SCHEDULED', next_attempt: { date: '2026-12-24', slot: 'morning' } });
  assert.match(await phone.press(c, '1'), /person from our team/);
  assert.equal(x.sh.next_attempt.slot, 'morning');
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(x.texts().at(-1)!, /already booked for Thursday/);
});
test('three parcels, one phone: one call a day', async () => {
  const p = String(++n);
  await chat({ phone: p });
  await chat({ phone: p });
  await chat({ phone: p });
  await silent();
  assert.equal(phone.calls.length, 1);
  assert.equal(db.get(`SELECT COUNT(*) AS n FROM conversations WHERE status = 'needs_ops'`)!.n, 2, 'the desk sees the others');
});
test('a parcel that fails later the same day does not ring the same phone again; the next day it does', async () => {
  const p = String(++n),
    x = await chat({ phone: p });
  await silent();
  await phone.decline(await phone.ring());
  assert.equal(x.conv().status, 'needs_ops');
  const y = await chat({ phone: p });
  await silent();
  assert.equal(phone.calls.length, 1, 'same day');
  assert.equal(y.conv().status, 'needs_ops');
  w.t.now = NOW + 26 * 60 * M;
  const z = await chat({ phone: p });
  await silent();
  assert.equal(phone.calls.length, 2, 'next day');
  assert.equal(z.conv().status, 'active');
});
test('an account that refuses the extra fields: asked again with the plain ones, and it rings once', async () => {
  phone.faults.plainOnly = true;
  const x = await chat();
  await silent();
  assert.equal(phone.calls.length, 1);
  await play('1', '2', '3', '1');
  assert.equal(x.conv().status, 'resolved');
});
test('the daily limit, a customer who had replied, and a foreign number: no call', async () => {
  cfg.callsPerDay = 1;
  await chat();
  await chat();
  await silent();
  assert.equal(phone.calls.length, 1);
  cfg.callsPerDay = 100;
  phone.calls.length = 0;
  db.run('DELETE FROM calls');
  db.run(`UPDATE conversations SET status = 'closed'`);
  w.t.now = NOW;
  const x = await chat();
  await w.engine.handleCustomer(x.id, 'tomorrow');
  const y = await chat({ phone: '+1 212 555 0100' });
  await silent();
  assert.equal(phone.calls.length, 0);
  assert.equal(x.conv().status, 'needs_ops');
  assert.equal(y.conv().status, 'needs_ops');
});
test('a slot that ends during the call is not booked', async () => {
  const x = await chat();
  await silent();
  const c = await phone.ring();
  await phone.pickUp(c);
  await phone.press(c, '1');
  await phone.press(c, '1');
  await phone.press(c, '2');
  w.t.now += 7 * 60 * M;
  assert.match(await phone.press(c, '1'), /already passed.*Which day/);
  assert.equal(x.sh.next_attempt, null);
  assert.equal(x.conv().status, 'active');
  for (const k of ['2', '1', '1']) await phone.press(c, k);
  assert.equal(x.count('REATTEMPT_SCHEDULED'), 1);
});
test('real customers are only called on purpose, and a test number always wins', async () => {
  cfg.callCustomers = false;
  const x = await chat();
  await silent();
  assert.equal(phone.calls.length, 0);
  assert.equal(x.conv().status, 'needs_ops');
  assert.match((await ops(`/conversations/${x.id}/call`, {})).body.error, /CALL_TEST_NUMBER/);
  cfg.callTestNumber = '+919811111111';
  cfg.callCustomers = true;
  const r = await ops(`/conversations/${x.id}/call`, {});
  assert.equal(r.status, 200, r.body.error);
  assert.equal((await phone.ring()).to, '+919811111111');
  const y = await chat();
  assert.match((await ops(`/conversations/${y.id}/call`, {})).body.error, /already being called/);
});
test('the desk can start a call; with no result the chat stays where it was', async () => {
  const x = await chat();
  await w.engine.takeOver(x.id);
  assert.equal((await ops(`/conversations/${x.id}/call`, {})).status, 200);
  let v = (await ops('/conversations/' + x.id)).body.call;
  assert.equal(v.live, true);
  await phone.decline(await phone.ring());
  assert.equal(x.conv().status, 'human');
  v = (await ops('/conversations/' + x.id)).body.call;
  assert.equal(v.live, false);
  assert.equal(v.last.result, 'no_answer');
  assert.equal((await ops(`/conversations/${x.id}/call`, {})).status, 200);
  await play('1', '2', '1', '1');
  assert.equal(x.conv().outcome, 'reattempt');
  assert.equal(x.conv().status, 'human', 'whoever took the chat keeps it');
  assert.equal((await ops(`/conversations/${x.id}/call`, {})).status, 409);
});
test('a desk call that only got keys pressed: the agent still follows up in the chat', async () => {
  const x = await chat();
  await ops(`/conversations/${x.id}/call`, {});
  const { c } = await play('1');
  await phone.hangUp(c);
  assert.equal(x.conv().status, 'active');
  w.t.now += 46 * M;
  await w.orch.followUps();
  assert.ok(x.conv().reminded_at);
});
test('only Twilio can talk to the call address', async () => {
  const x = await chat();
  await silent();
  const c = await phone.ring(),
    url = c.form.get('Url')!,
    status = c.form.get('StatusCallback')!,
    form = { CallSid: c.sid, Digits: '9' };
  const post = (u: string, sig?: string, f: Record<string, string> = form) =>
    fetch(u, {
      method: 'POST',
      headers: { 'content-type': 'application/x-www-form-urlencoded', ...(sig ? { 'x-twilio-signature': sig } : {}) },
      body: new URLSearchParams(f),
    }).then((r) => r.status);
  assert.equal(await post(url), 403);
  assert.equal(await post(url, 'x'), 403);
  assert.equal(await post(url, tw.signature('wrong', url, form)), 403);
  assert.equal(await post(url, tw.signature(phone.account.token, url, { ...form, Digits: '1' })), 403, 'changed on the way');
  assert.equal(await post(status, tw.signature('wrong', status, { CallStatus: 'busy' }), { CallStatus: 'busy' }), 403);
  const gone = w.base + '/webhooks/voice/nope/0';
  assert.equal(await post(gone, tw.signature(phone.account.token, gone, form)), 404);
  assert.equal(x.call()!.turn, 0);
  cfg.twilioToken = '';
  assert.equal(await post(url, tw.signature('', url, form)), 404, 'switched off');
  assert.equal(tw.fromTwilio(url, form, tw.signature('', url, form)), false, 'an empty secret proves nothing');
  cfg.twilioToken = phone.account.token;
  assert.equal(
    tw.signature('12345', 'https://mycompany.com/myapp.php?foo=1&bar=2', {
      CallSid: 'CA1234567890ABCDE',
      Caller: '+14158675309',
      Digits: '1234',
      From: '+14158675309',
      To: '+18005551212',
    }),
    'RSOYDt4T1cUTdK1PDd93/VVr8B8=',
    'the published example',
  );
});
test('every language and reason: understandable by the voice, no name, item, amount, address or promise', async () => {
  const { soundsLikePromise } = await import('../src/agent/promises.ts'),
    say = { en: /[A-Za-z]{4}/, hi: /[\u0900-\u097F]{3}/, ta: /[\u0B80-\u0BFF]{3}/ },
    tongue = { en: 'en-IN', hi: 'hi-IN', hinglish: 'hi-IN', ta: 'ta-IN' } as const;
  for (const language of ['en', 'hinglish', 'hi', 'ta'] as const)
    for (const reason_code of ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'COD_NOT_READY', 'CUSTOMER_REFUSED'])
      for (const keys of [['1', '2', '1', '1'], ['2', '1'], ['3'], ['', '', '']]) {
        phone.calls.length = 0;
        w.t.now = NOW;
        const x = await chat({ language, reason_code, brand: 'Salt & <Pepper>' });
        assert.equal((await ops(`/conversations/${x.id}/call`, {})).status, 200);
        const c = await phone.ring();
        let all = await phone.pickUp(c);
        for (const k of keys) if (c.next) all += ' ' + (await phone.press(c, k));
        const at = `${language} ${reason_code} ${keys}`;
        assert.equal(c.lang, tongue[language], at);
        assert.match(all, say[language === 'hinglish' ? 'hi' : language], at);
        assert.match(all, /Salt & <Pepper>/, at);
        assert.doesNotMatch(all, /Meenal|Kurta|399|Testing Lines|400013|undefined|null|NaN/, at);
        await phone.hangUp(c);
        if (keys.length === 4 && reason_code !== 'ADDRESS_ISSUE') assert.deepEqual(x.sh.next_attempt, { date: '2026-12-23', slot: 'morning' }, at);
        if (keys[0] === '2') assert.equal(x.sh.status, 'RTO_CONFIRMED', at);
      }
  const p = { key: '1', brand: 'B', when: 'W', what: 'X' };
  for (const [k, row] of Object.entries(script.allLines))
    for (const l of ['en', 'hi', 'ta'] as const) {
      const s = row[l](p);
      assert.ok(!soundsLikePromise(s), s);
      if (l !== 'en') assert.match(s, say[l], k);
      assert.doesNotMatch(s, /undefined/);
    }
});
test('days are said in full: "சனி" alone sounds cut off', async () => {
  const { spokenDay } = await import('../src/voice/script.ts');
  const now = Date.parse('2026-12-26T06:00:00Z');
  assert.equal(spokenDay('ta', '2026-12-26', now), 'இன்று, சனிக்கிழமை, 26 டிசம்பர்');
  assert.equal(spokenDay('hi', '2026-12-28', now), 'सोमवार, 28 दिसंबर');
});
test('phone numbers as the TMS writes them', () => {
  for (const p of ['9811112222', '+91 98111 12222', '09811112222', '919811112222', '0091-9811112222'])
    assert.equal(tw.dialable(p), '+919811112222', p);
  for (const p of ['', '12345', '5811112222', '+1 212 555 0100', '98111122223']) assert.equal(tw.dialable(p), null, p);
});
test('the numbers: calls made, picked up, booked, and their price in the cost per rescue', async () => {
  const brand = 'Call Co',
    a = await chat({ brand }),
    b = await chat({ brand });
  void b;
  await silent();
  const [one, two] = phone.calls as [Ringing, Ringing];
  await phone.pickUp(one);
  for (const k of ['1', '2', '3', '1']) await phone.press(one, k);
  await phone.decline(two);
  assert.equal(a.conv().status === 'resolved' || b.conv().status === 'resolved', true);
  const r = (await ops('/report?brand=Call%20Co')).body;
  assert.deepEqual([r.calls.made, r.calls.answered, r.calls.booked, r.calls.returned], [2, 1, 1, 0]);
  assert.equal(r.calls.cost_inr, 4.5, 'one started minute');
  assert.equal(r.cost_per_rescue_inr, 4.5);
  assert.equal(r.replied, 1);
});

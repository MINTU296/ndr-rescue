import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

/** What a person at the desk can stop, close and check. */
let w: World;
let db: typeof import('../src/db.ts');
let cfg: typeof import('../src/config.ts').config;
let T = '';
let phone = 9400000000;
let desk: (path: string, body?: unknown) => Promise<{ status: number; body: any }>;
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  cfg = (await import('../src/config.ts')).config;
  const { TmsClient } = await import('../src/tms/client.ts');
  T = new TmsClient('desk-key').keyHash;
  db.saveTenant(T, 'desk-key');
  w.orch.pilot.tenant = T;
  const r = await fetch(w.base + '/api/ops/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'test-ops', name: 'Fatima' }),
    }),
    cookie = r.headers.get('set-cookie')!.split(';')[0]!;
  desk = async (path, body) => {
    const x = await fetch(w.base + '/api/ops' + path, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: x.status, body: (await x.json()) as any };
  };
});
beforeEach(() => {
  w.t.now = NOW;
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0 });
  db.saveSetting('paused', '');
});
after(() => w.close());

const live = async (o: any = {}) => {
  const n = w.tms.addNdr({ language: 'en', phone: String(++phone), ...o });
  db.upsertShipment(T, n);
  const c = (await w.orch.contact(T, n.awb))!;
  return {
    n,
    id: c.id,
    at: `/conversations/${c.id}`,
    sh: () => w.tms.shipments.get(n.awb)!,
    conv: () => w.engine.loadConv(c.id)!,
    say: (t: string) => w.engine.handleCustomer(c.id, t),
    book: async () => {
      await w.engine.handleCustomer(c.id, 'tomorrow morning');
      return w.engine.handleCustomer(c.id, 'yes');
    },
    agent: () => w.engine.messagesOf(c.id).filter((m) => m.role === 'agent').length,
    events: () =>
      db.all('SELECT type, detail FROM events WHERE conv = ? ORDER BY id', c.id).map((e) => [e.type, JSON.parse(e.detail)] as [string, any]),
  };
};
/** The TMS is down and we stop waiting for it at once. */
/** The TMS is down during `fn`. Steps that need the booking to be still waiting belong inside, because the try that is running gets through as soon as the TMS is back. */
const outage = async (fn: () => Promise<unknown>) => {
  const cap = cfg.replyCapSec;
  cfg.replyCapSec = 0.3;
  w.tms.faults.error5xx = 1;
  try {
    await fn();
  } finally {
    w.tms.faults.error5xx = 0;
    cfg.replyCapSec = cap;
  }
};
/** Runs the outbox until this is so: the first try may still be waiting for its next attempt. */
const until = async (done: () => boolean) => {
  for (let i = 0; i < 80 && !done(); i++) {
    await outbox();
    await new Promise((r) => setTimeout(r, 100));
  }
};
/** The outbox tries again after a while. */
const outbox = async () => {
  db.run('UPDATE writes SET next_try_at = 0, sent_at = sent_at - 600000');
  await w.orch.drainOutbox();
};
const listed = async (view: string) => ((await desk(`/conversations?view=${view}&channel=web`)).body.rows as any[]).map((r) => r.id);

test('a message about money: a promise is refused, anything unclear needs a second click', async () => {
  const c = await live({ cod_amount: 399 });
  await desk(c.at + '/takeover', {});
  const send = (text: string, more = {}) => desk(c.at + '/message', { text, ...more });
  assert.equal((await send('Take it today and we knock 40 off')).status, 422);
  assert.equal((await send('Take it today and we knock 40 off', { sure: true })).status, 422, 'a promise cannot be confirmed away');
  const unclear = await send('Leave the payment to us');
  assert.deepEqual([unclear.status, unclear.body.code], [409, 'MONEY']);
  assert.equal(w.engine.messagesOf(c.id).filter((m) => m.role === 'ops').length, 0);
  assert.equal((await send('Leave the payment to us', { sure: true })).status, 200);
  assert.deepEqual(c.events().at(-1), ['ops_message', { who: 'Fatima', warned: true }]);
  for (const x of (await desk(c.at)).body.canned) assert.equal((await send(x.text)).status, 200, x.label);
  assert.equal((await send('Please keep ₹399 in cash ready for the rider.')).status, 200);
  assert.deepEqual(c.events().at(-1), ['ops_message', { who: 'Fatima' }]);
});

test('close chat: it leaves the list without a message, a thank-you gets no answer, anything else opens it again', async () => {
  const c = await live();
  await c.say('I want to talk to a person');
  assert.ok((await listed('desk')).includes(c.id));
  const n = c.agent();
  assert.equal((await desk(c.at + '/close', {})).status, 200);
  assert.deepEqual([c.conv().status, c.conv().outcome, c.agent()], ['closed', 'closed_by_desk', n]);
  assert.ok(!(await listed('desk')).includes(c.id) && (await listed('done')).includes(c.id));
  assert.deepEqual(await c.say('ok thanks'), []);
  assert.equal(c.conv().status, 'closed');
  w.t.now += 5 * 3600_000;
  await w.orch.followUps();
  assert.equal(c.agent(), n, 'no reminder after it was closed');
  w.t.now = NOW;
  assert.match((await c.say('actually bring it tomorrow morning')).join(), /correct/i);
  assert.equal(c.conv().status, 'active');
  await c.say('yes');
  assert.equal(c.sh().status, 'REATTEMPT_SCHEDULED');
});

test('close chat: a booked one stays booked, and nothing is closed over a write that is still waiting', async () => {
  const c = await live();
  await c.book();
  await c.say('please connect me to a person');
  await desk(c.at + '/close', {});
  assert.deepEqual([c.conv().status, c.conv().outcome], ['resolved', 'reattempt']);
  const d = await live();
  await outage(async () => {
    await d.book();
    const r = await desk(d.at + '/close', {});
    assert.equal(r.status, 409);
    assert.match(r.body.error, /still on its way/);
  });
});

test('do not save this: the desk stops a booking that waits for the TMS, and gets the chat', async () => {
  const c = await live();
  // The TMS stays down until the desk has stopped it: a try that is already on its way may still arrive (that case is tested in changed-mind.test.ts).
  await outage(async () => {
    await c.book();
    assert.deepEqual(
      (await desk(c.at)).body.waiting.map((x: any) => [x.action, x.slot]),
      [['reattempt', 'morning']],
    );
    assert.equal((await desk(c.at + '/stop', {})).status, 200);
  });
  assert.deepEqual([c.conv().status, c.conv().desk], ['human', 'Fatima']);
  assert.deepEqual((await desk(c.at)).body.waiting, []);
  await outbox();
  assert.equal(c.sh().status, 'NDR', 'nothing was booked');
  assert.equal(c.events().find(([t]) => t === 'tms_write_held')![1].who, 'Fatima');
  assert.equal((await desk(c.at + '/stop', {})).status, 409, 'nothing left to stop');
});

test('to check: every booking of the agent until a person has seen it, a new city first', async () => {
  const c = await live(),
    far = await live({ reason_code: 'ADDRESS_ISSUE', address: { line1: '12 MG Road', landmark: '', city: 'Bengaluru', pincode: '560001' } });
  await c.book();
  for (const t of ['flat 7, Lake View, Linking Road, Bandra West, Mumbai 400050', 'near the bus depot', 'tomorrow evening', 'yes', 'yes'])
    if (far.conv().status !== 'resolved') await far.say(t);
  assert.equal(far.sh().status, 'REATTEMPT_SCHEDULED');
  const rows = (await desk('/conversations?view=check&channel=web')).body.rows as any[];
  assert.equal(rows[0].id, far.id);
  assert.deepEqual([rows[0].other_city, rows[0].booked_slot], [1, 'evening']);
  assert.ok((await listed('check')).includes(c.id));
  assert.equal((await desk(c.at)).body.to_check, true);
  assert.equal((await desk(c.at + '/checked', {})).status, 200);
  assert.ok(!(await listed('check')).includes(c.id));
  await c.say('make it evening instead');
  await c.say('yes');
  assert.equal(c.sh().next_attempt!.slot, 'evening');
  assert.ok((await listed('check')).includes(c.id), 'a changed booking has to be looked at again');
  // What a person has booked needs no check.
  const own = await live(),
    day = (await desk(own.at)).body.open_slots.at(-1);
  await desk(own.at + '/takeover', {});
  assert.equal((await desk(own.at + '/action', { action: 'reattempt', date: day.date, slot: day.slots[0] })).body.result, 'done');
  assert.ok(!(await listed('check')).includes(own.id));
});

test('pause: customers reach a person, nothing is saved, and STOP still works', async () => {
  const waiting = await live(),
    talking = await live(),
    leaving = await live();
  await talking.say('tomorrow morning');
  await outage(async () => {
    await waiting.book(); // confirmed, and not in the TMS yet
    assert.equal((await desk('/pause', { on: true })).status, 200);
  });
  assert.equal((await desk('/metrics')).body.pilot.paused, 'Fatima');
  await new Promise((r) => setTimeout(r, 2500)); // the try that was running when the agent was paused
  await outbox();
  assert.equal(waiting.sh().status, 'NDR', 'what was confirmed before waits');
  await talking.say('yes');
  assert.equal(talking.sh().status, 'NDR');
  assert.deepEqual([talking.conv().status, talking.conv().needs_ops], ['needs_ops', 'the agent is paused']);
  await leaving.say('STOP');
  assert.equal(leaving.sh().opted_out, true);
  // Nobody new is contacted, and nobody is reminded.
  const fresh = w.tms.addNdr({ language: 'en', phone: String(++phone) }),
    silent = await live();
  db.upsertShipment(T, fresh);
  w.orch.setOutreach(true);
  await w.orch.outreach();
  w.orch.setOutreach(false);
  assert.equal((await desk('/contact/' + fresh.awb, {})).status, 409);
  const n = silent.agent();
  w.t.now += (cfg.reminderAfterMin + 1) * 60_000;
  await w.orch.followUps();
  assert.equal(silent.agent(), n);
  // A person can still book, but cannot give a chat to an agent that is off.
  w.t.now = NOW;
  await desk(talking.at + '/takeover', {});
  const day = (await desk(talking.at)).body.open_slots.at(-1);
  assert.equal((await desk(talking.at + '/action', { action: 'reattempt', date: day.date, slot: day.slots[0] })).body.result, 'done');
  assert.equal(talking.sh().status, 'REATTEMPT_SCHEDULED');
  assert.equal((await desk(talking.at + '/release', {})).status, 409);
  // On again: what was waiting goes out.
  await desk('/pause', { on: false });
  await until(() => waiting.sh().status !== 'NDR');
  assert.equal(waiting.sh().status, 'REATTEMPT_SCHEDULED');
  assert.equal((await desk(talking.at + '/release', {})).status, 200);
});

test('pause: a customer who takes back what is waiting is heard, and a person can stop it too', async () => {
  const c = await live(),
    d = await live();
  await outage(async () => {
    await c.book();
    await d.book();
    await desk('/pause', { on: true });
  });
  await c.say('no, do not come tomorrow');
  await desk(d.at + '/stop', {});
  await desk('/pause', { on: false });
  await outbox();
  assert.deepEqual([c.sh().status, d.sh().status], ['NDR', 'NDR']);
});

test('one reminder at most: none after a person has written, and no second one after a chat was given back', async () => {
  const a = await live(),
    b = await live(),
    c = await live();
  const wait = async (min: number) => {
    w.t.now += min * 60_000;
    await w.orch.followUps();
  };
  await desk(a.at + '/takeover', {});
  await desk(a.at + '/message', { text: 'Sorry about the courier. I have told his manager.' });
  await desk(a.at + '/release', {});
  const na = a.agent();
  await wait(cfg.reminderAfterMin + 1); // b and c get their one reminder
  assert.equal(a.agent(), na);
  const [nb, nc] = [b.agent(), c.agent()];
  await desk(b.at + '/takeover', {});
  await desk(b.at + '/release', {});
  await wait(cfg.reminderAfterMin + 1);
  assert.deepEqual([a.agent(), b.agent(), c.agent()], [na, nb, nc]);
  assert.deepEqual([a.conv().status, b.conv().status, c.conv().status], ['needs_ops', 'needs_ops', 'needs_ops'], 'still silent: back to the desk');
});

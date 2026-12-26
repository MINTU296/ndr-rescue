import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

/** Who has the chat, when it comes back, and whether the numbers on the Performance page are honest. */
let w: World;
let db: typeof import('../src/db.ts');
let T = '';
let cookie = '';
let phone = 9200000000;
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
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
});
after(() => w.close());

const feed = (o: any = {}) => {
  const n = w.tms.addNdr({ language: 'en', phone: String(++phone), ...o });
  db.upsertShipment(T, n);
  return n;
};
const live = async (o: any = {}) => {
  const n = feed(o),
    c = (await w.orch.contact(T, n.awb))!,
    sh = w.tms.shipments.get(n.awb);
  return {
    n,
    id: c.id,
    sh,
    conv: () => w.engine.loadConv(c.id)!,
    say: async (...t: string[]) => {
      for (const x of t) await w.engine.handleCustomer(c.id, x);
      return w.engine.messagesOf(c.id).at(-1)!.text;
    },
    events: (type: string) => db.all('SELECT detail FROM events WHERE conv=? AND type=?', c.id, type).length,
  };
};
const ops = async (path: string, body?: unknown) => {
  const r = await fetch(w.base + '/api/ops' + path, {
    method: body ? 'POST' : 'GET',
    headers: { cookie, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  return { status: r.status, body: (await r.json()) as any };
};

test('missing the courier is not refusing the parcel', async () => {
  for (const t of ['phone nahi utha paya', 'ghar pe nahi tha', 'no one was at home', 'मैं घर पर नहीं था', 'வீட்டுல யாரும் இல்ல']) {
    const x = await live();
    const r = await x.say(t);
    assert.equal(x.conv().st.draft.rto ?? null, null, t);
    assert.equal(x.conv().status, 'active', t);
    assert.doesNotMatch(r, /cancel the delivery/i, t);
  }
});
test('a chat that asked for a person stays with the desk, and the customer is told so', async () => {
  const x = await live();
  await x.say('I want to talk to a person');
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(await x.say('hello?'), /person/i);
  assert.equal(x.conv().status, 'needs_ops');
  assert.equal(x.events('handed_to_ops'), 1, 'the waiting time must not start again');
});
test('silence sent it to the desk: the agent goes on when the customer writes after all', async () => {
  const x = await live();
  await w.engine.giveUp(x.id);
  assert.equal(x.conv().status, 'needs_ops');
  await x.say('tomorrow evening', 'yes');
  assert.equal(x.conv().status, 'resolved');
  assert.equal(x.sh.next_attempt.slot, 'evening');
});
test('a chat given back to the agent answers what the customer wrote meanwhile', async () => {
  const x = await live();
  await w.engine.takeOver(x.id);
  await w.engine.handleCustomer(x.id, 'tomorrow evening');
  const before = w.engine.messagesOf(x.id).length;
  await w.engine.release(x.id);
  const now = w.engine.messagesOf(x.id);
  assert.ok(now.length > before);
  assert.match(now.at(-1)!.text, /Wednesday, 23 Dec, evening/);
});
test('a landmark is asked for once: "there is none" is an answer', async () => {
  const x = await live({ reason_code: 'ADDRESS_ISSUE' });
  await x.say('Flat 2, Hill Road, 400050');
  const r = await x.say('no landmark');
  assert.doesNotMatch(r, /landmark/i);
  assert.match(r, /Flat 2, Hill Road/);
});
test('the slot passed while the customer was deciding: it is not booked', async () => {
  const x = await live();
  await x.say('today morning');
  w.t.now = NOW + 6 * 3600_000;
  await x.say('yes');
  assert.equal(x.sh.next_attempt, null);
  assert.equal(x.conv().status, 'active');
});
test('a parcel opened or broken goes to a person, not to a return', async () => {
  const x = await live({ reason_code: 'CUSTOMER_REFUSED' });
  await x.say('I refused because the box was open');
  assert.equal(x.conv().status, 'needs_ops');
  assert.equal(x.sh.status, 'NDR');
});
test('the list shows what the customer wrote after the hand-over, and finds a full phone number', async () => {
  const x = await live({ brand: 'List Co' });
  await x.say('I want to talk to a person', 'my gate code changed');
  const row = (await ops('/conversations?view=desk&brand=List%20Co')).body.rows[0];
  assert.equal(row.new_text, 'my gate code changed');
  const p = String(x.n.customer.phone);
  assert.deepEqual(
    (await ops('/conversations?q=' + p)).body.rows.map((r: any) => r.id),
    [x.id],
  );
  assert.equal((await ops('/conversations?q=' + p.slice(0, 9))).body.rows.length, 0, 'part of a number finds nobody');
});
test('performance: opting out is not "resolved", and parcels still waiting count as late', async () => {
  const brand = 'Honest Co',
    a = await live({ brand }),
    b = await live({ brand });
  await a.say('STOP');
  await b.say('tomorrow evening', 'yes', 'STOP');
  const late = feed({ brand });
  db.run('UPDATE shipments SET attempted_at=? WHERE awb=?', new Date(NOW - 2 * 3600_000).toISOString(), late.awb);
  const r = (await ops('/report?brand=Honest%20Co')).body;
  assert.deepEqual([r.contacted, r.resolved, r.rescued, r.opted_out], [2, 1, 1, 2]);
  assert.equal(r.late_not_contacted, 1);
  assert.ok(r.contacted_in_time_pct < 100);
});
test('performance: after a failure at night, the first message is due half an hour after the quiet hours', async () => {
  const brand = 'Night Co',
    failedAt = (awb: string, t: string) =>
      db.run('UPDATE shipments SET attempted_at=? WHERE awb=?', new Date(`2026-12-${t}+05:30`).toISOString(), awb),
    report = async () => (await ops('/report?brand=Night%20Co')).body,
    [night, evening] = [await live({ brand }), await live({ brand })];
  failedAt(night.n.awb, '21T23:10:00');
  failedAt(evening.n.awb, '21T20:50:00');
  for (const x of [night, evening]) db.run('UPDATE conversations SET contacted_at=? WHERE id=?', Date.parse('2026-12-22T09:25:00+05:30'), x.id);
  assert.equal((await report()).contacted_in_time_pct, 50, 'only the one that failed before 21:00 is late');
  const waiting = feed({ brand });
  for (const [t, late] of [
    ['22T02:00:00', 1], // due at 9:30, and it is 10:00
    ['22T09:45:00', 0],
  ] as const) {
    failedAt(waiting.awb, t);
    assert.equal((await report()).late_not_contacted, late, t);
  }
});
test('the desk is told clearly why a write is refused after a return', async () => {
  const x = await live();
  await x.say('cancel it', 'yes');
  const r = await ops(`/conversations/${x.id}/action`, { action: 'prepaid' });
  assert.equal(r.status, 409);
  assert.match(r.body.error, /already being returned/);
});

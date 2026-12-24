import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, type World } from '../eval/harness.ts';

let w: World;
before(async () => {
  w = await boot();
});
beforeEach(() => {
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0 });
});
after(() => w.close());

const book = async (faults: object) => {
  const ndr = w.tms.addNdr({ language: 'en' });
  const c = await w.start(ndr.awb);
  await w.send(c.conversation_id, 'tomorrow evening');
  Object.assign(w.tms.faults, faults);
  const reply = await w.send(c.conversation_id, 'yes');
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0 });
  const sh = w.tms.shipments.get(ndr.awb);
  return { ndr, id: c.conversation_id, reply, sh, bookings: () => sh.timeline.filter((e: any) => e.event === 'REATTEMPT_SCHEDULED').length };
};

test('a lost response to a successful write never books twice', async () => {
  const open = await Promise.all(
    Array.from({ length: 40 }, async () => {
      const ndr = w.tms.addNdr({ language: 'en' });
      const c = await w.start(ndr.awb);
      await w.send(c.conversation_id, 'tomorrow evening');
      return { id: c.conversation_id, sh: w.tms.shipments.get(ndr.awb) };
    }),
  );
  w.tms.faults.loseResponse = 0.6;
  w.tms.faults.error5xx = 0.1;
  await Promise.all(open.map((o) => w.send(o.id, 'yes')));
  w.tms.faults.loseResponse = 0;
  w.tms.faults.error5xx = 0;
  const { run } = await import('../src/db.ts');
  run('UPDATE writes SET next_try_at = 0');
  await w.orch.drainOutbox();
  for (const r of open) {
    assert.equal(r.sh.timeline.filter((e: any) => e.event === 'REATTEMPT_SCHEDULED').length, 1);
    assert.deepEqual(r.sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
  }
});

test('retries of one write all carry the same idempotency key', async () => {
  w.tms.requests.length = 0;
  const r = await book({ loseResponse: 0.7 });
  const keys = w.tms.requests.filter((q) => q.path.endsWith(`${r.ndr.awb}/reattempt`)).map((q) => q.key);
  assert.ok(keys.length >= 1 && keys.every(Boolean));
  assert.equal(new Set(keys).size, 1);
});

test('TMS down: the customer is told, the outbox finishes the job once, then confirms', async () => {
  const { run } = await import('../src/db.ts');
  const r = await book({ error5xx: 1 });
  assert.match(r.reply.join(), /once it is confirmed/);
  assert.equal(r.bookings(), 0);
  run('UPDATE writes SET next_try_at = 0');
  await w.orch.drainOutbox();
  await w.orch.drainOutbox();
  assert.equal(r.bookings(), 1);
  assert.match(w.engine.messagesOf(r.id).at(-1)!.text, /booked for Wednesday, 23 Dec, evening/);
  assert.equal(w.engine.loadConv(r.id)!.status, 'resolved');
});

test('evening -> morning -> does not replay the first booking', async () => {
  const r = await book({});
  await w.send(r.id, 'can you make it morning instead');
  await w.send(r.id, 'yes');
  assert.deepEqual(r.sh.next_attempt, { date: '2026-12-23', slot: 'morning' });
  // Back to the evening: the same slot as the first booking, but a new decision. The TMS must not answer it with the old result.
  await w.send(r.id, 'evening is better');
  await w.send(r.id, 'yes');
  assert.deepEqual(r.sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
  assert.equal(r.bookings(), 3);
  for (const s of ['morning', 'evening']) {
    await w.send(r.id, `make it ${s}`);
    await w.send(r.id, 'yes');
  }
  assert.equal(r.bookings(), 5);
  await w.send(r.id, 'morning please'); // after four changes a person takes over
  assert.equal(w.engine.loadConv(r.id)!.status, 'needs_ops');
  assert.equal(r.bookings(), 5);
});

test('never overwrites a booking the desk made meanwhile', async () => {
  const ndr = w.tms.addNdr({ language: 'en' });
  const c = await w.start(ndr.awb);
  await w.send(c.conversation_id, 'tomorrow evening');
  const sh = w.tms.shipments.get(ndr.awb);
  Object.assign(sh, { status: 'REATTEMPT_SCHEDULED', next_attempt: { date: '2026-12-24', slot: 'morning' } });
  const reply = await w.send(c.conversation_id, 'yes');
  assert.match(reply.join(), /already booked for Thursday, 24 Dec, morning/);
  assert.deepEqual(sh.next_attempt, { date: '2026-12-24', slot: 'morning' });
});

test('two copies of the same message at once book once', async () => {
  const ndr = w.tms.addNdr({ language: 'en' });
  const c = await w.start(ndr.awb);
  await w.send(c.conversation_id, 'tomorrow evening');
  await Promise.all([w.send(c.conversation_id, 'yes'), w.send(c.conversation_id, 'yes'), w.send(c.conversation_id, 'yes')]);
  assert.equal(w.tms.shipments.get(ndr.awb).timeline.filter((e: any) => e.event === 'REATTEMPT_SCHEDULED').length, 1);
});

test('a repeated start does not greet the customer twice', async () => {
  const ndr = w.tms.addNdr({ language: 'en' });
  const [a, b] = await Promise.all([w.start(ndr.awb), w.start(ndr.awb)]);
  assert.equal(a.conversation_id, b.conversation_id);
  assert.equal(b.messages.length, 1);
});

test('429 is waited out', async () => {
  const { TmsClient } = await import('../src/tms/client.ts');
  w.tms.faults.rateLimit = 2;
  const l = new TmsClient('limited', w.tms.url);
  await l.listNdr(1);
  await l.listNdr(1);
  setTimeout(() => {
    w.tms.faults.rateLimit = 0;
  }, 500);
  await l.listNdr(1);
});

test('the limiter spaces calls out and lets waiting customers go first', async () => {
  const { RateLimiter } = await import('../src/tms/limiter.ts');
  const l = new RateLimiter(3, 300, 1);
  const order: string[] = [];
  const t0 = Date.now();
  const go = (n: string, bg: boolean) =>
    l.acquire(bg ? 'background' : 'customer').then(() => {
      order.push(n);
    });
  await Promise.all([go('b1', true), go('b2', true), go('b3', true), go('b4', true), go('customer', false)]);
  assert.ok(order.indexOf('customer') <= 2, order.join());
  assert.ok(Date.now() - t0 >= 290);
});

test('writes without an idempotency key are refused', async () => {
  const { TmsClient } = await import('../src/tms/client.ts');
  await assert.rejects(() => new TmsClient('k', w.tms.url).write('X', 'rto', {}, ''), /idempotency/);
});

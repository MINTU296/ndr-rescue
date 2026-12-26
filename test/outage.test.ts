import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

/** What the TMS must look like after an outage in which customers kept talking and changing their minds. */
let w: World;
let db: typeof import('../src/db.ts');
let cfg: any;
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  cfg = (await import('../src/config.ts')).config;
  cfg.tmsMaxAttempts = 2;
});
beforeEach(() => {
  healthy();
  w.t.now = NOW;
});
/** One TMS call that fails while the rest works, and an answer that takes its time. */
let broken: RegExp | null = null,
  slow = 0;
const real = globalThis.fetch;
globalThis.fetch = (async (u: any, o: any) => {
  if (broken?.test(String(u))) return new Response('{}', { status: 500 });
  const r = await real(u, o);
  if (slow && /\/reattempt$/.test(String(u))) await new Promise((y) => setTimeout(y, slow));
  return r;
}) as any;
after(async () => {
  globalThis.fetch = real;
  await w.close();
});

const healthy = () => {
  broken = null;
  slow = 0;
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0 });
};
const down = () => {
  w.tms.faults.error5xx = 1;
};
const losing = () => {
  w.tms.faults.loseResponse = 1;
};
const retry = async () => {
  db.run('UPDATE writes SET next_try_at = 0');
  await w.orch.drainOutbox();
};
const recover = async () => {
  healthy();
  for (let i = 0; i < 4; i++) await retry();
};
const open = async (o: any = {}) => {
  const ndr = w.tms.addNdr({ language: 'en', ...o }),
    id = (await w.start(ndr.awb)).conversation_id as string,
    sh = w.tms.shipments.get(ndr.awb);
  return {
    id,
    awb: ndr.awb as string,
    sh,
    say: async (...turns: string[]) => {
      let r: string[] = [];
      for (const t of turns) r = await w.send(id, t);
      return r.join('\n');
    },
    conv: () => w.engine.loadConv(id)!,
    texts: () =>
      w.engine
        .messagesOf(id)
        .filter((m) => m.role === 'agent')
        .map((m) => m.text),
    tms: () => sh.timeline.slice(1).map((e: any) => `${e.event} ${e.detail}`.trim()),
  };
};
const EVE = 'REATTEMPT_SCHEDULED 2026-12-23 evening',
  MORN = 'REATTEMPT_SCHEDULED 2026-12-23 morning';

test('evening, morning, evening again while the TMS is down: one booking, the last one', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes', 'make it tomorrow morning', 'yes', 'no, tomorrow evening', 'yes');
  await recover();
  assert.deepEqual(x.tms(), [EVE]);
  assert.equal(x.conv().status, 'resolved');
  assert.equal(x.texts().filter((t) => /is booked for/.test(t)).length, 1);
});
test('the same, when the first booking arrived but its answer was lost', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  losing();
  await x.say('yes', 'make it tomorrow morning', 'yes');
  await recover();
  assert.deepEqual(x.tms(), [EVE, MORN]);
  assert.equal(x.conv().status, 'resolved', 'our own lost booking is not a conflict');
});
test('evening, then "cancel it": only the return is sent', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes', 'cancel it, I dont want it', 'yes');
  await recover();
  assert.deepEqual(x.tms(), ['RTO_CONFIRMED Customer does not want it']);
});
test('confirmed, then STOP: the booking goes first, because the TMS accepts nothing after an opt-out', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes', 'STOP');
  const said = x.texts().length;
  await recover();
  assert.deepEqual(x.tms(), [EVE, 'CUSTOMER_OPTED_OUT']);
  assert.equal(x.conv().status, 'opted_out');
  assert.equal(x.conv().outcome, 'reattempt');
  assert.equal(x.texts().length, said, 'not a word after STOP');
  const y = await open();
  await y.say('tomorrow evening');
  down();
  await y.say('STOP');
  await recover();
  assert.deepEqual(y.tms(), ['CUSTOMER_OPTED_OUT'], 'not confirmed, so not booked');
});
test('STOP does not wait for ever: after ten minutes it goes alone, and the timeline says what was not saved', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  broken = /reattempt/;
  await x.say('yes', 'STOP');
  await retry();
  assert.deepEqual(x.tms(), []);
  db.run('UPDATE writes SET created_at = created_at - 660000 WHERE awb = ?', x.awb);
  await retry();
  assert.deepEqual(x.tms(), ['CUSTOMER_OPTED_OUT']);
  await recover();
  await w.engine.tellSettled();
  assert.equal(x.sh.next_attempt, null);
  assert.ok(db.get("SELECT 1 AS x FROM events WHERE awb = ? AND type = 'confirmed_not_saved'", x.awb));
  assert.equal(x.conv().status, 'opted_out');
});
test('a payment call that keeps failing does not hold back the slot', async () => {
  const x = await open({ reason_code: 'COD_NOT_READY' });
  await x.say('pay online, come tomorrow evening');
  broken = /payment-mode/;
  await x.say('yes');
  await retry();
  assert.deepEqual(x.tms(), [EVE]);
  broken = null;
  await recover();
  assert.equal(x.sh.payment_mode, 'PREPAID_PENDING');
  assert.match(x.texts().join('\n'), /is booked for/);
});
test('the pincode check fails and the TMS then refuses the pincode: we ask for another one', async () => {
  const x = await open({ reason_code: 'ADDRESS_ISSUE' });
  broken = /pincodes/;
  await x.say('Flat 2, Hill Road, near SBI ATM, 790001');
  assert.match(await x.say('yes'), /do not deliver to pincode 790001/);
  broken = null;
  await x.say('400050', 'yes');
  assert.deepEqual(x.tms(), ['ADDRESS_UPDATED 400050']);
});
test('an outage of seven hours: the booking is still tried, and sent', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes');
  db.run('UPDATE writes SET created_at = created_at - 25200000 WHERE awb = ?', x.awb);
  await recover();
  assert.deepEqual(x.tms(), [EVE]);
  assert.equal(x.conv().status, 'resolved');
  const y = await open();
  await y.say('tomorrow evening');
  down();
  await y.say('yes');
  db.run('UPDATE writes SET created_at = created_at - 25200000 WHERE awb = ?', y.awb);
  await retry();
  await retry();
  assert.equal(y.conv().status, 'needs_ops');
  assert.match(y.conv().needs_ops!, /did not answer for hours: check there whether the new delivery was saved/);
});
test('a slow answer to an old decision never overwrites the newer one', async () => {
  for (const [turns, tms, last, booked] of [
    [['make it tomorrow morning', 'yes'], [EVE, MORN], /booked for Wednesday, 23 Dec, morning/, 'morning'],
    [['cancel it, send it back', 'yes'], [EVE, 'RTO_CONFIRMED Customer does not want it'], /cancelled and the order will go back/, undefined],
  ] as const) {
    const x = await open();
    await x.say('tomorrow evening');
    cfg.evalReplyCapSec = 1;
    slow = 1600;
    const first = x.say('yes');
    await first;
    slow = 0;
    cfg.evalReplyCapSec = 85;
    await x.say(...turns);
    await recover();
    await w.engine.tellSettled();
    assert.deepEqual(x.tms(), [...tms]);
    assert.match(x.texts().at(-1)!, last);
    assert.equal(x.texts().filter((t) => /evening\. Please keep/.test(t)).length, 0, 'evening is never announced');
    assert.equal(x.conv().st.booked?.slot, booked);
    assert.equal(x.conv().outcome, booked ? 'reattempt' : 'rto');
    assert.equal(x.conv().status, 'resolved');
  }
});
test('the desk books something else while an old booking is still being sent: the desk counts', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  cfg.evalReplyCapSec = 1;
  slow = 1600;
  await x.say('yes');
  slow = 0;
  cfg.evalReplyCapSec = 85;
  await w.engine.opsWrite(x.id, 'reattempt', { date: '2026-12-24', slot: 'morning', note: 'desk' });
  await recover();
  await w.engine.tellSettled();
  assert.deepEqual(x.sh.next_attempt, { date: '2026-12-24', slot: 'morning' });
  assert.deepEqual(x.conv().st.booked, { date: '2026-12-24', slot: 'morning' });
  assert.match(x.texts().at(-1)!, /24 Dec, morning/);
});
test('a slot is not booked to the old address when the new address is refused', async () => {
  const x = await open({ reason_code: 'ADDRESS_ISSUE' });
  down();
  await x.say('Flat 2, Hill Road, near SBI ATM, 790001. come tomorrow evening', 'yes');
  await recover(); // nobody could check this pincode during the outage
  assert.deepEqual(x.tms(), []);
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(x.texts().at(-1)!, /A person will reply/);
});
test('a good address and slot after an outage: address first, then the slot', async () => {
  const x = await open({ reason_code: 'ADDRESS_ISSUE' });
  down();
  await x.say('Flat 2, Hill Road, near SBI ATM, 400050. come tomorrow evening', 'yes');
  await recover();
  assert.deepEqual(x.tms(), ['ADDRESS_UPDATED 400050', EVE]);
  assert.equal(x.conv().status, 'resolved');
});
test('an address that waits for the TMS is not asked for again when they name a day', async () => {
  const x = await open({ reason_code: 'ADDRESS_ISSUE' });
  down();
  assert.match(await x.say('Flat 2, Hill Road, near SBI ATM, 400050', 'yes'), /noted/);
  assert.match(await x.say('tomorrow'), /time/i);
  const day = await x.say('evening');
  assert.match(day, /Wednesday, 23 Dec, evening/);
  assert.doesNotMatch(day, /address/i);
  assert.match(await x.say('yes'), /noted/);
  await recover();
  assert.deepEqual(x.tms(), ['ADDRESS_UPDATED 400050', EVE]);
  assert.equal(x.conv().status, 'resolved');
});
test('an address that waits for the TMS can still be corrected, or called wrong', async () => {
  const x = await open({ reason_code: 'ADDRESS_ISSUE' });
  down();
  await x.say('Flat 2, Hill Road, near SBI ATM, 400050', 'yes');
  assert.match(await x.say('sorry, flat 12'), /Flat 12, Hill Road/);
  await x.say('yes');
  await recover();
  assert.equal(x.sh.address.line1, 'Flat 12, Hill Road');
  const y = await open({ reason_code: 'ADDRESS_ISSUE' });
  down();
  await y.say('Flat 2, Hill Road, near SBI ATM, 400050', 'yes');
  assert.match(await y.say('no, that address is wrong'), /address|change/i);
  await y.say('Flat 7, Carter Road, near HDFC Bank, 400050', 'yes');
  await recover();
  assert.deepEqual(y.tms(), ['ADDRESS_UPDATED 400050']);
  assert.equal(y.sh.address.line1, 'Flat 7, Carter Road');
});
test('"this morning" confirmed during an outage that lasts until the afternoon: we ask again', async () => {
  const x = await open();
  await x.say('today morning');
  down();
  w.t.now = NOW + 3600_000;
  await x.say('yes');
  w.t.now = NOW + 5.5 * 3600_000;
  await recover();
  assert.deepEqual(x.tms(), []);
  assert.equal(x.conv().status, 'active');
  assert.match(x.texts().at(-1)!, /already passed/);
  await x.say('tomorrow evening', 'yes');
  assert.deepEqual(x.tms(), [EVE]);
});
test('a confirmed booking is on disk before the TMS answers', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  w.tms.faults.hang = 1;
  const reply = x.say('yes');
  for (let i = 0; i < 50 && !db.get('SELECT id FROM writes WHERE awb=?', x.awb); i++) await new Promise((r) => setTimeout(r, 10));
  assert.equal(db.get('SELECT status FROM writes WHERE awb=?', x.awb)?.status, 'pending');
  healthy();
  await reply;
});
test('customers who change their minds on a failing, forgetful TMS always end on their last answer', async () => {
  const pick = <T>(a: T[]) => a[Math.floor(Math.random() * a.length)]!;
  for (let i = 0; i < 40; i++) {
    const x = await open();
    let want = '',
      handed = false;
    Object.assign(w.tms.faults, { loseResponse: 0.35, error5xx: 0.35 });
    for (let k = 0; k < 3; k++) {
      const [day, date] = pick([
          ['tomorrow', '2026-12-23'],
          ['thursday', '2026-12-24'],
        ] as const),
        slot = pick(['morning', 'evening']);
      await x.say(`make it ${day} ${slot}`);
      if (x.conv().status === 'needs_ops') {
        handed = true;
        break;
      } // a second change after a booking goes to a person
      await x.say('yes');
      want = `REATTEMPT_SCHEDULED ${date} ${slot}`;
      if (Math.random() < 0.3) await retry();
    }
    await recover();
    const got = x.tms();
    if (!handed) assert.equal(got.at(-1), want);
    assert.ok(
      got.every((e: string, j: number) => e !== got[j - 1]),
      'never the same booking twice in a row: ' + got.join(' | '),
    );
  }
});
test('booked, changed during an outage, then changed back: the waiting change is not sent later', async () => {
  const x = await open();
  await x.say('tomorrow evening', 'yes');
  down();
  await x.say('make it tomorrow morning', 'yes');
  assert.match(await x.say('make it tomorrow evening'), /23 Dec, evening\s+Is this correct/);
  await x.say('yes');
  await recover();
  assert.equal(x.sh.next_attempt.slot, 'evening');
  assert.equal(x.tms().at(-1), EVE);
  assert.equal(x.conv().status, 'resolved');
  const y = await open();
  await y.say('tomorrow evening', 'yes');
  down();
  await y.say('make it tomorrow morning', 'yes');
  assert.match(await y.say('tomorrow morning ok?'), /noted/);
  await recover();
  assert.equal(y.sh.next_attempt.slot, 'morning');
});
test('the desk cannot change the address or payment of a parcel that is going back', async () => {
  const x = await open();
  await x.say('cancel it', 'yes');
  await assert.rejects(() => w.engine.opsWrite(x.id, 'payment-mode', { mode: 'prepaid' }), /already being returned/);
});
test('parcels are not missed when others leave the open list while it is being read', async () => {
  const { TmsClient } = await import('../src/tms/client.ts');
  const c = new TmsClient('sweep', w.tms.url);
  db.saveTenant(c.keyHash, 'sweep');
  w.orch.pilot.tenant = c.keyHash;
  for (let i = 0; i < 160; i++) w.tms.addNdr({});
  const open = [...w.tms.shipments.values()].filter((s) => s.status === 'NDR'),
    n = w.tms.requests.length,
    gone = new Set<string>();
  const t = setInterval(() => {
    const seen = w.tms.requests.length - n;
    if (seen > gone.size / 10 && gone.size < 40)
      for (const s of open.splice(0, 10)) {
        s.status = 'RTO_CONFIRMED';
        gone.add(s.awb);
      }
  }, 1);
  await w.orch.sync(true);
  clearInterval(t);
  const known = new Set(db.all('SELECT awb FROM shipments WHERE tenant=?', c.keyHash).map((s) => s.awb));
  assert.deepEqual(
    open.filter((s) => !known.has(s.awb)).map((s) => s.awb),
    [],
  );
  w.orch.pilot.tenant = '';
});

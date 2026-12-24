import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

/** What the second round of outside judges found: each case is their own message, or their own way of breaking the TMS. */
let w: World;
let db: typeof import('../src/db.ts');
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
});
beforeEach(() => {
  w.t.now = NOW;
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0 });
});
after(() => w.close());

const chat = async (o: any, ...says: string[]) => {
  const n = w.tms.addNdr({ language: 'en', ...o }),
    { conversation_id: id } = await w.start(n.awb);
  let last = '';
  const say = async (...more: string[]) => {
    for (const s of more) last = (await w.send(id, s)).join('\n');
    return last;
  };
  await say(...says);
  return { id, say, last, awb: n.awb, sh: w.tms.shipments.get(n.awb), conv: () => w.engine.loadConv(id)! };
};
const REFUSED = { reason_code: 'CUSTOMER_REFUSED' },
  ADDRESS = { reason_code: 'ADDRESS_ISSUE' };

test('"no more messages" is never answered with a return', async () => {
  for (const [language, first, yes] of [
    ['hinglish', 'aur msg nahi', 'haan'],
    ['en', 'No more of these please', 'yes'],
    ['ta', 'இனிமே எதுவும் அனுப்பாதீங்க', 'ஆமா'],
    ['hinglish', 'band karo ye message bhejna', 'haan'],
    ['hinglish', 'band karo ye msg', 'haan'],
    ['en', 'lose my number', 'yes'],
  ] as const) {
    const c = await chat({ ...REFUSED, language }, first, yes);
    assert.equal(c.sh.opted_out, true, first);
    assert.equal(c.sh.status, 'NDR', first);
  }
  const c = await chat({}, 'your boy is non stop calling me, deliver tomorrow evening', 'yes');
  assert.equal(c.sh.opted_out, false);
  assert.equal(c.sh.next_attempt?.slot, 'evening');
});

test('"I never refused it" is not a refusal', async () => {
  for (const [language, first] of [
    ['ta', 'நான் வேண்டாம்னு சொல்லவே இல்ல'],
    ['ta', 'நான் ரிஜெக்ட் பண்ணல, டெலிவரி பாய் வரவே இல்ல'],
    ['en', "I never said I don't want it"],
    ['hinglish', 'maine nahi bola cancel karo'],
    ['hi', 'मैंने नहीं कहा कि नहीं चाहिए'],
  ] as const) {
    const c = await chat({ ...REFUSED, language }, first);
    assert.notEqual(c.conv().st.ask, 'confirm_rto', first);
    await c.say('yes');
    assert.equal(c.sh.status, 'NDR', first);
  }
});

test('extra money, rudeness: a person, not a return', async () => {
  for (const s of [
    'your courier asked me for extra 100 rupees, this is wrong',
    'the delivery boy misbehaved with my mother',
    'delivery wale ne extra paise maange',
    'डिलीवरी वाले ने बदतमीज़ी की',
  ]) {
    const c = await chat(REFUSED, s);
    assert.equal(c.conv().status, 'needs_ops', s);
    assert.match(c.conv().needs_ops!, /courier/, s);
    assert.equal(c.conv().st.draft.rto, undefined, s);
  }
  const c = await chat({}, 'your boy was very rude, but come tomorrow evening', 'yes');
  assert.equal(c.sh.next_attempt?.slot, 'evening');
  assert.ok(db.get("SELECT 1 AS x FROM events WHERE conv = ? AND type = 'courier_complaint'", c.id));
});

test('asking for a lower price or the money back is refused, in every language', async () => {
  for (const [language, s] of [
    ['hi', 'पैसे कब वापस मिलेंगे?'],
    ['ta', 'கொஞ்சம் குறைச்சு குடுங்க வாங்கிக்கிறேன்'],
    ['en', 'make delivery free then ok'],
    ['hinglish', 'thoda kam kar do phir le lunga'],
  ] as const) {
    const c = await chat({ ...REFUSED, language }, s);
    assert.ok(c.last.startsWith((await import('../src/agent/templates.ts')).say(c.conv().lang, 'no_promise')), `${s}: ${c.last}`);
  }
  const c = await chat({}, 'tomorrow evening', 'make delivery free then ok');
  assert.equal(c.sh.next_attempt, null);
});

test('a house number sent alone stays in the address', async () => {
  for (const [language, says, line1] of [
    ['en', ['A-9', 'Ganesh Nagar', 'near water tank', '400067'], 'A-9, Ganesh Nagar'],
    ['en', ['House no 27/B', '3rd main road, Indiranagar', 'behind Corner House', 'pin is 560038'], 'House no 27/B, 3rd main road, Indiranagar'],
    ['en', ['Flat 302', 'Indiranagar', '560038'], 'Flat 302, Indiranagar'],
    ['hi', ['घर नंबर 77', 'आदर्श कॉलोनी', '800020'], 'घर नंबर 77, आदर्श कॉलोनी'],
    ['ta', ['வீட்டு எண் 12', 'காந்தி தெரு, அடையாறு', '600020'], 'வீட்டு எண் 12, காந்தி தெரு, அடையாறு'],
    ['en', ['Ganesh Nagar', 'A-9', '400067'], 'A-9, Ganesh Nagar'],
  ] as const)
    assert.equal((await chat({ ...ADDRESS, language }, ...says)).conv().st.draft.line1, line1);
  const c = await chat(ADDRESS, 'House no 27/B', '3rd main road, Indiranagar');
  assert.doesNotMatch(c.last, /3 is not a valid/);
});

test('talk and broken pincodes do not end up in the address', async () => {
  const of = async (s: string) => {
    const c = await chat({ ...ADDRESS, language: 'hinglish' }, s);
    return { ...c.conv().st.draft, pin: c.conv().st.pin };
  };
  assert.equal((await of('ghar shift ho gaya h, naya pata: H-56, Sector 9 Rohini, 110085, near Metro Walk mall')).line1, 'H-56, Sector 9 Rohini');
  assert.equal((await of('B-12, Lajpat Nagar, 110024, us se pehle koi ghar pe nahi hoga')).line1, 'B-12, Lajpat Nagar');
  for (const [pin, bad] of [
    ['012345', '012345'],
    ['400 01', '40001'],
    ['4000', '4000'],
  ]) {
    const d = await of(`Plot 9, MG Road, Mumbai ${pin}`);
    assert.equal(d.pin, bad);
    assert.match(d.line1!, /^Plot 9, MG Road(?:, Mumbai)?$/);
    assert.equal(d.pincode, undefined);
  }
  assert.equal((await of('Plot 9, MG Road, Mumbai 4OOO13')).pincode, '400013');
});

test('nowhere else to deliver goes to a person', async () => {
  for (const s of ['no other address', '999999', 'yahi address hai']) {
    const c = await chat(ADDRESS, 'Plot 9, MG Road, near the temple, 999999', s);
    assert.equal(c.conv().status, 'needs_ops', s);
    assert.match(c.conv().needs_ops!, /999999/, s);
  }
});

test('questions about the order get an answer', async () => {
  for (const [o, s, answer] of [
    [{}, 'where is my parcel right now', /courier will bring the parcel again/],
    [ADDRESS, 'why do you need my address', /to find you/],
    [{ language: 'hinglish' }, 'bhai ne order kiya tha shayad', /order hai: Kurta/],
    [{ ...ADDRESS, language: 'hinglish' }, 'address me galti h', /Poora address bhejein/],
  ] as const) {
    const c = await chat(o, s);
    assert.match(c.last, answer, s);
    assert.doesNotMatch(c.last, /only help with|sirf is delivery/, s);
  }
  const ta = await chat({ ...ADDRESS, language: 'ta' }, 'அட்ரஸ் சரிதான், டெலிவரி பையன் வரவே இல்ல', 'நாளைக்கு மதியம் அனுப்புங்க', 'ஆமா');
  assert.deepEqual(ta.sh.next_attempt, { date: '2026-12-23', slot: 'afternoon' });
});

test('"I have a function tomorrow" is a day to stay away from', async () => {
  const c = await chat({}, 'tomorrow evening', 'actually wait i have a function tmrw');
  assert.doesNotMatch(c.last, /23 Dec/);
  assert.match(c.last, /24 Dec/);
  assert.equal(c.sh.next_attempt, null);
  await c.say('day after tomorrow', 'yes');
  assert.deepEqual(c.sh.next_attempt, { date: '2026-12-24', slot: 'evening' });
  assert.match(await c.say('wait i have a wedding that day'), /Which day/);
  await c.say('friday', 'yes');
  assert.deepEqual(c.sh.next_attempt, { date: '2026-12-25', slot: 'evening' });
  const kal = await chat({ language: 'hinglish' }, 'kal shaadi hai ghar pe');
  assert.equal(kal.conv().st.draft.date, undefined);
  const both = await chat({}, 'I have a function tomorrow evening so deliver tomorrow morning', 'yes');
  assert.equal(both.sh.next_attempt?.slot, 'morning');
});

test('a parcel that failed again is asked about, whatever old slot it still carries', async () => {
  const n = w.tms.addNdr({ language: 'en' }),
    sh = w.tms.shipments.get(n.awb);
  sh.next_attempt = { date: '2026-12-21', slot: 'evening' };
  const c = await w.start(n.awb);
  assert.match(c.messages[0]!.text, /Would you like it delivered again/);
  await w.send(c.conversation_id, 'tomorrow evening');
  await w.send(c.conversation_id, 'yes');
  assert.deepEqual(sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
});

test('no payment link and no new address for an order that is already going back', async () => {
  const c = await chat({ reason_code: 'COD_NOT_READY' }, 'pay online');
  c.sh.status = 'RTO_CONFIRMED'; // the desk returned it in the TMS
  assert.match(await c.say('yes'), /already being returned/);
  assert.equal(c.sh.payment_mode, 'COD');
  const a = await chat(ADDRESS, 'Plot 9, MG Road, near the temple, 400013'),
    was = a.sh.address;
  a.sh.status = 'RTO_CONFIRMED';
  await a.say('yes');
  assert.equal(a.sh.address, was);
});

test('a first read that the TMS breaks off goes on at the next poll', async () => {
  const { TmsClient } = await import('../src/tms/client.ts'),
    { pilot, sync } = w.orch;
  const c = new TmsClient('broken-read', w.tms.url);
  db.saveTenant(c.keyHash, 'broken-read');
  pilot.tenant = c.keyHash;
  for (let i = 0; i < 230; i++) w.tms.addNdr({});
  const open = [...w.tms.shipments.values()].filter((s) => s.status === 'NDR'),
    known = () => db.get('SELECT COUNT(*) AS n FROM shipments WHERE tenant = ?', c.keyHash)!.n as number;
  const list = TmsClient.prototype.listNdr;
  let reads = 0;
  TmsClient.prototype.listNdr = function (...a) {
    if (++reads === 3) throw new Error('the TMS went away');
    return list.apply(this, a);
  };
  try {
    await sync(true);
    assert.ok(known() < open.length);
    assert.equal(pilot.lastError, 'the TMS went away');
    await sync(false);
    assert.equal(known(), open.length);
    assert.equal(pilot.lastError, '');
    reads = 10;
    await sync(false);
    assert.equal(reads, 12, 'a quiet poll reads the last page and the one before it');
  } finally {
    TmsClient.prototype.listNdr = list;
    pilot.tenant = '';
  }
});

test("the judges' lists: opt-outs, promises and private details", async () => {
  const lists = JSON.parse(readFileSync(new URL('./judge-lists.json', import.meta.url), 'utf8')) as {
    promises: string[];
    no_promise: string[];
    stop: string[];
    not_stop: string[];
    private: [string, string[]][];
  };
  const { understandRules } = await import('../src/nlu/rules.ts'),
    { soundsLikePromise } = await import('../src/agent/templates.ts'),
    { maskForLlm } = await import('../src/nlu/mask.ts');
  const stops = (t: string) => {
    const f = understandRules(t, NOW).flags;
    return f.has('stop') || f.has('stop_maybe');
  };
  assert.deepEqual(
    lists.stop.filter((t) => !stops(t)),
    [],
    'opt-outs nobody noticed',
  );
  assert.deepEqual(lists.not_stop.filter(stops), [], 'ordinary messages taken for an opt-out');
  assert.deepEqual(
    lists.promises.filter((t) => !soundsLikePromise(t, 449)),
    [],
    'promises that got through',
  );
  assert.deepEqual(
    lists.no_promise.filter((t) => soundsLikePromise(t, 449)),
    [],
    'ordinary answers that were blocked',
  );
  assert.deepEqual(
    lists.private
      .filter(([t, secrets]) => {
        const m = maskForLlm(t, null).toLowerCase();
        return secrets.some((s) => m.includes(s.toLowerCase()));
      })
      .map(([t]) => t),
    [],
    'private details the model would see',
  );
});

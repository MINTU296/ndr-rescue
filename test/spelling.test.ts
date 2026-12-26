import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, test } from 'node:test';
import { boot, runSample, type Sample, type World } from '../eval/harness.ts';
import { AREAS, PEOPLE } from '../src/nlu/names.ts';
import { understandRules, type Nlu } from '../src/nlu/rules.ts';
import { oneSpelling } from '../src/nlu/spelling.ts';
import { detectLang } from '../src/nlu/text.ts';

// Hindi and Tamil in Latin letters have no fixed spelling. Every spelling here has to be understood like the usual one.
const NOW = Date.parse('2026-12-21T10:00:00+05:30'); // a Monday
const read = (s: string) => understandRules(s, NOW);
const SPELLINGS: Record<string, Record<string, string[]>> = JSON.parse(readFileSync(new URL('./spellings.json', import.meta.url), 'utf8'));
const flag =
  (...any: string[]) =>
  (n: Nlu) =>
    any.some((f) => n.flags.has(f as never));
const MEANS: Record<string, (n: Nlu) => boolean> = {
  'dont want': flag('rto'),
  return: flag('rto'),
  want: (n) => n.flags.has('want') && !n.flags.has('rto'),
  today: (n) => n.date === '2026-12-21',
  tomorrow: (n) => n.date === '2026-12-22',
  'day after': (n) => n.date === '2026-12-23',
  morning: (n) => n.slot === 'morning',
  afternoon: (n) => n.slot === 'afternoon',
  evening: (n) => n.slot === 'evening',
  yes: (n) => n.yes,
  stop: flag('stop', 'stop_maybe'),
  cash: flag('cash', 'no_prepaid'),
  online: flag('prepaid'),
  later: flag('later'),
};

test('spelling: 850 ways to write the words that decide something', () => {
  const missed: string[] = [];
  let count = 0;
  for (const [meaning, by] of Object.entries(SPELLINGS)) {
    const ok = MEANS[meaning] ?? ((n: Nlu) => n.date === meaning);
    for (const s of Object.values(by).flat()) if ((count++, !ok(read(s)))) missed.push(`${meaning}: ${s}`);
  }
  assert.ok(count >= 850, String(count));
  assert.deepEqual(missed, []);
});

test('spelling: a word that was rewritten is not rewritten again', () => {
  for (const s of Object.values(SPELLINGS).flatMap((by) => Object.values(by).flat())) {
    const once = oneSpelling(s.toLowerCase());
    assert.equal(oneSpelling(once), once, s);
  }
});

/** Sentences next to those words that mean something else: what must not be read into them, and what must. */
const LOOKALIKES: [string, string, string?][] = [
  // handing it to somebody is no return
  ['my parents are at home, they can take it', 'rto', 'handover'],
  ['give it to the watchman, he can keep it', 'rto', 'handover'],
  ['neeche dukaan wale ko de do', 'rto', 'handover'],
  ['दुकान वाले को दे दो नीचे', 'rto', 'handover'],
  ['my company is on the 3rd floor, company ko bhej do', 'rto'],
  ['you can keep it with security', 'rto'],
  ['seller ko wapas de do', 'handover', 'rto'],
  ['they can take it back', 'handover', 'rto'],
  // about the hour, not about the parcel
  ['no use coming before 6', 'rto', 'evening'],
  ['no point coming in the morning, i am at work', 'rto'],
  ['kal na bhejna, parso bhejna', 'rto', '2026-12-23'],
  ['कल मत लाना, परसों लाना', 'rto', '2026-12-23'],
  ['abhi mat bhejo, shaam ko bhejo', 'rto', 'evening'],
  ['abhi mat bhejo', 'rto', 'later'],
  ['haan na bhejo', 'rto', 'yes'],
  ['6 baje se pehle mat aana', 'rto', 'evening'],
  ['nobody will be there until 6', 'complaint', 'evening'],
  ['5 baje tak ghar pe koi nahi', 'rto', 'evening'],
  ['i did not get any call till 5', 'evening', 'complaint'],
  ['do not come before 10', 'morning complaint'],
  // "after Monday" is not Monday, and nobody delivers on a Sunday
  ['after tomorrow', '2026-12-22', '2026-12-23'],
  ['kal ke baad aana', '2026-12-22', '2026-12-23'],
  ['after thursday', '2026-12-24', '2026-12-25'],
  ['after the 26th', '2026-12-26 2026-12-27', '2026-12-28'],
  ['24 ke baad', '2026-12-24', '2026-12-25'],
  ['not before thursday', '2026-12-25', '2026-12-24'],
  // somebody else sent it
  ['jisne bheja hai usko call karo', 'rto'],
  ['जिसने भेजा है उसको फोन करो', 'rto'],
  ['anuppinavanga kitta kelunga', 'rto'],
  ['டெலிவரி பாய் வந்த இடத்துல நான் இருந்தேன்', 'rto'],
  // money
  ['पैसे वापस दे दो', 'rto', 'promise'],
  ['பணமா குடுக்க முடியாது, ஆன்லைன்ல தரேன்', 'cash', 'prepaid'],
  ['கையில ரொக்கம் இல்ல, ஜிபே பண்ணலாமா', 'cash', 'prepaid'],
  ['cash illa, gpay pannalama', 'cash', 'prepaid'],
  ['i refuse to pay extra', 'rto'],
  // no yes in it
  ['ऐसे कैसे चलेगा', 'yes'],
  ['kal nahi chalega', 'yes'],
  ['இன்னும் கன்ஃபர்ம் ஆகலையா', 'yes'],
  ['अभी तक कन्फर्म नहीं हुआ', 'yes'],
  // a place, not a threat
  ['ek message bheja tha maine, police station ke paas ghar hai', 'stop stop_maybe'],
  ['one more thing, the message says wrong address, it is block C', 'stop stop_maybe'],
  ['ek message bhi nahi aaya tha, complaint karunga', 'stop stop_maybe'],
  ['தொல்லைக்கு மன்னிக்கவும்', 'stop stop_maybe abuse'],
  ['one more message and i will go to the police', '', 'stop_maybe'],
  ['ab ek bhi message aaya to complaint karunga. mat bhejna', '', 'stop'],
  // where it is, and who lied
  ['my order is lying in your warehouse', 'complaint'],
  ['he lied, nobody came', '', 'complaint'],
  // they refused nothing
  ['why would i refuse', 'rto', 'keep'],
  ['refuse?? i have not even seen the parcel', 'rto', 'keep'],
  ['mana kisne kiya?', 'rto', 'keep'],
  ['refuse nahi kiya, kal bhejo', 'rto', 'keep'],
  ['naan refuse pannave illa', 'rto', 'keep'],
  ['reject kar do', 'refused', 'rto'],
  ['ok but not that day, we have a function', 'rto', 'busy'],
  ['அந்த நாள் வேண்டாம்', 'rto', 'busy'],
  ['us din theek hai', 'busy', 'yes'],
];
test('spelling: what looks alike and means something else', () => {
  const wrong: string[] = [];
  for (const [s, not, must] of LOOKALIKES) {
    const n = read(s),
      has = new Set<string | null>([...n.flags, n.yes ? 'yes' : null, n.slot, n.date]);
    for (const x of not.split(' ')) if (x && has.has(x)) wrong.push(`${s}: ${x}`);
    if (must && !has.has(must)) wrong.push(`${s}: not ${must}, but ${[...has].filter(Boolean)}`);
  }
  assert.deepEqual(wrong, []);
});

test('spelling: Tamil in Latin letters is answered in Tamil, and no name or area is taken for it', () => {
  for (const s of [
    'ok aana ippo confirm pannadheenga, veetla kettutu solren',
    'return pottrunga',
    'romba late',
    'cancel panniru',
    'amma kitta kudunga',
    'address thappu',
    'evening varalama',
    'yaaru idhu',
    'kaasu ready',
  ])
    assert.equal(detectLang(s), 'ta', s);
  for (const s of ['the panna hotel', 'pottery shop near gate', 'the solution is easy', 'Varun will take it', 'kettle is broken'])
    assert.equal(detectLang(s), 'en', s);
  assert.equal(detectLang('ghar pe aana, mujhe chahiye'), 'hinglish');
  assert.deepEqual(
    [...PEOPLE, ...AREAS].filter((x) => detectLang(x) === 'ta'),
    [],
  );
});

let w: World;
before(async () => {
  w = await boot();
});
after(() => w.close());
/** Plays the turns and returns what the TMS has, and the replies. */
const play = async (o: { reason?: string; language?: string }, ...turns: string[]) => {
  const ndr = w.tms.addNdr({ reason_code: o.reason ?? 'CUSTOMER_NOT_REACHABLE', language: o.language ?? 'en' }),
    id = (await w.start(ndr.awb)).conversation_id as string,
    replies: string[] = [];
  for (const t of turns) replies.push((await w.send(id, t)).join('\n'));
  const sh = w.tms.shipments.get(ndr.awb);
  return { replies, conv: w.engine.loadConv(id)!, tms: sh.timeline.slice(1).map((e: any) => `${e.event} ${e.detail}`.trim()) as string[] };
};

test('spelling: a customer who never refused is not sent a return', async () => {
  for (const [language, ...turns] of [
    ['hinglish', 'refuse?? maine to parcel dekha bhi nahi, kisne likh diya ye', 'kal subah', 'theek hai'],
    ['ta', 'naan refuse pannave illa, unga aalu poi solraaru', 'naalaiku kaalaila', 'seri'],
    ['en', 'why would i refuse, nobody came', 'tomorrow morning', 'ok'],
  ] as const) {
    const r = await play({ reason: 'CUSTOMER_REFUSED', language }, ...turns);
    assert.match(r.tms.join('\n'), /^REATTEMPT_SCHEDULED \S+ morning$/, turns[0]);
  }
});

test('spelling: "ok" is not enough for a return when they only said that they had refused', async () => {
  const a = await play({ reason: 'CUSTOMER_REFUSED' }, 'i refuse', 'ok');
  assert.deepEqual(a.tms, []);
  assert.match(a.replies[1]!, /deliver this order again, or return it/);
  for (const turns of [
    ['i refuse', 'yes'],
    ['i refuse', 'ok', 'return it', 'yes'],
    ['i refuse, cancel it', 'ok'],
    ['reject kar do', 'ok'],
  ])
    assert.match((await play({ reason: 'CUSTOMER_REFUSED' }, ...turns)).tms.join('\n'), /^RTO_CONFIRMED/, turns.join(' / '));
});

test('spelling: after "shall we stop the messages?" anything like "stop it" stops them', async () => {
  for (const [language, first, answer] of [
    ['hinglish', 'pareshan mat karo', 'band karo ye sab, dobara mat bhejna mujhe'],
    ['hinglish', 'pareshan mat karo', 'haan band karo'],
    ['ta', 'thollai pannadheenga', 'anuppadheenga'],
    ['en', 'leave me alone', 'enough'],
  ] as const) {
    const r = await play({ language }, first, answer);
    assert.deepEqual(r.tms, ['CUSTOMER_OPTED_OUT'], answer);
  }
  // Not stopped: "don't stop", and a parcel they do not want.
  for (const answer of ['no, dont stop', 'mat bhejo parcel']) assert.deepEqual((await play({}, 'leave me alone', answer)).tms, [], answer);
});

test('spelling: somebody else takes the parcel: no cold reply, and the courier calls first', async () => {
  const r = await play({}, 'my parents are at home, they can take it', 'tomorrow evening', 'yes');
  assert.match(r.replies[0]!, /^Which day and time/);
  assert.match(r.tms.join('\n'), /^REATTEMPT_SCHEDULED \S+ evening$/);
  assert.equal(r.conv.outcome, 'reattempt');
  const { get } = await import('../src/db.ts');
  assert.match(get<{ body: string }>('SELECT body FROM writes ORDER BY id DESC LIMIT 1')!.body, /Call before delivery/);
});

test('"call me before coming" is noted for the courier, and a complaint about calls is not that wish', () => {
  for (const s of [
    'please call me before coming',
    'call before coming',
    'pls call before u come',
    'ask him to call before coming',
    'tell the courier boy to call me before he comes',
    'give me a call before delivery',
    'call me when you reach',
    'call me once you are near the gate',
    'call me on arrival',
    'please call first',
    'call me first then come',
    'before coming please call',
    'before delivery call me',
    'let me know before coming',
    'inform before you come',
    'yes but call me before coming',
    'ok tomorrow evening, call before coming',
    'ring me before you come',
    'phone me before delivering',
    'call when he is here',
    'aane se pehle call kar dena',
    'aane se pehle phone karna',
    'ane se pahle fon kr dena',
    'aane se phle call krna',
    'pehle call karna',
    'pehle ek baar call kar lena',
    'call karke aana',
    'phone karke aana',
    'call kr ke aana bhai',
    'nikalne se pehle call karo',
    'delivery se pehle call kare',
    'pahunch ke call karna',
    'gate pe aake call karna',
    'neeche aake phone karna',
    'haan par aane se pehle call karna',
    'aane se pehle bata dena',
    'आने से पहले फोन कर देना',
    'आने से पहले फ़ोन करना',
    'आने से पहले कॉल करें',
    'पहले फोन करना',
    'पहले एक बार कॉल कर लेना',
    'फोन करके आना',
    'कॉल करके आइएगा',
    'पहुँचकर फोन करना',
    'डिलीवरी से पहले कॉल कीजिए',
    'गेट पर आकर फोन करना',
    'आने से पहले बता देना',
    'வர்றதுக்கு முன்னாடி கால் பண்ணுங்க',
    'வரதுக்கு முன்னாடி போன் பண்ணுங்க',
    'வருவதற்கு முன் அழைக்கவும்',
    'போன் பண்ணிட்டு வாங்க',
    'கால் பண்ணிட்டு வாங்க',
    'வந்ததும் கால் பண்ணுங்க',
    'முதல்ல கால் பண்ணுங்க',
    'வர முன்னாடி சொல்லுங்க',
    'வர்றதுக்கு முன்ன ஒரு போன் பண்ணுங்க',
    'varadhukku munnadi call pannunga',
    'varathuku munadi phone pannunga',
    'vara munnadi call pannunga',
    'call pannitu vaanga',
    'phone pannittu vanga',
    'vandhutu call pannunga',
    'vandhadhum call pannunga',
    'varuvadharku munnadi sollunga',
    'call panitu vaanga anna',
  ])
    assert.deepEqual(
      [...understandRules(s, NOW).flags].filter((f) => ['call_first', 'human', 'rto', 'stop'].includes(f)),
      ['call_first'],
      s,
    );
  for (const s of [
    'he came without calling',
    'nobody called me before coming',
    'he did not call before coming',
    'he didnt call me before coming',
    "don't call before coming, just come",
    'never call before 10',
    'call me',
    'please call me',
    'i want to talk to someone, call me',
    'he called but i missed it',
    'i was on a call when he came',
    'call me tomorrow',
    'call the seller first',
    'they never call first',
    'aane se pehle call kyu nahi kiya',
    'pehle call karna chahiye tha',
    'pehle call nahi kiya',
    'call karke nahi aaya',
    'pehle call kiya tha maine',
    'mujhe call karo',
    'call karke bola refuse kar do',
    'phone nahi aaya',
    'aane se pehle call nahi aaya',
    'आने से पहले फोन क्यों नहीं किया',
    'पहले फोन करना चाहिए था',
    'पहले फोन नहीं किया',
    'फोन करके नहीं आए',
    'मुझे फोन करो',
    'फोन नहीं आया',
    'கால் பண்ணவே இல்ல',
    'போன் வரல',
    'வர்றதுக்கு முன்னாடி கால் பண்ணல',
    'எனக்கு கால் பண்ணுங்க',
    'வந்து போன் பண்ணல',
    'call pannave illa',
    'vara munnadi call pannala',
    'enakku call pannunga',
    'phone varala',
    'before coming he should have called',
  ])
    assert.ok(!understandRules(s, NOW).flags.has('call_first'), s);
});
test('"call me before coming" goes to the TMS with the booking, and is not promised once it is too late', async () => {
  const { get } = await import('../src/db.ts');
  const note = () => JSON.parse(get<{ body: string }>('SELECT body FROM writes ORDER BY id DESC LIMIT 1')!.body).note;
  for (const [language, ...turns] of [
    ['en', 'please call me before coming', 'tomorrow evening', 'yes'],
    ['en', 'tomorrow evening', 'yes but call me before coming'],
    ['hinglish', 'aane se pehle call kar dena', 'kal shaam', 'haan'],
    ['hi', 'कल शाम, आने से पहले फोन कर देना', 'हाँ'],
    ['ta', 'போன் பண்ணிட்டு வாங்க', 'நாளை மாலை', 'ஆமா'],
  ] as const) {
    const r = await play({ language }, ...turns);
    assert.match(r.tms.join(), /^REATTEMPT_SCHEDULED \S+ evening$/, turns[0]);
    assert.equal(note(), 'Confirmed on chat. Call before delivery.', turns[0]);
  }
  const late = await play({}, 'tomorrow evening', 'yes', 'ask him to call before coming');
  assert.equal(late.tms.length, 1);
  assert.match(late.replies[2]!, /^The booking is already saved, so I cannot add a note/);
});

for (const [name, file] of [
  ['seventh', 'blind7'],
  ['eighth', 'blind8'],
  ['ninth', 'blind9'],
  ['tenth', 'blind10'],
  ['eleventh', 'blind11'],
] as const)
  test(`the ${name} blind set`, async () => {
    for (const s of readFileSync(`eval/${file}.jsonl`, 'utf8')
      .trim()
      .split('\n')
      .map((l) => JSON.parse(l) as Sample)) {
      const r = await runSample(w, s);
      assert.ok(r.ok && r.langOk, `${s.conversation_id}: ${r.why}\n${r.log.join('\n')}`);
    }
  });

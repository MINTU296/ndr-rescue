import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { boot } from '../eval/harness.ts';
import { correctNames } from '../src/nlu/corrections.ts';

// "Linking Road nahi, SV Road": one part of an address is put right, and the rest of it stays. All in English, Hinglish, Hindi and Tamil.
const w = await boot();
after(() => w.close());
type Address = { line1: string; landmark: string | null; pincode: string };
const DATA = JSON.parse(readFileSync(new URL('./corrections.json', import.meta.url), 'utf8')) as {
  one_part: { lang: string; first: string; say: string; line1: string; landmark: string }[];
  nothing_to_correct: { lang: string; first: string; say: string }[];
  whole_chats: { lang: string; city: string; turns: string[]; line1: string[]; landmark: string; pincode: string }[];
  more_chats: { about: string; lang: string; reason?: string; turns: string[]; saved?: string[]; answers_in?: string }[];
};
const YES: Record<string, string> = { en: 'yes', hinglish: 'haan', hi: 'हाँ', ta: 'aama' };
/** The address they send first. F: they send none, and correct the one on file. */
const FIRST: Record<string, string> = {
  A: 'Flat 9 Lotus Court, Linking Road, Khar West, near Axis Bank, 400052',
  H: 'flat 9 Lotus Court, Linking Road, Khar West, Axis Bank ke paas 400052',
  D: 'फ्लैट 9, लोटस कोर्ट, लिंकिंग रोड, खार वेस्ट, एक्सिस बैंक के पास, 400052',
  T: 'பிளாட் 9, லோட்டஸ் கோர்ட், லிங்கிங் ரோடு, கார் வெஸ்ட், ஆக்சிஸ் பேங்க் பக்கத்தில், 400052',
  L: 'flat 9 Lotus Court, Linking Road, Khar West, Axis Bank pakkathula 400052',
};
const TESTING_LINES = { line1: '999, Testing Lines', city: 'Mumbai', pincode: '400013' };

/** Plays the chat and gives the address in the TMS, or null if none was saved. */
async function saved(lang: string, turns: string[], address: Record<string, string>, reason_code = 'ADDRESS_ISSUE') {
  const ndr = w.tms.addNdr({ reason_code, language: lang, address: { ...address } }),
    { conversation_id } = await w.start(ndr.awb);
  let reply = '';
  for (const t of turns) reply = (await w.send(conversation_id, t)).join(' ');
  const s = w.tms.shipments.get(ndr.awb)!;
  return {
    address: s.timeline.some((e: { event: string }) => e.event === 'ADDRESS_UPDATED') ? (s.address as Address) : null,
    lang: w.engine.loadConv(conversation_id)!.lang as string,
    reply,
  };
}
const low = (s: string | null | undefined) => (s ?? '').trim().toLowerCase();

test('one part of the address is corrected and the rest stays', async () => {
  const wrong: string[] = [];
  for (const { lang, first, say, line1, landmark } of DATA.one_part) {
    const file = first === 'F' ? { line1: '14, Station Road, Dadar', city: 'Mumbai', pincode: '400014' } : TESTING_LINES,
      { address: a, reply } = await saved(lang, [...(first === 'F' ? [] : [FIRST[first]!]), say, YES[lang]!], file);
    if (low(a?.line1) !== low(line1) || low(a?.landmark) !== low(landmark)) wrong.push(`${say} -> ${a ? `${a.line1} | ${a.landmark}` : reply}`);
  }
  assert.deepEqual(wrong, []);
});
test('talk about the address does not change it', async () => {
  const wrong: string[] = [];
  for (const { lang, first, say } of DATA.nothing_to_correct) {
    const { address: a } = await saved(lang, [FIRST[first]!, say, YES[lang]!], TESTING_LINES);
    if (a && (low(a.line1) !== 'flat 9 lotus court, linking road, khar west' || low(a.landmark) !== 'axis bank'))
      wrong.push(`${say} -> ${a.line1} | ${a.landmark}`);
  }
  assert.deepEqual(wrong, []);
});
test('a forgotten landmark, a wrong pincode, a new house number: whole chats', async () => {
  const wrong: string[] = [];
  for (const c of DATA.whole_chats) {
    const { address: a, reply } = await saved(c.lang, [...c.turns, c.turns.at(-1)!], { ...TESTING_LINES, city: c.city });
    if (a?.pincode !== c.pincode || !low(a.landmark).includes(low(c.landmark)) || !c.line1.every((x) => low(a.line1).includes(low(x))))
      wrong.push(`${c.turns.join(' / ')} -> ${a ? `${a.line1} | ${a.landmark} | ${a.pincode}` : reply}`);
  }
  for (const c of DATA.more_chats) {
    const { address: a, lang, reply } = await saved(c.lang, c.turns, { line1: '108, Civil Lines', city: 'Mumbai', pincode: '400013' }, c.reason);
    const right = c.answers_in ? lang === c.answers_in : a && [a.line1, a.landmark ?? '', a.pincode].join('|') === c.saved!.join('|');
    if (!right) wrong.push(`${c.turns.join(' / ')} -> ${a ? `${a.line1} | ${a.landmark} | ${a.pincode}` : reply}`);
  }
  assert.deepEqual(wrong, []);
});

const LOTUS = { line1: 'Flat 9 Lotus Court, Linking Road, Khar West', landmark: 'Axis Bank' };
/** What `say` makes of this address, as "line1 | landmark". */
const now = (say: string, was: { line1: string; landmark: string | null } = LOTUS) => {
  const f = correctNames(say, was);
  return f ? `${f.line1} | ${f.landmark}` : null;
};
test('place names that begin or end with an everyday word are kept whole', () => {
  // "Main" is "I" in Hindi, "anna" is "brother" in Tamil, and "place" is what people say about any address.
  const streets = ['Anna Nagar', 'Anna Salai', 'Main Road', 'Old Airport Road', 'New Link Road', 'Naya Nagar', 'Rest Camp Road', 'Madam Cama Road'],
    more = [
      'Bhai Veer Singh Marg',
      'Sir JJ Road',
      'Nehru Place',
      'Connaught Place',
      'Dal Mandi',
      'Little Mount',
      '3rd Main',
      'Second Street',
      'Choti Gali',
    ],
    say = ['$O nahi, $N hai', 'it is $N, not $O', 'change $O to $N', '$O ki jagah $N kar do', '$O illa, $N dhaan', '$O नहीं, $N है', '$O இல்ல, $N தான்'],
    marks = [
      'Little Flower School',
      'Good Shepherd School',
      'More Supermarket',
      'Old Post Office',
      'Main Gate',
      'Hanuman ji Mandir',
      'Our Lady Church',
    ];
  for (const s of say) {
    for (const x of [...streets, ...more]) {
      assert.equal(now(s.replace('$O', 'Linking Road').replace('$N', x)), `Flat 9 Lotus Court, ${x}, Khar West | Axis Bank`, `${s} ${x}`);
      const was = { line1: `Flat 9 Lotus Court, ${x}, Khar West`, landmark: 'Axis Bank' };
      assert.equal(now(s.replace('$O', x).replace('$N', 'SV Road'), was), 'Flat 9 Lotus Court, SV Road, Khar West | Axis Bank', `${s} not ${x}`);
    }
    for (const x of marks) assert.equal(now(s.replace('$O', 'Axis Bank').replace('$N', x)), `${LOTUS.line1} | ${x}`, `${s} ${x}`);
  }
});
test('"sector 14 nahi, sector 15": numbers and letters of a part', () => {
  const parts = [
    'Sector 14>Sector 15',
    'Phase 2>Phase 3',
    'Block C>Block D',
    'C Block>D Block',
    'A Wing>B Wing',
    'Tower B>Tower C',
    'Gali No 5>Gali No 6',
  ];
  for (const p of [
    ...parts,
    '2nd Floor>3rd Floor',
    '3rd Main>4th Main',
    '5th Cross>6th Cross',
    'Plot 88>Plot 86',
    'Building No 3>Building No 8',
    'Ward 7>Ward 9',
  ]) {
    const [old, fresh] = p.split('>') as [string, string];
    for (const s of [
      '$O nahi, $N hai',
      'it is $N, not $O',
      '$O should be $N',
      '$O ki jagah $N kar do',
      '$O की जगह $N कर दो',
      '$O illa $N dhaan',
      '$N தான், $O இல்ல',
    ])
      assert.equal(
        now(s.replace('$O', old).replace('$N', fresh), { line1: `Flat 9, ${old}, Lotus Road`, landmark: 'Axis Bank' }),
        `Flat 9, ${fresh}, Lotus Road | Axis Bank`,
        `${s} ${p}`,
      );
  }
  assert.equal(now("it's 14 not 41", { line1: 'H.No 8-2-41, Road No 12', landmark: null }), 'H.No 8-2-14, Road No 12 | null');
});
test('what people say around a correction does not matter', () => {
  const around = [
    'apologies, $',
    'one second, $',
    'by the way $',
    'acha $',
    'ek minute $',
    'maafi chahta hu $',
    'अच्छा पर $',
    'नमस्ते $',
    'oru nimisham $',
    'ஒரு நிமிஷம் $',
  ];
  for (const a of [
    ...around,
    '$ thanks',
    '$, sorry for the confusion',
    '$, baaki sab sahi hai',
    '$ धन्यवाद',
    '$, mathadhu ellam seri',
    '$, மத்ததெல்லாம் சரி',
  ]) {
    assert.equal(now(a.replace('$', 'it is SV Road, not Linking Road')), 'Flat 9 Lotus Court, SV Road, Khar West | Axis Bank', a);
    assert.equal(now(a.replace('$', 'Axis Bank nahi, HDFC Bank')), `${LOTUS.line1} | HDFC Bank`, a);
  }
});
test('days, hours, money and the way to the house are no corrections', () => {
  for (const t of [
    '9 ko nahi 10 ko',
    '9 baje nahi, 10 baje',
    '9 மணி இல்ல, 10 மணி',
    'not 9, 10 am',
    'Linking Road band hai, SV Road se aana',
    'come from SV Road, Linking Road is closed',
  ])
    assert.equal(now(t), null, t);
  for (const t of [
    '9 rs nahi 10 rs',
    'I am not at Lotus Court, I am in office',
    'Axis Bank is not near, it is 2 km away',
    'no landmark here',
    'லேண்ட்மார்க் எதுவும் இல்ல',
  ])
    assert.equal(now(t), null, t);
  assert.equal(correctNames('24 nahi 25', { line1: '24, Station Road', landmark: null }, false), null); // while we ask for the day
});

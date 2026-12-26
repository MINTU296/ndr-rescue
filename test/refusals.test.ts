import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

/**
 * A "no" that refuses nothing, a "yes" with a "but", and days that are easy to misread. Each of these once sent a
 * parcel back, booked a day the customer had just refused, or asked a question they had already answered.
 * Clock: Tuesday 22 December 2026, 10:00, unless the row says otherwise.
 */
let w: World;
before(async () => {
  w = await boot();
});
after(() => w.close());
/** [reason, language, clock, what they write, what the agent asks next, what it has understood so far, what the TMS says] */
const CHATS: [string, string, string, string[], string, string, string][] = [
  ['CUSTOMER_REFUSED', 'hinglish', '', ['ye fraud to nahi hai? otp to nahi mangoge', 'accha thik hai'], 'when', '', ''],
  ['CUSTOMER_REFUSED', 'hi', '', ['ये कोई धोखा तो नहीं? मेरा नंबर कहाँ से मिला', 'ठीक है'], 'when', '', ''],
  ['CUSTOMER_REFUSED', 'ta', '', ['இது ஏமாத்து வேலை இல்லையே? என் நம்பர் எப்படி கிடைச்சது', 'சரி'], 'when', '', ''],
  ['CUSTOMER_REFUSED', 'hinglish', '', ['nahi nahi maine mana nahi kiya tha', 'haan bhai'], 'when', '', ''],
  ['CUSTOMER_REFUSED', 'hinglish', '', ['main ghar pe hi tha, koi aaya nahi', 'haan'], 'when', '', ''],
  ['CUSTOMER_REFUSED', 'hi', '', ['नहीं नहीं, मुझे तो पार्सल चाहिए', 'हाँ'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hi', '', ['पिछला रिफंड अभी तक नहीं आया', 'हाँ'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hi', '', ['पिछला रिफंड अभी तक नहीं आया, पहले वो दो', 'हाँ'], 'when', '', ''],
  ['CUSTOMER_REFUSED', 'ta', '', ['யார் சொன்னது நான் வேண்டாம்னு சொன்னேன்னு? எனக்கு வேணும்', 'ஆமா'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '', ['mera phone band nahi tha, galat likha hai', 'haan'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['tomorrow evening', 'ok but not tomorrow'], 'day', 'evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '', ['kal subah', 'theek hai par subah nahi'], 'slot', '2026-12-23', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hi', '', ['कल सुबह', 'ठीक है पर सुबह नहीं'], 'slot', '2026-12-23', ''],
  ['CUSTOMER_NOT_REACHABLE', 'ta', '', ['நாளை காலை', 'சரி ஆனா காலைல வேண்டாம்'], 'slot', '2026-12-23', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['tomorrow evening', 'yes but dont come tomorrow'], 'day', 'evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '', ['kal shaam', 'haan lekin kal mat aana'], 'day', 'evening', ''],
  [
    'CUSTOMER_NOT_REACHABLE',
    'en',
    '',
    ['tomorrow evening', 'yes, but what time exactly will he come?'],
    'none',
    '',
    'REATTEMPT_SCHEDULED 2026-12-23 evening',
  ],
  ['CUSTOMER_NOT_REACHABLE', 'ta', '', ['naalaiku marunaal evening vaanga'], 'confirm', '2026-12-24 evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'ta', '', ['நாளைக்கு மறுநாள் சாயங்காலம் வாங்க'], 'confirm', '2026-12-24 evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '2026-12-18T10:00:00+05:30', ['next friday evening'], 'when', 'evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '2026-12-18T10:00:00+05:30', ['next week friday evening'], 'when', 'evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '2026-12-18T10:00:00+05:30', ['agle shukrawar shaam ko'], 'when', 'evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '2026-12-18T10:00:00+05:30', ['next week monday morning'], 'confirm', '2026-12-21 morning', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['next friday evening'], 'confirm', '2026-12-25 evening', ''],
  [
    'CUSTOMER_NOT_REACHABLE',
    'en',
    '2026-12-25T10:00:00+05:30',
    ['I work till 6 so any time after that on monday'],
    'confirm',
    '2026-12-28 evening',
    '',
  ],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['no one came, i was at home all day'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['2 January'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['2 January morning please'], 'when', 'morning', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '2026-12-25T10:00:00+05:30', ['come on 2nd january evening'], 'when', 'evening', ''],
  [
    'CUSTOMER_NOT_REACHABLE',
    'en',
    '',
    ['tomorrow evening', 'yes', 'wait no, not tomorrow', 'thursday'],
    'confirm',
    '2026-12-24 evening',
    'REATTEMPT_SCHEDULED 2026-12-23 evening',
  ],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '', ['kal shaam', 'haan', 'ruko, kal nahi'], 'day', 'evening', 'REATTEMPT_SCHEDULED 2026-12-23 evening'],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['will it rain today?'], 'open', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '', ['aaj mausam kaisa hai'], 'open', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['i did not get any call from your guy'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'ta', '', ['எனக்கு எந்த காலும் வரல'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['i am free on weekend mornings'], 'when', 'morning', ''],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['what time slots do you have?'], 'when', '', ''],
  ['FUTURE_DELIVERY_REQUESTED', 'en', '', ['not tomorrow'], 'when', '', ''],
  ['FUTURE_DELIVERY_REQUESTED', 'hinglish', '', ['kal nahi'], 'when', '', ''],
  ['CUSTOMER_NOT_REACHABLE', 'ta', '', ['ராங் நம்பர்ங்க, நான் அவர் இல்ல'], 'desk', '', ''],
  [
    'CUSTOMER_NOT_REACHABLE',
    'en',
    '',
    ['tomorrow evening', 'yes but if im not home give it to the guard'],
    'none',
    '',
    'REATTEMPT_SCHEDULED 2026-12-23 evening',
  ],
  [
    'CUSTOMER_NOT_REACHABLE',
    'hinglish',
    '',
    ['kal shaam', 'haan lekin agar main ghar pe nahi hua to padosi ko de dena'],
    'none',
    '',
    'REATTEMPT_SCHEDULED 2026-12-23 evening',
  ],
  [
    'CUSTOMER_NOT_REACHABLE',
    'hi',
    '',
    ['कल शाम', 'हाँ लेकिन अगर मैं घर पर नहीं हुआ तो गार्ड को दे देना'],
    'none',
    '',
    'REATTEMPT_SCHEDULED 2026-12-23 evening',
  ],
  ['CUSTOMER_NOT_REACHABLE', 'ta', '', ['நாளை மாலை', 'ஆம் ஆனா நான் இல்லன்னா பக்கத்து வீட்டுல கொடுங்க'], 'none', '', 'REATTEMPT_SCHEDULED 2026-12-23 evening'],
  ['CUSTOMER_NOT_REACHABLE', 'ta', '', ['நாளை மாலை', 'ஆம் ஆனா நாளைக்கு வேண்டாம்'], 'day', 'evening', ''],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '', ['kal shaam', 'haan lekin kal nahi'], 'day', 'evening', ''],
  [
    'ADDRESS_ISSUE',
    'en',
    '',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'yes, leave it with the neighbour at flat 6'],
    'when',
    '',
    'ADDRESS_UPDATED 400053',
  ],
  [
    'ADDRESS_ISSUE',
    'en',
    '',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'yes, come from gate no 2'],
    'when',
    '',
    'ADDRESS_UPDATED 400053',
  ],
  [
    'ADDRESS_ISSUE',
    'hi',
    '',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'हाँ, मैं घर पर न हुआ तो फ्लैट 6 में दे देना'],
    'when',
    '',
    'ADDRESS_UPDATED 400053',
  ],
  [
    'CUSTOMER_NOT_REACHABLE',
    'en',
    '',
    ['tomorrow evening', 'yes, leave it with the neighbour at flat 6'],
    'none',
    '',
    'REATTEMPT_SCHEDULED 2026-12-23 evening',
  ],
  ['CUSTOMER_NOT_REACHABLE', 'en', '', ['tomorrow evening', 'yes, come from gate no 2'], 'none', '', 'REATTEMPT_SCHEDULED 2026-12-23 evening'],
  ['CUSTOMER_NOT_REACHABLE', 'hinglish', '', ['kal shaam', 'haan gate no 2 se aana'], 'none', '', 'REATTEMPT_SCHEDULED 2026-12-23 evening'],
  [
    'CUSTOMER_NOT_REACHABLE',
    'hinglish',
    '',
    ['kal shaam', 'haan main na milu to padosi ko de dena'],
    'none',
    '',
    'REATTEMPT_SCHEDULED 2026-12-23 evening',
  ],
];
test('refusals, half refusals and tricky days', async () => {
  const wrong: string[] = [];
  for (const [reason_code, language, now, turns, ask, understood, tms] of CHATS) {
    w.t.now = now ? Date.parse(now) : NOW;
    const n = w.tms.addNdr({ reason_code, language }),
      id = (await w.start(n.awb)).conversation_id;
    for (const t of turns) await w.send(id, t);
    const c = w.engine.loadConv(id)!,
      d = c.st.draft;
    const got = [
      c.needs_ops ? 'desk' : c.st.ask,
      [d.date, d.slot, d.rto && 'return'].filter(Boolean).join(' '),
      w.tms.shipments
        .get(n.awb)
        .timeline.slice(1)
        .map((e: any) => `${e.event} ${e.detail}`.trim())
        .join('; '),
    ];
    if (got.join('|') !== [ask, understood, tms].join('|'))
      wrong.push(`${turns.join(' / ')}\n  got ${got.join(' | ')}\n  want ${ask} | ${understood} | ${tms}`);
  }
  w.t.now = NOW;
  assert.deepEqual(wrong, []);
});

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';
import { fixHouseNumber, isWhole, landmarkIn, parseAddress } from '../src/nlu/address.ts';

/** What a customer writes about an address, and what the TMS must say afterwards. On file: "108, Civil Lines", Mumbai 400013. */
let w: World;
let db: typeof import('../src/db.ts');
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  (await import('../src/config.ts')).config.tmsMaxAttempts = 2;
});
after(() => w.close());
beforeEach(() => {
  w.t.now = NOW;
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0 });
});
const YES: Record<string, string> = { en: 'yes', hinglish: 'haan', hi: 'हाँ', ta: 'ஆம்' };
const open = async (language: string | null, reason_code = 'ADDRESS_ISSUE') => {
  const n = w.tms.addNdr({ reason_code, language, address: { line1: '108, Civil Lines', city: 'Mumbai', pincode: '400013' } }),
    id = (await w.start(n.awb)).conversation_id;
  return {
    id,
    awb: n.awb as string,
    sh: w.tms.shipments.get(n.awb),
    conv: () => w.engine.loadConv(id)!,
    say: async (...turns: string[]) => {
      let r: string[] = [];
      for (const t of turns) r = await w.send(id, t);
      return r.join('\n');
    },
  };
};
/** [language, what they write before the yes, [line 1, landmark, pincode]] */
const SAVED: [string, string[], [string, string, string]][] = [
  ['hi', ['मकान 15, शास्त्री कॉलोनी, मस्जिद के पास, 400053', 'ठीक है लेकिन मकान नंबर 51 है'], ['मकान 51, शास्त्री कॉलोनी', 'मस्जिद', '400053']],
  [
    'en',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'yes but the flat is 6'],
    ['Flat 6, Sai Krupa CHS, SV Road', 'metro station', '400053'],
  ],
  [
    'en',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'correct, but flat number is 6'],
    ['Flat 6, Sai Krupa CHS, SV Road', 'metro station', '400053'],
  ],
  [
    'en',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'all good except the flat number, its 6'],
    ['Flat 6, Sai Krupa CHS, SV Road', 'metro station', '400053'],
  ],
  [
    'hinglish',
    ['B-12 Shanti Nagar, Hanuman mandir ke paas, 400053', 'sab sahi hai bas ghar ka number B-21 hai'],
    ['B-21 Shanti Nagar', 'Hanuman mandir', '400053'],
  ],
  [
    'hinglish',
    ['B-12 Shanti Nagar, Hanuman mandir ke paas, 400053', 'haan lekin house number B-21 hai'],
    ['B-21 Shanti Nagar', 'Hanuman mandir', '400053'],
  ],
  ['ta', ['வீடு 15, காந்தி தெரு, பிள்ளையார் கோவில் அருகில், 600028', 'எல்லாம் சரி ஆனா வீட்டு எண் 51'], ['வீடு 51, காந்தி தெரு', 'பிள்ளையார் கோவில்', '600028']],
  [
    'en',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'yes but pincode is 400058'],
    ['Flat 9, Sai Krupa CHS, SV Road', 'metro station', '400058'],
  ],
  [
    'en',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'yes but landmark is city mall'],
    ['Flat 9, Sai Krupa CHS, SV Road', 'city mall', '400053'],
  ],
  [
    'hinglish',
    ['B-12 Shanti Nagar, Hanuman mandir ke paas, 400053', 'haan par landmark galat hai, SBI bank ke saamne hai'],
    ['B-12 Shanti Nagar', 'SBI bank', '400053'],
  ],
  [
    'en',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'the street is LBS Road not SV Road'],
    ['Flat 9, Sai Krupa CHS, LBS Road', 'metro station', '400053'],
  ],
  [
    'en',
    ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'flat 9 is wrong, its 6'],
    ['Flat 6, Sai Krupa CHS, SV Road', 'metro station', '400053'],
  ],
  ['hi', ['मकान 15, शास्त्री कॉलोनी, मस्जिद के पास, 400053', 'मकान नंबर 15 नहीं 51 है'], ['मकान 51, शास्त्री कॉलोनी', 'मस्जिद', '400053']],
  ['en', ['Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', 'no landmark needed'], ['Flat 9, Sai Krupa CHS, SV Road', '', '400053']],
  ['hi', ['मकान 15, शास्त्री कॉलोनी, मस्जिद के पास, 400053', 'बाकी सब सही है बस मकान नंबर 51 कर दो'], ['मकान 51, शास्त्री कॉलोनी', 'मस्जिद', '400053']],
  ['en', ['the address is correct only the house number is wrong, it is 25'], ['25, Civil Lines', '', '400013']],
  ['hinglish', ['address sahi hai bas house number 108 nahi 180 hai'], ['180, Civil Lines', '', '400013']],
  ['hi', ['पता सही है सिर्फ मकान नंबर 180 है'], ['180, Civil Lines', '', '400013']],
  ['en', ['house number is 180 not 108'], ['180, Civil Lines', '', '400013']],
  ['en', ['house number is wrong. it should be 180'], ['180, Civil Lines', '', '400013']],
  ['ta', ['அட்ரஸ் சரிதான், வீட்டு எண் மட்டும் 180'], ['180, Civil Lines', '', '400013']],
  ['en', ['the pincode on my order is wrong, it should be 400053'], ['108, Civil Lines', '', '400053']],
  ['hinglish', ['pincode galat hai, 400053 hona chahiye'], ['108, Civil Lines', '', '400053']],
  ['hi', ['पिनकोड गलत है, 400053 है'], ['108, Civil Lines', '', '400053']],
  ['ta', ['பின்கோடு தப்பு, 400053 தான்'], ['108, Civil Lines', '', '400053']],
  ['en', ['address is fine, its opposite the post office'], ['108, Civil Lines', 'post office', '400013']],
  ['en', ['my address is right, just add landmark near city hospital'], ['108, Civil Lines', 'city hospital', '400013']],
  ['hinglish', ['address sahi hai bas landmark add karo, SBI bank ke bagal mein'], ['108, Civil Lines', 'SBI bank', '400013']],
  ['hi', ['पता सही है, बस लैंडमार्क जोड़ दो, पोस्ट ऑफिस के सामने'], ['108, Civil Lines', 'पोस्ट ऑफिस', '400013']],
  ['ta', ['அட்ரஸ் சரிதான், லேண்ட்மார்க் மட்டும் சேர்த்துக்கோங்க, பிள்ளையார் கோவில் பக்கத்துல'], ['108, Civil Lines', 'பிள்ளையார் கோவில்', '400013']],
  ['hinglish', ['landmark daal do: hanuman mandir ke saamne, baaki sab theek hai'], ['108, Civil Lines', 'hanuman mandir', '400013']],
  ['en', ['landmark - Apollo pharmacy. rest is same'], ['108, Civil Lines', 'Apollo pharmacy', '400013']],
  ['en', ['same address, landmark is Apollo pharmacy'], ['108, Civil Lines', 'Apollo pharmacy', '400013']],
  ['ta', ['address correct dhaan, landmark mattum podunga, murugan kovil pakkathula'], ['108, Civil Lines', 'murugan kovil', '400013']],
  ['hinglish', ['address theek hai, SBI bank ke bagal mein landmark likh do'], ['108, Civil Lines', 'SBI bank', '400013']],
  ['en', ['please add City Hospital as landmark, rest is correct'], ['108, Civil Lines', 'City Hospital', '400013']],
  [
    'en',
    ['12 Rose Villa, Hill Road, opp the church, 400053. i am not at home tomorrow so dont come then'],
    ['12 Rose Villa, Hill Road', 'church', '400053'],
  ],
  ['en', ['Flat 4, Green Park, Linking Road, near KFC, 400052, please call me before coming'], ['Flat 4, Green Park, Linking Road', 'KFC', '400052']],
  [
    'hinglish',
    ['Flat 4, Green Park, Linking Road, KFC ke paas, 400052, aane se pehle call kar lena'],
    ['Flat 4, Green Park, Linking Road', 'KFC', '400052'],
  ],
  ['hi', ['फ्लैट 4, ग्रीन पार्क, लिंकिंग रोड, केएफसी के पास, 400052, आने से पहले फोन कर लेना'], ['फ्लैट 4, ग्रीन पार्क, लिंकिंग रोड', 'केएफसी', '400052']],
  ['ta', ['பிளாட் 4, காந்தி நகர், பிள்ளையார் கோவில் அருகில், 600028, வரதுக்கு முன்னாடி போன் பண்ணுங்க'], ['பிளாட் 4, காந்தி நகர்', 'பிள்ளையார் கோவில்', '600028']],
  [
    'en',
    ['Sorry for the trouble. House 7, Tilak Nagar, near water tank, 400089. My mother will collect it.'],
    ['House 7, Tilak Nagar', 'water tank', '400089'],
  ],
  [
    'hinglish',
    ['bhai mera address ye hai House 7, Tilak Nagar, paani ki tanki ke paas, 400089, ghar pe mummy rahengi'],
    ['House 7, Tilak Nagar', 'paani ki tanki', '400089'],
  ],
  ['en', ['House 7, Tilak Nagar, near water tank, 400089. I work till 6 so come after that'], ['House 7, Tilak Nagar', 'water tank', '400089']],
  ['en', ['i have shifted. new address House 7, Tilak Nagar, near water tank, 400089'], ['House 7, Tilak Nagar', 'water tank', '400089']],
  [
    'en',
    ['House 7, Tilak Nagar, near water tank, 400089. the courier boy was very rude last time'],
    ['House 7, Tilak Nagar', 'water tank', '400089'],
  ],
  [
    'hinglish',
    ['House 7, Tilak Nagar, paani ki tanki ke paas, 400089. kal mat aana main ghar pe nahi hu'],
    ['House 7, Tilak Nagar', 'paani ki tanki', '400089'],
  ],
  ['hi', ['मकान 7, तिलक नगर, पानी की टंकी के पास, 400089. कल मत आना मैं घर पर नहीं हूँ'], ['मकान 7, तिलक नगर', 'पानी की टंकी', '400089']],
  ['en', ['House 7, Tilak Nagar, near water tank, 400089 and i am free only after 5'], ['House 7, Tilak Nagar', 'water tank', '400089']],
  [
    'en',
    ['House 7, Tilak Nagar, near water tank, 400089. ring the bell twice it doesnt work properly'],
    ['House 7, Tilak Nagar', 'water tank', '400089'],
  ],
  [
    'hinglish',
    ['House 7, Tilak Nagar, paani ki tanki ke paas, 400089. watchman ko de dena agar main na milu'],
    ['House 7, Tilak Nagar', 'paani ki tanki', '400089'],
  ],
];
test('one wrong part of an address is put right, and the rest of it stays', async () => {
  const wrong: string[] = [];
  for (const [l, turns, want] of SAVED) {
    const x = await open(l);
    await x.say(...turns, YES[l]!);
    const a = x.sh.address,
      got = x.sh.timeline.some((e: any) => e.event === 'ADDRESS_UPDATED') ? [a.line1, a.landmark, a.pincode] : ['nothing saved'];
    if (JSON.stringify(got) !== JSON.stringify(want)) wrong.push(`${turns.at(-1)}\n  got ${got}\n  want ${want}`);
  }
  assert.deepEqual(wrong, []);
});
/** Said together with the yes. It is for the courier, or a detail, and must never replace the address. */
const WITH_YES: [string, string, string?][] = [
  ['en', 'yes, leave it with the neighbour at flat 6'],
  ['en', 'yes, call me when you reach'],
  ['en', 'ok, its the yellow building'],
  ['en', 'yes, come from gate no 2'],
  ['en', 'yes. if i am not home give it to flat 6'],
  ['en', 'correct. my number is 9876543210'],
  ['hinglish', 'haan, watchman ko de dena'],
  ['hinglish', 'haan gate no 2 se aana'],
  ['hinglish', 'haan, main ghar pe nahi hua to flat 6 me de dena'],
  ['hi', 'हाँ, गार्ड को दे देना'],
  ['hi', 'हाँ, मैं घर पर न हुआ तो फ्लैट 6 में दे देना'],
  ['ta', 'ஆம், பக்கத்து வீட்டுல கொடுத்துடுங்க'],
  ['ta', 'ஆம், 6 ஆம் நம்பர் வீட்டுல கொடுங்க'],
  ['en', 'yes. second floor', 'second floor'],
  ['en', 'yes, it is on the 3rd floor, no lift', '3rd floor'],
  ['hinglish', 'haan sahi hai, teesri manzil', 'teesri manzil'],
];
test('what a customer adds to the yes does not replace the address', async () => {
  for (const [l, said, detail] of WITH_YES) {
    const x = await open(l);
    await x.say('Flat 9, Sai Krupa CHS, SV Road, near metro station, 400053', said);
    if (detail) assert.equal(x.conv().st.ask, 'confirm', `${said}: a new detail is shown before it is saved`);
    await x.say(YES[l]!);
    assert.equal(x.sh.address.line1, `Flat 9, Sai Krupa CHS, SV Road${detail ? `, ${detail}` : ''}`, said);
  }
});
test('names that look like small talk stay in the address', () => {
  for (const s of [
    'Just Dial building, 3rd floor, Malad',
    'Only Heights, flat 3',
    'Bhai Veer Singh Marg, house 12',
    'Good Shepherd Road, 14',
    'Sir PM Road, office 402',
    'Do Taaki, 23 Maulana Azad Road',
    'Room 5, Bus Stop Building, Andheri',
    '12, Main Road, Velachery',
  ])
    assert.equal(parseAddress(`${s} 400050`).line1, s);
  assert.equal(parseAddress('my house is 12 Rose Villa, Hill Road').line1, '12 Rose Villa, Hill Road');
  assert.equal(parseAddress('oh and door no is 16-11-511').line1, 'door no is 16-11-511');
  assert.equal(fixHouseNumber('108, Civil Lines', 'flat is 6'), 'flat 6, 108, Civil Lines');
  assert.deepEqual(['gate no 2', 'flat 6', 'B 304 Om Residency', '14 Rose Villa, Hill Road'].map(isWhole), [false, false, true, true]);
});
test('an address in Latin letters gets the answer in its own language', async () => {
  for (const [pref, said, lang] of [
    [null, 'ghar no 31 Nehru Nagar, gurudwara ke paas, pincode 400021', 'hinglish'],
    ['en', 'Flat 12 Shanti Kunj, hanuman mandir ke saamne, 400053', 'hinglish'],
    [null, 'veedu 12, Gandhi Nagar, murugan kovil pakkathula, 600020', 'ta'],
    ['en', 'Flat 12, Hanuman Mandir Marg, near SBI bank, 400053', 'en'],
    ['en', 'my new address is Flat 12, Shiv mandir ke paas, 400053', 'en'],
  ] as const) {
    const x = await open(pref);
    await x.say(said);
    assert.equal(x.conv().lang, lang, said);
  }
});
test('a landmark without a name is asked for, and does not start the address again', async () => {
  const x = await open('hinglish');
  assert.match(await x.say('address sahi hai bas landmark add karna hai'), /landmark/);
  assert.equal(x.conv().st.ask, 'landmark');
  await x.say('SBI bank ke saamne', 'haan');
  assert.deepEqual([x.sh.address.line1, x.sh.address.landmark], ['108, Civil Lines', 'SBI bank']);
});
test('a landmark next to a day and time is saved together with the booking', async () => {
  const x = await open('hinglish', 'CUSTOMER_NOT_REACHABLE');
  const r = await x.say('kal shaam ko bhejo, landmark SBI bank ke paas hai');
  assert.match(r, /108, Civil Lines, SBI bank ke paas/);
  await x.say('haan');
  assert.deepEqual([x.sh.address.landmark, x.sh.next_attempt], ['SBI bank', { date: '2026-12-23', slot: 'evening' }]);
});
test('"the house number is wrong" is not "wrong number"', async () => {
  const x = await open('en', 'CUSTOMER_NOT_REACHABLE');
  await x.say('house number is wrong. it should be 180', 'yes');
  assert.equal(x.conv().needs_ops, null);
  assert.equal(x.sh.address.line1, '180, Civil Lines');
});
test('a move to another city is shown to the customer and noted for the desk', async () => {
  const x = await open('en');
  assert.match(await x.say('Flat 5, Green Park, 5th Main Road, 560038', 'no landmark'), /another city\. The order was going to Mumbai/);
  await x.say('yes');
  assert.equal(x.sh.address.city, 'Bengaluru');
  const e = db.get(`SELECT detail FROM events WHERE conv = ? AND type = 'other_city'`, x.id);
  assert.deepEqual(JSON.parse(e!.detail), { from: 'Mumbai', to: 'Bengaluru' });
  const y = await open('en');
  assert.doesNotMatch(await y.say('Flat 5, Green Park, SV Road, 400053', 'no landmark'), /another city/);
});

/** The TMS is back, and the outbox runs again. */
const later = async () => {
  w.tms.faults.error5xx = 0;
  db.run('UPDATE writes SET next_try_at = 0');
  await w.orch.drainOutbox();
};
test('an address that had to wait is not written over one that somebody has put into the TMS since', async () => {
  const x = await open('en');
  await x.say('Flat 5, Green Park, SV Road, near temple, 400053', 'tomorrow evening');
  w.tms.faults.error5xx = 1;
  await x.say('yes');
  x.sh.address = { line1: 'DESK FIX 9 Temple Road', landmark: '', city: 'Mumbai', pincode: '400012' };
  await later();
  assert.equal(x.sh.address.line1, 'DESK FIX 9 Temple Road');
  assert.equal(x.sh.next_attempt, null, 'and no delivery is booked to an address nobody is sure about');
  assert.match(x.conv().needs_ops!, /address in the TMS was changed/);
  assert.equal(x.conv().status, 'needs_ops');
});
test('an address that had to wait is saved if nobody has touched it', async () => {
  const x = await open('en');
  await x.say('Flat 5, Green Park, SV Road, near temple, 400053', 'tomorrow evening');
  w.tms.faults.error5xx = 1;
  await x.say('yes');
  await later();
  assert.equal(x.sh.address.line1, 'Flat 5, Green Park, SV Road');
  assert.deepEqual(x.sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
  // An older one of ours that did arrive is no stranger's.
  const y = await open('en');
  w.tms.faults.loseResponse = 1;
  await y.say('Flat 5, Green Park, SV Road, near temple, 400053', 'yes');
  w.tms.faults.loseResponse = 0;
  w.tms.faults.error5xx = 1;
  await y.say('no, the flat number is 7', 'yes');
  await later();
  assert.equal(y.sh.address.line1, 'Flat 7, Green Park, SV Road');
});
test('a parcel that is already going back is called that, not "the address was changed"', async () => {
  const x = await open('en');
  await x.say('Flat 5, Green Park, SV Road, near temple, 400053');
  w.tms.faults.error5xx = 1;
  await x.say('yes');
  x.sh.status = 'RTO_CONFIRMED';
  await later();
  assert.equal(x.sh.address.line1, '108, Civil Lines');
  assert.match(x.conv().needs_ops!, /different booking or status/);
  const last = w.engine
    .messagesOf(x.id)
    .filter((m) => m.role === 'agent')
    .at(-1)!.text;
  assert.match(last, /return/i);
});

/** What people write when they are asked for a landmark. null: there is none. undefined: they say something else. */
const NEAR: [string, string | null | undefined][] = [
  ['there is nothing famous here', null],
  ['no idea', null],
  ['i dont know any landmark', null],
  ['nothing nearby', null],
  ['just come to the building', undefined],
  ['not really', null],
  ['its a new area, there is nothing around', null],
  ['call me when you are near', undefined],
  ['what do you mean?', undefined],
  ['city hospital', 'city hospital'],
  ['the big temple', 'big temple'],
  ['there is a park opposite', 'park'],
  ['google map will show it', undefined],
  ['none that i know of', null],
  ['its opposite reliance fresh', 'reliance fresh'],
  ['nothing much, just the SBI bank opposite', 'SBI bank'],
  ['no landmark but there is a school behind', 'school'],
  ['near the water tank', 'water tank'],
  ['Kohinoor hotel', 'Kohinoor hotel'],
  ['reliance fresh', 'reliance fresh'],
  ['Dominos', 'Dominos'],
  ['you will see a big temple', 'big temple'],
  ['yes, SBI ATM', 'SBI ATM'],
  ['yes there is a temple', 'temple'],
  ['tomorrow evening', undefined],
  ['aas paas kuch nahi hai', null],
  ['pata nahi', null],
  ['koi khaas nahi', null],
  ['yahan kuch famous nahi hai', null],
  ['landmark ka pata nahi bhai', null],
  ['building ka naam hi kaafi hai', undefined],
  ['shiv mandir', 'shiv mandir'],
  ['phone kar lena aake', undefined],
  ['mere ghar ke saamne school hai', 'school'],
  ['paas mein ek bada mandir hai', 'bada mandir'],
  ['gupta general store ke paas', 'gupta general store'],
  ['haan shiv mandir ke saamne', 'shiv mandir'],
  ['आसपास कुछ नहीं है', null],
  ['पता नहीं', null],
  ['यहाँ कुछ खास नहीं है', null],
  ['पोस्ट ऑफिस', 'पोस्ट ऑफिस'],
  ['कोई नहीं', null],
  ['पास में शिव मंदिर है', 'शिव मंदिर'],
  ['सरकारी स्कूल के सामने', 'सरकारी स्कूल'],
  ['फोन कर लेना', undefined],
  ['இங்க ஒண்ணும் இல்ல', null],
  ['தெரியாது', null],
  ['பக்கத்துல எதுவும் இல்ல', null],
  ['பிள்ளையார் கோவில்', 'பிள்ளையார் கோவில்'],
  ['pakkathula onnum illa', null],
  ['theriyala', null],
  ['பக்கத்துல ஒரு ஸ்கூல் இருக்கு', 'ஸ்கூல்'],
  ['வந்து கால் பண்ணுங்க', undefined],
  ['pillaiyar kovil pakkathula', 'pillaiyar kovil'],
];
test('answers to "is there a landmark?" are read as a name, as "none", or as something else', () => {
  for (const [said, want] of NEAR) assert.equal(landmarkIn(said, parseAddress(said, { force: true })), want, said);
});
test('the summary asks for the landmark, so it costs the customer no extra round', async () => {
  const HOME = 'Flat 302, Shanti Apartments, 12th Main, 400053';
  for (const [turns, landmark, booked] of [
    [['yes'], '', null],
    [['tomorrow evening', 'yes'], '', '2026-12-23'],
    [['SBI bank', 'yes'], 'SBI bank', null],
    [['yes, near SBI bank', 'yes'], 'SBI bank', null],
    [['no', 'yes'], '', null],
    [['i dont know any landmark', 'yes'], '', null],
    [['call me when you are near', 'yes'], '', null],
    [['yes, leave it at the shop next door'], '', null],
  ] as const) {
    const x = await open('en');
    assert.match(await x.say(HOME), /landmark is near it, tell me its name/);
    await x.say(...turns);
    assert.deepEqual([x.sh.address.line1, x.sh.address.landmark], ['Flat 302, Shanti Apartments, 12th Main', landmark], turns[0]);
    assert.equal(x.sh.next_attempt?.date ?? null, booked, turns[0]);
    assert.equal(x.conv().needs_ops, null, turns[0]);
  }
});

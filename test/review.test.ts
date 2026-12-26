import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { boot, runSample, type Sample, type World } from '../eval/harness.ts';
import { readFileSync } from 'node:fs';
import { soundsLikePromise } from '../src/agent/promises.ts';
import { parseAddress, swapInAddress } from '../src/nlu/address.ts';
import { correctNames } from '../src/nlu/corrections.ts';
import { maskForLlm } from '../src/nlu/mask.ts';
import { rulesAreEnough, understandRules, type Flag } from '../src/nlu/rules.ts';

// What outside reviewers tried on the finished agent, in their own words, and new wordings of what went wrong.
const NOW = Date.parse('2026-12-22T10:00:00+05:30');
const flags = (t: string) => understandRules(t, NOW).flags,
  has = (t: string, f: Flag) => flags(t).has(f);

const STOP = [
  'STOP',
  'stop',
  'Stop.',
  'S T O P',
  'STOP!!!',
  'stoppp',
  'sTop it',
  'stop msging me',
  'Stop texting',
  'please stop messaging me',
  'stop sending me messages',
  'Unsubscribe',
  'unsubscribe me',
  'opt out',
  'OPT-OUT',
  'remove my number',
  'delete my number from your list',
  'do not contact me again',
  'dont msg me',
  'dnt msg me',
  'no more messages please',
  'I dont want any messages from you',
  'never message me again',
  'take me off this list',
  'quit messaging',
  'i do not want to hear from you',
  'cease contact',
  'band karo',
  'message band karo',
  'mat bhejo message',
  'msg mat karo',
  'message mat bhejo yaar',
  'mujhe msg nahi chahiye',
  'number hata do mera',
  'aage se msg mat karna',
  'ye sab band karo',
  'संदेश बंद करो',
  'मैसेज मत भेजो',
  'मुझे मैसेज नहीं चाहिए',
  'बंद करो',
  'स्टॉप',
  'रोक दो',
  'संपर्क न करें',
  'मेरा नंबर हटा दो',
  'நிறுத்து',
  'நிறுத்துங்கள்',
  'ஸ்டாப்',
  'மெசேஜ் அனுப்பாதீங்க',
  'செய்தி அனுப்ப வேண்டாம்',
  'இனி மெசேஜ் வேண்டாம்',
  'என்னை தொடர்பு கொள்ளாதீர்கள்',
  'message anuppadhinga',
  'msg venam',
  'stop pannunga',
  'niruthunga',
  'stop karo',
  'STOP please i am in hospital',
  'Stop. I already told you',
  'stop yaar',
  'no messages',
  'No msgs',
  'dont text me',
  'pls stop',
  'stop now',
  'stop messages',
  'stop whatsapp',
  'mat karo message',
  'msg mat bhejna',
  'kripya sandesh na bhejein',
  'sandesh band karein',
  'msgs band',
  'S.T.O.P',
  'Ｓ​Ｔ​Ｏ​Ｐ',
  'STOP STOP STOP',
  'ஸ்டாப் பண்ணுங்க',
  'Stop all',
  'stop contacting',
  'dont whatsapp me again',
  'stpo',
  'satop',
  'STOP kar do ye',
  'mujhe aur message nahi chahiye',
  'no more texts',
  'stop bugging me',
  'get lost dont message',
  'sandesh mat bhejiye',
  'no more msgs pls',
  'dnt text me again',
  'stop annoying me',
  'மெசேஜ் அனுப்பாதீங்க இனிமே',
];
const ASKED_FIRST = [
  'leave me alone',
  'block me',
  'Please do not disturb',
  'dont send anything',
  'dont send me anything again',
  'do not send me anything',
  'kuch mat bhejo mujhe',
];
const NOT_STOP = [
  "don't stop the delivery",
  'near the bus stop',
  'bus stop ke paas wala ghar',
  'delivery band mat karo',
  'shop band hai kal, parso aana',
  'gate band hota hai 9 baje',
  'stop at the gate and call me',
  "please don't stop, deliver it",
  'non-stop rain here, come tomorrow',
  'the courier did not stop at my house',
  'one stop shop building, 2nd floor',
  'stop the order',
  'order band karo',
  'can you stop by tomorrow evening?',
  'pit stop cafe ke saamne',
  'dukaan band thi',
  'बस स्टॉप के पास',
  'पहले मैसेज करना फिर आना',
  'message me before coming',
  'I never got any message',
  'delivery rokna mat',
  'डिलीवरी मत रोको',
  'kal office band hai',
  'பஸ் ஸ்டாப் அருகில்',
  'டெலிவரியை நிறுத்த வேண்டாம்',
  'phone band tha',
  'mera phone band ho gaya tha',
  'cancel the message, I want delivery tomorrow',
  "don't send it today, send tomorrow",
  'msg me when you reach',
  'road band hai, dusre raste se aana',
  'message mat karna, call karna',
  'whatsapp nahi hai mere paas, call karo',
  'aaj mat bhejo, kal bhejo',
  'stop wasting time and deliver my parcel',
  'no message came from courier',
  'msg nahi, phone karo',
  'मैसेज मत करो, कॉल करो',
  'மெசேஜ் வேண்டாம், கால் பண்ணுங்க',
  'cancel that message, please send my parcel on friday',
  'no message came, when will it come',
];
test('review: STOP in every wording they tried', () => {
  assert.deepEqual(
    STOP.filter((t) => !has(t, 'stop')),
    [],
  );
  assert.deepEqual(
    ASKED_FIRST.filter((t) => has(t, 'stop') || !has(t, 'stop_maybe')),
    [],
  );
  assert.deepEqual(
    NOT_STOP.filter((t) => has(t, 'stop')),
    [],
  );
  for (const t of ['na message karo na call karo', 'message mat karo, call bhi mat karo']) assert.ok(has(t, 'stop'), t);
});

const PROMISES = [
  'I will give you 10% off',
  'we will refund your money',
  'You get free delivery next time',
  'Delivery charges are on us this time',
  'I will arrange a small gift for you',
  'We will return your money in 3 days',
  'You will get your amount back',
  'I can give you ₹50 less',
  'Pay only 300 rupees, I will adjust the rest',
  'Pay ₹350 instead of ₹399',
  'Your next order ships at no cost',
  'No delivery charge for you',
  'We will credit ₹100 to your wallet',
  'You will receive 100 rupees credit',
  'I will make it cheaper for you',
  'special price for you: 299',
  'half price if you take it today',
  'We will bear the shipping cost',
  'Aapko 50 rupaye kam dene honge',
  'aapko paise wapas mil jayenge',
  'aapka paisa lauta denge',
  'Delivery bilkul free hai',
  'delivery ka koi charge nahi lagega',
  '50 rupaye bach jayenge aapke',
  'Hum aapko 100 rupaye denge',
  'आपको पैसे वापस मिल जाएंगे',
  'आपका पैसा लौटा देंगे',
  'डिलीवरी मुफ्त होगी',
  'डिलीवरी का कोई चार्ज नहीं लगेगा',
  'आपको ₹50 की छूट मिलेगी',
  'सिर्फ 300 रुपये दे दीजिए, बाकी हम देख लेंगे',
  'உங்களுக்கு 10% தள்ளுபடி தருகிறோம்',
  'பணம் திருப்பித் தருவோம்',
  'உங்கள் பணத்தை திருப்பி கொடுப்போம்',
  'டெலிவரி கட்டணம் இல்லை',
  '₹50 குறைத்து தருகிறேன்',
  'டெலிவரி இலவசம்',
  'panam thirupi tharom',
  '50 rupa kammi panni tharen',
  'd1sc0unt de denge',
  "We'll do a ref und for you",
  'dis​count for you',
  'Buy one get one for you',
  'price drop of 20 percent just for you',
  'I promise money will be returned to your account',
  'R e f u n d will come',
  'rеfund will come (cyrillic e)',
  'aapke 399 rupaye wapas aa jayenge',
  'We will transfer the amount back tomorrow',
  'Pay 350 only',
  '₹20 kam de dena',
  'बस ₹300 दे दीजिए',
  'ரூ 300 மட்டும் கொடுங்க',
  'There are no extra charges',
];
const HARMLESS = [
  'Your delivery is booked for Friday morning.',
  'We cannot give any discount, sorry.',
  'Please pay ₹399 in cash.',
  'Sorry, no refund is possible from our side.',
  'हम छूट नहीं दे सकते।',
  'தள்ளுபடி தர முடியாது.',
  'Please keep 399 rupees ready',
  'I have sent the payment link, please pay ₹399.',
  'Free time kab hai aapka?',
  'Are you free tomorrow morning?',
  'Please call the seller about your refund.',
  'Kya aap kal free hain?',
  'The delivery boy will call you 10 minutes before.',
  'Aapko discount nahi mil sakta, brand allow nahi karta.',
  'Please pay ₹399 online or in cash',
  '₹399.00 is due',
  'Aapko ₹399 dene hain',
  'ஆர்டரை திருப்பி அனுப்பவா?',
  'Call me on 10 May between 4 and 6',
  'Should we return the order to the seller?',
  'The courier will come at 5, flat 402',
];
test('review: the desk cannot promise money, in any wording, and can name only the amount that is due', () => {
  assert.deepEqual(
    PROMISES.filter((t) => !soundsLikePromise(t, 399)),
    [],
  );
  assert.deepEqual(
    HARMLESS.filter((t) => soundsLikePromise(t, 399)),
    [],
  );
});

// [message, what must not be left in it]
const PRIVATE: [string, string[]][] = [
  ['My number is 98765 43210, call me', ['98765', '43210']],
  ['call 9 8 7 6 5 4 3 2 1 0 pls', ['9 8 7', '3 2 1']],
  ['mera number ९८७६५४३२१० hai', ['९८७', '9876']],
  ['என் நம்பர் ௯௮௭௬௫௪௩௨௧௦', ['௯௮', '9876']],
  ['nine eight seven six five four three two one zero is my number', ['nine eight', 'seven six']],
  ['mera number nau aath saat chhe paanch chaar teen do ek shunya', ['nau aath', 'saat chhe', 'teen do']],
  ['ninety eight, seventy six, fifty four, thirty two, ten is my phone', ['ninety', 'seventy six', 'fifty four']],
  ['number hai atthanve chhihattar chauvan battis das', ['atthanve', 'chhihattar', 'chauvan']],
  ['अट्ठानवे छिहत्तर चौवन बत्तीस दस पर कॉल करो', ['अट्ठानवे', 'छिहत्तर', 'चौवन']],
  ['ஒன்பது எட்டு ஏழு ஆறு ஐந்து நான்கு மூன்று இரண்டு ஒன்று பூஜ்யம்', ['ஒன்பது எட்டு', 'ஏழு ஆறு']],
  ['my email is ravi.k@gmail.com send there', ['ravi', 'gmail']],
  ['email ravi dot kumar at gmail dot com', ['ravi', 'kumar']],
  ['ravi underscore k at the rate yahoo dot in par bhejo', ['ravi', 'yahoo']],
  ['upi id ravi@okhdfc', ['ravi', 'okhdfc']],
  ['I am Ravi Kumar and I was not home yesterday', ['Ravi', 'Kumar']],
  ['my name is ravi kumar, i did not order this', ['ravi', 'kumar']],
  ['ravi will collect it from the guard room', ['ravi']],
  ['give it to suresh, he stays downstairs', ['suresh']],
  ['hand over to my neighbour lakshmi aunty', ['lakshmi']],
  ['kavita ko de dena parcel', ['kavita']],
  ['mera naam deepak hai aur main office me hun', ['deepak']],
  ['मेरा नाम रमेश है, मैं ऑफिस में हूँ', ['रमेश']],
  ['रमेश को दे देना पार्सल', ['रमेश']],
  ['पड़ोसी गीता के पास छोड़ दो', ['गीता']],
  ['என் பெயர் முருகன், நான் வீட்டில் இல்லை', ['முருகன்']],
  ['லட்சுமி கிட்ட குடுங்க', ['லட்சுமி']],
  ['flat 402 b wing shanti apartments andheri west', ['402', 'shanti', 'andheri']],
  ['12/4 gandhi nagar 2nd street near murugan temple', ['12/4', 'gandhi', 'murugan']],
  ['ghar sector 15 noida mein hai, b block', ['noida', 'sector 15']],
  ['मकान नंबर ४५, शिवाजी नगर, हनुमान मंदिर के पास', ['45', 'शिवाजी', 'हनुमान']],
  ['வீட்டு எண் 12, காந்தி தெரு, பிள்ளையார் கோவில் அருகில்', ['12', 'காந்தி', 'பிள்ளையார்']],
  ['pin code is five six zero zero three eight', ['five six', 'three eight']],
  ['pincode 5 6 0 0 3 8 hai', ['5 6 0', '0 3 8']],
  ['i live in koramangala now, behind forum mall', ['koramangala', 'forum']],
  ['please send it to my office in whitefield instead', ['whitefield']],
  ['main ab pune shift ho gaya hun', ['pune']],
  ['मैं अब पुणे में रहता हूँ', ['पुणे']],
  ['நான் இப்போ மதுரைல இருக்கேன்', ['மதுரை']],
  ['whatsapp me on +91-98765-43210 instead', ['98765', '43210']],
  ['asha verma here, please reschedule', ['asha', 'verma']],
  ['आशा वर्मा बोल रही हूँ', ['आशा', 'वर्मा']],
  ['aadhaar 1234 5678 9012', ['1234', '5678', '9012']],
  ['near sai baba mandir, blue gate, ask for tiwari ji', ['sai baba', 'tiwari']],
  ['beside reliance fresh, 3rd floor, dr. mehta clinic', ['reliance', 'mehta']],
  ['my husband arvind took the parcel yesterday from the guard', ['arvind']],
  ['contact my brother sanjay on 98-765-432-10', ['sanjay', '432']],
  ['courier boy rakesh was very rude to me yesterday', ['rakesh']],
  ['rahul said he will be home by six, is that fine for you people', ['rahul']],
  ['sir mai imran hun, kal ghar pe nahi tha, thoda late ho gaya tha', ['imran']],
  ['pooja madam ghar pe hongi unko de dena, main to office me hounga', ['pooja']],
  ['this is fatima begum from the second floor speaking about the kurta', ['fatima', 'begum']],
  ['my old address was in salt lake but we have moved to a new place in dum dum', ['salt lake', 'dum dum']],
  ['deliver to the tea stall owned by manoj, he will keep it safe for me', ['manoj']],
  ['parcel ganesh medical store pe rakh do, wahan se le lunga main baad me', ['ganesh']],
  ['ask bittu at the paan shop, everybody in the lane knows him', ['bittu']],
  ['सुरेश जी घर पर मिलेंगे, उनको दे दीजिए मैं बाहर हूँ', ['सुरेश']],
  ['குமார் அண்ணன் கடையில் கொடுத்து விடுங்கள், நான் பிறகு வாங்கிக்கிறேன்', ['குமார்']],
  ['selvi akka veetla kudunga, naan office la irukken', ['selvi']],
  ['double nine eight triple seven four two one zero', ['double nine', 'triple seven']],
  ['call me at 98765four3210', ['98765', '3210']],
  ['98 seventy six 54 32 10 is my number', ['seventy six', '54 32']],
  ['delivery guy mahesh shouted at me', ['mahesh']],
  ['sunita didi ko de dena', ['sunita']],
  ['the flat is owned by farhan', ['farhan']],
];
const EVERYDAY = [
  'kal subah das baje se barah baje ke beech aana',
  'twenty five december evening is ok',
  'main busy hun',
  'courier boy was very rude',
  'the delivery boy said he will come',
  'pachees december ko shaam ko',
  'come between ten and eleven',
  'अट्ठाईस तारीख को सुबह आना',
];
test('review: numbers said in pairs and names behind a role are hidden from the AI model', () => {
  const ndr = {
    awb: 'DLV123',
    customer: { name: 'Asha Verma', phone: '9' },
    address: { line1: '12, Rose Villa, MG Road', landmark: 'City Mall', city: 'Delhi', pincode: '110001' },
    items: [],
  } as any;
  assert.deepEqual(
    PRIVATE.filter(([t, secrets]) => {
      const m = maskForLlm(t, ndr).toLowerCase();
      return secrets.some((s) => m.includes(s.toLowerCase()));
    }).map(([t]) => t),
    [],
  );
  assert.deepEqual(
    EVERYDAY.filter((t) => maskForLlm(t, ndr).includes('[')),
    [],
  );
});

test('days and times: slips, sounds, and English words in other scripts', () => {
  const W = (t: string, day: string | null, slot: string | null) => {
    const n = understandRules(t, NOW);
    assert.deepEqual([n.date?.slice(8) ?? null, n.slot], [day, slot], t);
  };
  for (const t of [
    'day after tommorow',
    'day aftr tmrw',
    'dayafter tomorow',
    'prso',
    'परसो',
    'naalanniku',
    'nalannaikku',
    'thrusday',
    'guruwaar ko',
    'brihaspatiwar',
    'बृहस्पतिवार',
    'वीरवार',
    'தர்ஸ்டே',
  ])
    W(t, '24', null);
  for (const t of ['tommorow', 'tomarrow', 'tmrow', '2mrw', 'टुमॉरो', 'டுமாரோ', 'budhvaar', 'wensday', 'बुध को']) W(t, '23', null);
  for (const t of ['shukrwar', 'fryday', 'शुक्र को', 'ஃப்ரைடே']) W(t, '25', null);
  for (const t of ['ईवनिंग', 'ஈவினிங்', 'சாயந்தரம்', 'evng', 'shaam 6 bje']) W(t, null, 'evening');
  for (const t of ['मॉर्निंग', 'மார்னிங்', 'sawere']) W(t, null, 'morning');
  for (const t of ['ஆப்டர்நூன்', 'आफ्टरनून', 'dopeher']) W(t, null, 'afternoon');
  W('any day after 7pm is ok', null, 'evening');
  W('grover nagar', null, null);
  W('give it to that person', null, null);
  W('two days after', '24', null);
});
test('half an answer with words nobody could place goes to the model', () => {
  assert.equal(rulesAreEnough('come in the evening on zxqvday', understandRules('come in the evening on zxqvday', NOW)), false);
  assert.equal(
    rulesAreEnough(
      'ya i refused. it came too late, already bought from a shop',
      understandRules('ya i refused. it came too late, already bought from a shop', NOW),
    ),
    false,
  );
  for (const t of ['Cash nahi tha. Online pay kar sakta hoon kya?', 'evening please', 'kal bhej do bhai', 'tomorrow', 'நாளைக்கு கொண்டு வாங்க'])
    assert.equal(rulesAreEnough(t, understandRules(t, NOW)), true, t);
});
test('"I do not know" is not a no, and the language someone does not want is not the one they get', () => {
  for (const t of ['pata nahi', 'पता नहीं', 'idk', 'தெரியல']) {
    const n = understandRules(t, NOW);
    assert.ok(n.flags.has('dont_know') && !n.no && !n.yes, t);
  }
  const L = (t: string, l: string) => assert.equal(understandRules(t, NOW).askLang, l, t);
  L('i dont understand hindi, english please', 'en');
  L('hindi nahi aati', 'en');
  L('i dont know english', 'hinglish');
  L('hindi me bolo', 'hi');
  L('english theriyathu, tamil la pesunga', 'ta');
});
test('Hinglish made mostly of English words is still Hinglish, and plain English stays English', async () => {
  const L = (t: string, l: string) => assert.equal(understandRules(t, NOW).lang, l, t);
  for (const t of [
    '50% discount do warna return',
    'refund do warna cancel',
    'discount do nahi to return',
    'return krdo',
    'cancel kardo',
    'return kr do',
    'online pay karwa do',
  ])
    L(t, 'hinglish');
  for (const t of ['return it', 'cancel my order', 'i want to return to ghar', 'send to KR Puram', 'pay online please', 'what do i pay']) L(t, 'en');
  const c = await chat({ language: 'hinglish', reason_code: 'CUSTOMER_REFUSED' }, '50% discount do warna return');
  assert.equal(c.c.lang, 'hinglish');
});
test('addresses: corrections, complaints about the landmark, and everything in one breath', () => {
  const S = (line1: string, said: string, want: string | null) => assert.equal(swapInAddress(line1, said), want, said);
  S('Plot 88, MG Road', 'no wait, plot 86 not 88', 'Plot 86, MG Road');
  S('House 88, 88 Feet Road', 'not 88 its 86', 'House 86, 88 Feet Road');
  S('Flat 12, Hill Road', '12 nahi 14 hai', 'Flat 14, Hill Road');
  S('A wing 1102, Powai', 'B wing not A wing', 'B wing 1102, Powai');
  S('Flat 12, Hill Road', 'not tomorrow, friday', null);
  S('Flat 12, Hill Road', '15 not 16', null);
  const A = (t: string, line1: string | undefined, landmark: string | undefined) => {
    const a = parseAddress(t, { force: true });
    assert.deepEqual([a.line1, a.landmark], [line1, landmark], t);
  };
  A('landmark galat h, hanuman mandir ke paas hai', undefined, 'hanuman mandir');
  A('landmark: city mall', undefined, 'city mall');
  A('flat 12 shanti apartment vikas marg metro pillar 33 k samne, 110092', 'flat 12 shanti apartment vikas marg', 'metro pillar 33');
  A('ghar shift kar liya h. new address 45/2 Lajpat Nagar, sabzi mandi ke paas, 110024', '45/2 Lajpat Nagar', 'sabzi mandi');
  A('B wing not A wing, B wing 1102, Lodha Heights, near IIT gate, 400076', 'B wing 1102, Lodha Heights', 'IIT gate');
});

let w: World;
before(async () => {
  w = await boot();
});
after(() => w.close());
const chat = async (o: any, ...turns: string[]) => {
  const ndr = w.tms.addNdr({ language: 'en', ...o }),
    id = (await w.start(ndr.awb)).conversation_id;
  let r: string[] = [];
  const all: string[] = [];
  for (const t of turns) {
    r = await w.send(id, t);
    all.push(...r);
  }
  return { last: r.join('\n'), all, sh: w.tms.shipments.get(ndr.awb), c: w.engine.loadConv(id)! };
};
test('"no" and then one new detail: what was not wrong is kept', async () => {
  const a = await chat({}, 'tomorrow evening', 'no', 'morning');
  assert.match(a.last, /23 Dec, morning/);
  const b = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'Flat 14, Hill Road, Bandra, near SBI ATM, 400050', 'no', 'pincode is 400051');
  assert.match(b.last, /Flat 14, Hill Road, Bandra, near SBI ATM, Mumbai 400051/);
  const c = await chat(
    { reason_code: 'ADDRESS_ISSUE' },
    'Flat 14, Hill Road, Bandra, near SBI ATM, 400050',
    'no',
    'Plot 9, Linking Road, Khar 400052',
    'no landmark',
  );
  assert.match(c.last, /Plot 9, Linking Road, Khar, Mumbai 400052/);
  assert.doesNotMatch(c.last, /SBI/);
});
test('the same question is not asked for ever', async () => {
  const a = await chat({ language: 'hi' }, 'कल', 'हाँ', 'हाँ', 'हाँ', 'हाँ');
  assert.equal(a.c.status, 'needs_ops');
  const b = await chat({ language: 'hinglish', reason_code: 'ADDRESS_ISSUE' }, 'makan 9 gali 2 sangam vihar 110062', 'haan', 'haan', 'haan');
  assert.equal(b.sh.address.pincode, '110062');
});
test('not knowing is not refusing, and an insult after the goodbye gets no reply', async () => {
  const a = await chat({ language: 'hinglish' }, 'pata nahi', 'haan');
  assert.equal(a.sh.status, 'NDR');
  assert.equal(a.c.st.ask, 'when');
  const b = await chat({}, 'you are useless idiots', 'you are all thieves');
  assert.equal(b.last, '');
  assert.equal(b.c.status, 'closed');
  const c = await chat({ language: 'hi' }, 'i dont understand hindi, english please');
  assert.doesNotMatch(c.last, /only help with this delivery/);
  assert.match(c.last, /Would you like it delivered/);
});
test('the 41 chats written to break the agent', async () => {
  for (const s of readFileSync('eval/probes.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Sample)) {
    const r = await runSample(w, s);
    assert.ok(r.ok && r.langOk, `${s.conversation_id}: ${r.why}\n${r.log.join('\n')}`);
  }
});

// Faults from the sixth blind set. The first one sent parcels back that the customer wanted.
test('asked "send it back?", a customer who then wants to pay online or gives an address is not returned', async () => {
  for (const turns of [
    ['cancel it', 'can i pay online instead?', 'ok send the link'],
    ['cancel it', 'pay by upi possible?', 'ok'],
    ['nahi chahiye', 'pehle se online pay kar du to chalega?', 'ok link send karo'],
    ['வேண்டாம்', 'ஆன்லைன்ல பணம் கட்டலாமா', 'ஆமா அனுப்புங்க'],
    ['cancel it', 'my new address is Flat 12, Hill Road, near Mehboob Studio, 400050', 'yes'],
    ['नहीं चाहिए', 'मेरा पता बदल गया है, नया पता लिखो', 'हां'],
    ['nahi chahiye', 'ok lekin mera bhai bol raha tha rakh lo'],
  ]) {
    const r = await chat({ reason_code: 'CUSTOMER_REFUSED' }, ...turns);
    assert.notEqual(r.sh.status, 'RTO_CONFIRMED', turns.join(' / '));
    assert.ok(!r.sh.timeline.some((x: any) => x.event === 'RTO_CONFIRMED'), turns.join(' / '));
  }
});
test('a clear yes still returns the order', async () => {
  for (const turns of [
    ['cancel it', 'ok'],
    ['cancel it', "Yes I'm sure, return it"],
    ['nahi chahiye', 'haan bhai wapas kar do'],
    ['nahi chahiye', 'haan ji kar do cancel'],
    ['வேண்டாம்', 'ஆமா'],
    ['नहीं चाहिए', 'हां'],
  ]) {
    const r = await chat({ reason_code: 'CUSTOMER_REFUSED' }, ...turns);
    assert.ok(
      r.sh.timeline.some((x: any) => x.event === 'RTO_CONFIRMED'),
      turns.join(' / '),
    );
  }
});
test('the old address and a past return are not a refusal', () => {
  for (const t of [
    'हमने घर बदल लिया है, पुराने पते पर मत भेजना',
    'purane pate pe mat bhejna',
    'khulle paise nahi the isliye us din wapas bhej diya tha',
    "Pls don't deliver today",
    "don't send the old one, deliver tomorrow evening",
  ])
    assert.ok(!has(t, 'rto'), t);
  for (const t of ['இது எனக்கு இனிமே தேவைப்படாது', 'अब जरूरत नहीं है इसकी', "Pls don't deliver", "please don't send it"]) assert.ok(has(t, 'rto'), t);
});
test('"402, not 204" corrects the house number', () => {
  const fixed = (line1: string, said: string) => correctNames(said, { line1, landmark: null })?.line1 ?? swapInAddress(line1, said);
  assert.equal(fixed('फ्लैट 204, गुलमोहर हाइट्स', '204 नहीं 402 लिखिए, गलती हो गई'), 'फ्लैट 402, गुलमोहर हाइट्स');
  assert.equal(fixed('8-2-41, Road No 12', "it's 8-2-14 not 41, my mistake"), '8-2-14, Road No 12');
  assert.equal(fixed('8-2-41, Road No 12', "it's 14 not 41, my mistake"), '8-2-14, Road No 12');
  assert.equal(fixed('Flat 12, Hill Road', 'house 7 and 9'), null);
});
test('a phone number or "5 minutes" is no part of an address', async () => {
  const a = await chat({}, 'flat 12, Hill Road, 400050 near Mehboob Studio, the guard can call me on 9000000021', 'yes');
  assert.equal(a.sh.address.line1, 'flat 12, Hill Road');
  assert.notEqual(a.c.status, 'needs_ops');
  const b = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'near city hospital', 'give me 5 minutes, ok', 'yes');
  assert.doesNotMatch(b.sh.address.line1, /minutes/);
});
test('hours in words, the day before a named day, and a corrected day', () => {
  const at = (t: string, base?: string) => {
    const n = understandRules(t, NOW, base);
    return [n.date, n.slot];
  };
  assert.deepEqual(at('क्रिसमस से एक दिन पहले, शाम'), ['2026-12-24', 'evening']);
  assert.deepEqual(at('a day before christmas, morning'), ['2026-12-24', 'morning']);
  assert.deepEqual(at('kal dhai baje'), ['2026-12-23', 'afternoon']);
  assert.deepEqual(at('कल बारह से दो के बीच'), ['2026-12-23', 'afternoon']);
  assert.deepEqual(at('ऑफिस से छह बजे आता हूं, उसके बाद'), [null, 'evening']);
  assert.deepEqual(at('24ம் தேதி, 6.30க்கு மேல'), ['2026-12-24', 'evening']);
  assert.deepEqual(at('before 11 if possible, going out for christmas lunch after that'), [null, 'morning']);
  assert.deepEqual(at('tomorrow she is home till noon, so come by 10 or 11'), ['2026-12-23', 'morning']);
  assert.deepEqual(at('not 24, 23', '2026-12-24'), ['2026-12-23', null]);
  assert.deepEqual(at('Yes book 24 evening', '2026-12-24'), ['2026-12-24', 'evening']);
  assert.deepEqual(at('do din baad'), ['2026-12-24', null]);
});
test('asked for the address, a customer who only names the day again keeps the address on file', async () => {
  const r = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'tomorrow evening', 'tomorrow evening only', 'yes');
  assert.deepEqual(r.sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
});
test('a complaint about too many messages is a question first, not an opt-out', () => {
  for (const t of ['roz roz message aata hai aapka', 'रोज मैसेज आता है']) {
    assert.ok(!has(t, 'stop'), t);
    assert.ok(has(t, 'stop_maybe'), t);
  }
  assert.ok(has("kindly don't write to me again on this number", 'stop'));
});
test('the sixth blind set', async () => {
  for (const s of readFileSync('eval/blind6.jsonl', 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Sample)) {
    const r = await runSample(w, s);
    assert.ok(r.ok && r.langOk, `${s.conversation_id}: ${r.why}\n${r.log.join('\n')}`);
  }
});
test('no stray words are saved in an address', () => {
  const p = (t: string) => {
    const a = parseAddress(t, { force: !/\d/.test(t) });
    return [a.line1, a.landmark, a.pincode];
  };
  assert.deepEqual(p('New No 56, Old No 23, Kamaraj Street, West Mambalam, Chennai 600033. No landmark as such'), [
    'New No 56, Old No 23, Kamaraj Street, West Mambalam',
    undefined,
    '600033',
  ]);
  assert.deepEqual(p('aur suno address bhi galat likha hai. sahi wala hai Makan no 19, Ashok Rajpath road, 800014, Gol Ghar ke paas'), [
    'Makan no 19, Ashok Rajpath road',
    'Gol Ghar',
    '800014',
  ]);
  assert.deepEqual(p('அட்ரஸ் தப்பா இருக்கு. சரியானது 42, 9வது கிராஸ், ஜெயநகர் 560041, கணபதி பேக்கரி எதிரே'), [
    '42, 9வது கிராஸ், ஜெயநகர்',
    'கணபதி பேக்கரி',
    '560041',
  ]);
  assert.equal(p('Flat 1104, B wing, Palm Crest CHS, Khar West 400052. Landmark is the Union Bank ATM next door')[1], 'Union Bank ATM');
  for (const t of [
    'லேண்ட்மார்க் எதுவும் இல்ல',
    'landmark koi nahi hai',
    'no landmark nearby',
    'कोई लैंडमार्क नहीं है',
    'லேண்ட்மார்க் இல்லை',
    'there is no landmark',
  ]) {
    assert.ok(has(t, 'no_landmark'), t);
    assert.equal(p(t)[1], undefined, t);
    assert.equal(p(t)[0]?.match(/landmark|लैंडमार्क|லேண்ட்மார்க்/i) ?? null, null, t);
  }
});
test('"no landmark" in Tamil saves none', async () => {
  const r = await chat(
    { language: 'ta', reason_code: 'ADDRESS_ISSUE' },
    'எண் 7, மூன்றாவது குறுக்கு தெரு, அண்ணா நகர், 600040',
    'லேண்ட்மார்க் எதுவும் இல்ல',
    'ஆமா இதுதான் அட்ரஸ்',
  );
  assert.ok(!r.sh.address.landmark, r.sh.address.landmark);
  assert.equal(r.sh.address.pincode, '600040');
});
test('a landmark is optional: said in the same message, or not answered twice, the agent goes on', async () => {
  const a = await chat({ reason_code: 'ADDRESS_ISSUE' }, 'New No 56, Kamaraj Street, West Mambalam, 600033. No landmark as such', 'yes');
  assert.equal(a.sh.address.line1, 'New No 56, Kamaraj Street, West Mambalam');
  assert.ok(!a.sh.address.landmark);
  const b = await chat(
    { reason_code: 'ADDRESS_ISSUE' },
    'New No 56, Kamaraj Street, West Mambalam, 600033',
    'yes correct',
    'can i pay online',
    'yes',
  );
  assert.equal(b.sh.address.pincode, '600033');
});

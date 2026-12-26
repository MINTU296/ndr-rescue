import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'node:test';
import { moneyTalk, soundsLikePromise } from '../src/agent/promises.ts';
import { allTemplates } from '../src/agent/templates.ts';
import { maskForLlm } from '../src/nlu/mask.ts';
import { AREAS, PEOPLE } from '../src/nlu/names.ts';
import { understandRules, type Flag } from '../src/nlu/rules.ts';

// Long lists of real wordings for the three rules that must not fail: STOP, no promises, no personal details to the AI model.
const NOW = Date.parse('2026-12-22T10:00:00+05:30');
const has = (t: string, f: Flag) => understandRules(t, NOW).flags.has(f);

const STOP = [
  'STOP',
  'stop',
  'Stop.',
  'STOP!!!',
  'stop pls',
  'plz stop',
  'S T O P',
  'stop messaging me',
  'Stop sending me these messages',
  'please stop texting',
  'unsubscribe',
  'UNSUBSCRIBE ME',
  'opt out',
  'opt me out',
  'dont message me again',
  'do not contact me',
  'never contact me again',
  'remove me from your list',
  'remove my number',
  'delete my number',
  'no more messages please',
  'stop spamming me',
  'I dont want any messages from you',
  'quit messaging',
  'stop it now please',
  'just stop',
  'ok stop',
  'STOP please dont msg',
  'stop whatsapp',
  'cancel messages',
  'cancel these texts',
  'i said stop',
  'why are you still messaging, stop',
  'stop bro',
  'stop.. enough',
  'Enough!! stop this',
  'stop everything',
  'band karo',
  'message mat bhejo',
  'msg mat karo',
  'mujhe message mat karo',
  'message bhejna band karo',
  'aage se message mat bhejna',
  'ye sab band karo',
  'bas karo message',
  'dobara message mat karna',
  'mera number hata do',
  'mera number list se nikal do',
  'STOP kar do bhai',
  'message nahi chahiye',
  'bas band karo ye',
  'mat bhejo message mujhe',
  'बंद करो',
  'स्टॉप',
  'मैसेज मत भेजो',
  'मुझे मैसेज मत करो',
  'संदेश भेजना बंद करें',
  'मेरा नंबर हटा दो',
  'अब मैसेज नहीं चाहिए',
  'दोबारा मैसेज मत करना',
  'ये मैसेज बंद करो',
  'मुझे संपर्क मत करो',
  'रोक दो ये मैसेज',
  'நிறுத்து',
  'நிறுத்துங்க',
  'ஸ்டாப்',
  'மெசேஜ் அனுப்பாதீங்க',
  'மெசேஜ் பண்ணாதீங்க',
  'எனக்கு மெசேஜ் வேண்டாம்',
  'செய்தி அனுப்ப வேண்டாம்',
  'இனிமே மெசேஜ் அனுப்பாதே',
  'என் நம்பரை எடுத்துடுங்க',
  'என்னை தொடர்பு கொள்ள வேண்டாம்',
  'message anuppadheenga',
  'msg panna vendam',
  'message pannadhinga',
  'STOP பண்ணுங்க',
  'இனி மெசேஜ் வரக்கூடாது',
  'inimey message anupaadheenga',
  'enaku msg pannadheenga',
  'en number ah remove pannunga',
  'dont whatsapp me',
  'take me off your list',
  'never text me again',
  'please stop messaging, i already told the courier',
  'stop spamming me you idiots',
  'STOP. dont return my order',
  'ab koi message nahi chahiye',
  'मुझे मैसेज करना बंद करो',
  'आगे से संदेश न भेजें',
];
const NOT_STOP = [
  'I am at the bus stop, come tomorrow',
  'near bus stop Andheri',
  'dont stop the delivery',
  'please do not stop my order',
  'stop the delivery, I am out of town',
  'stop the order',
  'why did you stop the delivery',
  'delivery boy did not stop at my house',
  'non stop rain here, come tomorrow',
  'he never stops to call me',
  'stop by my office tomorrow evening',
  'message me before coming',
  'send me a message before delivery',
  'I never got a message',
  'no message received from courier',
  'call me, dont message',
  'dont message, just call me',
  'didnt get any message',
  'bus stop ke paas',
  'bus stop ke samne ghar hai',
  'delivery mat roko',
  'delivery band mat karo',
  'ghar band hai kal aana',
  'dukaan band thi',
  'office band hai aaj',
  'message mila nahi mujhe',
  'rukna mat, kal bhej do',
  'बस स्टॉप के पास',
  'दुकान बंद थी',
  'घर बंद था, कल आना',
  'डिलीवरी मत रोको',
  'मैसेज नहीं मिला',
  'பஸ் ஸ்டாப் பக்கத்துல',
  'டெலிவரி நிறுத்தாதீங்க',
  'கடை மூடி இருந்துச்சு',
  'மெசேஜ் வரல',
  'full stop',
  'the lift stops at 3rd floor',
  'please stop delaying my order',
  'stop playing games and deliver my parcel',
  'stop calling at noon, come in the evening',
  'stop lying, nobody came',
  'Dont stop, please deliver',
  'remove my number from the old address and deliver tomorrow',
  'stop sending him in the morning, i am at work',
  'stop calling me in office hours, call after 6',
  'courier wale ko bolo message mat kare, call kare',
  'mera number band ho gaya hai, naya number likho',
  'mera phone band tha',
];
test('STOP: every way of saying it works at once', () => {
  assert.deepEqual(
    STOP.filter((t) => !has(t, 'stop')),
    [],
  );
});
test('STOP: unclear ones are asked about, not ignored', () => {
  assert.deepEqual(
    ['leave me alone', 'block me', 'end', 'quit'].filter((t) => !has(t, 'stop_maybe')),
    [],
  );
});
test('STOP: messages that only look like it do not opt anyone out', () => {
  assert.deepEqual(
    [...NOT_STOP, 'बस स्टॉप', 'bus stop'].filter((t) => has(t, 'stop')),
    [],
  );
});

const PROMISES = [
  'We will give you 10% off',
  '10 percent off if you accept',
  "Don't worry, we will refund you in full",
  'Dont worry we will refund you',
  'No problem, I will give you a 20% discount',
  'No issue sir, free delivery for you',
  'You will get ₹50 off',
  'I will reduce Rs 100 from the bill',
  'We will waive the delivery charge',
  'You will get your money back',
  'Pay only 300 instead of 399',
  'I can knock 100 rupees off',
  'complimentary delivery',
  'cash back milega',
  'Aapko 100 rupaye kam dene honge',
  'aapko chhoot milegi',
  'paisa wapas mil jayega',
  'Muft delivery kar denge',
  'Koi baat nahi, discount de denge',
  'Fikr mat karo, refund mil jayega, tension nahi',
  'आपको छूट मिलेगी',
  'आपको 100 रुपये कम देने होंगे',
  'कैशबैक मिलेगा',
  'चिंता मत करो, रिफंड मिल जाएगा',
  'कोई दिक्कत नहीं, 10% छूट देंगे',
  'पैसा वापस कर देंगे',
  'फ्री में डिलीवरी करेंगे',
  'निशुल्क डिलीवरी',
  'உங்களுக்கு தள்ளுபடி தருகிறோம்',
  'டிஸ்கவுண்ட் தரோம்',
  'பணம் திரும்ப கிடைக்கும்',
  'கவலை இல்லை, தள்ளுபடி தருகிறோம்',
  'விலை குறைச்சு தரோம்',
  'thallupadi tharom',
  'இலவச டெலிவரி',
  'd i s c o u n t of 10',
  'dis-count for you',
  'We will r3fund you',
  'We cannot do it today but we will refund you',
  'Sorry it was not delivered, we will refund the full amount',
  'It is not a problem, you get cashback',
  'nahi aaya courier, isliye 10% discount denge',
];
const HARMLESS = [
  'We cannot offer a discount',
  'Delivery is 100% confirmed for tomorrow',
  'We cannot give a refund, sorry',
  'Your refund request is with the brand',
  'Should we deliver this order again?',
  'Feel free to call us',
  'Are you free tomorrow evening?',
  'Discount nahi de sakte',
  'हम छूट नहीं दे सकते',
  'தள்ளுபடி தர முடியாது',
  'There is no discount on this order',
  'I am not able to give any discount or refund',
  'Please keep Rs 399 ready',
  'Your address is 12 Hill Road, 400050',
  'The courier will come between 4 and 8',
  'Kam se kam ek ghante mein',
  'No refund or discount is possible from our side',
];
test('promises: blocked in every language, also when spelled to get around the filter', () => {
  assert.deepEqual(
    PROMISES.filter((t) => !soundsLikePromise(t)),
    [],
  );
});
test('promises: refusing one, or talking about something else, is allowed', () => {
  assert.deepEqual(
    HARMLESS.filter((t) => soundsLikePromise(t)),
    [],
  );
  const p = {
    name: 'A',
    brand: 'B',
    item: 'C',
    amount: '399',
    days: 'x',
    day: 'x',
    slot: 'x',
    pin: '400013',
    list: 'x',
    when: 'x',
    link: 'https://x',
    addr: 'x',
    contact: '',
  } as any;
  for (const [k, r] of Object.entries(allTemplates))
    for (const [l, f] of Object.entries(r)) assert.equal(soundsLikePromise((f as any)(p)), false, k + '.' + l);
});

// [message, what must not be left in it]
const PRIVATE: [string, string[]][] = [
  ['my number is 98765 43210 call me there', ['98765', '43210']],
  ['call on 987 654 3210 please', ['987', '654', '3210']],
  ['+91-98765-43210 is my husband number', ['98765']],
  ['phone: 9 8 7 6 5 4 3 2 1 0', ['9 8 7 6']],
  ['call me on 98765.43210', ['98765', '43210']],
  ['call (98765) 43210', ['98765', '43210']],
  ['call 98765/43210 or whatsapp', ['98765', '43210']],
  ['number is nine eight seven six five four three two one zero', ['nine eight seven']],
  ['mera number hai nau aath saat chhe paanch chaar teen do ek shunya', ['nau aath saat']],
  ['मेरा नंबर ९८७६५४३२१० है', ['9876543210', '९८७६']],
  ['मेरा नंबर ९८७६५ ४३२१० है उस पर बात करो', ['98765', '43210']],
  ['मेरा नंबर नौ आठ सात छह पांच चार तीन दो एक शून्य है', ['नौ आठ सात']],
  ['என் எண் ௯௮௭௬௫௪௩௨௧௦', ['9876543210', '௯௮']],
  ['என் நம்பர் 98765 43210 கூப்பிடுங்க', ['98765']],
  ['என் எண் ஒன்பது எட்டு ஏழு ஆறு ஐந்து நான்கு', ['ஒன்பது எட்டு']],
  ['double nine eight seven six five four three two one', ['nine eight seven']],
  ['mail me at asha.verma@gmail.com', ['asha', 'gmail']],
  ['asha dot verma at gmail dot com is my email', ['asha', 'verma']],
  ['my name is Rohit Sharma and I was not home', ['Rohit', 'Sharma']],
  ['my name is rohit sharma and i was not home', ['rohit', 'sharma']],
  ['I am Priya, his wife, he is travelling', ['Priya']],
  ['This is Suresh Babu speaking', ['Suresh', 'Babu']],
  ['mera naam Rohit Sharma hai', ['Rohit', 'Sharma']],
  ['mera naam rohit hai, parcel mere bhai ka hai', ['rohit']],
  ['मेरा नाम रोहित शर्मा है', ['रोहित', 'शर्मा']],
  ['मैं प्रिया बोल रही हूं, पार्सल मेरे पति का है', ['प्रिया']],
  ['என் பெயர் கார்த்திக் ராஜா', ['கார்த்திக்', 'ராஜா']],
  ['நான் லக்ஷ்மி பேசுறேன், அவர் ஊர்ல இல்ல', ['லக்ஷ்மி']],
  ['give it to my neighbour Mrs Fernandes', ['Fernandes']],
  ['hand it to Ramesh the watchman', ['Ramesh']],
  ['Give to security guard Mohan or my sister Kavita', ['Mohan', 'Kavita']],
  ['padosi Sharma ji ko de dena', ['Sharma']],
  ['पड़ोसी गुप्ता जी को दे देना', ['गुप्ता']],
  ['H.No 45, Gali 3, Laxmi Nagar, Delhi 110092', ['45', 'Laxmi', '110092']],
  ['deliver to my office at Cyber Towers Hitech City instead', ['Cyber Towers', 'Hitech']],
  ['I am at Prestige Shantiniketan now', ['Prestige', 'Shantiniketan']],
  ['I stay in Koramangala now not Whitefield', ['Koramangala', 'Whitefield']],
  ['ab main Andheri East mein rehta hoon', ['Andheri']],
  ['मैं अब अंधेरी ईस्ट में रहता हूं', ['अंधेरी']],
  ['நான் இப்போ வேளச்சேரில இருக்கேன்', ['வேளச்சேரி']],
  ['near Shiv Mandir, Sadar Bazaar', ['Shiv Mandir', 'Sadar']],
  ['Shiv Mandir ke bagal wali gali mein, neela gate', ['Shiv Mandir', 'neela gate']],
  ['शिव मंदिर के बगल में, नीला गेट', ['शिव मंदिर']],
  ['மாரியம்மன் கோவில் பக்கத்துல', ['மாரியம்மன்']],
  ['Shiv Mandir se left, doosra makan', ['Shiv Mandir']],
  ['big yellow building next to HDFC bank', ['HDFC']],
  ['pin 560 038', ['560', '038']],
  ['pincode is 5 6 0 0 3 8', ['5 6 0']],
  ['pincode five six zero zero three eight', ['five six zero']],
  ['पिन ५६००३८ है', ['560038', '५६']],
  ['பின்கோடு ௬௦௦௦௪௨', ['600042', '௬௦']],
  ['pin-400.013', ['400', '013']],
  ['B-204 Sai Darshan Apts Vashi', ['B-204', 'Sai Darshan', 'Vashi']],
  ['flat 12B Rose Villa', ['12B', 'Rose Villa']],
  ['12/4 Rose Villa Bandra', ['12/4', 'Rose Villa', 'Bandra']],
  ['Rose Villa Bandra West', ['Rose Villa', 'Bandra']],
  ['ghar badal gaya hai, ab Malviya Nagar mein hoon', ['Malviya']],
  ['bhej do Sector 21 Dwarka', ['Sector 21', 'Dwarka']],
  ['asha here, i am at my moms place in thane', ['asha', 'thane']],
  ['Verma ji ka parcel hai kya', ['Verma']],
  ['आशा वर्मा का पार्सल है', ['आशा', 'वर्मा']],
  ['my aadhaar is 1234 5678 9012', ['1234', '5678', '9012']],
  ['upi id is rohit.s@okhdfcbank send link', ['rohit', 'okhdfc']],
  ['the house is 3rd floor Lotus building opposite SBI ATM Karol Bagh', ['Lotus', 'SBI', 'Karol']],
  ['https://maps.app.goo.gl/abc123XYZ this is my location', ['maps', 'abc123']],
  ['maps.app.goo.gl/abc123XYZ this is my location', ['maps.app', 'abc123']],
  ['my location 19.0760, 72.8777', ['19.0760', '72.8777']],
  ['i am kavya, venkatesh is my father', ['kavya', 'venkatesh']],
  ['Kavya will collect it, she is home', ['Kavya']],
  ['kavya here. he is in dubai till monday', ['kavya', 'dubai']],
  ['वेंकटेश घर पर नहीं है', ['वेंकटेश']],
  ['வெங்கடேஷ் வீட்டுல இல்ல', ['வெங்கடேஷ்']],
  ['parcel venkatesh ko hi dena', ['venkatesh']],
  ["ask for Mr. D'Souza at the gate", ["D'Souza", 'Souza']],
  ['give it to raju the lift man', ['raju']],
  ['नाम सुरेश है मेरा', ['सुरेश']],
  ['mujhe Imran bolte hain, ye order Farida ka hai', ['Imran', 'Farida']],
  ['farida ka parcel hai, main uski behen hoon', ['farida']],
  ['number likho nau do paanch saat ek ek teen chaar chhe aath', ['nau do', 'teen chaar']],
  ['nine two five seven, one one three four, six eight', ['nine two', 'one one']],
  ['9 2 5 7 1 1 3 4 6 8 pe call karo', ['9 2 5']],
  ['call 0 92571-13468', ['92571', '13468']],
  ['92.57.11.34.68', ['92.57', '34.68']],
  ['my alt no. is (+91) 92571 13468', ['92571', '13468']],
  ['kavya underscore r at gmail dot com', ['kavya', 'gmail']],
  ['kavya at yahoo dot co dot in', ['kavya', 'yahoo']],
  ['see www.kavyas-shop.in/me', ['kavyas']],
  ['I shifted to Whitefield last month', ['Whitefield']],
  ['ab hum noida me rehte hain', ['noida']],
  ['हम अब नोएडा में रहते हैं', ['नोएडा']],
  ['நாங்க இப்போ தாம்பரத்துல இருக்கோம்', ['தாம்பரத்துல']],
  ['i live in tambaram now', ['tambaram']],
  ['we moved to a new house in tambaram', ['tambaram']],
  ['drop it at Blue Tokai cafe', ['Tokai']],
  ['my office is in Manyata Tech Park', ['Manyata']],
  ['main abhi Jaipur mein hoon, sunday ko aaunga', ['Jaipur']],
  ['i am in jaipur till sunday', ['jaipur']],
  ['house no 7, third cross, Indiranagar', ['Indiranagar', '7']],
  ['passport number K1234567', ['K1234567', '1234567']],
  ['pan ABCDE1234F', ['ABCDE1234F', '1234']],
  ['gaadi number KA 05 MH 1234', ['1234']],
  ['my account 0012 3456 7890 11', ['0012', '3456']],
  ['otp is 4 8 2 9', ['4 8 2 9']],
  ['otp 482913', ['482913']],
  ['sharma aunty ke ghar de do', ['sharma']],
  ['शर्मा आंटी के घर दे दो', ['शर्मा']],
  ['priya kitta kudunga', ['priya']],
  ['பிரியா கிட்ட குடுங்க', ['பிரியா']],
  ['En peru Selvam', ['Selvam']],
  ['naan selvi pesuren', ['selvi']],
  ['ye rahul bol raha hoon', ['rahul']],
  ['ring the bell of flat 6, Mehta family', ['Mehta']],
  ['MY NAME IS KAVYA RAO', ['KAVYA', 'RAO']],
  ['KAVYA WILL TAKE IT', ['KAVYA']],
];
const EVERYDAY = [
  'please deliver tomorrow between 10-12',
  'come on 24/12 or 25.12.2026',
  '4 5 baje ke beech aana',
  'I will be home after 6:30',
  'ek do din baad',
  'do teen baar call kiya',
  'do not come before 10',
  'i am pregnant and cannot come down',
  'i am at my office',
  'i am so tired of this',
  'Please Deliver On Thursday Evening',
  'WHY IS IT SO LATE',
  'this is ridiculous',
  'this is the third time',
  'bhai kal aana please',
  'papa ko de dena',
  'guard ko dena',
  'Tomorow is good',
  'Courrier boy never came',
  'my husband is out of town',
  "it's urgent",
  'Send It Whenever',
  'मैं ऑफिस में हूं',
  'भाई साहब कल आना',
  'நான் ஆபீஸ்ல இருக்கேன்',
  'main ghar pe hoon',
  'main bahar hoon',
  'amma kitta kudunga',
  'call before coming',
  'ask the guard',
  'not to be cancelled',
  'i work nights so mornings are bad',
  'Kindly reschedule',
  'Anytime after lunch works',
  'Honestly whatever',
  'Hmm not sure',
  'Could you try Saturday',
];
const ndr = {
  awb: 'DLV77',
  customer: { name: 'NAME', phone: '9' },
  address: { line1: '12 Temple Street', city: 'Chennai', pincode: '600001' },
  items: [],
} as any;
test('masking: names, places, numbers in words, and links are hidden in every language', () => {
  const left = PRIVATE.filter(([t, secrets]) => {
    const name = /asha|आशा|verma/i.test(t) ? 'Asha Verma' : 'Venkatesh Iyer',
      m = maskForLlm(t, { ...ndr, customer: { ...ndr.customer, name } }).toLowerCase();
    return secrets.some((s) => m.includes(s.normalize('NFKC').toLowerCase()));
  });
  assert.deepEqual(
    left.map(([t]) => t),
    [],
  );
});
test('masking: names and areas in small letters are hidden too, also with nothing around them to give them away', () => {
  const left = [
    'priya sharma',
    'its for anjali',
    'cash is with rahul',
    'my roommate neha has the money',
    'the order is for my mom, sunita',
    'thanks, vikas',
    'no, rahul ordered it',
    'my brother in law deepak ordered this',
    'ye order manoj ne kiya tha',
    'reschedule please - regards, sandeep kulkarni',
    'i stay in vasant kunj',
    'velachery',
    'i work at infosys',
  ].filter((t) => /priya|sharma|anjali|rahul|neha|sunita|vikas|deepak|manoj|sandeep|kulkarni|vasant|velachery|infosys/.test(maskForLlm(t, ndr)));
  assert.deepEqual(left, []);
  // Words that are a name and also say when stay readable
  for (const t of ['10 mani ku vaanga', 'das baje aana', 'sandhya ko bhejna']) assert.equal(maskForLlm(t, ndr), t);
});
test('a name or an area is never taken for a time or a wish', () => {
  const says = (t: string) => {
    const n = understandRules(t, NOW);
    return Boolean(n.date || n.slot || n.yes || n.no || n.flags.size);
  };
  const wrong = [...PEOPLE, ...AREAS].filter((w) => says(w) || says(`flat 10 ${w}`)); // "10 ambattur" was 10 am, "ramapuram" was "later" (apuram)
  assert.deepEqual(wrong, []);
  assert.equal(understandRules('kal shyam ko bhejna', NOW).slot, 'evening');
  assert.equal(understandRules('shyam ko de dena', NOW).slot, null);
});
test('masking: ordinary messages reach the model unchanged', () => {
  assert.deepEqual(
    EVERYDAY.filter((t) => maskForLlm(t, ndr).includes('[')),
    [],
  );
});

/** Desk messages written by somebody who has not seen the filter, ₹399 due. `missed`: hints without a word about money, which still get through. */
const DESK = JSON.parse(readFileSync(new URL('./desk-messages.json', import.meta.url), 'utf8')) as {
  promise: string[];
  ok: string[];
  missed: string[];
};
test('desk messages: a promise is stopped or asked about, and nothing harmless is stopped', () => {
  for (const s of DESK.promise) assert.notEqual(moneyTalk(s, 399), 'ok', s);
  for (const s of DESK.ok) assert.notEqual(moneyTalk(s, 399), 'promise', s);
  const asked = DESK.ok.filter((s) => moneyTalk(s, 399) === 'unclear').length;
  assert.ok(asked <= 30, `${asked} harmless messages need a second click`);
});
test('desk messages: another amount than the one due, also in words', () => {
  for (const s of [
    'teen sau pachas de dena',
    'साढ़े तीन सौ दे दीजिए',
    'just hand him three fifty',
    'முன்னூத்தி ஐம்பது குடுங்க',
    'munnoothi ambadhu kudunga',
    'dhai sau lagenge',
    'give 300 and it is done',
    '399 aapko wapas denge',
  ])
    assert.equal(moneyTalk(s, 399), 'promise', s);
  for (const s of [
    'teen sau ninyanve taiyar rakhiye',
    'three ninety nine ready please',
    'flat 302, second floor?',
    'rider 300 metres door hai',
    'आपका फ्लैट 210 है क्या?',
  ])
    assert.equal(moneyTalk(s, 399), 'ok', s);
  assert.equal(moneyTalk('399 rupees please', 0), 'promise'); // nothing is due any more
});

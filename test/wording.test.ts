import assert from 'node:assert/strict';
import { test } from 'node:test';
import { fixHouseNumber, parseAddress } from '../src/nlu/address.ts';
import { understandRules, type Flag } from '../src/nlu/rules.ts';
import { parseWhen } from '../src/nlu/when.ts';

// Different wordings of the mistakes the third blind set showed, and look-alikes that must not trigger the same rules.
const NOW = Date.parse('2026-12-22T10:00:00+05:30'); // a Tuesday
const A = (t: string, line1?: string, landmark?: string, pincode?: string) => {
  const a = parseAddress(t);
  assert.deepEqual([a.line1, a.landmark, a.pincode], [line1, landmark, pincode], t);
};
const W = (t: string, day: string | null, slot: string | null) => {
  const w = parseWhen(t, NOW);
  assert.deepEqual([w.date, w.slot], [day && '2026-12-' + day, slot], t);
};
const F = (t: string, flag: Flag, on = true) => assert.equal(understandRules(t, NOW).flags.has(flag), on, `${t} [${flag}]`);
const no = (t: string) => {
  const a = parseAddress(t);
  assert.deepEqual([a.line1, a.landmark], [undefined, undefined], t);
};

test('addresses: labels, talk around them, and landmarks before or after the place', () => {
  A('Flat 9, Park Street, landmark: City Mall, 700019', 'Flat 9, Park Street', 'City Mall', '700019');
  A('Address: 14/2 Gandhi Road, Landmark - Old Church, Pincode: 600028', '14/2 Gandhi Road', 'Old Church', '600028');
  A('sahi address likhiye: H-45, Lajpat Nagar, landmark: metro gate 3, pin: 110024', 'H-45, Lajpat Nagar', 'metro gate 3', '110024');
  A('new one: 7B, Rose Villa, near Lake, 400053', '7B, Rose Villa', 'Lake', '400053');
  A('naya wala note karo: 22, Shiv Colony, mandir ke paas, 302017', '22, Shiv Colony', 'mandir', '302017');
  A('Flat no: 302, Sai Residency, near SBI, 560037', 'Flat no: 302, Sai Residency', 'SBI', '560037');
  A('सही पता लिखिए: मकान 45, शिव कॉलोनी, लैंडमार्क: पानी की टंकी, 226010', 'मकान 45, शिव कॉलोनी', 'पानी की टंकी', '226010');
  A('புது முகவரி: எண் 8, காந்தி தெரு, அடையாளம்: பிள்ளையார் கோவில், 600017', 'எண் 8, காந்தி தெரு', 'பிள்ளையார் கோவில்', '600017');
  A('B-9, Nehru Nagar me rehta hu, SBI ke paas, 226016', 'B-9, Nehru Nagar', 'SBI', '226016');
  A('House 12, Civil Lines pe ghar hai mera. gurudwara ke samne. 226001', 'House 12, Civil Lines', 'gurudwara', '226001');
  A('मकान 7, राजेंद्र नगर में रहते हैं, स्कूल के सामने, 800016', 'मकान 7, राजेंद्र नगर', 'स्कूल', '800016');
  A('15 Lake Road is my address, near Shell pump, 560034', '15 Lake Road', 'Shell pump', '560034');
  A('12-A, Station Road par hi hai, 302006', '12-A, Station Road', undefined, '302006');
  A('எண் 3, அண்ணா சாலை, பஸ் ஸ்டாண்ட் பக்கத்துல, 600002', 'எண் 3, அண்ணா சாலை', 'பஸ் ஸ்டாண்ட்', '600002');
  A('பிளாட் 2A, ராஜா தெரு. பின்கோடு 641012. எதிர்ல ஆவின் பூத் இருக்கு', 'பிளாட் 2A, ராஜா தெரு', 'ஆவின் பூத்', '641012');
  A('எண் 21, காமராஜ் நகர், தியேட்டர் பின்னாடி, 641004', 'எண் 21, காமராஜ் நகர்', 'தியேட்டர்', '641004');
  A('Plot 8, Ashok Vihar. pin 302012. paas mein Reliance Fresh hai', 'Plot 8, Ashok Vihar', 'Reliance Fresh', '302012');
  A('मकान 3, गांधी मार्ग, पास में पोस्ट ऑफिस है, 302015', 'मकान 3, गांधी मार्ग', 'पोस्ट ऑफिस', '302015');
  A('Flat 5, Hill View, 5th Cross. 560078. opposite HP petrol pump', 'Flat 5, Hill View, 5th Cross', 'HP petrol pump', '560078');
  A('ரயில்வே கேட் பக்கத்துல', undefined, 'ரயில்வே கேட்', undefined);
});
test('talk that only looks like an address or landmark is not one', () => {
  for (const t of [
    'உங்க ஆபீஸ்ல யாராவது மனுஷங்க கிட்ட பேசணும்',
    'manager kitta pesanum',
    'என் கிட்ட காசு இல்ல',
    'என்கிட்ட கேஷ் இருக்கு',
    'டெலிவரி பாய் கிட்ட சொல்லுங்க',
    'அம்மா கிட்ட கொடுங்க',
    'மாலை 6 மணிக்கு முன்னாடி வாங்க',
    'வர்றதுக்கு முன்னாடி கால் பண்ணுங்க',
    'மதியத்துக்கு முன்னால் வாங்க',
    'ரெண்டு நாள் முன்னாடி வந்தாங்க',
    'paas mein cash hai',
    'abhi paas paise nahi hai',
    'mere paas cash hai',
    'मेरे पास कैश है',
    'पास में पैसे हैं',
    'पास कैश नहीं है',
    'saamne wala ghar hai',
    'kal shaam ko ghar pe hai',
    'नेबर कितना पक்கம்',
  ])
    no(t);
});
test('dates: a day counted from another day, named holidays, and corrections', () => {
  W('not friday, one day before that, morning', '24', 'morning');
  W('friday nahi, usse ek din pehle shaam ko', '24', 'evening');
  W('शुक्रवार नहीं, एक दिन पहले, सुबह', '24', 'morning');
  W('வெள்ளி வேண்டாம், அதுக்கு முந்தின நாள் காலை', '24', 'morning');
  W('not wednesday, the day after that, evening', '24', 'evening');
  W('thursday nahi, uske agle din dopahar', '25', 'afternoon');
  W('not thursday, the next day at 11', '25', 'morning');
  W('christmas day 6pm', '25', 'evening');
  W('Xmas morning', '25', 'morning');
  W('क्रिसमस वाले दिन शाम', '25', 'evening');
  W('கிறிஸ்துமஸ் அன்னைக்கு காலை', '25', 'morning');
  W('christmas eve afternoon', '24', 'afternoon');
  W('merry christmas, tomorrow evening', '23', 'evening');
  W('happy new year', null, null);
  W('after christmas', null, null);
  W('kal dopahar ya... nahi ruko shaam', '23', 'evening');
  W('tomorrow morning or no wait, evening', '23', 'evening');
  W('நாளை காலை அல்லது இல்ல இல்ல மாலை', '23', 'evening');
  W('tomorrow morning or evening', '23', 'morning');
  W('kal ya parso subah', '23', 'morning');
  W('कल सुबह या दोपहर, कोई दिक्कत नहीं', '23', 'morning');
  W('1 din baad shaam', '23', 'evening');
  W('courier ek din pehle aaya tha', null, null);
  W('kal bhejna, ek din pehle call kar dena', '23', null);
  W('deliver on friday, call me one day before', '25', null);
  W('friday evening, inform a day before', '25', 'evening');
  W('thursday shaam, ek din pehle bata dena', '24', 'evening');
  W('no, tomorrow or friday evening', '23', 'evening');
  W('tomorrow or the next day, morning', '23', 'morning');
  W('kal ya uske agle din shaam', '23', 'evening');
  W('new year ke baad', null, null);
  W('christmas se pehle, 24 ko subah', '24', 'morning');
  W('tomorrow, next day also ok, evening', '24', 'evening');
  W('wait, tomorrow morning or evening', '23', 'morning');
});
test('payment apps, "already received" and "no more messages" in every language', () => {
  for (const t of [
    'फ़ोनपे कर दूं?',
    'गूगल पे से दे दूँगा',
    'पेटीएम चलेगा',
    'यूपीआई से कर देता हूँ',
    'ஃபோன்பே பண்ணலாமா',
    'கூகுள் பே அனுப்பறேன்',
    'ஜிபே பண்றேன்',
    'phonepe kar du?',
    'பேடிஎம் ஓகே',
  ])
    F(t, 'prepaid');
  F('यूपीआई नहीं चलता', 'prepaid', false);
  F('ஜிபே வேண்டாம்', 'prepaid', false);
  for (const t of [
    'पार्सल कल ही मिल गया था',
    'kal hi mil gaya tha parcel',
    'I got it yesterday itself',
    'parcel aaj subah mil gaya',
    'நேத்தே பார்சல் வந்துடுச்சு',
    'நேற்றே கிடைச்சிருச்சு',
    'already got the parcel yesterday',
  ])
    F(t, 'received');
  for (const t of ['पार्सल कल नहीं मिला था', 'parcel abhi tak nahi mila', 'பார்சல் இன்னும் வரல', 'kab mil jayega', 'I did not get it yesterday'])
    F(t, 'received', false);
  for (const t of [
    'மெசேஜ் வரக்கூடாது இனிமே',
    'இனி எனக்கு மெசேஜ் வர வேண்டாம்',
    'லிஸ்ட்ல இருந்து என் பேரை எடுத்துடுங்க',
    'list se mera naam hata do',
    'मुझे लिस्ट से हटा दो',
    'aage se msg nahi aana chahiye',
    'आगे से मैसेज नहीं आना चाहिए',
    'dont want to see any more msgs from you',
  ])
    F(t, 'stop');
  for (const t of ['மெசேஜ் வரல', 'order list se ye item hata do', 'koi message nahi aaya tha', 'मुझे कोई मैसेज नहीं आया', 'பார்சல் வரக்கூடாது'])
    F(t, 'stop', false);
  F('kab mil jayega parcel', 'received', false);
  F('mujhe kal message mil gaya tha, parcel nahi mila', 'received', false);
  F('kal mil jaye to accha', 'received', false);
  F('call mil gaya tha kal', 'received', false);
  F('I got your message yesterday', 'received', false);
  F('msg kal mil gaya tha, parcel kal bhejo', 'received', false);
  F('list se wo item hata do', 'stop', false);
  F('இந்த பொருளை லிஸ்ட்ல இருந்து எடுத்துடுங்க', 'stop', false);
  F('டெலிவரி மெசேஜ் வரவில்லை', 'stop', false);
  F('मैसेज नहीं आया', 'stop', false);
  F('OTP message nahi aana chahiye tha kya', 'stop', false);
  F('फोन पे बात करो', 'prepaid', false);
  F('phone pe call karo', 'prepaid', false);
  F('போன் பேசுங்க', 'prepaid', false);
  F('फोन पे बताना', 'prepaid', false);
});

// The causes behind the fourth blind set's misses, in new wordings.
test('hours: the time of day said next to an hour counts, and an hour about a bank or a school is not the delivery', () => {
  W('make it evening, my office closes at 5', null, 'evening');
  W('kal shaam ko, subah school 8 baje shuru hota hai', '23', 'evening');
  W('कल शाम को, सुबह 9 बजे ऑफिस शुरू होता है', '23', 'evening');
  W('parso 3 baje, subah nahi', '24', 'afternoon');
  W('kal 10 baje subah', '23', 'morning');
  W('நாளைக்கு மதியம் 2 மணிக்கு, காலை வேண்டாம்', '23', 'afternoon');
  W('office at 9 so come tomorrow after 6', '23', 'evening');
  W('I reach home at 7, come then tomorrow', '23', 'evening');
});
test('corrections that start with "no" change the slot, they do not remove it', () => {
  W('no make it day after tomorrow', '24', null);
  W('no tomorrow evening', '23', 'evening');
  W('no one home tomorrow, come friday', '25', null);
  W('no morning please', null, null);
  W('not tomorrow', null, null);
});
test('addresses: talk before, between and after the parts is left out', () => {
  A('oops wrong pin there. it is Flat 7, Om Sai Tower, Baner Road near Croma, 411045', 'Flat 7, Om Sai Tower, Baner Road', 'Croma', '411045');
  A('हम रहते हैं मालवीय नगर में, मकान 14, हनुमान मंदिर के सामने, 302017', 'मालवीय नगर, मकान 14', 'हनुमान मंदिर', '302017');
  A('we moved last week. new house is 45/2 Lake Road, Kolathur, opp. SBI, 600099', '45/2 Lake Road, Kolathur', 'SBI', '600099');
  A('St. Mary Road, House no. 5, opp. St. Thomas Church, 600016', 'St. Mary Road, House no. 5', 'St. Thomas Church', '600016');
  A('என் வீடு பஸ் ஸ்டாண்ட் எதிரில். எண் 4, காந்தி தெரு, 641012', 'எண் 4, காந்தி தெரு', 'பஸ் ஸ்டாண்ட்', '641012');
  A('pin 110091 wait 110092 hai', undefined, undefined, '110092');
  no('main ghar pe hoon');
});
test('pincodes: the one the customer rules out is not used', () => {
  A('sorry pincode is 400028 not 400014', undefined, undefined, '400028');
  A('400013 nahi 400021 hoga', undefined, undefined, '400021');
  assert.equal(parseAddress('400013 galat pincode hai').pinWrong, true);
});
test('a house number is added, or changed, without touching the street number', () => {
  const H = (line1: string, said: string, want: string | null) => assert.equal(fixHouseNumber(line1, said), want, said);
  H('Sri Nilaya, Street No 8, Dilsukhnagar', 'door no is 16-11-511', '16-11-511, Sri Nilaya, Street No 8, Dilsukhnagar');
  H('Vijay Block, Laxmi Nagar', 'ghar ka number D-57', 'D-57, Vijay Block, Laxmi Nagar');
  H('flat 4, 3rd main, Jayanagar', 'flat no 6', 'flat 6, 3rd main, Jayanagar');
  H('22 Lake Road', 'flat 5', 'flat 5, 22 Lake Road');
  H('Green Villa', 'near temple', null);
});

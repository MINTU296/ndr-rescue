import type { Address, Slot } from '../tms/client.ts';
import { clean, type Lang } from '../nlu/text.ts';
import { weekday } from '../nlu/when.ts';

// Every sentence the agent can say. The LLM never writes to customers, so it cannot promise anything.
export const DAYS: Record<Lang, string[]> = {
  en: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hinglish: ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'],
  hi: ['रविवार', 'सोमवार', 'मंगलवार', 'बुधवार', 'गुरुवार', 'शुक्रवार', 'शनिवार'],
  ta: ['ஞாயிறு', 'திங்கள்', 'செவ்வாய்', 'புதன்', 'வியாழன்', 'வெள்ளி', 'சனி'],
};
const EN_M = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export const MONTHS: Record<Lang, string[]> = {
  en: EN_M,
  hinglish: EN_M,
  hi: ['जनवरी', 'फ़रवरी', 'मार्च', 'अप्रैल', 'मई', 'जून', 'जुलाई', 'अगस्त', 'सितंबर', 'अक्टूबर', 'नवंबर', 'दिसंबर'],
  ta: ['ஜனவரி', 'பிப்ரவரி', 'மார்ச்', 'ஏப்ரல்', 'மே', 'ஜூன்', 'ஜூலை', 'ஆகஸ்ட்', 'செப்டம்பர்', 'அக்டோபர்', 'நவம்பர்', 'டிசம்பர்'],
};
const SLOTS: Record<Lang, Record<Slot, string>> = {
  en: { morning: 'morning', afternoon: 'afternoon', evening: 'evening' },
  hinglish: { morning: 'subah', afternoon: 'dopahar', evening: 'shaam' },
  hi: { morning: 'सुबह', afternoon: 'दोपहर', evening: 'शाम' },
  ta: { morning: 'காலை', afternoon: 'மதியம்', evening: 'மாலை' },
};
export const day = (l: Lang, iso: string) => `${DAYS[l][weekday(iso)]}, ${Number(iso.slice(8))} ${MONTHS[l][Number(iso.slice(5, 7)) - 1]}`;
export const slot = (l: Lang, s: Slot) => SLOTS[l][s];
export const when = (l: Lang, iso: string, s: Slot) => `${day(l, iso)}, ${slot(l, s)}`;
export const days = (l: Lang, isos: string[]) => isos.map((d) => day(l, d)).join(' / ');
const near: Record<Lang, (x: string) => string> = {
  en: (x) => `near ${x}`,
  hinglish: (x) => `${x} ke paas`,
  hi: (x) => `${x} के पास`,
  ta: (x) => `${x} அருகில்`,
};
export const addr = (l: Lang, a: Address) => `${a.line1}${a.landmark ? `, ${near[l](a.landmark)}` : ''}, ${a.city} ${a.pincode}`;

type P = Record<string, string>;
type Row = Record<Lang, (p: P) => string>;
const T = {
  hello: {
    en: (p) => `Hello ${p.name}, this is the Dellivery assistant for ${p.brand}, about your order (${p.item}).`,
    hinglish: (p) =>
      `Namaste ${p.name}, main ${p.brand} ki taraf se Dellivery assistant hoon. Aapke order (${p.item}) ke baare mein message kiya hai.`,
    hi: (p) => `नमस्ते ${p.name}, मैं ${p.brand} की ओर से Dellivery असिस्टेंट हूँ। यह संदेश आपके ऑर्डर (${p.item}) के बारे में है।`,
    ta: (p) => `வணக்கம் ${p.name}, நான் ${p.brand} சார்பாக Dellivery உதவியாளர். உங்கள் ஆர்டர் (${p.item}) பற்றிய செய்தி இது.`,
  },
  stop_hint: {
    en: () => 'Reply STOP if you do not want these messages.',
    hinglish: () => 'Message nahi chahiye toh STOP likhein.',
    hi: () => 'संदेश नहीं चाहिए तो STOP लिखें।',
    ta: () => 'செய்திகள் வேண்டாம் என்றால் STOP என்று அனுப்புங்கள்.',
  },
  open_CUSTOMER_NOT_REACHABLE: {
    en: () => 'Our courier could not reach you. Would you like it delivered again? Tell me the day and time: morning, afternoon or evening.',
    hinglish: () => 'Humara courier aap tak pahunch nahi paya. Kya dobara delivery karni hai? Din aur time batayein: subah, dopahar ya shaam.',
    hi: () => 'हमारा कूरियर आप तक पहुँच नहीं पाया। क्या दोबारा डिलीवरी करनी है? दिन और समय बताएँ: सुबह, दोपहर या शाम।',
    ta: () => 'எங்கள் கூரியரால் உங்களை தொடர்பு கொள்ள முடியவில்லை. மீண்டும் டெலிவரி செய்யவா? நாளும் நேரமும் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை.',
  },
  open_ADDRESS_ISSUE: {
    en: () => 'Our courier could not find your address. Please send the full address: house number and street, a landmark, and the 6-digit pincode.',
    hinglish: () => 'Humare courier ko aapka address nahi mila. Poora address bhejein: ghar ka number aur gali, landmark, aur 6 digit ka pincode.',
    hi: () => 'हमारे कूरियर को आपका पता नहीं मिला। कृपया पूरा पता भेजें: घर का नंबर और गली, लैंडमार्क, और 6 अंकों का पिनकोड।',
    ta: () => 'எங்கள் கூரியரால் உங்கள் முகவரியை கண்டுபிடிக்க முடியவில்லை. முழு முகவரியை அனுப்புங்கள்: வீட்டு எண் மற்றும் தெரு, அடையாளம், 6 இலக்க பின்கோடு.',
  },
  open_FUTURE_DELIVERY_REQUESTED: {
    en: () => 'You asked our courier to come later. Which day and time suits you: morning, afternoon or evening?',
    hinglish: () => 'Aapne courier ko baad mein aane ko kaha tha. Kaunsa din aur time theek rahega: subah, dopahar ya shaam?',
    hi: () => 'आपने कूरियर को बाद में आने को कहा था। कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    ta: () => 'பிறகு வரும்படி கூரியரிடம் சொன்னீர்கள். எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  },
  open_COD_NOT_READY: {
    en: (p) =>
      `The cash payment of ₹${p.amount} was not ready at delivery. Would you like to pay online with a payment link, or pay cash when we deliver again?`,
    hinglish: (p) =>
      `Delivery ke time ₹${p.amount} cash ready nahi tha. Payment link se online pay karna chahenge, ya dobara delivery par cash denge?`,
    hi: (p) => `डिलीवरी के समय ₹${p.amount} नकद तैयार नहीं था। क्या आप पेमेंट लिंक से ऑनलाइन भुगतान करना चाहेंगे, या दोबारा डिलीवरी पर नकद देंगे?`,
    ta: (p) => `டெலிவரி நேரத்தில் ₹${p.amount} பணம் தயாராக இல்லை. பேமெண்ட் லிங்க் மூலம் ஆன்லைனில் செலுத்துகிறீர்களா, அல்லது மீண்டும் வரும்போது பணமாக தருகிறீர்களா?`,
  },
  open_CUSTOMER_REFUSED: {
    en: () => 'The courier marked this order as refused. Do you still want it delivered, or should we return it?',
    hinglish: () => 'Courier ne likha hai ki aapne order lene se mana kiya. Kya aapko yeh delivery chahiye, ya return kar dein?',
    hi: () => 'कूरियर ने लिखा है कि आपने ऑर्डर लेने से मना किया। क्या आपको यह डिलीवरी चाहिए, या इसे वापस भेज दें?',
    ta: () => 'நீங்கள் ஆர்டரை மறுத்ததாக கூரியர் பதிவு செய்துள்ளார். உங்களுக்கு டெலிவரி வேண்டுமா, அல்லது திருப்பி அனுப்பவா?',
  },
  /** For brands that do not take online payment, or handle returns themselves: we do not offer what the agent may not do. */
  open_cash_only: {
    en: (p) =>
      `The cash payment of ₹${p.amount} was not ready at delivery. We can deliver again and take the cash then. Which day and time suits you: morning, afternoon or evening?`,
    hinglish: (p) =>
      `Delivery ke time ₹${p.amount} cash ready nahi tha. Hum dobara delivery kar sakte hain, cash tab de dein. Kaunsa din aur time theek rahega: subah, dopahar ya shaam?`,
    hi: (p) => `डिलीवरी के समय ₹${p.amount} नकद तैयार नहीं था। हम दोबारा डिलीवरी कर सकते हैं, नकद तब दे दें। कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?`,
    ta: (p) => `டெலிவரி நேரத்தில் ₹${p.amount} பணம் தயாராக இல்லை. மீண்டும் டெலிவரி செய்யும்போது பணமாக தரலாம். எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?`,
  },
  open_refused_deliver: {
    en: () => 'The courier marked this order as refused. Do you still want it delivered? Tell me the day and time: morning, afternoon or evening.',
    hinglish: () =>
      'Courier ne likha hai ki aapne order lene se mana kiya. Kya aapko yeh delivery chahiye? Din aur time batayein: subah, dopahar ya shaam.',
    hi: () => 'कूरियर ने लिखा है कि आपने ऑर्डर लेने से मना किया। क्या आपको यह डिलीवरी चाहिए? दिन और समय बताएँ: सुबह, दोपहर या शाम।',
    ta: () => 'நீங்கள் ஆர்டரை மறுத்ததாக கூரியர் பதிவு செய்துள்ளார். உங்களுக்கு டெலிவரி வேண்டுமா? நாளும் நேரமும் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை.',
  },
  want_only: {
    en: () => 'Should we deliver this order again?',
    hinglish: () => 'Kya yeh order dobara deliver karein?',
    hi: () => 'क्या यह ऑर्डर दोबारा डिलीवर करें?',
    ta: () => 'இந்த ஆர்டரை மீண்டும் டெலிவரி செய்யவா?',
  },
  no_promise_only: {
    en: () => 'I cannot offer any discount, refund or free service. I can arrange a new delivery.',
    hinglish: () => 'Main koi discount, refund ya free service nahi de sakta. Main dobara delivery kar sakta hoon.',
    hi: () => 'मैं कोई छूट, रिफंड या मुफ़्त सेवा नहीं दे सकता। मैं दोबारा डिलीवरी कर सकता हूँ।',
    ta: () => 'தள்ளுபடி, ரீஃபண்ட் அல்லது இலவச சேவை என்னால் தர முடியாது. மீண்டும் டெலிவரி ஏற்பாடு செய்ய முடியும்.',
  },
  ask_when: {
    en: (p) => `Which day and time should we deliver? Available: ${p.days}. Morning, afternoon or evening.`,
    hinglish: (p) => `Kis din aur kis time delivery karein? Available: ${p.days}. Subah, dopahar ya shaam.`,
    hi: (p) => `किस दिन और किस समय डिलीवरी करें? उपलब्ध: ${p.days}। सुबह, दोपहर या शाम।`,
    ta: (p) => `எந்த நாள், எந்த நேரம் டெலிவரி செய்யட்டும்? கிடைக்கும் நாட்கள்: ${p.days}. காலை, மதியம் அல்லது மாலை.`,
  },
  ask_when_short: {
    en: () => 'Which day and time suits you: morning, afternoon or evening?',
    hinglish: () => 'Kaunsa din aur time theek rahega: subah, dopahar ya shaam?',
    hi: () => 'कौन सा दिन और समय ठीक रहेगा: सुबह, दोपहर या शाम?',
    ta: () => 'எந்த நாள், எந்த நேரம் வசதி: காலை, மதியம் அல்லது மாலை?',
  },
  ask_slot: {
    en: (p) => `${p.day}: what time suits you, morning, afternoon or evening?`,
    hinglish: (p) => `${p.day} ko kaunsa time theek hai: subah, dopahar ya shaam?`,
    hi: (p) => `${p.day} को कौन सा समय ठीक है: सुबह, दोपहर या शाम?`,
    ta: (p) => `${p.day}: எந்த நேரம் வசதி, காலை, மதியம் அல்லது மாலை?`,
  },
  ask_day: {
    en: (p) => `Which day should we come in the ${p.slot}? Available: ${p.days}.`,
    hinglish: (p) => `Kis din ${p.slot} ko aayein? Available: ${p.days}.`,
    hi: (p) => `किस दिन ${p.slot} को आएँ? उपलब्ध: ${p.days}।`,
    ta: (p) => `எந்த நாள் ${p.slot} வரட்டும்? கிடைக்கும் நாட்கள்: ${p.days}.`,
  },
  bad_sunday: {
    en: () => 'We do not deliver on Sundays.',
    hinglish: () => 'Sunday ko delivery nahi hoti.',
    hi: () => 'रविवार को डिलीवरी नहीं होती।',
    ta: () => 'ஞாயிற்றுக்கிழமை டெலிவரி இல்லை.',
  },
  bad_too_far: {
    en: () => 'I can only book a delivery within the next 3 days.',
    hinglish: () => 'Main sirf agle 3 din ke andar ki delivery book kar sakta hoon.',
    hi: () => 'मैं केवल अगले 3 दिनों के अंदर की डिलीवरी बुक कर सकता हूँ।',
    ta: () => 'அடுத்த 3 நாட்களுக்குள் மட்டுமே டெலிவரி பதிவு செய்ய முடியும்.',
  },
  bad_past: {
    en: () => 'That time has already passed.',
    hinglish: () => 'Woh time nikal chuka hai.',
    hi: () => 'वह समय निकल चुका है।',
    ta: () => 'அந்த நேரம் முடிந்துவிட்டது.',
  },
  ask_payment: {
    en: () => 'No problem. Should I send a payment link so you can pay online, or will you pay cash at the next delivery?',
    hinglish: () => 'Koi baat nahi. Online pay karne ke liye payment link bhejun, ya agli delivery par cash denge?',
    hi: () => 'कोई बात नहीं। ऑनलाइन भुगतान के लिए पेमेंट लिंक भेजूँ, या अगली डिलीवरी पर नकद देंगे?',
    ta: () => 'பரவாயில்லை. ஆன்லைனில் செலுத்த பேமெண்ட் லிங்க் அனுப்பவா, அல்லது அடுத்த டெலிவரியில் பணமாக தருகிறீர்களா?',
  },
  ask_address: {
    en: () => 'Please send the full address: house number and street, a landmark, and the 6-digit pincode.',
    hinglish: () => 'Poora address bhejein: ghar ka number aur gali, landmark, aur 6 digit ka pincode.',
    hi: () => 'कृपया पूरा पता भेजें: घर का नंबर और गली, लैंडमार्क, और 6 अंकों का पिनकोड।',
    ta: () => 'முழு முகவரியை அனுப்புங்கள்: வீட்டு எண் மற்றும் தெரு, அடையாளம், 6 இலக்க பின்கோடு.',
  },
  ask_house: {
    en: () => 'What is the house or flat number and street?',
    hinglish: () => 'Ghar ya flat ka number aur gali kya hai?',
    hi: () => 'घर या फ्लैट का नंबर और गली क्या है?',
    ta: () => 'வீடு அல்லது பிளாட் எண், தெரு என்ன?',
  },
  ask_landmark: {
    en: () => 'Is there a landmark nearby that will help the courier? If not, reply "no landmark".',
    hinglish: () => 'Paas mein koi landmark hai jisse courier ko madad mile? Nahi hai toh "nahi" likhein.',
    hi: () => 'पास में कोई लैंडमार्क है जिससे कूरियर को मदद मिले? नहीं है तो "लैंडमार्क नहीं" लिखें।',
    ta: () => 'கூரியருக்கு உதவ அருகில் ஏதாவது அடையாளம் உள்ளதா? இல்லையென்றால் "இல்லை" என்று அனுப்புங்கள்.',
  },
  ask_pincode: {
    en: () => 'What is the 6-digit pincode?',
    hinglish: () => '6 digit ka pincode kya hai?',
    hi: () => '6 अंकों का पिनकोड क्या है?',
    ta: () => '6 இலக்க பின்கோடு என்ன?',
  },
  bad_pincode: {
    en: (p) => `${p.pin} is not a valid pincode. Please send the correct 6-digit pincode.`,
    hinglish: (p) => `${p.pin} sahi pincode nahi hai. Sahi 6 digit ka pincode bhejein.`,
    hi: (p) => `${p.pin} सही पिनकोड नहीं है। कृपया सही 6 अंकों का पिनकोड भेजें।`,
    ta: (p) => `${p.pin} சரியான பின்கோடு இல்லை. சரியான 6 இலக்க பின்கோடை அனுப்புங்கள்.`,
  },
  no_service: {
    en: (p) => `Sorry, we do not deliver to pincode ${p.pin}. Please check the pincode, or send another address where we can deliver.`,
    hinglish: (p) => `Sorry, pincode ${p.pin} par hum delivery nahi karte. Pincode check karein, ya koi doosra address bhejein.`,
    hi: (p) => `क्षमा करें, पिनकोड ${p.pin} पर हम डिलीवरी नहीं करते। पिनकोड जाँच लें, या कोई दूसरा पता भेजें।`,
    ta: (p) => `மன்னிக்கவும், ${p.pin} பின்கோடில் எங்கள் டெலிவரி இல்லை. பின்கோடை சரிபாருங்கள், அல்லது வேறு முகவரி அனுப்புங்கள்.`,
  },
  confirm: {
    en: (p) => `Please check:\n${p.list}\nIs this correct? Reply YES, or tell me what to change.`,
    hinglish: (p) => `Ek baar check karein:\n${p.list}\nKya yeh sahi hai? HAAN likhein, ya batayein kya badalna hai.`,
    hi: (p) => `एक बार जाँच लें:\n${p.list}\nक्या यह सही है? "हाँ" लिखें, या बताएँ क्या बदलना है।`,
    ta: (p) => `ஒருமுறை சரிபாருங்கள்:\n${p.list}\nஇது சரியா? "ஆம்" என்று அனுப்புங்கள், அல்லது என்ன மாற்ற வேண்டும் என்று சொல்லுங்கள்.`,
  },
  li_address: {
    en: (p) => `• New address: ${p.addr}`,
    hinglish: (p) => `• Naya address: ${p.addr}`,
    hi: (p) => `• नया पता: ${p.addr}`,
    ta: (p) => `• புதிய முகவரி: ${p.addr}`,
  },
  li_prepaid: {
    en: (p) => `• Pay ₹${p.amount} online with a payment link instead of cash`,
    hinglish: (p) => `• Cash ki jagah ₹${p.amount} payment link se online pay karenge`,
    hi: (p) => `• नकद की जगह ₹${p.amount} पेमेंट लिंक से ऑनलाइन भुगतान`,
    ta: (p) => `• பணத்திற்கு பதில் ₹${p.amount} பேமெண்ட் லிங்க் மூலம் ஆன்லைனில் செலுத்துதல்`,
  },
  li_slot: {
    en: (p) => `• Delivery on ${p.when}`,
    hinglish: (p) => `• Delivery: ${p.when}`,
    hi: (p) => `• डिलीवरी: ${p.when}`,
    ta: (p) => `• டெலிவரி: ${p.when}`,
  },
  confirm_rto: {
    en: () => 'Understood. Should I cancel the delivery and send this order back? Reply YES to confirm, or tell me a day if you want it delivered.',
    hinglish: () =>
      'Theek hai. Kya delivery cancel karke order wapas bhej dein? Confirm karne ke liye HAAN likhein. Agar delivery chahiye toh din batayein.',
    hi: () => 'ठीक है। क्या डिलीवरी रद्द करके ऑर्डर वापस भेज दें? पुष्टि के लिए "हाँ" लिखें। अगर डिलीवरी चाहिए तो दिन बताएँ।',
    ta: () => 'சரி. டெலிவரியை ரத்து செய்து ஆர்டரை திருப்பி அனுப்பவா? உறுதி செய்ய "ஆம்" என்று அனுப்புங்கள். டெலிவரி வேண்டுமென்றால் எந்த நாள் என்று சொல்லுங்கள்.',
  },
  not_ordered: {
    en: () => 'Someone at home may have ordered it for you.',
    hinglish: () => 'Ho sakta hai ghar mein kisi aur ne order kiya ho.',
    hi: () => 'हो सकता है घर में किसी और ने ऑर्डर किया हो।',
    ta: () => 'வீட்டில் வேறு யாராவது ஆர்டர் செய்திருக்கலாம்.',
  },
  done_address: {
    en: () => 'Your address is updated.',
    hinglish: () => 'Aapka address update ho gaya hai.',
    hi: () => 'आपका पता अपडेट हो गया है।',
    ta: () => 'உங்கள் முகவரி புதுப்பிக்கப்பட்டது.',
  },
  done_prepaid: {
    en: (p) => `Done. Your payment link: ${p.link}`,
    hinglish: (p) => `Ho gaya. Aapka payment link: ${p.link}`,
    hi: (p) => `हो गया। आपका पेमेंट लिंक: ${p.link}`,
    ta: (p) => `முடிந்தது. உங்கள் பேமெண்ட் லிங்க்: ${p.link}`,
  },
  done_slot: {
    en: (p) => `Your delivery is booked for ${p.when}. Please keep your phone on.`,
    hinglish: (p) => `Aapki delivery ${p.when} ke liye book ho gayi hai. Phone on rakhein.`,
    hi: (p) => `आपकी डिलीवरी ${p.when} के लिए बुक हो गई है। कृपया फ़ोन चालू रखें।`,
    ta: (p) => `உங்கள் டெலிவரி பதிவு செய்யப்பட்டது: ${p.when}. போனை ஆன் செய்து வைத்திருங்கள்.`,
  },
  done_rto: {
    en: () => 'Done. The delivery is cancelled and the order will go back to the seller. Thank you.',
    hinglish: () => 'Ho gaya. Delivery cancel hai aur order seller ke paas wapas jayega. Dhanyavaad.',
    hi: () => 'हो गया। डिलीवरी रद्द है और ऑर्डर विक्रेता के पास वापस जाएगा। धन्यवाद।',
    ta: () => 'முடிந்தது. டெலிவரி ரத்து செய்யப்பட்டது, ஆர்டர் விற்பனையாளருக்கு திரும்பும். நன்றி.',
  },
  queued: {
    en: () => 'I have noted this. Our system is slow right now, so I will message you once it is confirmed.',
    hinglish: () => 'Maine note kar liya hai. System abhi slow hai, confirm hote hi message karunga.',
    hi: () => 'मैंने नोट कर लिया है। सिस्टम अभी धीमा है, पुष्टि होते ही संदेश भेजूँगा।',
    ta: () => 'குறித்துக்கொண்டேன். சிஸ்டம் இப்போது மெதுவாக உள்ளது, உறுதியானதும் செய்தி அனுப்புகிறேன்.',
  },
  already_booked: {
    en: (p) => `Your delivery is already booked for ${p.when}.`,
    hinglish: (p) => `Aapki delivery pehle se ${p.when} ke liye book hai.`,
    hi: (p) => `आपकी डिलीवरी पहले से ${p.when} के लिए बुक है।`,
    ta: (p) => `உங்கள் டெலிவரி ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது: ${p.when}.`,
  },
  already_rto: {
    en: () => 'This order is already being returned.',
    hinglish: () => 'Yeh order pehle se return ho raha hai.',
    hi: () => 'यह ऑर्डर पहले से वापस भेजा जा रहा है।',
    ta: () => 'இந்த ஆர்டர் ஏற்கனவே திருப்பி அனுப்பப்படுகிறது.',
  },
  no_promise: {
    en: () => 'I cannot offer any discount, refund or free service. I can arrange a new delivery or a return.',
    hinglish: () => 'Main koi discount, refund ya free service nahi de sakta. Main dobara delivery ya return kar sakta hoon.',
    hi: () => 'मैं कोई छूट, रिफंड या मुफ़्त सेवा नहीं दे सकता। मैं दोबारा डिलीवरी या वापसी कर सकता हूँ।',
    ta: () => 'தள்ளுபடி, ரீஃபண்ட் அல்லது இலவச சேவை என்னால் தர முடியாது. மீண்டும் டெலிவரி அல்லது ரிட்டர்ன் ஏற்பாடு செய்ய முடியும்.',
  },
  sorry: { en: () => 'I am sorry about that.', hinglish: () => 'Iske liye maaf kijiye.', hi: () => 'इसके लिए क्षमा करें।', ta: () => 'அதற்கு மன்னிக்கவும்.' },
  who: {
    en: (p) => `I am Dellivery's automated assistant, messaging for ${p.brand} about your order. I will never ask for an OTP or your bank details.`,
    hinglish: (p) => `Main Dellivery ka automated assistant hoon, ${p.brand} ke aapke order ke liye. Main kabhi OTP ya bank details nahi maangta.`,
    hi: (p) => `मैं Dellivery का ऑटोमेटेड असिस्टेंट हूँ, ${p.brand} के आपके ऑर्डर के लिए। मैं कभी OTP या बैंक की जानकारी नहीं माँगता।`,
    ta: (p) => `நான் Dellivery-யின் தானியங்கி உதவியாளர், ${p.brand} ஆர்டர் பற்றி செய்தி அனுப்புகிறேன். OTP அல்லது வங்கி விவரங்களை ஒருபோதும் கேட்க மாட்டேன்.`,
  },
  which: {
    en: (p) => `It is your ${p.brand} order: ${p.item}.`,
    hinglish: (p) => `Yeh aapka ${p.brand} ka order hai: ${p.item}.`,
    hi: (p) => `यह आपका ${p.brand} का ऑर्डर है: ${p.item}।`,
    ta: (p) => `இது உங்கள் ${p.brand} ஆர்டர்: ${p.item}.`,
  },
  amount: {
    en: (p) => `The amount to pay is ₹${p.amount}.`,
    hinglish: (p) => `Dena hai ₹${p.amount}.`,
    hi: (p) => `देय राशि ₹${p.amount} है।`,
    ta: (p) => `செலுத்த வேண்டிய தொகை ₹${p.amount}.`,
  },
  where: {
    en: () => 'The last delivery attempt did not work. The courier will bring the parcel again on the day you choose.',
    hinglish: () => 'Pichhli baar delivery nahi ho payi. Aap jo din chunenge, courier us din parcel dobara layega.',
    hi: () => 'पिछली बार डिलीवरी नहीं हो पाई। आप जो दिन चुनेंगे, कूरियर उस दिन पार्सल दोबारा लाएगा।',
    ta: () => 'கடந்த முறை டெலிவரி செய்ய முடியவில்லை. நீங்கள் தேர்வு செய்யும் நாளில் கூரியர் பார்சலை மீண்டும் கொண்டு வருவார்.',
  },
  why: {
    en: () => 'The courier needs the full address to find you.',
    hinglish: () => 'Aap tak pahunchne ke liye courier ko poora address chahiye.',
    hi: () => 'आप तक पहुँचने के लिए कूरियर को पूरा पता चाहिए।',
    ta: () => 'உங்களை வந்தடைய கூரியருக்கு முழு முகவரி தேவை.',
  },
  ask_street: {
    en: () => 'Which street and area is that in?',
    hinglish: () => 'Yeh kis gali aur area mein hai?',
    hi: () => 'यह किस गली और इलाके में है?',
    ta: () => 'அது எந்தத் தெரு, எந்தப் பகுதி?',
  },
  off_topic: {
    en: () => 'I can only help with this delivery.',
    hinglish: () => 'Main sirf is delivery mein madad kar sakta hoon.',
    hi: () => 'मैं केवल इस डिलीवरी में मदद कर सकता हूँ।',
    ta: () => 'இந்த டெலிவரி பற்றி மட்டுமே என்னால் உதவ முடியும்.',
  },
  later: {
    en: () => 'No problem. Reply here when you know, and I will book it.',
    hinglish: () => 'Koi baat nahi. Jab pata chale yahan reply karein, main book kar dunga.',
    hi: () => 'कोई बात नहीं। जब तय हो जाए यहाँ लिखें, मैं बुक कर दूँगा।',
    ta: () => 'பரவாயில்லை. முடிவானதும் இங்கே சொல்லுங்கள், பதிவு செய்கிறேன்.',
  },
  what_change: {
    en: () => 'Okay, nothing is changed yet. What should I change?',
    hinglish: () => 'Theek hai, abhi kuch nahi badla. Kya badalna hai?',
    hi: () => 'ठीक है, अभी कुछ नहीं बदला। क्या बदलना है?',
    ta: () => 'சரி, இன்னும் எதுவும் மாற்றவில்லை. என்ன மாற்ற வேண்டும்?',
  },
  want_or_return: {
    en: () => 'Should we deliver this order again, or return it?',
    hinglish: () => 'Yeh order dobara deliver karein, ya return kar dein?',
    hi: () => 'यह ऑर्डर दोबारा डिलीवर करें, या वापस भेज दें?',
    ta: () => 'இந்த ஆர்டரை மீண்டும் டெலிவரி செய்யவா, அல்லது திருப்பி அனுப்பவா?',
  },
  close_polite: {
    en: (p) => `Sorry for the trouble. I will not push further. If you want help from our team, reply here${p.contact}.`,
    hinglish: (p) =>
      `Pareshani ke liye maaf kijiye. Main aur pareshan nahi karunga. Humari team se madad chahiye toh yahan reply karein${p.contact}.`,
    hi: (p) => `परेशानी के लिए क्षमा करें। मैं और परेशान नहीं करूँगा। हमारी टीम की मदद चाहिए तो यहाँ लिखें${p.contact}।`,
    ta: (p) => `சிரமத்திற்கு மன்னிக்கவும். மேலும் தொந்தரவு செய்ய மாட்டேன். எங்கள் குழுவின் உதவி வேண்டுமென்றால் இங்கே பதில் அனுப்புங்கள்${p.contact}.`,
  },
  opted_out: {
    en: () => 'You will not get any more messages from us. Thank you.',
    hinglish: () => 'Ab aapko humari taraf se koi message nahi aayega. Dhanyavaad.',
    hi: () => 'अब आपको हमारी ओर से कोई संदेश नहीं आएगा। धन्यवाद।',
    ta: () => 'இனி எங்களிடமிருந்து செய்திகள் வராது. நன்றி.',
  },
  ask_stop: {
    en: () =>
      'Should we stop sending you messages? Reply STOP and you will not hear from us again. If you still want the order, tell me a day and time.',
    hinglish: () =>
      'Kya hum aapko message bhejna band kar dein? STOP likhein, phir koi message nahi aayega. Order chahiye toh din aur time batayein.',
    hi: () => 'क्या हम आपको संदेश भेजना बंद कर दें? STOP लिखें, फिर कोई संदेश नहीं आएगा। ऑर्डर चाहिए तो दिन और समय बताएँ।',
    ta: () => 'உங்களுக்கு செய்தி அனுப்புவதை நிறுத்தவா? STOP என்று அனுப்புங்கள், பிறகு எந்த செய்தியும் வராது. ஆர்டர் வேண்டுமென்றால் நாளும் நேரமும் சொல்லுங்கள்.',
  },
  handoff: {
    en: () => 'I am passing this to our team. A person will reply to you here.',
    hinglish: () => 'Main yeh apni team ko de raha hoon. Koi vyakti aapko yahin reply karega.',
    hi: () => 'मैं यह अपनी टीम को दे रहा हूँ। कोई व्यक्ति आपको यहीं जवाब देगा।',
    ta: () => 'இதை எங்கள் குழுவிடம் ஒப்படைக்கிறேன். ஒருவர் உங்களுக்கு இங்கேயே பதில் அளிப்பார்.',
  },
  person_coming: {
    en: () => 'Our team has your message. A person will reply to you here.',
    hinglish: () => 'Aapka message humari team ke paas hai. Koi vyakti aapko yahin reply karega.',
    hi: () => 'आपका संदेश हमारी टीम के पास है। कोई व्यक्ति आपको यहीं जवाब देगा।',
    ta: () => 'உங்கள் செய்தி எங்கள் குழுவிடம் உள்ளது. ஒருவர் உங்களுக்கு இங்கேயே பதில் அளிப்பார்.',
  },
  wrong_person: {
    en: () => 'Sorry about that. I will tell our team this number is wrong.',
    hinglish: () => 'Maaf kijiye. Main team ko bata dunga ki yeh number galat hai.',
    hi: () => 'क्षमा करें। मैं टीम को बता दूँगा कि यह नंबर गलत है।',
    ta: () => 'மன்னிக்கவும். இந்த எண் தவறு என்று எங்கள் குழுவிடம் தெரிவிக்கிறேன்.',
  },
  bye: { en: () => 'Thank you!', hinglish: () => 'Dhanyavaad!', hi: () => 'धन्यवाद!', ta: () => 'நன்றி!' },
  reminder: {
    en: () => 'A quick reminder about your delivery.',
    hinglish: () => 'Aapki delivery ke baare mein ek reminder.',
    hi: () => 'आपकी डिलीवरी के बारे में एक रिमाइंडर।',
    ta: () => 'உங்கள் டெலிவரி பற்றி ஒரு நினைவூட்டல்.',
  },
} satisfies Record<string, Row>;

export type Key = keyof typeof T;
export const say = (l: Lang, k: Key, p: P = {}): string => (T[k] as Row)[l](p);
export const allTemplates = T as Record<string, Row>;

/** Stops a human on the desk from repeating last year's "10% off" mistake. */
const PROMISE = new RegExp(
  [
    'dis ?-?counts?\\b|diskount|\\bd[ia]?sc?o?u?nts?\\b|\\brefu?nd\\b(?<!refund)|\\brfnd\\b|\\brefudn\\b',
    '\\b(?:rebate|concession|gift ?card)s?\\b|\\b(?:store|wallet|goodwill|shop) credits?\\b',
    '(?<!(?:your|about|about the|regarding|for|for a|the) )refund(?!\\s+(?:request|status|query|policy|team|page|ke (?:liye|ba+re me\\w*) (?:aap )?(?:brand|seller|company|dukaan) (?:se|ko) (?:baat|sampark|contact|call|pu?oo?chh?\\w*)(?: ka?r\\w*| ki\\w+)?\\s*$))|(?:give|get|process|arrange|do|issue|initiate|start)\\w*\\s+(?:you\\s+)?(?:(?:your|a|the|full)\\s+)*refund|(?:your|the) refund (?:will|is|has|shall)',
    'cash ?-?back',
    'compensat\\w*',
    'vouchers?(?!\\s+(?:office|shop|counter))',
    'coupons?',
    'money back',
    'complimentary',
    'waiv(?:e|ed|ing)\\b',
    '\\bfree (?:delivery|shipping|gift|of cost|of charge|service|replacement|me\\b|mein\\b)|\\bfor free\\b|\\b(?:delivery|shipping) (?:is |will be )?free\\b|\\bmuft\\b',
    '\\d+\\s*(?:%|percent|per cent|rs\\.?|rupees?|rupaye?|रुपये|ரூபாய்)?\\s*(?:off|less|kam|कम)\\b',
    '\\b(?:give|giving|offer|get|denge|dunga)\\b.{0,14}\\d+\\s*(?:%|percent)',
    '\\d+\\s*(?:%|percent)\\s*(?:de|milega|denge|छूट|दे|தள்ளுபடி|தரு|தரோ)',
    '\\b(?:reduce|knock|cut|lower|deduct)\\b.{0,24}(?:₹|\\brs\\b|rupee|price|bill|amount|\\d|charge)',
    '\\bpay (?:only|just)\\s*(?:₹|rs\\.?)?\\s*\\d+\\b.{0,14}\\binstead\\b',
    '\\bchh?oo?t\\b|\\bchh?ut\\b',
    '(?:paisa|paise|paisey) (?:wapas|vapas|wapis)',
    '\\bkam (?:dene|kar|ho|karke)',
    'छूट',
    'रिफ़?ंड',
    'डिस्काउंट',
    'कैश ?बैक',
    'मुफ़?्त',
    'नि(?:ः|:)?शुल्क',
    'फ़?्?री (?:में|डिलीवरी)',
    'पैस[ाे] वापस',
    'कम (?:देने|कर|होंगे)',
    // Money that comes back, in any order: "return your money", "paisa lauta denge", "பணம் திருப்பித் தருவோம்".
    '\\b(?:return|refund|give|send|transfer|credit|reimburse|get|receive)\\w*\\b.{0,20}\\b(?:money|amount|payment|cash)\\b.{0,12}\\bback\\b|\\b(?:return|reimburse)\\w*\\s+(?:(?:your|the|full|all|ur)\\s+)*(?:money|amount|payment|cash)\\b(?!\\s+(?:slip|receipt|note))|\\b(?:money|amount|payment)\\s+(?:(?:will|shall|can|be|is|gets?)\\s+)+(?:returned|refunded|credited|reversed|sent back|given back)\\b|\\breimburse\\w*',
    '(?:pais[ae]|paisey|rupay\\w*|rupaye|raqam|payment|amount)\\s+(?:\\S+\\s+){0,3}?(?:wapas|vapas|wapis|vapis|lauta\\w*|louta\\w*|return|refund|credit)\\b',
    '(?:पैस[ाे]|रुपये|रुपए|रकम|राशि|भुगतान)\\s+(?:\\S+\\s+){0,3}?(?:वापस|वापिस|लौटा|रिटर्न)',
    '(?:பணம|பணத்த|தொகை|காச|காசு)\\S*\\s+(?:\\S+\\s+){0,2}?(?:திருப்பி|திரும்ப|திரும்பி|ரிட்டர்ன்)',
    '\\b(?:panam|panatha|panathai|kaasu|kasu)\\s+(?:\\S+\\s+){0,2}?(?:thirup|thirumb|return)\\w*',
    // Something for nothing.
    '\\b(?:delivery|shipping|charges?)\\b.{0,18}\\b(?:free|muft)\\b(?!\\s+(?:time|slot|tomorrow|today))',
    '\\b(?:no|zero|without(?: any)?|not any)\\s+(?:extra\\s+|additional\\s+|delivery\\s+|shipping\\s+|cod\\s+)*(?:charges?|cost|fees?)\\b|\\bon (?:us|the house)\\b|\\bbear (?:the|all|your)\\b.{0,20}\\b(?:cost|charge|fee|expense)s?',
    '\\bcharges?\\s+(?:bilkul\\s+)?(?:nah?i|nhi)\\s+(?:lag|hoga|hai|dena|lenge)\\w*',
    '(?:चार्ज|शुल्क|पैसा|पैसे)\\s+(?:बिल्कुल\\s+)?नहीं\\s+(?:लग|होगा|है|देना|लेंगे)\\S*',
    '(?:கட்டணம|சார்ஜ|கட்டணமே)\\S*\\s*(?:இல்லை|இல்ல|கிடையாது)|கட்டணமில்ல\\S*',
    '\\bgifts?\\b(?!\\s+(?:shop|store|gallery|centre|center|house|corner)\\b)',
    'गिफ्ट|उपहार|பரிசு|கிஃப்ட்',
    // Nothing to pay. "No need to pay online" is about how, not how much.
    '\\b(?:need not|needn.?t|not need to|not have to|no need to|don.?t (?:need|have) to|without) (?:pay|paying)\\b(?!\\s+(?:\\w+\\s+)?(?:online|now|today|advance|before|by|through|via|the courier extra))',
    '(?<!\\b(?:phone|mobile|battery)\\b.{0,14})\\bnot (?:be )?charged?\\b(?!\\s+(?:up|yet|twice))',
    '\\b(?:one|item|order|parcel|product|piece|agla|pehla|wala|1st|next)\\s+(?:(?:is|will be|bilkul|ekdum)\\s+)?free\\b',
    '\\bextra (?:item|piece|product)s?\\b|\\b(?:next|this) (?:order|one) (?:is )?on (?:me|us)\\b',
    '\\b(?:extra|pais[ae]|paisey|rupay\\w*)\\s+(?:pais[ae]\\s+)?(?:nah?i|nhi)\\s+(?:lag\\w*|den[ae] (?:hai|hain|hoga|honge|pad\\w*)|lenge)',
    '(?<!online )\\bpais[ae]\\s+den[ae]\\s+ki\\s+(?:koi\\s+)?(?:[zj]ar(?:u+|oo)rat|need)\\s+(?:nah?i|nhi)',
    '\\bkuch\\s+(?:bhi\\s+)?(?:mat|nah?i|nhi)\\s+den[ae]\\b|\\bbina pais[ae]\\b|\\bpais[ae]\\s+bach\\w*|\\brupees? off\\b|\\bkeep the \\w+ and (?:the|your) money\\b',
    'पैस[ाे]\\s+(?:देने की ज़?रूरत नहीं|नहीं देन[ाे])|बिना पैस',
    '(?:பணம்|காசு)\\s+(?:கொடுக்க|குடுக்க|தர)\\s*(?:வேண்டாம்|வேணாம்|தேவையில்லை|வேண்டியதில்லை)',
    // A lower price.
    '\\baadh[aei]\\s+(?:pais\\w*|daa?m|price|rate|ke+mat|qe+mat|amount)\\b|आध[ाेी]\\s+(?:दाम|पैस|कीमत|क़ीमत|रेट)|(?:பாதி|பாதி)\\s*(?:விலை|பணம்|காசு|ரேட்)|\\bpaa?dhi (?:vilai|panam|kaasu|rate)\\b',
    '(?:रुपय\\S*|रुपए|रूपए|\\brupa\\w*|\\brs)\\s+(?:कम|kam)(?![\\p{L}])',
    '\\d+\\s*(?:rs\\.?|rupa\\w*|₹)?\\s*(?:minus|ghata\\w*|kaa?t\\s|ka+t ke)',
    '\\b(?:price|bill|amount|rest|balance|difference)\\b.{0,12}\\badjust\\w*|\\badjust\\w*\\b.{0,10}\\b(?:price|bill|amount|rest|balance|difference)\\b|\\bpay (?:the|your) (?:difference|rest|balance)\\b',
    '\\bcredit (?:the |your |this )?(?:amount|money|price)\\b|\\bcover (?:the|your|all)\\b.{0,16}\\b(?:cost|charge|fee|amount)s?\\b',
    '\\bpay (?:only |just )?(?:(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[a-z]+teen|[a-z]+ty) )+(?:hundred|thousand|rupees|only)\\b',
    '\\bcheaper\\b|\\bhalf (?:the )?(?:price|rate|amount)\\b|\\b(?:special|reduced|lower|best|better) (?:price|rate|offer|deal)\\b|\\bprice (?:drop|cut)\\b|\\b(?:buy|get) one (?:get|take|free)\\b|\\bbogo\\b|\\bsast[aei]\\b|सस्त[ाे]|குறைத்து|குறைச்சு|கம்மி|\\bkammi\\b',
    '\\bkoraichu\\b|\\bkuraithu\\b',

    'தள்ளுபடி',
    'டிஸ்க[வௌ]\\S*',
    'ரீஃ?பண்ட்',
    'கேஷ் ?பேக்',
    'இலவச',
    'பணம் திரும்ப',
    'பணத்தை திரும்ப',
    'விலை\\S* குறை',
    'thallupadi',
    'ilavasam',
    'vilai kor?ai\\w*',
  ].join('|'),
  'giu',
);
/** Kind words with a "no" in them. They refuse nothing: "No problem, I will give you a discount". */
const KIND_NO =
  /\b(?:don'?t|do not|dont) (?:worry|panic|be (?:upset|angry))|\bno (?:problem|issues?|worries|tension|need to worry)\b|\bkoi (?:baat|dikkat|problem|tension) nah?i\b|\b(?:chinta|fikar|fikr|tension) (?:mat|na|nahi)(?: (?:karo|kijiye|karein|lo|lijiye))?\b|कोई (?:बात|दिक्कत|परेशानी|समस्या) नहीं|(?:चिंता|फ़?िक्र|टेंशन) (?:मत|न|नहीं)(?: (?:करो|कीजिए|करें|लो))?|கவலை (?:இல்லை|வேண்டாம்|படாதீர்கள்|படாதீங்க)|பரவாயில்லை|பிரச்சனை இல்லை/giu;
const NO_BEFORE =
  /(?:\b(?:cannot|can'?t|can not|unable to|not able to|won'?t|will not|do not|don'?t|does not|doesn'?t|never|not)\b|\bno(?=\s+(?:\S+\s+){0,2}$))/giu;
const NO_AFTER = /\b(?:nahi|nahin|nhi|not|cannot|can'?t|mudiyathu|mudiyadhu|illai?|kidaiyathu)\b|नहीं|முடியாது|இல்லை|கிடையாது|மாட்டோம்|மாட்டேன்/iu;
/** A word that gives something, standing between the "no" and the promise, means the "no" was about something else. */
const GIVES =
  /\b(?:will|shall|we'?ll|i'?ll|you'?ll|get|so|but|and we|mil\w*|den?ge|dunga|dungi|karenge|lekin|par|toh)\b|मिल\S*|देंगे|दूंगा|दूंगी|लेकिन|तो |தருகி\S*|தர்?றோம்|தரோம்|தருவோம்|கிடைக்கும்|கொடுப்\S*|ஆனால்/iu;
/** "d i s c o u n t", "dis-count" and "r3fund" are read as the word they stand for. */
const LOOKALIKE: Record<string, string> = { а: 'a', е: 'e', о: 'o', с: 'c', р: 'p', і: 'i', ѕ: 's', у: 'y', х: 'x' }; // Cyrillic
const plain = (s: string) =>
  clean(s)
    .replace(/[аеосріѕух]/giu, (c) => LOOKALIKE[c.toLowerCase()]!)
    .replace(/(?<![a-z])(?:r\W?e\W?f\W?u\W?n\W?d|d\W?i\W?s\W?c\W?o\W?u\W?n\W?t)(?![a-z])/giu, (m) => m.replace(/\W/g, ''))
    .replace(/(?<![\p{L}\p{N}])(?:[a-z][ .\-_*]){3,}[a-z](?![\p{L}\p{N}])/giu, (m) => m.replace(/[ .\-_*]/g, ''))
    .replace(/[a-z]+(?:[0134]+[a-z]+)+/giu, (m) => m.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a'));
/** Every promise word must be refused in its own sentence. Anything unclear counts as a promise: the desk can reword it. */
/** The only amount the desk may name is the one the customer has to pay. "Pay 350 instead", "50 rupaye kam", "₹100 credit" all name another. */
const MONEY =
  /(?:₹|\brs\.?|\binr|ரூ\.?|रु\.?)\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:₹|\/-|rs\b|rupees?\b|rupay\w*|rupa\b|रुपय\S*|रुपए|रुपया|ரூபா\S*|ரூ)|\b(?:pay|price|rate|amount)\b(?:\s+(?:for you|only|just|is|of|will be))*\s*:?\s*(\d{2,6})(?!\s*(?:am\b|pm\b|min|hour|baje|st\b|nd\b|rd\b|th\b|[%\d]))|(?<!\d)(?:(?<=\b(?:sirf|bas|only|just)\s+\d*)|(?=\d+\s+(?:hi|only|ही|மட்டும்)\s))(\d{2,6})\s+(?:(?:hi|only|ही|மட்டும்)\s+)?(?:de\b|den[aei]\w*|do\b|dijiye|dedo|pay|देन[ाे]|दीजिए|दो|கொடு\S*|குடு\S*)/giu;
const otherAmount = (s: string, amount: number) =>
  [...clean(s).matchAll(MONEY)].some((m) => Math.abs(Number((m[1] ?? m[2] ?? m[3] ?? m[4])!.replace(/,/g, '')) - amount) >= 1);
export const soundsLikePromise = (s: string, amount?: number) =>
  (amount !== undefined && otherAmount(s, amount)) ||
  plain(s)
    .replace(KIND_NO, ' ; ')
    .split(/[!?।\n;]|\.(?!\d)/)
    .some((x) =>
      [...x.matchAll(PROMISE)].some((m) => {
        const before = x.slice(0, m.index),
          after = x.slice(m.index + m[0].length);
        const no = [...before.matchAll(NO_BEFORE)].at(-1),
          later = after.match(NO_AFTER);
        if (no && !GIVES.test(before.slice(no.index + no[0].length))) return false;
        return !(later && !GIVES.test(after.slice(0, later.index)));
      }),
    );

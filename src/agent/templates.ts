import type { Address, Slot } from '../tms/client.ts';
import type { Lang } from '../nlu/text.ts';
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
    ta: () => 'எங்கள் கூரியரால் உங்களைத் தொடர்புகொள்ள முடியவில்லை. மீண்டும் டெலிவரி செய்யவா? நாளும் நேரமும் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை.',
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
    hinglish: () => 'Courier ke record mein hai ki yeh order nahi liya gaya. Kya aapko yeh delivery chahiye, ya return kar dein?',
    hi: () => 'कूरियर के रिकॉर्ड में लिखा है कि यह ऑर्डर नहीं लिया गया। क्या आपको यह डिलीवरी चाहिए, या इसे वापस भेज दें?',
    ta: () => 'இந்த ஆர்டர் வாங்கப்படவில்லை என்று கூரியர் பதிவு செய்துள்ளார். உங்களுக்கு டெலிவரி வேண்டுமா, அல்லது திருப்பி அனுப்பவா?',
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
      'Courier ke record mein hai ki yeh order nahi liya gaya. Kya aapko yeh delivery chahiye? Din aur time batayein: subah, dopahar ya shaam.',
    hi: () => 'कूरियर के रिकॉर्ड में लिखा है कि यह ऑर्डर नहीं लिया गया। क्या आपको यह डिलीवरी चाहिए? दिन और समय बताएँ: सुबह, दोपहर या शाम।',
    ta: () => 'இந்த ஆர்டர் வாங்கப்படவில்லை என்று கூரியர் பதிவு செய்துள்ளார். உங்களுக்கு டெலிவரி வேண்டுமா? நாளும் நேரமும் சொல்லுங்கள்: காலை, மதியம் அல்லது மாலை.',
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
    hinglish: (p) => `Kis din ${p.slot === 'subah' ? p.slot : `${p.slot} ko`} aayein? Available: ${p.days}.`,
    hi: (p) => `किस दिन ${p.slot === 'सुबह' ? p.slot : `${p.slot} को`} आएँ? उपलब्ध: ${p.days}।`,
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
  /** The landmark is asked for here and not in a round of its own: it helps the courier, but the address can be saved without it. */
  confirm_landmark: {
    en: (p) => `Please check:\n${p.list}\nIf a shop, temple or other landmark is near it, tell me its name. If all is right, reply YES.`,
    hinglish: (p) =>
      `Ek baar check karein:\n${p.list}\nPaas mein koi dukaan, mandir ya landmark ho toh uska naam batayein. Sab sahi hai toh HAAN likhein.`,
    hi: (p) => `एक बार जाँच लें:\n${p.list}\nपास में कोई दुकान, मंदिर या लैंडमार्क हो तो उसका नाम बताएँ। सब सही है तो "हाँ" लिखें।`,
    ta: (p) =>
      `ஒருமுறை சரிபாருங்கள்:\n${p.list}\nஅருகில் கடை, கோவில் அல்லது வேறு அடையாளம் இருந்தால் அதன் பெயரைச் சொல்லுங்கள். எல்லாம் சரியாக இருந்தால் "ஆம்" என்று அனுப்புங்கள்.`,
  },
  li_address: {
    en: (p) => `• New address: ${p.addr}`,
    hinglish: (p) => `• Naya address: ${p.addr}`,
    hi: (p) => `• नया पता: ${p.addr}`,
    ta: (p) => `• புதிய முகவரி: ${p.addr}`,
  },
  li_city: {
    en: (p) => `• This is in another city. The order was going to ${p.from}`,
    hinglish: (p) => `• Yeh doosre sheher mein hai. Order ${p.from} ja raha tha`,
    hi: (p) => `• यह दूसरे शहर में है। ऑर्डर ${p.from} जा रहा था`,
    ta: (p) => `• இது வேறு ஊரில் உள்ளது. ஆர்டர் ${p.from} செல்ல இருந்தது`,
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
  exact_time: {
    en: () => 'I can only book morning, afternoon or evening, not an exact time.',
    hinglish: () => 'Main sirf subah, dopahar ya shaam book kar sakta hoon, exact time nahi bata sakta.',
    hi: () => 'मैं केवल सुबह, दोपहर या शाम बुक कर सकता हूँ, सटीक समय नहीं बता सकता।',
    ta: () => 'காலை, மதியம் அல்லது மாலை என்று மட்டுமே பதிவு செய்ய முடியும், சரியான மணி நேரம் சொல்ல முடியாது.',
  },
  small_change: {
    en: (p) => `Please keep the exact amount ready, ₹${p.amount}, or tell me if you want to pay online.`,
    hinglish: (p) => `Is baar ₹${p.amount} khulle rakhein, ya online pay karna ho toh batayein.`,
    hi: (p) => `इस बार ₹${p.amount} खुले रखें, या ऑनलाइन भुगतान करना हो तो बताएँ।`,
    ta: (p) => `இந்த முறை ₹${p.amount} சில்லறையாக வைத்திருங்கள், அல்லது ஆன்லைனில் செலுத்த வேண்டுமென்றால் சொல்லுங்கள்.`,
  },
  call_first: {
    en: () => 'Noted. I will ask the courier to call before coming.',
    hinglish: () => 'Theek hai, courier ko likh dunga ki aane se pehle call karein.',
    hi: () => 'ठीक है, कूरियर को लिख दूँगा कि आने से पहले फ़ोन करें।',
    ta: () => 'சரி, வருவதற்கு முன் அழைக்கும்படி கூரியருக்கு எழுதுகிறேன்.',
  },
  call_first_late: {
    en: () => 'The booking is already saved, so I cannot add a note for the courier. Please keep your phone on.',
    hinglish: () => 'Booking save ho chuki hai, isliye ab courier ke liye note nahi jod sakta. Phone on rakhein.',
    hi: () => 'बुकिंग सेव हो चुकी है, इसलिए अब कूरियर के लिए नोट नहीं जोड़ सकता। कृपया फ़ोन चालू रखें।',
    ta: () => 'பதிவு ஏற்கனவே சேமிக்கப்பட்டுவிட்டது, அதனால் கூரியருக்கு குறிப்பு சேர்க்க முடியாது. போனை ஆன் செய்து வைத்திருங்கள்.',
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
  ask_change: { en: () => 'What should I change?', hinglish: () => 'Kya badalna hai?', hi: () => 'क्या बदलना है?', ta: () => 'என்ன மாற்ற வேண்டும்?' },
  /** They go back on a decision that the TMS has not confirmed. The first of each pair is for when we know that it was not saved. */
  not_saved: {
    en: () => 'Okay, I have not saved that.',
    hinglish: () => 'Theek hai, maine woh save nahi kiya hai.',
    hi: () => 'ठीक है, मैंने वह सेव नहीं किया है।',
    ta: () => 'சரி, அதை நான் பதிவு செய்யவில்லை.',
  },
  stopping: {
    en: () => 'Okay, I will not save that. If it went through already, I will tell you here.',
    hinglish: () => 'Theek hai, main woh save nahi karunga. Agar pehle hi save ho chuka hai, toh yahin bataunga.',
    hi: () => 'ठीक है, मैं वह सेव नहीं करूँगा। अगर वह पहले ही सेव हो चुका है, तो यहीं बताऊँगा।',
    ta: () => 'சரி, அதை பதிவு செய்ய மாட்டேன். ஏற்கனவே பதிவாகியிருந்தால் இங்கேயே சொல்கிறேன்.',
  },
  rto_stopped: {
    en: () => 'Okay, I have stopped the return.',
    hinglish: () => 'Theek hai, maine return rok diya hai.',
    hi: () => 'ठीक है, मैंने वापसी रोक दी है।',
    ta: () => 'சரி, ரிட்டர்னை நிறுத்திவிட்டேன்.',
  },
  rto_stopping: {
    en: () => 'Okay, I am stopping the return. If it went through already, I will tell you here.',
    hinglish: () => 'Theek hai, main return rok raha hoon. Agar woh pehle hi ho chuka hai, toh yahin bataunga.',
    hi: () => 'ठीक है, मैं वापसी रोक रहा हूँ। अगर वह पहले ही हो चुकी है, तो यहीं बताऊँगा।',
    ta: () => 'சரி, ரிட்டர்னை நிறுத்துகிறேன். அது ஏற்கனவே பதிவாகியிருந்தால் இங்கேயே சொல்கிறேன்.',
  },
  was_saved: {
    en: (p) =>
      `Your earlier answer was already saved, so the delivery is booked for ${p.when}. If that does not suit you, tell me another day and time.`,
    hinglish: (p) =>
      `Aapka pehla jawab save ho chuka tha, isliye delivery ${p.when} ke liye book hai. Agar yeh theek nahi hai toh doosra din aur time batayein.`,
    hi: (p) => `आपका पहला जवाब सेव हो चुका था, इसलिए डिलीवरी ${p.when} के लिए बुक है। अगर यह ठीक नहीं है तो दूसरा दिन और समय बताएँ।`,
    ta: (p) => `உங்கள் முதல் பதில் ஏற்கனவே பதிவாகிவிட்டது. டெலிவரி நேரம்: ${p.when}. இது வசதி இல்லையென்றால் வேறு நாளும் நேரமும் சொல்லுங்கள்.`,
  },
  was_saved_rto: {
    en: () => 'Sorry, the return was already saved before your message came.',
    hinglish: () => 'Maaf kijiye, aapke message se pehle hi return save ho chuka tha.',
    hi: () => 'क्षमा करें, आपके संदेश से पहले ही वापसी सेव हो चुकी थी।',
    ta: () => 'மன்னிக்கவும், உங்கள் செய்தி வருவதற்கு முன்பே ரிட்டர்ன் பதிவாகிவிட்டது.',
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
    hinglish: () => 'Main aapki baat apni team tak pahuncha raha hoon. Team se koi aapko yahin reply karega.',
    hi: () => 'मैं आपकी बात अपनी टीम तक पहुँचा रहा हूँ। टीम से कोई आपको यहीं जवाब देगा।',
    ta: () => 'இதை எங்கள் குழுவிடம் ஒப்படைக்கிறேன். ஒருவர் உங்களுக்கு இங்கேயே பதில் அளிப்பார்.',
  },
  person_coming: {
    en: () => 'Our team has your message. A person will reply to you here.',
    hinglish: () => 'Aapka message humari team ke paas hai. Team se koi aapko yahin reply karega.',
    hi: () => 'आपका संदेश हमारी टीम के पास है। टीम से कोई आपको यहीं जवाब देगा।',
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

import { DAYS, MONTHS, slot as slotName } from '../agent/templates.ts';
import type { Lang } from '../nlu/text.ts';
import { isoDay, weekday } from '../nlu/when.ts';
import type { Slot } from '../tms/client.ts';

/**
 * Everything a call can say. Whoever picks up may not be the customer, so it never says the customer's name,
 * the item, the amount or an address. Hinglish customers hear Hindi: spoken, it is the same language.
 */
export type Voice = 'en' | 'hi' | 'ta';
export const voiceFor = (l: Lang): Voice => (l === 'hinglish' ? 'hi' : l);
const SPEAKER: Record<Voice, [language: string, voice: string]> = {
  en: ['en-IN', 'Polly.Kajal-Neural'],
  hi: ['hi-IN', 'Polly.Kajal-Neural'],
  ta: ['ta-IN', 'Google.ta-IN-Wavenet-C'],
};

type P = Record<string, string>;
const T = {
  hello: {
    en: (p) => `Hello. This is an automated call from Dellivery about your ${p.brand} order.`,
    hi: (p) => `नमस्ते। यह Dellivery की ओर से एक ऑटोमेटेड कॉल है, आपके ${p.brand} ऑर्डर के बारे में।`,
    ta: (p) => `வணக்கம். இது Dellivery-யின் தானியங்கி அழைப்பு, உங்கள் ${p.brand} ஆர்டர் பற்றியது.`,
  },
  CUSTOMER_NOT_REACHABLE: {
    en: () => 'Our courier could not reach you.',
    hi: () => 'हमारा कूरियर आप तक पहुँच नहीं पाया।',
    ta: () => 'எங்கள் கூரியரால் உங்களைத் தொடர்புகொள்ள முடியவில்லை.',
  },
  ADDRESS_ISSUE: {
    en: () => 'Our courier could not find your address.',
    hi: () => 'हमारे कूरियर को आपका पता नहीं मिला।',
    ta: () => 'எங்கள் கூரியரால் உங்கள் முகவரியை கண்டுபிடிக்க முடியவில்லை.',
  },
  FUTURE_DELIVERY_REQUESTED: {
    en: () => 'You asked our courier to come later.',
    hi: () => 'आपने कूरियर को बाद में आने को कहा था।',
    ta: () => 'பிறகு வரும்படி கூரியரிடம் சொன்னீர்கள்.',
  },
  COD_NOT_READY: {
    en: () => 'The cash was not ready at delivery.',
    hi: () => 'डिलीवरी के समय नकद तैयार नहीं था।',
    ta: () => 'டெலிவரி நேரத்தில் பணம் தயாராக இல்லை.',
  },
  CUSTOMER_REFUSED: {
    en: () => 'Our courier marked this order as refused.',
    hi: () => 'कूरियर के रिकॉर्ड में लिखा है कि यह ऑर्डर नहीं लिया गया।',
    ta: () => 'இந்த ஆர்டர் வாங்கப்படவில்லை என்று கூரியர் பதிவு செய்துள்ளார்.',
  },
  key_deliver: {
    en: (p) => `For a new delivery, press ${p.key}.`,
    hi: (p) => `दोबारा डिलीवरी के लिए ${p.key} दबाएँ।`,
    ta: (p) => `மீண்டும் டெலிவரி செய்ய ${p.key} ஐ அழுத்துங்கள்.`,
  },
  key_rto: {
    en: (p) => `To cancel the order and send it back, press ${p.key}.`,
    hi: (p) => `ऑर्डर रद्द करके वापस भेजने के लिए ${p.key} दबाएँ।`,
    ta: (p) => `ஆர்டரை ரத்து செய்து திருப்பி அனுப்ப ${p.key} ஐ அழுத்துங்கள்.`,
  },
  key_person: {
    en: (p) => `For help from a person, press ${p.key}.`,
    hi: (p) => `किसी व्यक्ति से मदद के लिए ${p.key} दबाएँ।`,
    ta: (p) => `ஒருவரின் உதவிக்கு ${p.key} ஐ அழுத்துங்கள்.`,
  },
  key_address: {
    en: (p) => `To give your address to a person from our team, press ${p.key}. Or send it as a reply to our message.`,
    hi: (p) => `हमारी टीम के किसी व्यक्ति को अपना पता बताने के लिए ${p.key} दबाएँ। या हमारे संदेश के जवाब में पता भेजें।`,
    ta: (p) => `எங்கள் குழுவில் ஒருவரிடம் முகவரியை சொல்ல ${p.key} ஐ அழுத்துங்கள். அல்லது எங்கள் செய்திக்கு பதிலாக முகவரியை அனுப்புங்கள்.`,
  },
  key_stop: {
    en: (p) => `To stop all our calls and messages, press ${p.key}.`,
    hi: (p) => `हमारे सभी कॉल और संदेश बंद करने के लिए ${p.key} दबाएँ।`,
    ta: (p) => `எங்கள் எல்லா அழைப்புகளையும் செய்திகளையும் நிறுத்த ${p.key} ஐ அழுத்துங்கள்.`,
  },
  ask_day: { en: () => 'Which day should we come?', hi: () => 'हम किस दिन आएँ?', ta: () => 'எந்த நாள் வரட்டும்?' },
  ask_slot: { en: () => 'At what time?', hi: () => 'किस समय?', ta: () => 'எந்த நேரம்?' },
  key_for: {
    en: (p) => `For ${p.what}, press ${p.key}.`,
    hi: (p) => `${p.what} के लिए ${p.key} दबाएँ।`,
    ta: (p) => `${p.what}: ${p.key} ஐ அழுத்துங்கள்.`,
  },
  confirm: {
    en: (p) => `Your new delivery: ${p.when}. To confirm, press 1. To change it, press 2.`,
    hi: (p) => `आपकी नई डिलीवरी: ${p.when}। पुष्टि के लिए 1 दबाएँ। बदलने के लिए 2 दबाएँ।`,
    ta: (p) => `உங்கள் புதிய டெலிவரி: ${p.when}. உறுதி செய்ய 1 ஐ அழுத்துங்கள். மாற்ற 2 ஐ அழுத்துங்கள்.`,
  },
  confirm_rto: {
    en: () => 'We will cancel the delivery and send the order back. This cannot be undone. To confirm, press 1. To go back, press 2.',
    hi: () => 'हम डिलीवरी रद्द करके ऑर्डर वापस भेज देंगे। इसे बाद में बदला नहीं जा सकता। पुष्टि के लिए 1 दबाएँ। पीछे जाने के लिए 2 दबाएँ।',
    ta: () => 'டெலிவரியை ரத்து செய்து ஆர்டரை திருப்பி அனுப்புவோம். இதை பிறகு மாற்ற முடியாது. உறுதி செய்ய 1 ஐ அழுத்துங்கள். பின்செல்ல 2 ஐ அழுத்துங்கள்.',
  },
  booked: {
    en: (p) => `Thank you. Your delivery is booked for ${p.when}. Please keep your phone on.`,
    hi: (p) => `धन्यवाद। आपकी डिलीवरी बुक हो गई है: ${p.when}। कृपया फ़ोन चालू रखें।`,
    ta: (p) => `நன்றி. உங்கள் டெலிவரி பதிவு செய்யப்பட்டது: ${p.when}. போனை ஆன் செய்து வைத்திருங்கள்.`,
  },
  cash: { en: () => 'Please keep the cash ready.', hi: () => 'कृपया नकद तैयार रखें।', ta: () => 'பணத்தை தயாராக வைத்திருங்கள்.' },
  returned: {
    en: () => 'Done. The order will go back to the seller.',
    hi: () => 'हो गया। ऑर्डर विक्रेता के पास वापस जाएगा।',
    ta: () => 'முடிந்தது. ஆர்டர் விற்பனையாளருக்கு திரும்பும்.',
  },
  waiting: {
    en: () => 'We have noted this. We will send you a message once it is confirmed.',
    hi: () => 'हमने नोट कर लिया है। पुष्टि होते ही हम आपको संदेश भेजेंगे।',
    ta: () => 'குறித்துக்கொண்டோம். உறுதியானதும் உங்களுக்கு செய்தி அனுப்புவோம்.',
  },
  person: {
    en: () => 'A person from our team will contact you.',
    hi: () => 'हमारी टीम का कोई व्यक्ति आपसे संपर्क करेगा।',
    ta: () => 'எங்கள் குழுவில் ஒருவர் உங்களை தொடர்பு கொள்வார்.',
  },
  stopped: {
    en: () => 'You will not get any more calls or messages from us.',
    hi: () => 'अब आपको हमारी ओर से कोई कॉल या संदेश नहीं आएगा।',
    ta: () => 'இனி எங்களிடமிருந்து அழைப்புகளோ செய்திகளோ வராது.',
  },
  already_booked: {
    en: (p) => `Your delivery is already booked for ${p.when}.`,
    hi: (p) => `आपकी डिलीवरी पहले से बुक है: ${p.when}।`,
    ta: (p) => `உங்கள் டெலிவரி ஏற்கனவே பதிவு செய்யப்பட்டுள்ளது: ${p.when}.`,
  },
  already_returned: {
    en: () => 'This order is already being returned.',
    hi: () => 'यह ऑर्डर पहले से वापस भेजा जा रहा है।',
    ta: () => 'இந்த ஆர்டர் ஏற்கனவே திருப்பி அனுப்பப்படுகிறது.',
  },
  too_late: { en: () => 'That time has already passed.', hi: () => 'वह समय निकल चुका है।', ta: () => 'அந்த நேரம் முடிந்துவிட்டது.' },
  wrong_key: {
    en: () => 'Sorry, that key does not work here.',
    hi: () => 'माफ़ कीजिए, यह बटन यहाँ काम नहीं करता।',
    ta: () => 'மன்னிக்கவும், அந்த எண் இங்கே வேலை செய்யாது.',
  },
  no_key: { en: () => 'We did not hear a key.', hi: () => 'हमें कोई बटन नहीं मिला।', ta: () => 'நீங்கள் எதையும் அழுத்தவில்லை.' },
  chat: {
    en: () => 'You can reply to our message at any time.',
    hi: () => 'आप हमारे संदेश का जवाब कभी भी दे सकते हैं।',
    ta: () => 'எங்கள் செய்திக்கு எப்போது வேண்டுமானாலும் பதில் அனுப்பலாம்.',
  },
  goodbye: { en: () => 'Goodbye.', hi: () => 'नमस्ते।', ta: () => 'நன்றி, வணக்கம்.' },
} satisfies Record<string, Record<Voice, (p: P) => string>>;
export type Line = keyof typeof T;
export const speak = (l: Voice, k: Line, p: P = {}): string => (T[k] as Record<Voice, (p: P) => string>)[l](p);
export const allLines = T as Record<string, Record<Voice, (p: P) => string>>;

const NEAR: Record<Voice, [today: string, tomorrow: string]> = { en: ['today', 'tomorrow'], hi: ['आज', 'कल'], ta: ['இன்று', 'நாளை'] };
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];
/** Aloud, the short forms of a chat ("சனி") sound cut off. */
const DAYS_TA = ['ஞாயிற்றுக்கிழமை', 'திங்கட்கிழமை', 'செவ்வாய்க்கிழமை', 'புதன்கிழமை', 'வியாழக்கிழமை', 'வெள்ளிக்கிழமை', 'சனிக்கிழமை'];
/** "tomorrow, Thursday, 24 December". The full date is always said: Hindi "कल" is both yesterday and tomorrow. */
export function spokenDay(l: Voice, iso: string, now: number): string {
  const near = iso === isoDay(now) ? NEAR[l][0] + ', ' : iso === isoDay(now, 1) ? NEAR[l][1] + ', ' : '';
  return `${near}${(l === 'ta' ? DAYS_TA : DAYS[l])[weekday(iso)]}, ${Number(iso.slice(8))} ${(l === 'en' ? MONTH_EN : MONTHS[l])[Number(iso.slice(5, 7)) - 1]}`;
}
const PART_EN: Record<Slot, string> = { morning: 'in the morning', afternoon: 'in the afternoon', evening: 'in the evening' };
export const spokenWhen = (l: Voice, iso: string, s: Slot, now: number) => `${spokenDay(l, iso, now)}, ${l === 'en' ? PART_EN[s] : slotName(l, s)}`;
export const spokenSlot = (l: Voice, s: Slot) => slotName(l, s);

// ---------- What Twilio reads ----------
const xml = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
const doc = (inner: string) => `<?xml version="1.0" encoding="UTF-8"?><Response>${inner}</Response>`;
const sayIt = (l: Voice, text: string) => `<Say language="${SPEAKER[l][0]}" voice="${SPEAKER[l][1]}">${xml(text)}</Say>`;
/** Asks for one key. Silence also comes back to us, so we can ask again. */
export const ask = (l: Voice, text: string, url: string) =>
  doc(`<Gather input="dtmf" numDigits="1" timeout="6" actionOnEmptyResult="true" method="POST" action="${xml(url)}">${sayIt(l, text)}</Gather>`);
export const end = (l: Voice, text: string) => doc(`${sayIt(l, text)}<Hangup/>`);
export const hangUp = () => doc('<Hangup/>');
/** We need a moment longer than Twilio waits. It asks for the same step again and then gets the finished answer. */
export const hold = (url: string) => doc(`<Pause length="1"/><Redirect method="POST">${xml(url)}</Redirect>`);

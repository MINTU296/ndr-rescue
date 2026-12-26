import type { Slot } from '../tms/client.ts';
import { clean, detectLang, norm, words, type Lang } from './text.ts';
import { parseWhen } from './when.ts';
import { NO_LANDMARK } from './address.ts';
import { onlyIfHome, putRight } from './agree.ts';

export type Flag =
  | 'stop'
  | 'abuse'
  | 'promise'
  | 'rto'
  | 'want'
  | 'keep'
  | 'prepaid'
  | 'no_prepaid'
  | 'cash'
  | 'no_cash'
  | 'human'
  | 'who'
  | 'which'
  | 'amount'
  | 'status'
  | 'complaint'
  | 'later'
  | 'wrong_person'
  | 'received'
  | 'paid'
  | 'address_ok'
  | 'where'
  | 'why'
  | 'grievance'
  | 'busy'
  | 'stop_maybe'
  | 'dont_know'
  | 'address_bad'
  | 'thanks'
  | 'greeting'
  | 'not_ordered'
  /** They only confirm that they refused it at the door, and do not say what should happen now. */
  | 'refused'
  | 'pin_same'
  | 'no_landmark'
  | 'offtopic'
  /** Asks for the exact hour, which we cannot promise. */
  | 'exact'
  /** Asks which days and times there are. */
  | 'slots'
  /** Somebody else will take the parcel: "leave it with the watchman". */
  | 'handover'
  /** Wants a call from the courier before he comes. */
  | 'call_first'
  /** The money was there, but the courier could not give change. */
  | 'small_change'
  /** Did not understand our question. */
  | 'huh'
  /** Says why they missed the courier ("was not at home"). Not a refusal. */
  | 'missed'
  /** The parcel arrived open, broken or wrong. Only a person can sort that out. */
  | 'damaged';

export type Nlu = {
  flags: Set<Flag>;
  yes: boolean;
  no: boolean;
  date: string | null;
  slot: Slot | null;
  far: boolean;
  flexible: boolean;
  /** Something was said that we did not understand (a leftover number, "wait"), so a "yes" in the same message is not safe. */
  unsure?: boolean;
  /** A day the customer says does not suit them ("I have a function tomorrow"). */
  avoid?: string | null;
  /** The day and the time of day they said no to: "ok but not tomorrow". */
  not?: { date: string | null; slot: Slot | null };
  /** How many words of the message nobody could place. With half an answer ("in the evening, naalanniku"), the other half may be among them. */
  unknown?: number;
  lang: Lang | null;
  askLang: Lang | null;
  source: 'rules' | 'llm';
};

const rx = (s: string) => new RegExp(s, 'iu');

// STOP. "bus stop", "don't stop the delivery", "shut the gate" and "stop the order" are not opt-outs.
/** A message is a plain STOP when nothing is left of it but a stop word and small talk: "ok stop", "just stop bro", "ye sab band karo". */
const STOP_WORD = words(
  [
    'stop',
    'stopp',
    'stpo',
    'satop',
    'sotp',
    'stoop',
    'stop pannunga',
    'stop pannu',
    'stop pannidunga',
    'unsubscribe',
    'unsub',
    'st0p',
    'opt out',
    'optout',
    'opt me out',
    'band karo',
    'band kar do',
    'band kar',
    'band kijiye',
    'band karein',
    'band kar dijiye',
    'bandh karo',
    'roko',
    'rok do',
    'स्टॉप',
    'बंद करो',
    'बंद करें',
    'बंद कीजिए',
    'बंद कर दो',
    'बंद कर दीजिए',
    'रोको',
    'रोकें',
    'रोक दो',
    'niruthu',
    'niruthunga',
  ],
  'gu',
);
const STOP_WORD_TA = /(?<![\p{L}\p{M}])(?:ஸ்டாப்|நிறுத்து(?:ங்கள்|ங்க)?|நிறுத்தவும்|நிறுத்திடுங்க|நிறுத்துங்களேன்)(?![\p{L}\p{M}])/gu;
const SMALL_TALK = words(
  [
    'please',
    'pls',
    'plz',
    'plss',
    'kindly',
    'ok',
    'okay',
    'okk',
    'k',
    'just',
    'now',
    'right now',
    'immediately',
    'it',
    'all',
    'this',
    'these',
    'all this',
    'everything',
    'i said',
    'said',
    'told you',
    'told you to',
    'i told you',
    'enough',
    'nonsense',
    'no',
    'nahi',
    'hey',
    'hi',
    'hello',
    'bro',
    'bhai',
    'bhaiya',
    'yaar',
    'yar',
    'sir',
    'madam',
    'mam',
    'ji',
    'haan',
    'yes',
    'oh',
    'so',
    'then',
    'again',
    'at once',
    'thanks',
    'thank you',
    'karo',
    'kar do',
    'karna',
    'kar',
    'do',
    'ab',
    'abhi',
    'bas',
    'ye',
    'yeh',
    'sab',
    'yeh sab',
    'isko',
    'ise',
    'turant',
    'अब',
    'अभी',
    'बस',
    'ये',
    'यह',
    'सब',
    'इसे',
    'जी',
    'भाई',
    'प्लीज',
    'प्लीज़',
    'कृपया',
    'करो',
    'कर दो',
    'करें',
    'तुरंत',
    'हां',
    'नहीं',
    'ठीक है',
  ],
  'gu',
);
const SMALL_TALK_TA =
  /(?<![\p{L}\p{M}])(?:பண்ணுங்க(?:ள்)?|பண்ணு|செய்யுங்கள்|இதை|இத|எல்லாம்|எல்லாத்தையும்|ப்ளீஸ்|பிளீஸ்|தயவு\s*செய்து|சரி|ஓகே|உடனே|இப்போ(?:வே)?|போதும்)(?![\p{L}\p{M}])/gu;
const BUS_STOP = /(?<![\p{L}\p{M}\p{N}])(?:bus|bas|बस|பஸ்|பேருந்து)\s*-?\s*(?:stop|स्टॉप|ஸ்டாப்)(?![\p{L}\p{M}])/u;
const isPlainStop = (full: string) => {
  if (/^[^\p{L}\p{N}]*🛑[^\p{L}\p{N}]*$/u.test(full)) return true;
  if (BUS_STOP.test(full)) return false; // "बस" is both "bus" and "enough"
  const t = full.replace(/(?<![\p{L}\p{N}])s[\s.\-]+t[\s.\-]+o[\s.\-]+p(?![\p{L}\p{N}])/u, 'stop');
  if (t.search(STOP_WORD) < 0 && t.search(STOP_WORD_TA) < 0) return false;
  return !/[\p{L}\p{N}]/u.test(t.replace(STOP_WORD, ' ').replace(STOP_WORD_TA, ' ').replace(SMALL_TALK, ' ').replace(SMALL_TALK_TA, ' '));
};
const MSG =
  '(?:messag\\w*|msgs?|msgin?g|msging|sandesh|texts?|texting|sms|pings?|pinging|notifications?|whats\\s?app\\w*|contact\\w*|मैसेज|मेसेज|संदेश|पिंग|नोटिफिकेशन|व्हाट्सएप|व्हाट्सऐप|एसएमएस)';
const TA_MSG = '(?:மெ(?:சே|ஸே|செ|ஸெ)ஜ|மேசேஜ|செய்தி|எஸ்எம்எஸ்)';
/** Roman Tamil for "do not send / do / put": anupadheenga, pannaadhinga, podathe. */
const TA_DONT = '(?:an+u+p+|pan+|po+d+|sey+|sei)\\w*a+[td][tdh]*(?:e+|i+)(?:n+g+[ao]*|y+)?';
/** "This number", "my phone", "WhatsApp": what they do not want there are the messages, not the parcel. */
const HERE_HI =
    '(?:(?:is|iss|isi|mere|mera|hamare|humare|apne)\\s+)?(?:number|nambar|phone|fone|mobile|whats ?app|watsapp|inbox)\\s+(?:pe|par|pr|me|mein|mei)',
  HERE_DEV = '(?:(?:इस|इसी|मेरे|हमारे|अपने)\\s+)?(?:नंबर|नम्बर|फोन|मोबाइल|व्हाट्सएप|व्हाट्सऐप|वॉट्सऐप)\\s+(?:पर|पे|में)',
  AGAIN_HI = '(?:(?:dobara|dubara|phir se|phir|fir|aage se|ab se|ab|aur|kabhi|koi|please|pls)\\s+)*',
  AGAIN_DEV = '(?:(?:दोबारा|दुबारा|फिर से|फिर|आगे से|अब से|अब|और|कभी|कोई|कृपया|प्लीज)\\s+)*',
  NOTHING_HI =
    '(?:kuch|kuchh|ye sab|yeh sab|aisa kuch|aise)\\s+(?:bhi\\s+)?(?:(?:mat|na|nahi|nahin|nhi)\\s+(?:bhej\\w*|aana|aane|aaye)|bhejna\\s+band\\s+kar\\w*)',
  NOTHING_DEV = '(?:कुछ|ये सब|यह सब|ऐसा कुछ)\\s+(?:भी\\s+)?(?:(?:मत|न|ना|नहीं)\\s+(?:भेज|आना|आने|आए)\\S*|भेजना\\s+बंद\\s+कर\\S*)',
  HERE_TA = '(?:(?:இந்த|இதே|என்|என்னோட|எங்க)\\s+)?(?:நம்பருக்கு|நம்பர்ல|நம்பரில்|எண்ணுக்கு|எண்ணில்|ஃபோனுக்கு|போனுக்கு|ஃபோன்ல|போன்ல|வாட்ஸப்ல|வாட்ஸ்அப்ல|வாட்ஸ்அப்பில்|வாட்சப்ல)',
  HERE_TAL = '(?:(?:indha|intha|idhe|en|ennoda|enga)\\s+)?(?:(?:number|nambar|phone|mobile|whats ?app)\\s?(?:u?k+u|la|ukku))',
  LIST_HI = '(?:list|lists|system|record|records|database|data base|db|contacts?|group|yahan)\\s+(?:me\\s+|mein\\s+)?se',
  DROP_HI = '(?:hata\\w*|nikal\\w*|nikaal\\w*|delete|remove|uda|udaa|mita\\w*|bahar|baahar|saaf|clear)',
  LIST_DEV = '(?:लिस्ट|सूची|सिस्टम|रिकॉर्ड|रिकार्ड|डेटाबेस|डाटाबेस|ग्रुप|यहां)\\s+(?:में\\s+)?से',
  DROP_DEV = '(?:हटा|निकाल|डिलीट|उडा|मिटा|बाहर|साफ|रिमूव)',
  HERE_EN = '(?:on|to|at)\\s+(?:(?:this|my|our)\\s+(?:number|phone|mobile|cell|whats ?app|inbox)|whats ?app)\\b';
const STOP_MSG = [
  rx(`${HERE_HI}\\s+${AGAIN_HI}${NOTHING_HI}|\\b${NOTHING_HI}\\s+${HERE_HI}\\b`),
  rx(`${HERE_DEV}\\s+${AGAIN_DEV}${NOTHING_DEV}|${NOTHING_DEV}\\s+${HERE_DEV}(?![\\p{L}\\p{M}])`),
  rx(
    `${HERE_TA}\\s+(?:(?:இனிமே|இனிமேல்|இனி|மறுபடியும்|திரும்ப|திரும்பவும்)\\s+)*(?:எதுவும்|எதுவுமே|ஒண்ணும்|ஒன்னும்|ஒன்றும்)\\s*(?:அனுப்பாத|அனுப்ப\\s*(?:வேண்டாம்|வேணாம்|கூடாது))|\\b${HERE_TAL}\\s+(?:(?:inime\\w*|ini|marubadiyum|thirumba\\w*)\\s+)*(?:edhuvum|ethuvum|edhuvume|ethuvume|onnum|onnume)\\s+(?:${TA_DONT}|anup+a\\s+(?:ve?nd?a+m|vena+m|koodadhu|kudadhu))`,
  ),
  rx(
    `(?:don'?t|\\bdnt|do not|\\bnever)\\s+(?:(?:ever|you|dare|want|to|like)\\s+)*(?:send|write|post|get|receive)\\s+(?:(?:me|us|any|anything|something|any ?more|more|these|this|such|stuff|things?|kind|of|again|like|that)\\s+)*${HERE_EN}|(?:don'?t|\\bdnt|do not)\\s+want\\s+(?:anything|any of this|any of these|these things)\\s+${HERE_EN}|\\bnothing\\s+(?:(?:more|else|again|further)\\s+)*${HERE_EN}|\\bnever\\s+send\\s+(?:me|us)\\s+(?:anything|any ?more)\\s+(?:again|more)\\b`,
  ),
  rx(
    `(?:\\bband|बंद|\\brok|रोक)\\s+(?:kar\\w*|kr\\w*|kijiye|do|कर\\S*|कीजिए|दो|दीजिए)(?:\\s+(?:do|dijiye|de|दो|दीजिए))?\\s+(?:(?:ab|ye|yeh|ye sab|sab|saare|apne|aap|aise|itne|faltu|मुझे|mujhe|अब|ये|यह|सब|सारे|अपने|ऐसे|इतने|फालतू)\\s+){0,4}${MSG}`,
  ),
  rx(`^\\W*(?:(?:aur|ab|और|अब)\\s+)+(?:koi\\s+|कोई\\s+)?${MSG}\\s+(?:nahi|nahin|nhi|mat|नहीं|मत)(?:\\s+(?:please|pls|plz|bhai|yaar|ji|प्लीज))?\\W*$`),
  rx('\\b(?:lose|forget|erase)\\s+(?:my|this)\\s+(?:number|no|contact|phone)\\b'),
  // "Take me off", "I want my number removed from your list"
  rx(
    '\\btake me off\\b(?!\\s+(?:guard|the (?:road|bus)))|\\b(?:me|my (?:number|no|contact|name|phone))\\s+(?:to be\\s+)?(?:removed|deleted|erased|dropped|taken off)\\b.{0,16}\\b(?:list|lists|database|system|records?|contacts?)\\b',
  ),
  // "Mera number apne system se uda do", "apni list se mera naam nikal do"
  rx(
    `\\b(?:mera|meri|mere|mujhe|mujhko|hame|humein|hamara|humara)\\b(?:\\s+(?:number|nambar|no|naam|name|contact|phone|details?|ko))*(?:\\s+(?:ab|please|pls|turant|abhi|bhi))*(?:\\s+(?:apn[ei]|aapk[ei]|tumhar[ei]|is|iss|ye|yahan))*\\s+${LIST_HI}\\s+${DROP_HI}|\\b(?:apn[ei]|aapk[ei]|tumhar[ei]|is|iss)\\s+${LIST_HI}\\s+(?:mera|mujhe|mujhko|hame|hamara|humara)\\s+(?:\\w+\\s+){0,2}${DROP_HI}|\\b(?:mera|hamara|humara)\\s+(?:number|nambar|no|naam|contact)\\s+(?:ko\\s+)?${DROP_HI}(?:\\s+(?:do|dijiye|dena|de|kar|kardo|karo))*\\s+(?:apn[ei]|aapk[ei]|tumhar[ei])\\s+${LIST_HI}`,
  ),
  rx(
    `(?:मेरा|मेरी|मेरे|मुझे|हमें|हमारा)(?:\\s+(?:नंबर|नम्बर|नाम|कॉन्टैक्ट|फोन|को))*(?:\\s+(?:अब|प्लीज|कृपया|तुरंत|अभी|भी))*(?:\\s+(?:अपने|अपनी|आपके|आपकी|इस))*\\s+${LIST_DEV}\\s+${DROP_DEV}|(?:अपने|अपनी|आपके|आपकी|इस)\\s+${LIST_DEV}\\s+(?:मेरा|मुझे|हमें|हमारा)\\s+(?:\\S+\\s+){0,2}${DROP_DEV}`,
  ),
  rx(
    '^(?!.*\\b(?:order|item|product|parcel|address)\\b).*(?:\\b(?:list|system|database|record|records|contact|contacts|group)\\s*(?:la|le|il)?\\s*(?:irundh?u|irunth?u|irnthu|lendhu|lerndhu|lrundhu)\\b.{0,24}\\b(?:thook\\w*|thuk\\w*|eduth\\w*|edunga|neek\\w*|ne?ekk?i\\w*|delete|remove|azhi\\w*|azhich\\w*)|\\b(?:thook\\w*|thuk\\w*|eduthud\\w*|neek\\w*|delete|remove|azhich\\w*)\\b.{0,16}\\b(?:unga|ungaloda)\\s+(?:list|system|database|record|records))',
  ),
  rx(
    '^(?!.*(?:பொருள|ஆர்டர|ஐட்டம|பார்சல|அட்ரஸ|முகவரி)).*(?:(?:லிஸ்ட்|சிஸ்டம்|டேட்டாபேஸ்|ரெக்கார்ட்|பட்டியல)\\S*.{0,30}(?:எடுத்து|எடுங்க|நீக்|தூக்|அழி|டெலிட்|ரிமூவ்)|(?:எடுத்துடு|நீக்|தூக்|அழி|டெலிட்|ரிமூவ்)\\S*.{0,16}(?:லிஸ்ட்|சிஸ்டம்|டேட்டாபேஸ்|ரெக்கார்ட்|பட்டியல))',
  ),
  // "I never want another message", "not one more text", "let this be your last message"
  rx(
    `(?:don'?t|\\bdnt|do not|\\bnever)\\s+(?:(?:ever|to|you|dare)\\s+)*(?:want|need|wish|send|like)\\s+(?:(?:to|get|see|receive|have|me|us|even)\\s+)*(?:another|a single|one more|any other)\\s+(?:\\w+\\s+)?${MSG}|\\b(?:not|no)\\s+(?:one more|another|a single)\\s+(?:more\\s+)?${MSG}(?!\\s+(?:came|come|was|has|received|arrived|reached|from (?:the\\s+)?(?:courier|boy|driver)))|\\b(?:let|should|must|has to|have to|needs? to|better)\\b.{0,16}\\b(?:the|your|ur)\\s+(?:very\\s+)?last\\s+${MSG}|\\b(?:end|cut|kill|halt|discontinue|terminate|finish)\\s+(?:(?:out|it|off|with|all|the|these|this|your|ur|those|such)\\s+){0,4}${MSG}`,
  ),
  // "Message bhejna khatam karo", "ye message ka silsila band karo", "mere number pe mat likhna"
  rx(
    `${MSG}\\s+(?:(?:ka|ke|ye|yeh|bhejna|bhejne|karna|karne|silsila|natak|drama|chakkar|sab|yahin|yahi|ab|abhi|bhi|hi|se|toh?)\\s+){0,5}(?:khatam|khatm|khtm|finish)\\s+(?:karo|kar do|kardo|kar dijiye|kijiye|kariye|karna)\\b|${MSG}\\s+(?:bhejna|karna)\\s+(?:chh?od|chh?or)\\s*(?:do|dijiye|dena|de)\\b|\\b(?:mujhe|mujhko|hame|(?:mere|is|iss|isi)\\s+(?:number|nambar|no)\\s+(?:pe|par|pr))\\s+(?:(?:dobara|dubara|phir|kabhi|ab|aage se|please|pls)\\s+)*(?:mat|na)\\s+likh\\w*|\\b(?:dobara|dubara|phir|kabhi)\\s+(?:kabhi\\s+)?(?:mat|na)\\s+likh\\w*\\s+(?:mere|is|iss|mujhe)\\b`,
  ),
  rx(
    `${MSG}\\s+(?:(?:का|के|ये|यह|भेजना|भेजने|करना|करने|सिलसिला|नाटक|ड्रामा|चक्कर|सब|यहीं|अब|अभी|भी|ही|से|तो)\\s+){0,5}(?:खत्म|ख़त्म)\\s+(?:करो|कर दो|कर दीजिए|कीजिए|करिए|करें|करना)|${MSG}\\s+(?:भेजना|करना)\\s+(?:छोड[़]?|बंद)\\s*(?:दो|दीजिए|देना|दें)|(?:मुझे|मुझको|हमें|(?:मेरे|इस|इसी)\\s+(?:नंबर|नम्बर)\\s+(?:पर|पे))\\s+(?:(?:दोबारा|दुबारा|फिर|कभी|अब|आगे से|कृपया|प्लीज)\\s+)*(?:मत|न|ना)\\s+लिख|(?<![\\p{L}\\p{M}])बस\\s+कर(?:ो|िए|ें)?\\s+(?:ये|यह|अब)?\\s*${MSG}`,
  ),
  // "Msg varakoodadhu", "message anuppuradha vidunga", "enaku unga message thevai illa", "எனக்கு எழுதாதீங்க"
  rx(
    `${MSG}\\s*(?:um|ume|ah|a|kooda|edhuvum|endha|enaku|enakku|ini|inime\\w*|\\s)*\\s*var(?:a|ave|avae)\\s?k?k[ou]{1,2}d[ae]*(?:dh?|th?)+u|${MSG}\\s*(?:\\w+\\s+)?(?:the+va+i?y?e?|thevaiye|thevaye)\\s*(?:il+a|il+ai|il+e)\\b|${MSG}\\s+(?:anup+u?r\\w*|pan+u?r\\w*|podu?r\\w*)\\s+(?:vidunga|vit+u\\w*|podhum|pothum|venam|vendam|niru\\w*)|\\b(?:enaku|enakku|enaki|number\\s?k+u|numberuk+u)\\s+(?:(?:ini|inime\\w*|thirumba\\w*)\\s+)*e(?:zh|l|z)udh?a(?:dh?|th?)+(?:ee?|i)n?ga`,
  ),
  rx(
    `${TA_MSG}\\S*\\s*(?:\\S+\\s+)?வர(?:வே)?(?:க்)?\\s*கூடாது|${TA_MSG}\\S*\\s*(?:எனக்கு\\s*|எங்களுக்கு\\s*)?தேவை\\s*(?:யில்ல|இல்ல|யே\\s*இல்ல)|${TA_MSG}\\S*\\s*(?:அனுப்புற|பண்ற|பண்ணுற|போடுற)\\S*\\s*(?:விடு|விட்டு|போதும்|வேண்டா|வேணா)|(?:எனக்கு|நம்பருக்கு)\\s*(?:(?:இனி|இனிமே|இனிமேல்|திரும்ப)\\s*)*எழுதாத`,
  ),
  rx(
    "(?:don'?t|\\bdnt|do not|\\bnever)\\s+(?:ever\\s+)?(?:disturb|bother|trouble|harass|spam|irritate|annoy)\\s+(?:me|us)\\s+(?:again|ever|any ?more)\\b(?!\\s+(?:at|in|before|after|when|while|during|between|today|tomorrow))",
  ),
  rx(
    '\\b(?:msg|message|sms|text)\\w*\\b.{0,24}\\bni(?:ru|r)(?:th|t|tt)+[ui]\\w*|\\bni(?:ru|r)(?:th|t|tt)+u\\w*.{0,16}\\b(?:msg|message|sms|text)\\w*\\b',
  ), // "msg anupardha niruthunga"
  rx(
    `(?<!bus |don't |dont |not |non |non-)\\bstop\\b.{0,20}(?:${MSG}|communicat\\w*|correspondence|sending\\b(?!\\s+(?:him|her|them|it|someone|somebody|people|(?:the|this|that|your|ur|my|a)\\s+(?:\\w+\\s+)?(?:boy|guy|man|person|courier|parcel|order|package|item)|couriers?|parcels?)\\b)|bhejna|spam|calls\\b|bothering|disturbing|harassing|bugging|pestering|annoying|irritating)`,
  ),
  rx("(?<!don't |dont |not )\\bstop calling\\b(?!\\s*(?:(?:me|us|my \\w+|this number)\\s+)?(?:at|in|before|after|when|while|during|between)\\b)"),
  rx(`\\b(?:na|mat|nahi)\\s+(?:koi\\s+)?${MSG}\\s+(?:kar\\w*|kr\\w*|bhej\\w*)\\b`),
  rx(
    `\\bna\\s+(?:call|phone)\\s+(?:kar(?:o|na|iye|ein|en)|kr(?:o|na)|kijiye)[\\s,]+(?:aur\\s+)?na\\s+(?:koi\\s+)?${MSG}|(?<![\\p{L}\\p{M}])न\\s+(?:कॉल|फोन)\\s+(?:कर|कीजि)\\S*\\s+(?:और\\s+)?न\\s+${MSG}`,
  ),
  rx(
    `^\\W*(?:please |pls )?no\\s+(?:more\\s+|further\\s+)?(?:(?:phone\\s+)?calls?\\s*(?:or|nor|and|\\/|&)\\s*)?${MSG}(?:\\s*(?:or|nor|and|\\/|&)\\s*calls?)?(?:\\s+(?:please|pls|plz|to me|again))?\\W*$`,
  ),
  rx(
    `(?:don'?t|\\bdnt|do not|\\bnever|\\bstop)\\s+(?:ever\\s+)?(?:call|phone|ring)\\w*(?:\\s+(?:me|us|again|any ?more))*\\s*(?:or|nor|and|\\/|&)\\s*(?:to\\s+)?${MSG}(?!.{0,20}(?:before|until|till|instead|only))`,
  ),
  rx(`^(?!.*\\b(?:want|deliver\\w*|chahiye|bhej\\w*|send|bring)\\b).*\\bcancel\\w*\\s+(?:(?:all|these|the|this|your|ur|my)\\s+){0,2}${MSG}`),
  rx(`\\b(?:nahi|nahin|nhi|na|mat)\\s+(?:bhejo|bhejna|karo|karna|chahiye)\\s+(?:koi\\s+)?${MSG}`),
  rx(`\\bbas\\s+karo?\\b.{0,12}${MSG}`),
  rx(`(?:रोक|बंद कर)\\S*(?:\\s+(?:दो|दीजिए|करो))?\\s+(?:ये |यह |अब )*${MSG}`),
  rx('\\b(?:msg|message|messages|sms|whatsapp)\\b.{0,20}\\b(?:pann?a?dh?in?ga|pann?a?dh?e|anu?ppa?dh?(?:ee?|i)n?ga|anu?ppa?dh?e|vend?a+m|venam)\\b'),
  // "inimey message anupaadheenga", "msg pannadheenga": the vowels and the h come and go.
  rx(`\\b(?:msg|message|messages|sms|whatsapp|text)\\w*\\b.{0,20}\\b${TA_DONT}\\b|\\b(?:inime+l?u?y?|ini|iniyum)\\b.{0,24}\\b${TA_DONT}\\b`),
  rx(
    '\\b(?:en|ennoda|enoda|namma)\\s+(?:number|nambar|phone number|peru|contact)\\w*\\b.{0,12}\\b(?:remove|delete|thook\\w*|thuk\\w*|eduth\\w*|edunga|neek\\w*)\\b',
  ),
  rx('\\b(?:message|msg|sms)\\w*\\b.{0,10}\\b(?:band|bandh)\\s+(?:kar\\w*|kr\\w*|ho(?!\\s*ga?y)\\w*)'),
  rx('(?:मुझे|मुझसे|हमें|हमसे)?\\s*(?:संपर्क|कॉन्टैक्ट|कांटेक्ट)\\s*(?:मत|न|ना|नहीं)\\s*(?:कर|कीजिए|रख)'),
  rx('\\b(?:contact|sampark)\\s+(?:mat|na)\\s+(?:kar\\w*|kijiye)\\b'),
  rx(`${MSG}.{0,20}(?:\\bmat\\b|\\bband\\b|\\bbandh\\b|\\bna kar|\\bnahi chahiye|\\bstop\\b|मत|बंद|नहीं चाहिए|vendam|anuppatheenga|anupadheenga)`),
  // Only these words may stand in between: "never got a message" and "I don't have whatsapp" are not opt-outs.
  rx(
    `(?:don'?t|\\bdnt|\\bdun'?t|do not|never|no more|no longer|stop)\\s+(?:(?:ever|to see|you|dare|want|need|wish|like|send|sending|write|keep|again|me|us|to|get|receive|any|more|your|ur|these|those|this|such|further|of|the|all)\\s+){0,7}(?!(?:contact|messag|text|whatsapp)\\w*ed\\b)${MSG}(?!.{0,12}(?:before|until|till))`,
  ),
  rx(`\\b(?:quit|cease|enough (?:of|with))\\b.{0,20}(?:${MSG}|sending|spamming|bothering|disturbing)`),
  rx(
    '\\b(?:take|get|remove|delete|drop|cut)\\s+(?:me|my (?:number|no|contact|name|phone))\\b.{0,24}\\b(?:off|from|out of)\\b.{0,20}\\b(?:list|lists|database|db|system|records?|group|this|here|contacts?)\\b',
  ),
  rx("(?:don'?t|do not|never|no longer|not)\\b.{0,20}\\bhear (?:anything )?from (?:you|u|this)\\b"),
  rx("(?:don'?t|\\bdnt|do not|never)\\s+(?:ever\\s+)?write\\s+(?:to\\s+)?(?:me|us|here|this number)\\b"),
  rx("(?:\\bstop\\b|\\bno more\\b|don'?t (?:want|send)|do not (?:want|send))\\s.{0,14}\\b(?:notifications?|alerts?|reminders?)\\b"),
  rx(`${MSG}.{0,20}\\b(?:na|nahi|nahin|nhi)\\s+(?:bhejo|bhejna|bhejiye|bhejiyega|bhejein|bheje|bhejen|karo|karna|karein|kijiye|kijiyega)\\b`),
  rx(`${MSG}.{0,20}(?<![\\p{L}\\p{M}])(?:न|ना|नहीं)\\s*(?:भेजो|भेजना|भेजें|भेजिए|भेजे|करो|करना|करें|कीजिए)`),
  rx(
    '(?<!house |flat |ghar ka |purana |old |galat )\\b(?:number|no|nambar)\\b.{0,14}\\b(?:hata|delete|nikal)\\s*(?:do|dijiye|dena|den|de|o|kar\\w*)\\b',
  ),
  rx('(?<!मकान |घर का )नंबर.{0,14}(?:हटा|निकाल|डिलीट)'),
  rx('(?:நம்பர|எண்ண?ை).{0,34}(?:எடுத்து|நீக்|டெலிட்)'),
  rx(`${TA_MSG}\\S*.{0,25}(?:அனுப்பாத|அனுப்பாம|போடாத|பண்ணாத|வேண்டா|வேணாம்|நிறுத்)`),
  rx('தொடர்பு\\s*கொள்ளாத|தொடர்பு\\s*கொள்ள\\s*வேண்டாம்'),
  rx(`(?:\\bmat\\b|मत|\\bband\\b|बंद).{0,8}${MSG}`),
  rx('(?:மெசேஜ்|மேசேஜ்|செய்தி|மெஸேஜ்)\\S*.{0,25}(?:அனுப்பாத|வேண்டாம்|நிறுத்)'),
  rx(
    '\\b(?:unsubscribe|opt(?: me)?[ -]?out|(?:remove|delete) (?:me|my number)(?!\\s+(?:from|on|in)\\s+(?:the\\s+|that\\s+|my\\s+)?(?:old|previous|order|parcel|address|delivery)))\\b',
  ),
  rx(`${TA_MSG}\\S*.{0,25}(?:வரக்\\s*கூடாது|வர(?:வே)?\\s*(?:வேண்டா|வேணாம்))`),
  rx('^(?!.*(?:பொருள|ஆர்டர|ஐட்டம|பார்சல)).*(?:லிஸ்ட்|பட்டியல)\\S*.{0,30}(?:எடுத்து|எடுங்க|நீக்|தூக்)'),
  rx(
    '\\b(?:mera|meri|mujhe|mujhko|hame|humein|hamara|naam|number)\\b.{0,24}\\blist se\\b.{0,14}\\b(?:hata|nikal|delete)|\\blist se\\b.{0,8}\\b(?:mera|mujhe|hame|naam|number)\\b.{0,24}\\b(?:hata|nikal|delete)',
  ),
  rx(
    '(?:मेरा|मुझे|हमें|हमारा|नाम|नंबर).{0,24}(?:लिस्ट|सूची) से.{0,14}(?:हटा|निकाल|डिलीट)|(?:लिस्ट|सूची) से.{0,8}(?:मेरा|मुझे|हमें|नाम|नंबर).{0,24}(?:हटा|निकाल|डिलीट)',
  ),
  rx(
    `${MSG}.{0,12}(?:\\b(?:nahi|nahin|nhi|na)\\s+aa(?:na|ne|ye|yein?|e)\\s+(?:chahiye|chaiye|chahie)\\b(?!\\s*th)|(?<![\\p{L}\\p{M}])(?:नहीं|न|ना)\\s*(?:आना|आने|आए|आएं)\\s*चाहिए)`,
  ),
  // "stop, I am not interested". Not "stop the order", "stop by my office", "stop playing games and deliver it".
  rx(
    "^[^\\p{L}\\p{N}]*stop\\b(?:\\s*[.,!;:]+\\s*(?!(?:the|this|my|your|delivery|order|parcel|ye|yeh)\\b)|\\s+(?=(?:i|we|not|no|don'?t|do not|never|enough|mujhe|nahi|please|pls|plz)\\b(?! (?:the|this|my) (?:order|delivery|parcel))))",
  ),
];
/** "Ab ek bhi message aaya to complaint karunga", "one more text and I go to the police". Not "one message: near the police station, block 4". */
const THREAT = rx(
  `(?:\\b(?:one|1|ek|aur|another|any|again|next|phir|fir|dobara|ab|innoru|inno?ru|oru|innum)\\b|एक|और|फिर|दोबारा|अब|இன்னொரு|இன்னும்|இனி|ஒரு).{0,20}(?:${MSG}|${TA_MSG}).{0,40}(?:\\b(?:complain\\w*|complent|shikayat|cyber|legal|consumer\\s+(?:court|forum)|police(?!\\s+(?:station|stn|chowki|colony|lines?|quarters?|thana|booth))|(?:block|report|case)\\s*(?:kar\\w*|pann\\w*|pod\\w*|you|u)|(?:will|gonna|going to|i'?ll|file a)\\s+(?:block|report|case|complain\\w*))\\b|शिकायत|पुलिस(?!\\s*(?:स्टेशन|चौकी|लाइन|थाना|कॉलोनी))|(?:ब्लॉक|केस)\\s*कर|कंप्लेंट|कंप्लेन|கம்ப்ளைன்|கம்ப்ளெயின்|புகார்|போலீஸ்(?!\\s*(?:ஸ்டேஷன்|ஸ்டேசன்|காலனி|லைன்|குடியிருப்பு))|பிளாக்\\s*பண்|வழக்கு)`,
);
/** "Ek message bhi nahi aaya, complaint karunga": they miss our messages. */
const NOTHING_CAME = rx(
  '\\b(?:nahi|not|never|no)\\s+(?:\\w+\\s+)?(?:aaya|aayi|mila|mili|came|come|got|get|received?)\\b|\\bno\\s+(?:message|msg|sms|reply)|नहीं\\s*(?:आया|आई|मिला|मिली)|(?:வர|கிடைக்க)(?:ல|வில்லை)',
);
const ENOUGH = rx(
  '(?<!\\b(?:band|rok)\\s)\\bmat\\s+(?:bhej|kar)|\\bband\\s+kar|\\b(?:stop|no more|enough|niruthunga)\\b|(?<!(?:बंद|रोक)\\s)मत\\s+(?:भेज|कर)|बंद\\s+कर|நிறுத்து|நிறுத்திட|\\banup+\\w*dh?ee?nga|\\banuppa\\s+(?:venam|vendam)|அனுப்ப(?:ாதீ|ாதே|\\s*வேண்டாம்|\\s*வேணாம்)',
);
const GO_ON = rx(
  "\\b(?:don'?t|do not|dont|never|not|no need to)\\s+stop\\b|\\b(?:band|rok\\w*)\\s+(?:mat|na|nahi)\\b|\\bmat\\s+(?:band|rok)|(?:बंद|रोक\\S*)\\s+(?:मत|न|नहीं)|मत\\s+(?:बंद|रोक)|நிறுத்த(?:ாத|\\s*வேண்டாம்|\\s*வேணாம்|\\s*கூடாது)|\\bnirutha+dh?ee?nga|\\bnirutha\\s+(?:venam|vendam)|\\bniru(?:th|tth|t|dh)+i(?:d|t|r|vid)+a+\\s+(?:ve?nd?a+m|vena+m)",
);
/** Said right after we asked "shall we stop the messages?": anything like "stop it", "don't send" or "enough", as long as it is not about the parcel. */
export const stopsNow = (raw: string) => {
  const t = norm(raw);
  return (
    ENOUGH.test(t) && !GO_ON.test(t) && !/\b(?:order|parcel|delivery|deliver|package|item)\w*|ऑर्डर|पार्सल|डिलीवरी|सामान|ஆர்டர|பார்சல|டெலிவரி/u.test(t)
  );
};
/** "Don't message, just call me": they do want to be contacted, by a person. */
const CALL_INSTEAD = rx(
  "(?<!don'?t |dont |not |never |or |nor |and |mat )\\b(?:(?:just|only|please|pls|instead)\\s+)?call me\\b|\\b(?:sirf|bas)\\s+(?:call|phone)\\s+kar|(?:\\bmat\\b|\\bna\\b|\\bnahi\\b|मत|नहीं)[^,.]{0,12}[,.]?\\s*(?<!\\b(?:na|mat|nahi|aur|ya|और|न)\\s+)(?:(?:seedha|seedhe|sidha|direct|directly|sirf|bas|सीधा|सीधे|सिर्फ|डायरेक्ट)\\s+)?(?:call|phone|fone|कॉल|फोन)\\s+(?:kar\\w*|kr\\w*|kijiye|करो|करना|कीजिए|कर\\s)|(?:வேண்டாம்|வேணாம்|அனுப்பாத\\S*)[,.\\s]+(?:கால்|போன்)\\s+(?:பண்ணுங்க|பண்ணு|செய்)",
);
/**
 * "Don't stop the messages", "band mat karna", "நிறுத்தாதீங்க", "I never said stop": the opposite of STOP, with the same words in it. It is cut out before
 * anything counts as an opt-out, because that cannot be undone. "You people don't stop" and "band nahi karoge?" are complaints and stay in.
 */
const DONT_STOP = new RegExp(
  [
    "(?<!\\b(?:why|you|u|they|people|guys|company|it|messag\\w*|msgs?|texts?|calls?|these|those|this)\\s)\\b(?:do not|don'?t|dnt|never|did not|didn'?t|have not|haven'?t|no need to|no need for you to)\\s+(?:(?:ever|please|want|need|ask|asked|say|said|saying|tell|told|write|wrote|written|type|typed|mean|meant|mention|you|to|even|really|the word)\\s+){0,5}?(?:stop|unsubscribe|opt(?:ing)?(?: me)?[ -]?out|(?:block|remove|delete)(?=\\s+(?:me|my|this|the number)\\b))\\b(?:\\s+(?:the|my|me|these|this|those|your|any|all|sending|messaging|texting|updating|writing|messages?|msgs?|texts?|updates?|sms|whatsapp|number|contact|from|to|us)\\b)*",
    '\\b(?:band|stop|unsubscribe|unsub|block|rok|hata)\\s+(?:(?:bhi|to|toh|abhi|kabhi)\\s+)*(?:(?:mat|na)\\s+(?:kar(?:na|o|iye|iyega|ein|en|e|na ji)?|kr(?:na|o)?|kijiye|kijiyega|kijie|do|dena|dijiye|hone do|hone dena)|(?:nahi|nahin|nhi)\\s+(?:kar(?:na|vana|wana)|krna))\\b(?!\\s+(?:par|pe|wala|wale))',
    '\\b(?:rokna|rokiye|rokiyega|roko|hatana|hatao|hataiye|band|stop)\\s+mat\\b|\\bmat\\s+(?:rok\\w*|hata\\w*|(?:band|stop|block)\\s+(?:kar\\w*|kr\\w*|kijiye\\w*))',
    '\\b(?:stop|unsubscribe|band)\\s+(?:(?:kar(?:ne)?|krne)\\s+)?(?:(?:ko|ka|ke liye)\\s+)?(?:nahi|nahin|nhi)\\s+(?:bol|likh|kah|keh)\\w*|\\b(?:band|stop|block)\\s+(?:karne|krne)\\s+ki\\s+(?:koi\\s+)?(?:zaroorat|zarurat|jarurat|jaroorat|zarorat)\\s+(?:nahi|nahin|nhi)',
    '(?:बंद|स्टॉप|अनसब्सक्राइब|ब्लॉक)\\s+(?:(?:भी|तो|अभी|कभी)\\s+)*(?:(?:मत|न|ना)\\s+(?:कर|होने|कीजि)\\S*|नहीं\\s+कर(?:ना|वाना)(?![\\p{L}\\p{M}]))|(?:रोकना|रोकिए|रोकिएगा|रोको|हटाना|हटाओ|हटाइए|बंद)\\s+मत(?![\\p{L}\\p{M}])|(?<![\\p{L}\\p{M}])मत\\s+(?:रोक|हटा|बंद\\s+कर)\\S*',
    '(?:बंद|स्टॉप)\\s+(?:करने\\s+)?(?:(?:को|का|के लिए)\\s+)?नहीं\\s+(?:बोल|लिख|कह)\\S*|(?:बंद|स्टॉप)\\s+करने\\s+की\\s+(?:कोई\\s+)?जरूरत\\s+नहीं',
    'நிறுத்தி(?:டா|ரா|விடா)த\\S*|நிறுத்திட\\s*(?:வேண்டாம்|வேணாம்)|நிறுத்த(?:ாதீங்க|ாதீர்கள்|ாதே|ாதிங்க|ாம)\\S*|நிறுத்த\\s*(?:வேண்டாம்|வேணாம்|வேண்டியதில்ல|தேவையில்ல|தேவை இல்ல|சொல்லல|சொல்லவில்லை|சொல்லவே இல்ல)\\S*|(?:ஸ்டாப்|பிளாக்)\\s*(?:பண்ணாத\\S*|பண்ணி(?:டா|ரா)த\\S*|பண்ண(?:ிட)?\\s*(?:வேண்டாம்|வேணாம்|சொல்லல\\S*)|(?:னு\\s*)?சொல்லல\\S*|(?:னு\\s*)?சொல்லவில்லை)',
    '\\bniru(?:th|tth|t|dh)+i(?:d|t|r|vid)+a+(?:dh?|th?)+(?:ee?|i+)n?(?:ga|nga)\\w*|\\bniru(?:th|tth|t|dh)+a+(?:dh?|th?)+(?:ee?|i+)n?(?:ga|nga)\\w*|\\bniru(?:th|tth|t|dh)+(?:a|i(?:d|t|r|vid)+a+)\\s+(?:ve?nd?a+m|vena+m|theva\\w*|solla\\w*)|\\b(?:stop|block)\\s+(?:pann?a+(?:dh?|th?)+\\w*|pann?(?:a|i(?:d|t)+a+)\\s+(?:ve?nd?a+m|vena+m|sollala\\w*)|(?:nu\\s+)?sollala\\w*)',
  ].join('|'),
  'giu',
);
/**
 * "Don't call", "call mat karo": cut out before the opt-out rules too, because that "don't" is not about messages. What is left says whether they want to be
 * written to ("don't call, just message"). "Don't call or message me" is about both and stays whole.
 */
const NO_CALLS = new RegExp(
  [
    `\\b(?:do not|don'?t|dnt|never|no need to)\\s+(?:(?:ever|please|you|dare)\\s+)*(?:call|phone|ring)\\b(?!(?:\\s+(?:me|us|again|any ?more))*\\s*(?:or|nor|and|\\/|&)\\s*(?:to\\s+)?${MSG}(?!.{0,20}\\b(?:instead|only)\\b))(?:\\s+(?:me|us|here|again|any ?more|now|please|pls|at all|on this (?:number|phone))\\b)*`,
    `\\bno\\s+(?:more\\s+|phone\\s+)?calls?\\b(?!\\s*(?:or|nor|and|\\/|&)\\s*${MSG})(?:\\s+(?:please|pls|plz))?`,
    `(?<!${MSG}\\s+(?:(?:ya|aur|or|and|na|bhi|\\/|&)\\s+)?)\\b(?:(?:call|phone|fone)\\s+(?:(?:to|bhi|wagera)\\s+)*(?:mat|na|nahi|nahin|nhi)\\s+(?:kar\\w*|kr\\w*|kijiye\\w*|kijie)|mat\\s+(?:call|phone|fone)\\s+(?:kar\\w*|kr\\w*|kijiye\\w*))`,
    `(?<!${MSG}\\s+(?:(?:या|और|न|ना|भी)\\s+)?)(?<![\\p{L}\\p{M}])(?:कॉल|काल|फोन)\\s+(?:(?:तो|भी)\\s+)*(?:मत|न|ना|नहीं)\\s+(?:कर|कीजि)\\S*`,
    `(?<!${TA_MSG}\\S*\\s+)(?:கால்|ஃபோன்|போன்)\\s*(?:பண்ணாத\\S*|பண்ண\\s*(?:வேண்டாம்|வேணாம்)|வேண்டாம்|வேணாம்)`,
    `(?<!${MSG}\\s+(?:um\\s+)?)\\b(?:call|phone)\\s+(?:pann?a+(?:dh?|th?)+\\w*|panna\\s+(?:ve?nd?a+m|vena+m)|ve?nd?a+m|vena+m)`,
  ].join('|'),
  'giu',
);
const WRITES = rx(`${MSG}|${TA_MSG}|\\b(?:write|type)\\b`);
const PARCEL_WORD = '(?:deliver\\w*|parcel|order|courier|package|shipment|(?:डिलीवर|पार्सल|ऑर्डर|கூரியர்|டெலிவரி|பார்சல்|ஆர்டர்)\\S*)',
  PARCEL_BEFORE = new RegExp(`(?:^|[^\\p{L}\\p{M}])${PARCEL_WORD}(?:\\s+(?:ko|bhi|to|toh|ka|ki|ah|को|भी|तो|का|की))*\\s*$`, 'u'),
  PARCEL_AFTER = new RegExp(`^(?:\\s+(?:the|my|this|that|our|mera|meri|मेरा|मेरी|என்|en))*\\s*${PARCEL_WORD}`, 'u');
/** "Not on this number, message me on my other one": not an opt-out for good, but this number is all we have. The agent asks. */
const ON_OTHER_NUMBER = rx(
  "\\b(?:on|to|at)\\s+(?:(?:my|his|her|our|the|this|a)\\s+)?(?:(?:other|another|new|second|different|alternate|office|home|\\w+'s)\\s+)+(?:number|no|phone|mobile|whats ?app)\\b|\\b(?:on|to)\\s+(?:his|her)\\s+(?:number|phone|mobile|whats ?app)\\b|\\b(?:dusr[aei]|doosr[aei]|alag|naya|naye|new|wife ke|husband ke|office ke|office wale|ghar ke)\\s+(?:wale\\s+)?(?:number|nambar|no)\\s+(?:pe|par|pr|ko|me|mein)\\b|(?:दूसर[ेी]|अलग|नए|नये)\\s+(?:वाले\\s+)?(?:नंबर|नम्बर)\\s+(?:पर|पे|को|में)|(?:வேற|வேறு|இன்னொரு|புது)\\s*(?:நம்பர்ல(?!\\s*இருந்)|நம்பருக்கு|நம்பரில்|எண்ணுக்கு)|\\b(?:vera|innoru|pudhu)\\s+number\\s?(?:la(?!\\s+irun)|k+u|ukku)\\b",
);
const SENDS = rx(
  '\\b(?:messag\\w*|msgs?|text|send|write|whats ?app|sms|contact|bhej\\w*|kar(?:o|na|iye|ein|en|do)|kijiye|pann?unga|anup+u\\w*)\\b|(?<![\\p{L}\\p{M}])(?:मैसेज|भेज|कर|कीजिए)|அனுப்பு|பண்ணு',
);
const NEGATED = rx(
  "\\b(?:do not|don'?t|dnt|never|no|not|nor|neither|any|stop|mat|na|nahi|nahin|nhi|band|bhi|ve?nd?a+m|vena+m|\\w+a+(?:dh?|th?)+(?:ee?|i)n?ga)\\b|(?<![\\p{L}\\p{M}])(?:मत|न|ना|नहीं|बंद|भी)(?![\\p{L}\\p{M}])|வேண்டா|வேணா|ாத|கூடாது",
);
const wantsOtherNumber = (t: string) =>
  t
    .split(/[,.;!?\n।]+|\b(?:but|and|instead|aur|lekin)\b|(?<![\p{L}\p{M}])(?:और|लेकिन|ஆனா|ஆனால்)(?![\p{L}\p{M}])/u)
    .some((part) => ON_OTHER_NUMBER.test(part) && SENDS.test(part) && !NEGATED.test(part));
/** Might mean "no more messages". Too costly to guess either way, so the agent asks. */
const STOP_MAYBE = [
  rx(
    '\\bband\\s+kar\\w*\\s+(?:ye|yeh)\\s+sab\\b|\\b(?:ye|yeh)\\s+sab\\s+band\\s+kar\\w*|बंद\\s+कर\\S*\\s+(?:ये|यह)\\s+सब|(?:ये|यह)\\s+सब\\s+बंद\\s+कर\\S*',
  ),
  rx(
    `\\btholl?ai\\s+(?:${TA_DONT}|venam|vendam|pann\\w*)|தொல்லை(?!க்கு)|\\blist se\\s+(?:hata|nikal|delete)|\\bek bhi ${MSG}\\s+(?:nahi|mat)(?=\\s*(?:$|[.,!]|chahiye|bhej))|एक भी ${MSG}\\s+(?:नहीं|मत)(?=\\s*(?:$|[.,!।]|चाहिए|भेज))`,
  ),
  rx(
    `(?<!\\b(?:got|get|received?|is|was|were|are|have|had|has|see|saw|with|there'?s)\\s)\\bno\\s+(?:more\\s+)?${MSG}\\s+(?:(?:so|too|this|very)\\s+)?(?:at|during|after|before|early|late|when|while|in the (?:mornings?|evenings?|afternoons?|nights?))\\b`,
  ),
  rx('^\\W*(?:please\\s+|pls\\s+)?no more(?:\\s+(?:of\\s+)?(?:these|this|it|that))?(?:\\s+(?:please|pls|plz|thanks|thank you|ok|bro))*\\W*$'),
  rx(
    '(?:எதுவும்|எதுவுமே|ஒண்ணும்|ஒன்னும்|ஒன்றும்)\\s*(?:அனுப்ப\\s*(?:வேண்டா|வேணா)\\S*|அனுப்பாத\\S*|அனுப்பாதீ\\S*)|\\b(?:edhuvum|ethuvum|onnum)\\s+(?:anup\\w*|vendam|venam)',
  ),
  rx(`\\b(?:roz roz|roz|daily|every ?day|baar baar|bar bar|itne|kitne|too many|so many)\\b.{0,12}${MSG}|(?:रोज|बार बार|इतने|कितने).{0,12}${MSG}`),
  rx(
    "\\bleave me alone\\b|(?:don'?t|do not|stop)\\s+(?:\\w+\\s+)?(?:disturb|bother|harass|trouble|spam|annoy)\\w*(?!\\s+(?:(?:the|my|our|other|any)\\s+)*(?:neighbou?rs?|baby|child\\w*|kids?|mother|father|parents|family|dogs?|others|people|patient|tenants?|owner|in-?laws|guests?|society|building|house|anyone|anybody|him|her|them)\\b)|\\b(?:block|report)(?:ing)?\\s+(?:you|u|me|this|your number)\\b|(?:don'?t|\\bdnt|do not|never)\\s+send\\s+(?:me\\s+)?(?:anything|any\\s?more)\\b(?!\\s+(?:today|tomorrow|before|until|till|now|on|to))|\\b(?:kuch|kuchh)\\s+(?:bhi\\s+)?(?:mat|na)\\s+bhej\\w*|^\\s*(?:end|quit)\\s*[.!]*\\s*$|\\bspam(?:ming|mers?)?\\b",
  ),
  rx(
    "(?:don'?t|do not|never)\\s+(?:ever\\s+)?call\\b(?!.{0,16}(?:before|until|till))|\\b(?:call|phone|disturb)\\s+(?:mat|na)\\s+(?:kar\\w*|kijiye)\\b|\\bblock kar",
  ),
  rx('(?:डिस्टर्ब|कॉल|फोन)\\s*(?:मत|न|ना)\\s*(?:कर|कीजिए)|ब्लॉक कर'),
  rx('தொந்தரவு|டிஸ்டர்ப்|பிளாக் பண்ண'),
  rx(
    '\\b(?:pareshan|paresan|preshan|tang|disturb|irritate)\\s+(?:mat|na|nahi)\\s+(?:kar\\w*|kr\\w*|kijiye)?|(?:परेशान|तंग|डिस्टर्ब)\\s*(?:मत|न|नहीं)\\s*(?:कर[\\p{L}\\p{M}]*|कीजिए)?',
  ),
  rx(`\\b(?:thontharavu|thondharavu|disturb)\\s+${TA_DONT}\\b`),
  rx('\\b(?:ye|yeh|is|iss)\\s+(?:number|nambar|no)\\b.{0,8}\\bband\\s+(?:kar\\w*|kr\\w*|kijiye)|(?:ये|यह|इस)\\s+(?:नंबर|नम्बर).{0,8}बंद\\s+(?:कर|कीजिए)'),
];
/** "Stop messaging me at night": about the hour, not about the messages. Too costly to guess, so the agent asks. */
const STOP_WHEN = rx(
    '\\b(?:at|in|during|while|when|after|before)\\s+(?:the\\s+|my\\s+|this\\s+|i am\\s+|im\\s+)?(?:late\\s+)?(?:nights?|mornings?|evenings?|afternoons?|noon|office|work\\w*|meetings?|class\\w*|duty|lunch|sleep\\w*|odd|driving|\\d{1,2}\\s*(?:am|pm))\\b|\\b(?:raat|subah|office|meeting|kaam)\\s+(?:ko|me|mein|ke time|ke samay)\\b|(?:रात|सुबह|ऑफिस|मीटिंग)\\s+(?:को|में|के (?:टाइम|समय))|(?:ராத்திரி|நைட்|காலை|ஆபீஸ்)\\S*\\s+(?:நேரத்|டைம்)',
  ),
  /** The same said in other ways. These words often belong to a delivery, so the message has to be in the same part of the sentence. */
  AN_HOUR = rx(
    [
      "\\b(?:so|too|this|that|very)\\s+(?:early|late)\\b|\\b(?:early|late)\\s+(?:in the\\s+)?(?:mornings?|nights?)\\b|\\bodd\\s+(?:hours?|times?)\\b|\\bwhen\\s+i'?m\\s+(?:at work|sleep\\w*|asleep|in office|driving|busy)\\b",
      '\\b(?:raat|subah|savere|sawere|dopahar|shaam|office|meeting|kaam|duty|class|neend|sone|sote)\\b|\\b\\d{1,2}\\s*(?:am|pm|baje)\\b',
      '(?<![\\p{L}\\p{M}])(?:रात|सुबह|सवेरे|दोपहर|शाम|ऑफिस|मीटिंग|काम|ड्यूटी|नींद|सोते|सोने)(?![\\p{L}\\p{M}])|\\d{1,2}\\s*बजे',
      '(?<![\\p{L}\\p{M}])(?:ராத்திரி|நைட்|இரவு|காலை|காலங்காத்தால|மதிய|மாலை|சாயங்கால|ஆபீஸ்|மீட்டிங்|தூங்)|\\d{1,2}\\s*மணி|\\b(?:night|iravu|kaala+i|kalangathala|kaalangathala|mathiyam|saayangalam|office|meeting)(?:la|le|il|yil|ku|kku)?\\b',
    ].join('|'),
  ),
  MESSAGES = rx(`${MSG}|${TA_MSG}`),
  PARCEL = new RegExp(PARCEL_WORD, 'u'),
  PART_OF = /[^,.;!?\n।]+/gu,
  aboutHour = (part: string) => MESSAGES.test(part) && AN_HOUR.test(part) && NEGATED.test(part) && !PARCEL.test(part),
  notThen = (t: string) => STOP_WHEN.test(t) || (t.match(PART_OF) ?? []).some(aboutHour);
const THUMBS_UP = /^[\s\p{P}]*(?:👍|👌|✅|☑|💯|🆗)[\s\p{P}\p{Emoji_Modifier}\uFE0F👍👌✅💯🙏😊🙂]*$/u,
  THUMBS_DOWN = /^[\s\p{P}]*(?:👎|❌)[\s\p{P}\p{Emoji_Modifier}\uFE0F👎❌]*$/u;
/** Insults that are common words elsewhere, so they need the words around them: "garbage service", not "near the garbage bin". */
const INSULT = [
  rx(
    '\\b(?:garbage|rubbish|crap|crappy|trash|joke of a)\\s+(?:\\w+\\s+)?(?:service|company|people|courier|app|system|customer care|support)\\b|\\b(?:bunch|pack|lot|gang)\\s+of\\s+(?:\\w+\\s+)?(?:clowns|jokers|liars|frauds|losers|monkeys|donkeys)\\b|\\b(?:clowns|jokers|losers|donkeys|brainless|shameless|dumbass\\w*|dumbo\\w*|imbeciles?|incompetent)\\b|\\b(?:you|u|all)\\s+(?:\\w+\\s+)?(?:dumb|suck|sucks)\\b|\\bdumb\\s+(?:people|company|idiots?|fellows?|guys)\\b|\\bscrew\\s+(?:you|u|off)\\b|\\bare you (?:all\\s+)?(?:mad|mental|crazy|dumb|blind|deaf)\\b',
  ),
  rx(
    '\\b(?:be?w[ae]?koo?f\\w*|bewaqoof\\w*|be?va?koo?f\\w*|bevkuf\\w*|bewkuf\\w*|nalaya?k\\w*|naalaya?k\\w*|haramkhor\\w*|jaahil|jahil|gawar|gavar|gawaar|ghati?ya)\\b|\\bgadh[ae]\\b(?!\\s+wal)|\\bullu\\s+(?:ke|ka|ho|hai|log)\\b|\\b(?:dimaa?g|akal|akkal)\\s+(?:naam ki\\s+(?:koi\\s+)?(?:cheez|chij|chiz)|hai (?:ki|ya|kya) (?:nahi|nahin|nhi)|nahi hai (?:kya|tum\\w*|aap\\w*))|\\bshar?a?m\\s+(?:karo|kar lo|aani chahiye|(?:nahi|nahin|nhi) aa(?:ti|yi))\\b|\\bmental\\s+(?:ho|hai|log)\\b',
  ),
  rx(
    'बेवकूफ|नालायक|हरामखोर|जाहिल|गंवार|गधे?ा?(?![\\p{L}\\p{M}])(?!\\s+वाल)|उल्लू\\s+(?:के|का|हो)|(?:दिमाग|अक्ल|अकल)\\s+(?:नाम की\\s+(?:कोई\\s+)?चीज|है कि नहीं|नहीं है (?:क्या|तुम|आप))|शर्म\\s+(?:करो|कर लो|आनी चाहिए|नहीं आ(?:ती|ई))',
  ),
  rx(
    'பைத்திய(?:க்கார|ம\\S*\\s+(?:பசங்|புடிச்ச))\\S*|அறிவு\\s*(?:கெட்ட|இருக்கா|இல்லையா)\\S*|பொறுக்கி\\s*(?:பசங்|நாய்)\\S*|முட்டா(?:ப்|பய|ப்பய)\\S*|மானம்\\s*கெட்ட\\S*|வெட்கமா\\s*இல்ல\\S*|வெக்கமா\\s*இல்ல\\S*|\\bpaithiya\\w*\\s+pasang\\w*|\\barivu\\s+(?:ketta\\w*|kettava\\w*|irukka|illaya)|\\bporuk+i\\w*\\s+pasang\\w*|\\bmutta(?:p|pa|l)?\\s*pasang\\w*|\\bmaanam\\s*ketta\\w*|\\bvek+ama\\s+ill?a\\w*|\\bkena\\s+(?:company|pasang\\w*)',
  ),
];
/** "Your delivery boy is an idiot, he never called": a complaint about somebody else, and they still wait for the parcel. */
const ABOUT_COURIER = rx(
  '\\b(?:delivery|courier)\\s*(?:boys?|guys?|m[ae]n|persons?|wal[aeio]\\w*|agents?|fellows?|bhaiya|paiyan|paiyen|aalu?|ka+ran)\\b|\\b(?:your|ur|that|the|this|aapka|apka|aapke|tumhara|tumhare|unga)\\s+(?:boys?|guys?|riders?|drivers?|m[ae]n|agents?|ladk[ae]|band[ae]|aadmi|paiyan|aalu?)\\b|(?:डिलीवरी|कूरियर)\\s*(?:बॉय|वाल[ाेी]|मैन)|(?:आपका|आपके|तुम्हारा|तुम्हारे)\\s+(?:लडक[ाे]|आदमी|बंद[ाे])|(?:டெலிவரி|கூரியர்)\\s*(?:பாய்|பையன்|ஆள்|ஆளு|கார\\S*)|உங்க\\s*(?:பையன்|ஆள்|ஆளு)',
);
/**
 * "Rubbish service, you can't even deliver one parcel": angry, and still waiting for it. These words count as an insult only when they are aimed at people
 * ("you people are useless") or when the message names nothing that went wrong.
 */
const SOUR =
    '(?:worst|pathetic|useless|be?ka+r|bakwa+s|ghati?ya|nonsense|rubbish|garbage|crap|bloody(?: hell)?|shit|bullshit|waste|wastu|mosamana|kevalam\\w*|बेकार|बकवास|घटिया|மோசமான|கேவலமான|கேவலம்|வேஸ்ட்|குப்பை)',
  AT_PEOPLE = rx(
    `${SOUR}\\s+(?:people|log|logo|guys|fellows?|idiots?|company wal\\w*|लोग|लोगों|பசங்க\\S*|ஆளுங்க\\S*|pasanga\\w*)|(?:\\b(?:you|u|tum|aap|ye|yeh|sab|all)(?:\\s+(?:people|guys|log|sab|all))?|(?:तुम|आप)(?:\\s+(?:लोग|सब))?|நீங்க\\S*|\\bneenga\\w*)\\s+(?:(?:are|r|is|ho|hai|हो|हैं|all|so|just|really|totally|bilkul|ekdum|sab|एकदम|सब|बिल्कुल|ரொம்ப|எல்லாரும்)\\s+)*${SOUR}(?!\\s+(?:service|delivery|company|courier|सर्विस|सेवा|சர்வீஸ்|கம்பெனி))`,
  ),
  WENT_WRONG = rx(
    "\\b(?:late|delay\\w*|waiting|still|yet|never|nobody|no one|didn'?t|did not|hasn'?t|has not|haven'?t|(?:not|can'?t|cannot|can not)\\s+(?:\\w+\\s+)?(?:come|came|reach\\w*|deliver\\w*|receiv\\w*|call\\w*|here)|(?:second|third|2nd|3rd|fourth|4th|\\d+)\\s+(?:time|days?|weeks?)|(?:two|three|four|five|many)\\s+(?:times|days|weeks)|where is|marked|missed)\\b|\\b(?:nahi|nahin|nhi)\\s+(?:a+y[aei]+|aya|mil[aei]|pahun?c?h\\w*|pohoch\\w*|de pa\\w*)|\\b(?:pahun?c?h\\w*|deliver kar|mil|aa)\\s+(?:hi\\s+)?(?:nahi|nahin|nhi)\\b|\\babhi (?:tak|bhi)\\b|\\bkab\\s+(?:a+y?eg[aei]|mileg[ai]|tak)|\\b(?:do|teen|char|chaar|paanch|kitn[ie]|\\d+)\\s+(?:din|baar|bar|hafte|dino)\\b|\\b(?:wait|inte?zaa?r|der|phir bhi|fir bhi)\\b|\\b(?:varal[ae]?i?|varave|innum|naal|thadava\\w*)\\b",
  ),
  WENT_WRONG_2 = rx(
    'नहीं\\s+(?:आय|आए|आई|मिल|पहुंच|दे पा)|(?:पहुंच|मिल|आ)\\S*\\s+(?:ही\\s+)?नहीं|अभी (?:तक|भी)|इंतजार|कब\\s+(?:आएग|मिलेग|तक)|(?:दो|तीन|चार|पांच|कितनी|\\d+)\\s+(?:दिन|बार|हफ्ते|दिनों)|देर|लेट|फिर भी|வர(?:ல|வே|வில்லை)|இன்னும்|\\S*தடவை|நாள்|நாளா|லேட்',
  );
const SOUR_G = new RegExp(`(?<![\\p{L}\\p{M}])${SOUR}(?:\\s+(?:service|company|courier|delivery|सर्विस|कंपनी|சர்வீஸ்|கம்பெனி))?(?![\\p{L}\\p{M}])`, 'giu');
/** "I was stupid to miss the call" */
const MYSELF =
  /\b(?:i|we)\s+(?:am|was|were)\s+(?:so\s+|such\s+|a\s+|an\s+|really\s+)*(?:stupid|idiot|fool|dumb|mad)\b|\bnot\s+(?:a\s+|an\s+)?(?:stupid|idiot|fool|useless)\b|\bmy (?:stupid|bloody)\b/u;
const ABUSE = words([
  'thief',
  'thieves',
  'theif',
  'theives',
  'cheaters',
  'cheater',
  'cheats',
  'looters',
  'lootere',
  'fraudsters',
  'crooks',
  'chors',
  'चोरों',
  'लुटेरे',
  'திருடன்',
  'திருடங்க',
  'திருடர்கள்',
  'thirudan',
  'thirudanga',
  'nikamme',
  'nikamma',
  'nikammi',
  'dimaag ka dahi',
  'dimag ka dahi',
  'dimaag kharab',
  'निकम्मे',
  'निकम्मा',
  'दिमाग का दही',
  'அறிவு இருக்கா',
  'அறிவில்ல',
  'அறிவு இல்ல',
  'arivu irukka',
  'குப்பை சர்வீஸ்',
  'useless',
  'idiot',
  'idiots',
  'stupid',
  'stupids',
  'fool',
  'fools',
  'moron',
  'morons',
  'bekaar',
  'bekar',
  'bakwas',
  'bakwaas',
  'pagal',
  'go to hell',
  'worst',
  'pathetic',
  'bloody',
  'shut up',
  'nonsense',
  'chor',
  'kamine',
  'kamina',
  'kameene',
  'harami',
  'saala',
  'saale',
  'sala',
  'sale log',
  'bc',
  'mc',
  'bkl',
  'chutiya',
  'chutiye',
  'madarchod',
  'bhenchod',
  'behenchod',
  'bsdk',
  'gandu',
  'kutta',
  'kutte',
  'fuck',
  'fucking',
  'fuck off',
  'bastard',
  'bastards',
  'shit',
  'bullshit',
  'asshole',
  'dimaag mat',
  'dimag mat',
  'dimaag kharab',
  'dimag kharab',
  'wasting my time',
  'waste my time',
  'get lost',
  'baar baar message',
  'baar baar msg',
  'bhaad me',
  'bhad me',
  'बेकार',
  'पागल',
  'बकवास',
  'चोर',
  'कमीने',
  'कमीना',
  'हरामी',
  'साले',
  'साला',
  'कुत्ते',
  'चूतिया',
  'चूतिये',
  'मादरचोद',
  'दिमाग मत',
  'दिमाग खराब',
  'भाड़ में',
  'निकम्मे',
  'घटिया',
  'பயனற்ற',
  'முட்டாள்',
  'நாயே',
  'நாய்கள்',
  'மடையன்',
  'மோசமான',
  'மூடு',
  'வேஸ்ட்',
  'கேவலமான',
  'நாசமா',
  'நாசமாப்',
  'அயோக்கிய',
  'திருட்டு',
  'கேவலம்',
  'loosu',
  'kevalamana',
  'nasama',
  'muttal',
  'waste fellows',
]);

const PROMISE = [
  words(
    [
      'discount',
      'discounts',
      'diskount',
      'cashback',
      'cash back',
      'refund',
      'refunds',
      'money back',
      'compensation',
      'compensate',
      'coupon',
      'voucher',
      'free delivery',
      'free shipping',
      'free gift',
      'free of cost',
      'for free',
      'free me',
      'free mein',
      'muft',
      'less price',
      'reduce the price',
      'reduce price',
      'lower price',
      'kam karo',
      'kam kar do',
      'daam kam',
      'paise kam',
      'price kam',
      'rate kam',
      'paise wapas',
      'paisa wapas',
      'paise vapas',
      'chhoot',
      'chhut',
      'chhoot do',
      'some offer',
      'any offer',
      'offer do',
      'koi offer',
      'डिस्काउंट',
      'छूट',
      'रिफंड',
      'पैसे वापस',
      'पैसा वापस',
      'कम करो',
      'कम कर दो',
      'दाम कम',
      'मुफ्त',
      'फ्री में',
      'கூப்பன்',
      'कैशबैक',
      'தள்ளுபடி',
      'டிஸ்கவுண்ட்',
      'ரீஃபண்ட்',
      'பணத்தை திரும்ப',
      'பணம் திரும்ப',
      'இலவச',
      'விலையை குறை',
      'விலை குறை',
      'thallupadi',
      'vilai kammi',
    ],
    'gu',
  ),
  /(?:पैस[ाे]|पेमेंट|paise?|paisa|payment|money)\s+(?:(?:kab|कब|tak|तक|mera|mere|मेरे|मेरा)\s+)*(?:wapas|wapis|vapas|vapis|वापस|वापिस|refund|return)(?:\s+(?:mil\p{L}*|kar\p{L}*|do|chahiye|मिल[\p{L}\p{M}]*|कर[\p{L}\p{M}]*|दो|चाहिए))?/gu,
  /(?<![\p{L}\p{M}])(?:(?:கொஞ்சம்|விலைய?|ரேட்ட?|பணத்த|காச)\S*\s+)+(?:கம்மி|குறை)[\p{L}\p{M}]*|குறைச்சு?\s*(?:குடு|கொடு|தா)[\p{L}\p{M}]*|\b(?:konjam|vilai|rate|price)\s+(?:kammi|kuraing\w*|korai\w*|kurai\w*|korach\w*|kurach\w*)\w*/gu,
  /\b(?:delivery|shipping|it|ise|isko)\s+(?:(?:for|ko)\s+)?(?:free|muft)\b(?!\s+(?:on|at|from|time|after|hu|hoon|hun))|\b(?:thoda|kuch|kuchh)\s+(?:paise?\s+)?kam\s+(?:kar\w*|kr\w*|do|lo|lena|me|mein)\b|\b(?:half|less|lower|cheaper)\s+(?:price|rate|amount|money)\b|(?:थोड़ा|थोडा|कुछ)\s+(?:पैसे\s+)?कम\s+(?:कर|दो|लो|में)[\p{L}\p{M}]*/gu,
  /\d+\s*(?:%|percent|rs|rupees|rupaye|₹)\s*(?:off|discount|kam|less|chhoot)/giu,
  /\b\d+\s*% ?/giu,
  // "200 off", "make it cheaper", "saste me de do", "300 rs me lunga", "delivery charge hata do"
  /(?<![\p{L}\d])(?:rs\.?\s*|₹\s*)?\d{2,4}\s*(?:rs|rupees?|rupa?ye?|₹|रुपये|रुपए|रु|ரூபா\S*|ரூ|rubai|roobai)?\s*(?:off(?!\s+(?:day|hai|h|on|tha)\b)|less(?!\s+than)|kam|kammi|k[ou]rach\w*|कम|ऑफ|கம்மி|குறை)(?![\p{L}\p{M}])\S*(?:\s+(?:kar\w*|kr\w*|do|lo|कर\S*|दो|लो|பண்ண\S*|pann\w*|kudu\w*))*/giu,
  /\b(?:money|something|amount|bit|price|rate)\s+off\b|\boff\s+(?:on\s+)?(?:the|my|this)\s+(?:price|bill|amount|total|order)\b|\b(?:make|give|do|sell)\s+(?:it|this|me|that)\s+(?:a (?:bit|little)\s+)?(?:cheaper|for less|at a lower)\b|\bcheaper (?:price|rate|please)\b|\b(?:lower|reduce|decrease|cut|bring down)\s+(?:it|some|(?:the|my)\s+(?:amount|rate|bill|cost|price))\b|\b(?:negotiat|bargain)\w*|\b(?:best|last|final) price\b|\b(?:take|buy|keep|accept)\s+(?:it|this)\s+(?:only\s+)?(?:for|at)\s+(?:only\s+|just\s+)?(?:rs\.?\s*|₹\s*)?\d{2,4}\b(?!\s*(?:am|pm|o'?clock|:|-))/giu,
  /\b(?:waive|remove|cut|drop|skip|cancel)\s+(?:off\s+)?(?:the\s+|my\s+)?(?:delivery|shipping|cod|handling|extra)\s+(?:charges?|fees?|cost)\b|\b(?:no|without|zero)\s+(?:any\s+)?(?:delivery|shipping|cod)\s+(?:charges?|fees?)\b|\b(?:don'?t|do not|not)\s+(?:charge|take)\s+(?:me\s+)?(?:for\s+)?(?:the\s+)?(?:delivery|shipping)(?:\s+(?:charges?|fees?))?\b/giu,
  /\b(?:thoda|thora|kuch+|aur)?\s*sast[ae]\s+(?:kar\w*|kr\w*|me|mein|mei|do|de|dedo|laga\w*|ho)\b(?:\s+(?:de|do|dedo|dijiye|dena|lunga|lungi))*|\b(?:delivery|shipping|cod)\s+(?:ka\s+|ke\s+)?(?:charges?|fees?|paise?|paisa)\s+(?:mat|nahi|nahin|nhi|hata\w*|maa?f|na|chh?od\w*|kam)\b(?:\s+(?:kar\w*|kr\w*|do|lo|lena|lagana|dunga|dungi|dijiye))*|(?<!(?:flat|room|house|no|number|makan|shop|gali|sector|block)\s*)(?<!\d)\d{0,2}(?:00|50|99)\s*(?:rs|rupees|rupa?ye|₹)?\s*(?:me|mein|mei)\s+(?:hi\s+)?(?:de|do|dedo|dena|dijiye|lunga|lungi|milega|chalega)\b(?:\s+(?:do|dijiye))?|\bkam\s+(?:paise?|daam|price|rate|me|mein|mei)\b(?:\s+(?:me|mein|lo|do|de|dedo|karo|kar|lena))*|\bkam\s+(?:ho\s*(?:ga|gi|sakta|sakti|jayega|jaega|jaye)|kardo|krdo|karoge|karenge|karwa\w*)\b/giu,
  /(?:(?:थोड़ा|थोडा|कुछ|और)\s+)?सस्त[ाे]\s+(?:कर|में|दो|दे|लगा)\S*(?:\s+(?:दो|दे|दीजिए))*|(?:डिलीवरी|शिपिंग)\s+(?:का\s+|के\s+)?(?:चार्ज\S*|शुल्क|पैस[ाे])\s+(?:मत|नहीं|हटा|माफ|न|कम)\S*(?:\s+(?:कर\S*|दो|लो|लेना|दीजिए))*|कम\s+(?:दाम|पैसे|रेट|में)(?![\p{L}\p{M}])(?:\s+(?:में|दो|दे|लो|करो))*|कम\s+(?:होगा|हो\s+सकता|हो\s+जाएगा)|(?:कोई|कुछ)\s+ऑफर/gu,
  /(?:டெலிவரி|ஷிப்பிங்)\s*(?:சார்ஜ்|கட்டணம்|காசு)\S*\s*(?:வேண்டா|எடுக்க|வாங்கா|இல்லாம|குறை|கம்மி)\S*|(?:கம்மி|குறைந்த|குறைஞ்ச)\s*(?:விலை|ரேட்)\S*(?:\s*(?:குடு|கொடு|தா)\S*)?|சீப்பா\S*\s*(?:குடு|கொடு|தா|பண்ணு)\S*|ஆஃபர்/gu,
  /\b(?:delivery|shipping)\s+(?:charge|kaasu)\w*\s+(?:venam|vendam|illama|eduk\w*|va+nga\w*|kammi)\b|\bkammi\s*(?:ya+|a+|la)?\s*(?:pann\w*|kudu\w*|tha+nga)\b|\bcheap\s*(?:a+h?)\s+(?:kudu\w*|tha+nga|pann\w*)/gu,
];
/** "I never said I don't want it", "நான் வேண்டாம்னு சொல்லவே இல்ல": the courier wrote it, the customer denies it. */
const NEVER_SAID = [
  // "Refused by mistake", "galti se cancel ho gaya": they want it after all. "Ordered by mistake" is the opposite, and "by mistake, cancel it" too.
  rx(
    '\\b(?:refused|rejected|declined|cancel+ed|sent back|returned)\\b[^.!?]{0,24}\\b(?:by mistake|mistakenly|accident\\w*|wrongly|in error)\\b|(?<!\\border\\w*\\s(?:it |this )?)\\b(?:by mistake|mistakenly|accidentally|wrongly)\\s+(?:(?!and |so |order)\\w+\\s+){0,3}?(?:refused|rejected|declined|cancel+ed|sent back|returned)\\b|^\\W*(?:(?:it|that|this) (?:was|is|happened) )?(?:just )?(?:by mistake|a mistake|mistakenly)\\W*$',
  ),
  rx(
    '\\b(?:galti|galati|glti|bhool) se\\s+(?:(?!order|mang)\\w+\\s+){0,2}?(?:mana|refuse|reject|cancel|wapas|return)\\s+(?:(?:ho|kar|kr|bol|keh|bhej)\\s*)?(?:ga[yi]\\w*|gy[ae]\\w*|di\\w*|kiy\\w*|hu[ai]|bola|kaha)\\b|(?:गलती|भूल) से\\s+(?:(?!ऑर्डर|मंग)\\S+\\s+){0,2}?(?:मना|रिफ्यूज|रिजेक्ट|कैंस\\S*|वापस|रिटर्न)\\s+(?:(?:हो|कर|बोल|कह|भेज)\\s+)?(?:गय|गई|दिय|किय|की(?![\\p{L}\\p{M}])|हुआ|हुई|बोला|कहा)\\S*',
  ),
  rx(
    '(?:தப்பா|தவறுதலா|தெரியாம)\\S*\\s+(?:(?!ஆர்டர்)\\S+\\s+){0,2}?(?:மறுத்\\S*|(?:ரிஜெக்ட்|ர[ிெ](?:ஃப்|ப்)யூஸ்|கேன்சல்|ரிட்டர்ன்)\\s*(?:ஆயி|பண்ணி|ஆகி|ஆச்சு|செஞ்சு)\\S*)|\\b(?:thappa|thavara|thavarudhala|theriyama)\\w*\\s+(?:(?!order)\\w+\\s+){0,2}?(?:refuse|reject|cancel|return)\\s*(?:a+yi\\w*|ayi\\w*|aidu\\w*|pan+i\\w*|aagi\\w*|a+chu)',
  ),
  // "Refuse?? I have not even seen it", "mana kiya? kisne?": they ask about what the courier wrote.
  rx(
    '(?:\\b(?:refus\\w*|reject\\w*|declin\\w*|mana(?:\\s+(?:kiya|kar diya))?)|(?:मना(?:\\s+(?:किया|कर दिया))?|रिफ्यूज|रिजेक्ट|इनकार|इंकार)|(?:மறுத்|ரிஜெக்ட்|ர[ிெ](?:ஃப்|ப்)யூஸ்)\\S*?)\\s*\\?+',
  ),
  rx(
    '\\b(?:mana|refus\\w*|reject\\w*|declin\\w*)\\b[^.!?]{0,14}\\b(?:kisne|kis ne|kaun|kab|who|when|yaaru?)\\b(?:\\s+(?:kiya|kari|kaha|bola|said|sonn\\w*))*|(?:मना|रिफ्यूज|रिजेक्ट|इनकार|इंकार)[^.!?।]{0,14}(?:किसने|कब)(?:\\s+(?:किया|कहा|बोला))*',
  ),
  rx(
    '\\b(?:why|when|how)\\s+(?:would|should|will|did|could|do|does)\\s+(?:i|we|he|she|they|any ?one|any ?body)\\s+(?:even\\s+)?(?:refus\\w*|reject\\w*|declin\\w*)(?:\\s+(?:it|this|my (?:own )?(?:order|parcel)))?',
  ),
  // "nobody refused", "refuse nahi kiya", "naan refuse pannave illa"
  rx(
    "\\b(?:not|never|nobody|no ?one|nor|neither|didn'?t|did not|dint|haven'?t|have not|hasn'?t|wasn'?t)\\s+(?:\\w+\\s+){0,3}(?:refus\\w*|reject\\w*|declin\\w*|deni\\w*)(?:\\s+(?:it|this|anything|the (?:order|parcel)))?",
  ),
  rx(
    '\\b(?:refus\\w*|reject\\w*|declin\\w*|mana)\\s+(?:(?:to|toh|hi|bhi|maine|humne|kabhi|kisi ne|karne ka)\\s+)*nahi\\b(?!\\s+(?:chahiye|lena))(?:\\s+(?:kiya|kari|ki|kar\\w*|bola|kaha|tha))*|(?:मना|रिफ्यूज|रिजेक्ट|इनकार|इंकार)\\s*(?:(?:तो|ही|भी|मैंने|हमने|कभी|किसी ने)\\s*)*नहीं(?!\\s*(?:चाहिए|लेना))(?:\\s*(?:किया|की|बोला|कहा|था))*',
  ),
  rx(
    '\\b(?:refus\\w*|reject\\w*|declin\\w*|marup+\\w*)\\s*(?:nu|nnu|ah|a)?\\s*(?:naan\\s+)?(?:(?:solla|panna|seiya)\\w*\\s*ill\\w*|(?:solla|panna|seiya)(?:la|le|lai|vill?ai))\\b',
  ),
  rx(
    "(?:never|didn'?t|did not|dint|dont|don'?t|not)\\s+(?:even\\s+|ever\\s+)?(?:said|say|saying|told|tell|told him|asked?|request\\w*)\\b[^.!?]{0,34}\\b(?:don'?t want|do not want|not want|no|cancel\\w*|return\\w*|refus\\w*|reject\\w*|deny|denied|take it back|send it back)\\b(?:\\s+(?:it|this|the (?:order|parcel)))?",
  ),
  rx(
    '(?:maine|mene|mai ne|main ne|humne|hum ne|kisi ne|मैंने|हमने|किसी ने)[^,.!?।]{0,20}(?:nahi|nahin|nhi|नहीं)\\s+(?:bola|kaha|boli|kahi|बोला|कहा)(?:\\s+(?:tha|था))?[^,.!?।]{0,12}(?:nahi|nahin|nhi|mana|cancel|wapas|return|नहीं|मना|कैंसिल|वापस)\\S*(?:\\s+(?:chahiye|lena|karo|karna|चाहिए|लेना|करो|करना))?',
  ),
  rx(
    '(?:nahi|nahin|nhi|नहीं)\\s+(?:chahiye|lena|चाहिए|लेना)\\s+(?:aisa\\s+|ऐसा\\s+)?(?:to\\s+|तो\\s+)?(?:maine\\s+|मैंने\\s+)?(?:kabhi\\s+|कभी\\s+)?(?:nahi|nahin|nhi|नहीं)\\s+(?:bola|kaha|बोला|कहा)(?:\\s+(?:tha|था))?',
  ),
  rx(
    '(?:வேண்டா|வேணா|ரிஜெக்ட்|ர[ிெ](?:ஃப்|ப்)யூஸ்|ரத்து|கேன்சல்|மறுக்|மறுத்|ரிட்டர்ன்)\\S*(?:\\s*(?:னு|ன்னு|என்று|என))?\\s*(?:நான்\\s*)?(?:சொல்ல|பண்ண|செய்ய|போட)(?:வே\\s*இல்ல\\S*|வில்லை|லை|ல)(?![\\p{L}\\p{M}])|மறுக்க(?:வே\\s*இல்ல\\S*|வில்லை|லை|ல)(?![\\p{L}\\p{M}])',
  ),
  rx('\\b(?:vendam|venam|venaam|reject|cancel|return)\\s*(?:nu|nnu|endru)?\\s*(?:naan\\s+)?(?:solla|panna|seiya)(?:ve\\s*ill\\w*|l[ae]|vill?ai)\\b'),
  // "Who told you I don't want it?", "maine kab mana kiya", "யார் சொன்னது நான் வேண்டாம்னு சொன்னேன்னு?"
  rx(
    "\\b(?:who|when|where|how|why)\\b[^.!?]{0,24}\\b(?:said|say|says|told|tell|telling|decided|marked?|written|wrote|showing|shown?)\\b[^.!?]{0,30}\\b(?:don'?t want|do not want|didn'?t want|not want|not interested|no|cancel\\w*|return\\w*|refus\\w*|reject\\w*|deni\\w*)\\b(?:\\s+(?:it|this|the (?:order|parcel)))?",
  ),
  rx(
    '\\b(?:kisne|kis ne|kaun)\\b[^,.!?]{0,14}\\b(?:bola|kaha|keh|bol|likh)\\w*\\b[^,.!?]{0,26}\\b(?:nahi|nahin|nhi|mana|cancel|return|wapas|refuse|reject)\\b(?:\\s+(?:chahiye|lena|karna|kiya|karo|kar diya|hai|tha))*|(?:किसने|किस ने)[^,.!?।]{0,14}(?:बोला|कहा|लिखा)[^,.!?।]{0,26}(?:नहीं|मना|कैंसिल|वापस|रिटर्न)(?:\\s+(?:चाहिए|लेना|करना|किया|करो))*',
  ),
  rx(
    '\\b(?:maine|mene|mai ne|main ne|humne|hum ne)\\s+(?:kab|kaha+n?)\\s+(?:mana|cancel|refuse|reject|return|nahi|nahin|nhi|bola|kaha)\\b(?:\\s+(?:kiya|kar diya|ki|bola|kaha|nahi|nahin|nhi|chahiye|lena|tha|hai))*|\\bkab\\s+(?:mana|cancel|refuse|reject|return)\\s+(?:kiya|ki|kar diya|bola)\\b(?:\\s+(?:maine|mene|tha))*|(?:मैंने|हमने)\\s+कब\\s+(?:मना|कैंसिल|रिटर्न|नहीं|बोला|कहा)(?:\\s+(?:किया|बोला|कहा|नहीं|चाहिए|लेना|था))*|कब\\s+(?:मना|कैंसिल|रिटर्न)\\s+(?:किया|की)(?:\\s+(?:मैंने|था))*',
  ),
  rx(
    '(?:யார்|யாரு|எப்ப|எப்போ|எங்க|எதுக்கு|ஏன்)\\S*\\s+(?:\\S+\\s+){0,3}?(?:வேண்டா|வேணா|ரிஜெக்ட்|கேன்சல்|ரத்து|ரிட்டர்ன்|மறுத்)\\S*(?:\\s*(?:சொன்ன|பண்ண|செய்த|போட்ட)\\S*)*|\\b(?:yaaru?|eppo|epo|enga)\\b\\s+(?:\\w+\\s+){0,3}?(?:vendam|venam|venaam|reject|cancel|return)\\w*(?:\\s*(?:nu|nnu|sonn\\w*|pann\\w*))*',
  ),
];
/** "I have a function tomorrow", "kal shaadi hai": a day that does not suit them, not the day they want. */
const BUSY = rx(
  "\\b(?:function|wedding|marriage|sha+di|exam|interview|busy|travel+ing|out of (?:station|town|city)|not (?:at |be |be at )?(?:home|available)|won'?t be (?:at )?(?:home|there|available))\\b|शादी|फंक्शन|व्यस्त|बिजी|கல்யாண|ஃபங்ஷன்|பங்ஷன்|விசேஷ|பிஸி|வெளியூர்|(?:ghar|घर)\\s+(?:pe|par|पर|पे)\\s+(?:nahi|nahin|nhi|नहीं)\\s+(?:hu|hun|hoon|rahu\\w*|rahenge|रहूं\\S*|रहेंगे|हूं)",
);
const BUSY_DAY = rx(
  '(?<![\\p{L}\\p{M}])(?:(?:on )?that day|us din|उस दिन|அன்னைக்கு|அன்று|tomorrow|tmrw|tmr|tmw|kal|कल|naalai\\w*|nalaik\\w*|today|aaj|आज|parso|parson|परसों|day after tomorrow)(?![\\p{L}\\p{M}])|நாளை\\S*|நாளைக்கு|இன்னைக்கு|இன்று',
);
/** "Not that day", "அந்த நாள் வேண்டாம்": the day we named does not suit them. The parcel is still welcome. */
const NOT_THAT = (what: Record<'en' | 'hi' | 'dev' | 'taLatin' | 'ta', string>) =>
  rx(
    `\\b(?:not|no)\\s+(?:on |at |in )?(?:that|this)\\s+(?:${what.en})\\b|\\b(?:that|this)\\s+(?:${what.en})\\s+(?:is |will |does |do )?(?:not|n'?t|won'?t|doesn'?t|isn'?t)(?:\\s+(?:be\\s+)?(?:possible|work\\w*|suit\\w*|ok|okay|good|fine|convenient))?|\\b(?:us|uss|is|iss)\\s+(?:${what.hi})\\s+(?:(?:ko|to|toh|pe|par)\\s+)*(?:nahi|mat|na)\\b(?:\\s+(?:aana|aao|aaiye|bhejna|bhejo|chahiye|ho\\w*|chalega))*|(?:उस|इस)\\s+(?:${what.dev})\\s+(?:(?:को|तो|पर|पे)\\s+)*(?:नहीं|मत|न)(?![\\p{L}\\p{M}])(?:\\s+(?:आना|आओ|आइए|भेजना|भेजो|चाहिए|हो\\S*|चलेगा))*|\\b(?:andha|antha|indha|intha)\\s+(?:${what.taLatin})\\w*\\s+(?:venam|vendam|mudiy\\w*|illa|othu\\s*var\\w*|sari\\s*var\\w*)\\b|(?:அந்த|இந்த)\\s*(?:${what.ta})\\S*\\s*(?:வேண்டாம்|வேணாம்|முடிய\\S*|ஒத்து\\s*வர\\S*|சரி\\s*(?:வர|ப்பட)\\S*|இல்ல\\S*)|(?:அன்னைக்கு|அன்று)\\s*(?:வேண்டாம்|வேணாம்|முடிய\\S*)`,
  );
const NOT_THAT_DAY = NOT_THAT({
  en: 'day|date',
  hi: 'din|ta+r[ie]+[kq]h?|date',
  dev: 'दिन|तारीख|डेट',
  taLatin: 'naal|na+l|thethi|date',
  ta: 'நாள்|நாளு|தேதி|டேட்',
});
const NOT_THAT_TIME = NOT_THAT({
  en: 'time|slot|timing',
  hi: 'time|samay|waqt|slot|timing',
  dev: 'टाइम|समय|वक्त|स्लॉट',
  taLatin: 'time|neram|ne+ram|slot',
  ta: 'டைம்|நேரம்|நேரத்|ஸ்லாட்',
});
const PAST = rx('\\b(?:was|were|had|tha|thi|the|yesterday)\\b|(?<![\\p{L}\\p{M}])(?:था|थी|थे)(?![\\p{L}\\p{M}])|இருந்த');
const NOT_RTO = [
  ...NEVER_SAID,
  // "not to the old address" and "I had sent it back that day" are about something else than what happens to the parcel now.
  rx(
    '(?:old|purane|pichhle|पुराने|पिछले|பழைய)\\s*(?:address|pata|pate|पत[ाे]|முகவரி|அட்ரஸ்)\\S*\\s*(?:pe|par|pr|per|पर|पे)?\\s*(?:mat|na|nahi|मत|न|नहीं|வேண்டாம்|வேணாம்)\\s*(?:bhej\\w*|la\\w*|भेज\\S*|ला\\S*)?',
  ),
  rx('(?:wapas|vapas|wapis|return|वापस|रिटर्न)\\s*(?:bhej|kar|kr|भेज|कर)\\w*\\S*\\s*(?:di|de|दि|दे)\\S*\\s+(?:tha|thi|the|था|थी|थे)(?![\\p{L}\\p{M}])'),
  rx(
    "(?:don'?t|do not|didn'?t|did not|never|not|no need to|why)\\s+(?:want\\s+to\\s+|wish\\s+to\\s+|ever\\s+|you\\s+)?(?:cancel\\w*|return\\w*|refuse\\w*|reject\\w*|send (?:it )?back)",
  ),
  rx(
    "(?:don'?t|do not|never|not)\\s+stop\\b(?!\\s+at\\b)(?:\\s+(?:the|this|my))?(?:\\s+(?:order|delivery|parcel))?|\\b(?:mat|na)\\s+rok\\w*|\\b(?:band|rok)\\s+mat\\s+(?:karo|karna|kijiye|do|dena)|(?:मत|न)\\s*रोक[\\p{L}\\p{M}]*|(?:बंद|रोक)\\s*मत\\s*(?:करो|करना|कीजिए|दो)|நிறுத்த(?:ாத|ாம|\\s*வேண்டா|\\s*வேணா)\\S*",
  ),
  rx('(?:cancel|return|wapas|refuse|reject|mana)\\s*(?:mat|nahi|nahin|nhi|na)\\b(?:\\s*(?:karo|karna|kiya|kijiye|bhejo|bhejna|kar[no]a?))?'),
  rx('(?:कैंसिल|रद्द|वापस|रिटर्न|मना)\\s*(?:मत|नहीं|न)(?![\\p{L}\\p{M}])(?:\\s*(?:करो|करना|किया|कीजिए|भेजो|भेजना|करें))?'),
  rx('(?:ரத்து|கேன்சல்|திருப்பி|ரிட்டர்ன்)\\s*(?:அனுப்ப|செய்ய|பண்ண)?\\s*(?:\\S*ாத(?:ீர்கள்|ீங்க\\S*|ே)?|வேண்டாம்|வேணாம்|வில்லை|செய்யவில்லை|ல)(?![\\p{L}\\p{M}])'),
  rx(`\\b(?:cancel|return|ra+th?th?u|thiru?pp?i)\\s+(?:\\w+\\s+)?(?:${TA_DONT}|vend?a+m|vena+m)\\b`),
];
/** "Abhi mat bhejo", "don't send it now": about the hour. "Abhi nahi chahiye" says that only when another day or time follows. */
const NOT_NOW = rx(
  "\\b(?:abhi|filha+l)\\s+(?:(?:to|toh|ke liye|hi)\\s+)*(?:mat|nahi|na)\\s+(?:bhej|la|aa|deliver)\\w*|(?:अभी|फिलहाल)\\s+(?:(?:तो|के लिए|ही)\\s+)*(?:मत|नहीं|न)\\s+(?:भेज|ला|आ|डिलीवर)\\S*|\\b(?:don'?t|do not)\\s+(?:deliver|send|bring)\\s+(?:(?:it|this|the (?:parcel|order))\\s+)?(?:right\\s+)?now\\b|\\bippo\\w*\\s+(?:anup\\w*|kondu\\s+va\\w*)\\s+(?:venam|vendam)\\b|(?:இப்ப|இப்போ)\\S*\\s+(?:அனுப்ப\\S*|கொண்டு\\s*வர\\S*|வர)\\s*(?:வேண்டாம்|வேணாம்)",
);
const NOT_NOW_BUT = rx(
  '\\b(?:abhi|filha+l)\\s+(?:(?:to|toh|ke liye|hi)\\s+)*nahi\\s+chahiye|(?:अभी|फिलहाल)\\s+(?:(?:तो|के लिए|ही)\\s+)*नहीं\\s+चाहिए|\\bippo\\w*\\s+(?:venam|vendam)\\b|(?:இப்ப|இப்போ)\\S*\\s+(?:வேண்டாம்|வேணாம்)',
);
const DONT_DELIVER = rx(
  "(?:don'?t|do not|dont)\\s+(?:deliver|send|bring)(?:\\s+(?:it|this|that|the (?:parcel|order)))?(?:\\s+(?:anymore|any more|at all|please|pls))*\\s*(?:[.!]|$)",
);
/** "I don't want the hassle of cash" refuses the cash, not the parcel. */
const NO_TO_CASH = [
  rx("(?:don'?t|do not|not)\\s+(?:want|like|have|need)\\w*\\s+(?:to\\s+)?(?:\\w+\\s+){0,3}(?:cash|cod)\\b"),
  rx('\\b(?:cash|cod)\\b[^,.;]{0,20}\\b(?:nahi|nahin|nhi)\\s*(?:chahiye|karna|dena|hoga)?'),
  rx('(?:कैश|नकद|सीओडी)[^,.;।]{0,24}नहीं\\s*(?:चाहिए|करना|देना|होगा)?'),
  rx('(?:கேஷ்|பணம்|பணமா)[^,.;]{0,20}(?:வேண்டாம்|வேணாம்)'),
];
const NOT_ORDERED = [
  rx("(?:never|didn'?t|did not|haven'?t|have not|not)\\s+(?:even\\s+)?(?:order|place|book|buy)\\w*"),
  rx('\\bnot my (?:order|parcel|package)\\b'),
  rx('\\bno such order\\b'),
  rx('order\\s*(?:hi|to|toh|toh hi)?\\s*(?:nahi|nahin|nhi)'),
  rx('(?:nahi|nahin|nhi)\\s*(?:order|mangwaya|mangaya|mangvaya|mangayi|mangwayi|kiya order)'),
  rx('(?:mangwaya|mangaya|mangvaya)\\s*(?:hi\\s*)?(?:nahi|nahin|nhi)'),
  rx('ऑर्डर\\s*(?:ही\\s*|तो\\s*)?नहीं'),
  rx('नहीं\\s*(?:मंगवाया|मंगाया|मंगवाई|मंगाई|किया ऑर्डर)'),
  rx('(?:मंगवाया|मंगाया)\\s*(?:ही\\s*)?नहीं'),
  rx(
    'order\\s+(?:kiya|kiye|ki|diya|dala|kari|kra)\\s*(?:(?:hi|to|toh|tha|bhi)\\s*)*(?:nahi|nahin|nhi)\\b|\\b(?:nahi|nahin|nhi)\\s+(?:kiya|diya|dala)\\s+(?:tha\\s+)?(?:(?:ye|yeh|koi|aisa|maine)\\s+){0,2}order',
  ),
  rx('ऑर्डर\\s*(?:किया|की|दिया|डाला)\\s*(?:(?:ही|तो|था|भी)\\s*)*नहीं|नहीं\\s*(?:किया|दिया|डाला)\\s*(?:था\\s*)?(?:(?:ये|यह|कोई|ऐसा|मैंने)\\s*){0,2}ऑर्डर'),
  rx('ஆர்டர\\S*\\s*(?:எதுவும்\\s*|எதுவுமே\\s*|ஒண்ணும்\\s*)?(?:செய்ய|பண்ண|போட)(?:வில்லை|வே\\s*இல்ல|வேயில்ல|லை|ல)|(?:வாங்க|கேட்க)(?:வே\\s*இல்ல|வேயில்ல)'),
  rx('order\\s*(?:(?:edhuvum|ethuvum|onnum)\\s*)?(?:pannala|pannale|panala|podala|seiyala|panna?ve\\s*illa\\w*|poda?ve\\s*illa\\w*)'),
];
const MISSED = [
  rx(
    "\\b(?:no ?one|nobody|no body|none|we|i|he|she)\\s+(?:was|were|wasn'?t|weren'?t)\\s+(?:not\\s+)?(?:there|at (?:home|the house|my place|office)|home|available|in|around|reachable|in town)\\b(?! (?:all|whole))|\\b(?:was|were)\\s+(?:out|away|asleep|sleeping|travell?ing|driving|busy|in (?:a |the )?(?:meeting|office|hospital|class|bath\\w*|shower|train|metro|temple))\\b",
  ),
  rx(
    "\\b(?:could|did|can|would)\\s*(?:not|n'?t|nt)\\s+(?:be able to\\s+)?(?:pick|answer|attend|take|hear|open|see|reach)\\b(?:\\s+(?:up|it|the|ur|your|his|any|my|call|calls|phone|door|bell)){0,4}|\\bmissed\\s+(?:the |your |ur |his |a |that )?(?:call|calls|delivery|courier|it)\\b",
  ),
  rx(
    '\\b(?:phone|mobile|cell)\\s+(?:was|is|were)?\\s*(?:on )?(?:silent|switched off|switch off|dead|off|not with me|not working|not reachable|band\\s+(?:tha|ho gaya tha|pada tha))\\b|\\bno (?:network|signal)\\b',
  ),
  rx(
    "\\b(?:won'?t|will not|wont|not going to|can'?t|cannot)\\s+be\\s+(?:at\\s+|in\\s+)?(?:home|there|available|around|town|office)\\b|\\b(?:nahi|nahin|nhi)\\s+(?:rahu\\w*|rahen\\w*|raheg\\w*|hunga|hungi|honge)\\b|नहीं\\s*(?:रहूं|रहेंगे|रहेग|होऊं|हूंग|होंगे)[\\p{L}\\p{M}]*",
  ),
  rx(
    '\\b(?:ghar|home|office|wahan|waha|yahan|yaha|city|sheher|shehar|gaon|phone|mobile|network|signal|koi|available|town)\\b[^,.;!?]{0,18}\\b(?:nahi|nahin|nhi|na)\\s+(?:tha|thi|the|thay|rehta|hota)\\b(?:\\s+(?:main|mai|me|hum|koi|mein))?',
  ),
  rx(
    '\\b(?:phone|call|fone)?\\s*(?:nahi|nahin|nhi|na)\\s+(?:utha\\w*|uthay\\w*|pick|sun|dekh|lag|laga|receive)\\b(?:\\s+(?:pay[aei]\\w*|saka|saki|kar\\w*|diya|raha|rahi|hua|tha|thi|ga?ya))*|\\b(?:utha|pick|receive|dekh|sun)\\s+(?:kar\\s+)?(?:nahi|nahin|nhi)\\s+(?:pay\\w*|sak\\w*|kiya|ki|tha|thi)\\b',
  ),
  rx(
    '(?:घर|होम|ऑफिस|दफ्तर|वहां|यहां|शहर|गांव|फोन|मोबाइल|नेटवर्क|सिग्नल|कोई|उपलब्ध)(?![\\p{L}\\p{M}])[^,.।!?]{0,18}(?:नहीं|न)\\s*(?:था|थी|थे|रहता|होता)(?![\\p{L}\\p{M}])(?:\\s+(?:मैं|हम|कोई))?',
  ),
  rx(
    '(?<![\\p{L}\\p{M}])(?:(?:फोन|कॉल)\\s*)?(?<![\\p{L}\\p{M}])(?:नहीं|न)\\s*(?:उठा|उठाया|सुन|देख|लगा|रिसीव|पिक)[\\p{L}\\p{M}]*(?:\\s+(?:पाया|पाई|पाए|सका|सकी|कर|किया|दिया|रहा|था|थी))*|(?:उठा|सुन|देख|रिसीव कर|पिक कर)\\s+नहीं\\s+(?:पाया|पाई|पाए|सका|सकी)',
  ),
  rx(
    '(?:வீட்ட?ி?ல|வீட்டுல|வீட்டில்|ஆபீஸ்ல|ஊர்ல|ஊரில்|யாரும்|நெட்வொர்க்|சிக்னல்)\\S*[^,.!?]{0,14}(?:இல்லை|இல்ல|இல்லாம)\\S*|(?:போன|கால|ஃபோன|போனை)\\S*\\s+(?:எடுக்க|அட்டெண்ட்|பார்க்க)\\S*(?:\\s+(?:முடிய|பண்ண|இல்ல)\\S*)?',
  ),
  rx(
    '\\b(?:veet+u?la|veetil|veetla|oorla|yaarum|yarum|office ?la)\\b[^,.!?]{0,14}\\bill[ae]i?\\b|\\b(?:phone|call)\\s+(?:edukka|edukala|attend)\\w*(?:\\s+(?:mudiy|pann|mudi)\\w*)?',
  ),
];
const DAMAGED = [
  rx(
    '\\b(?:box|packet|parcel|package|packaging|product|item|seal|saman|samaan|piece)\\b[^,.;!?]{0,22}\\b(?:open(?:ed)?|damaged?|broken|torn|leak\\w*|tampered|used|defective|empty|toot\\w*|tuta|phat\\w*|khul[aei]|kharab)\\b(?! (?:the|it)\\b)|\\b(?:damaged|broken|torn|opened|defective|wrong|used)\\s+(?:box|packet|parcel|package|product|item|piece)\\b',
  ),
  rx('(?:डिब्बा|पैकेट|पार्सल|बॉक्स|सामान|प्रोडक्ट)[^,.।!?]{0,22}(?:खुला|टूटा|फटा|खराब|डैमेज|टूटी|खाली)'),
  rx('(?:பாக்ஸ்|பார்சல்|பொருள்|பெட்டி|பாக்கெட்)\\S*[^,.!?]{0,22}(?:உடைஞ்ச|உடைந்த|கிழிஞ்ச|கிழிந்த|திறந்த|டேமேஜ்|சேதம)'),
];
const LEAVE_IT_AT =
  /\b(?:give|leave|drop|hand|keep) it (?:over )?(?:to|at|with|in|near)\b(?! (?:you|u|yourself|them)\b)|\b(?:pe|par|me|mein|ko|paas|pas)\s+(?:de|rakh|chh?od)\s*(?:do|dena|dijiye|jana|jao)\b|(?:पर|पे|में|को|पास)\s+(?:दे|रख|छोड)\s*(?:दो|देना|दीजिए|जाना)/u;
/** Refusals without a plain no: "ordered by mistake", "bought it in a shop", "you keep it", "leave it". The agent always asks before it sends an order back, so these may be soft. */
const SOFT_NO = [
  rx(
    '\\b(?:order(?:ed)?|booked|bought)\\s+(?:(?:it|this|that|was)\\s+)?(?:by mistake|by accident|accidentally|mistakenly|wrongly)\\b(?!\\s+(?:to|at|with|on|from|in|for)\\b)|\\b(?:by mistake|accidentally|mistakenly)\\s+(?:i\\s+|we\\s+)?(?:ordered|booked|placed)\\b|\\b(?:placed|made|gave)\\s+(?:a |an |the )?wrong order\\b',
  ),
  rx(
    "\\b(?:don'?t|do not|dnt)\\s+think\\s+(?:i|we)(?:\\s?['’]ll|\\s+will|\\s+would|\\s+am|\\s+are)?\\s+(?:take|taking|want|need|keep|accept|buy)\\b|\\b(?:am|are|'m|'re|im)\\s+not\\s+(?:going to\\s+|gonna\\s+)?(?:tak(?:e|ing)|keep(?:ing)?|accept(?:ing)?|buy(?:ing)?)\\s*(?=(?:it|this|(?:the|this|my) (?:order|parcel|product))\\b(?!\\s+\\w+ing)|$|[.,!])|\\b(?:(?:will|would|shall)\\s+not|won'?t)\\s+(?:be\\s+)?keep(?:ing)?\\s+(?:it|this|the (?:order|parcel))\\b",
  ),
  rx(
    "\\b(?:take|buy|get|got|bought|purchased?|taken)\\s+(?:(?:it|this|that|one|another|another one|a new one|a different one|the same|the same thing)\\s+)?(?:already\\s+)?(?:from\\s+)?(?:(?:a|the|some|another|any)\\s+)?(?:(?:local|near ?by|other|retail)\\s+)?(?:shop|store|market|mall|showroom|elsewhere|some ?where else|offline|locally)\\b|\\b(?:have\\s+|'ve\\s+|has\\s+)?(?:already\\s+)?(?:bought|purchased|got|ordered)\\s+(?:another|a new|a different)\\s*(?:one|piece)?\\b",
  ),
  rx(
    '\\b(?:you|u|seller|company|they)\\s+(?:(?:can|may|should|just|only|people)\\s+)*keep\\s+(?:it|this|the (?:order|parcel))\\b(?!\\s+(?:till|until|for|safe|ready|there|at)\\b)|\\bkeep it\\s+(?:with (?:you|u|yourself|them)|yourself|for yourself)\\b(?!\\s+(?:till|until|for|and|then|some)\\b)',
  ),
  rx(
    '\\b(?:nobody|no ?one|no body|none of us)\\s+(?:(?:here|at home|in (?:my|the|this) (?:house|home|family))\\s+)*(?:(?:will|is going to|wants? to)\\s+)?(?:take|wants?|needs?|accept|buy)\\s+(?:it|this|the (?:order|parcel))\\b|\\b(?:i|we)\\s+never\\s+(?:really\\s+)?(?:wanted|asked for|needed)\\s+(?:it|this)\\b',
  ),
  rx(
    "\\b(?:(?:do|does|did)\\s+not|don'?t|doesn'?t|didn'?t|dnt)\\s+(?:really\\s+)?like\\s+(?:it|this|the (?:product|colou?r|design|order|item))(?=\\s*(?:$|[.,!]|now|any ?more|at all|so|and))|\\b(?:too|very|so)\\s+(?:costly|expensive|pricey)\\b(?!\\s+(?:item|thing|product|phone|gift|one|parcel|order|watch|saree|shoes))|\\bover ?priced\\b|\\bcan(?:'?t|not| not)\\s+afford\\b(?!\\s+to\\s+(?!buy|pay|take|keep))|\\bwaste of money\\b",
  ),
  rx(
    '^\\W*(?:(?:just|please|pls|ok|okay|no|then|so|sorry)\\W+)*(?:forget (?:it|about it|this)|leave it|let it (?:be|go)|drop it|skip(?: it)?|pass|not worth it|no point|no use)(?:\\W+(?:then|now|please|pls|sir|bro|yaar|man|thanks|thank you))*\\W*$',
  ),
  rx(
    '\\b(?:galti|galati|glti|bhool|mistake) se\\s+(?:(?:main|maine|ye|yeh|mera|mere|bete|bacche|bachche|ne)\\s+){0,3}?(?:order|book|manga\\w*)\\b|\\b(?:order|book)\\s+(?:galti|galati|glti|bhool|mistake) se\\b',
  ),
  rx(
    '\\b(?:bahar|market|bazaa?r|dukaa?n|shop|kahin? aur|kisi aur|d(?:u|oo)sri jagah|amazon|flipkart|meesho|offline|local)\\s+(?:(?:se|pe|par|hi|jagah)\\s+)*(?:le|khareed|kharid|mil|manga|mangwa)\\s*(?:l(?:i|u|oo|o|e)\\w*|ga[yi]\\w*|rah[aei]\\w*)\\b|\\b(?:d(?:u|oo)sr[ai]|naya|nayi)\\s+(?:(?:wala|wali|hi|bhi)\\s+)*(?:le|khareed|kharid|manga|mangwa)\\s*l\\w+',
  ),
  rx(
    '(?<!\\b(?:din|tak|hafte|abhi|filhal)\\s)\\b(?:apne pa+s|tum|aap|tumhi|aaphi|khud|tum ?log|aap ?log)\\s+(?:hi\\s+)?(?:apne pa+s\\s+)?rakh\\s*(?:lo|lijiye|lijiyega|le|lena)\\b|\\brakh\\s*(?:lo|lijiye|lena)\\s+(?:apne|tum|aap)\\b|\\b(?:bahut|bohot|bohut|bahot|zyada|jyada|itn[ai])\\s+(?:(?:zyada|jyada)\\s+)?(?:meh[ae]?n?g[ai]|mahn?g[ai]|costly|expensive)\\b|\\bpaise (?:hi )?nahi (?:hai|hain|h) (?:lene|kh?are?ee?dne) (?:ke|ko|ka)\\b|\\bkya karu\\w* (?:leke|lekar|le ke|le kar|isk[ao])\\b',
  ),
  rx(
    '^\\W*(?:(?:are|arre|yaar|bhai|abhi|ab|ok|haan)\\W+)*(?:chh?od(?:o|iye|\\s?do| dijiye)|rehne do|rahne do|jaane do|jane do)(?:\\W+(?:yaar|bhai|ab|isko|ise|please))*\\W*$|^[^\\p{L}]*(?:(?:अब|अरे|यार|भाई)\\s+)*(?:छोडो|छोड दो|छोडिए|रहने दो|जाने दो)(?:\\s+(?:यार|भाई|अब|इसको|इसे))*[^\\p{L}\\p{M}]*$',
  ),
  rx(
    '(?:गलती|भूल) से\\s+(?:(?:मैंने|ये|यह|बच्चे|बेटे|ने|मेरा)\\s+){0,3}?(?:ऑर्डर|बुक|मंगा|मंगवा)|ऑर्डर\\s+(?:गलती|भूल) से|(?:बाहर|मार्केट|बाजार|दुकान|कहीं और|किसी और|दूसरी जगह)\\s+(?:(?:से|पर|ही)\\s+)*(?:ले|खरीद|मिल|मंगा|मंगवा)\\s*(?:लि|ल[ूुेी]|गय|गई|रह)|(?:दूसर[ाी]|नया|नई)\\s+(?:(?:वाला|वाली|ही|भी)\\s+)*(?:ले|खरीद|मंगा|मंगवा)\\s*(?:लि|ल[ूुेी])|(?:अपने पास|आप|तुम|खुद)\\s+(?:ही\\s+)?(?:अपने पास\\s+)?रख\\s*(?:लो|लीजिए|लेना)|रख\\s*(?:लो|लीजिए)\\s+(?:अपने|आप|तुम)|(?:बहुत|ज्यादा|इतना)\\s+(?:ज्यादा\\s+)?(?:महंग[ाी]|कॉस्टली)',
  ),
  rx(
    '(?:தப்பா|தவறுதலா|தெரியாம)\\S*\\s+(?:\\S+\\s+){0,2}?(?:ஆர்டர்|புக்)|(?:வெளிய|வெளில|வெளியில|கடையில|கடைல|மார்க்கெட்ல|வேற|வேறு|அமேசான்ல)\\S*\\s+(?:(?:இடத்துல|ஒண்ணு|கடையில|எங்கயாவது)\\s+)*வாங்கி(?:ட்ட|க்க|க்கிட்ட|டுற|டுவ|னே|யாச்சு)|(?:நீங்களே|நீங்க|நீயே)\\s+(?:வெச்சு|வச்சு|வச்சி|வெச்சி|எடுத்து)(?:க்)?(?:கோங்க|கங்க|கோ)|^[^\\p{L}]*(?:விட்டுடுங்க|விடுங்க|விட்டுருங்க|விட்ருங்க|விட்டுடு)[^\\p{L}\\p{M}]*$|(?<![\\p{L}\\p{M}])(?:பிடிக்கல|பிடிக்கவில்லை|புடிக்கல)|(?:யாரும்|எவரும்)\\s+(?:\\S+\\s+)?(?:வாங்க|எடுக்க)\\s*மாட்டாங்க|(?:ரொம்ப|அதிக)\\s*(?:விலை|காஸ்ட்லி)',
  ),
  rx(
    '\\b(?:thappa|thavara|thavarudhala|theriyama)\\w*\\s+(?:\\w+\\s+){0,2}?(?:order|book)\\b|\\b(?:veliya|veliyila|veliyela|kada(?:i|iyi)?la|market ?la|vera|amazon ?la|flipkart ?la)\\s+(?:(?:idathula|onnu|kadaila|engayavadhu)\\s+)*va+ngi(?:t|k|d|n|y)\\w*|\\b(?:neengale|neenga|neeye)\\s+(?:vech?h?[ui]?|vach?h?[ui]?|eduth?u)\\s?k\\w*o\\w*|^\\W*(?:vit+u?du?nga|vidunga|vitt?ru?nga)\\W*$|\\b(?:pidik+al\\w*|pudik+al\\w*|pidik+avillai)\\b|\\bya+rum\\s+(?:\\w+\\s+)?(?:va+nga|eduk+a)\\s+ma+t\\w*|\\bromba\\s+(?:vilai|costly)\\b',
  ),
];
const RTO = [
  rx("(?:don'?t|do not|no longer|not)\\s+(?:want|need|require|interested|accept)\\w*(?!\\s+to\\s+(?:pay|talk|wait|miss|give|use))"),
  rx('\\bnot interested\\b|\\binterest\\w*\\s+(?:nahi|nahin|nhi)\\b'),
  rx(
    '\\b(?:no|not (?:of )?(?:any |much )?|of no)\\s*use(?:ful)?\\s+(?:to|for)\\s+(?:me|us)\\b|\\bno (?:longer )?use (?:now|anymore|any more)\\b|\\bno need\\b(?!\\s+(?:to|for)\\b)|\\bno need (?:for|of) (?:it|this|that|the (?:order|parcel|product|item)|delivery)\\b|\\bkaam k[ai]\\s+(?:nahi|nahin|nhi)\\b|काम\\s*क[ाी]\\s*नहीं|(?:உபயோக|யூஸ்|பிரயோஜன)\\S*\\s*இல்ல',
  ),
  rx(
    '\\b(?:bought|purchased|got|took|taken|buy)\\b[^.!?]{0,24}\\b(?:from (?:a |the |another |other |some |local )?(?:shop|store|market|mall|dealer|somewhere|elsewhere|outside|amazon|flipkart|meesho)|elsewhere|somewhere else|locally)\\b|\\b(?:dukaan|dukan|shop|market|bazaar|bazar|kahi aur|kahin aur|doosri jagah|dusri jagah|bahar)\\s+(?:se\\s+)?(?:hi\\s+)?(?:le|kharid)\\s+(?:liy[aei]|li|chuk\\w*)\\b|(?:दुकान|बाजार|मार्केट|कहीं और|दूसरी जगह|बाहर)\\s*(?:से\\s*)?(?:ही\\s*)?(?:ले|खरीद)\\s*(?:लिया|ली|लिये|लिए|चुक)|(?:கடை|வெளி|வேற இடத்)\\S*\\s+(?:\\S+\\s+)?வாங்கி(?:ட்ட|டேன்|டோம்|க்கிட்ட|யாச்ச)\\S*',
  ),
  rx('\\bchanged my mind\\b(?!.*\\b(?:deliver|send|bring|want it|need it)\\b)'),
  rx('\\b(?:deliver|delivery)\\s+mat\\s+(?:kar\\w*|kr\\w*|kijiye|dena|do)\\b|डिलीवर[ी]?\\s*मत\\s*(?:कर|कीजिए|दो|देना)'),
  rx(
    '^\\W*(?:(?:ab|bhai|nahi|nhi|no|arre|chalo|ji)\\W+)*(?:rehne|rahne|jaane|chhod|chod)\\s*(?:hi\\s+)?d(?:o|ijiye|ein|ena)(?:\\s+(?:ab|bhai|ji|ise|isko|please|pls))*\\W*$|^[^\\p{L}]*(?:(?:अब|भाई|नहीं|जी)[^\\p{L}]+)*(?:रहने|जाने|छोड़|छोड)\\s*(?:ही\\s+)?(?:दो|दीजिए|देना)(?:\\s+(?:अब|भाई|जी|इसे))*[^\\p{L}\\p{M}]*$',
  ),
  rx(
    '\\b(?:edu(?:kk?|th)\\w*|va+ng\\w*)\\s+ma+t+e+n\\b|\\bthiru?pp?i\\s+(?:anu\\w*|edu\\w*|kondu)\\b|(?:வாங்க|எடுக்க|எடுத்துக்க)\\s*மாட்டேன்|திரும்ப\\s*எடுத்து',
  ),
  rx('(?:zarurat|zaroorat|jarurat|jaroorat|jrurat)\\s*(?:hi\\s*)?(?:nahi|nahin|nhi)|(?:ज[़]?रूरत)\\s*(?:ही\\s*)?नहीं'),
  rx('தேவைப்பட(?:ாது|ல|வில்லை|ாத)|தேவை\\S*\\s*முடிஞ்ச\\S*'),
  rx(
    '(?:zarurat|zaroorat|jarurat|jaroorat|jrurat)\\s*(?:(?:hi|ab|to|toh)\\s*)*(?:khatam|khatm|poori|puri)|जरूरत\\s*(?:(?:ही|अब|तो)\\s*)*(?:खत्म|खतम|पूरी)',
  ),
  // "Send it where it came from", "whoever sent it can have it back", "let it go back". The sending has to be said:
  // "jisne bheja usko call karo" and "neeche dukaan wale ko de do" are something else.
  rx(
    '\\bjaha+n?\\s+se\\s+(?:(?:ye|yeh|ise|isko)\\s+)?(?:aay?[aie]+|aya|mangay\\w*|bhej\\w*|liya|order)\\b.{0,14}\\bwa(?:ha+n?|hi+n?)\\b.{0,6}\\b(?:bhej|bhij|lauta|wapas|de|pahu|le ja)\\w*|\\bjis\\s?ne\\s+(?:(?:ye|yeh|ise|isko)\\s+)?bhej\\w*\\b.{0,8}\\bus(?:i|ko|ke|iko|ike)\\b(?:\\s+(?:ko|ke|pa+s|hi))*\\s+(?:bhej|bhij|lauta|wapas|de|pahu)\\w*',
  ),
  rx(
    'जहां?\\s+से\\s+(?:(?:ये|यह|इसे)\\s+)?(?:आय[ाीे]|आई|मंगाय\\S*|मंगवाय\\S*|भेज\\S*).{0,14}वह(?:ां|ीं).{0,6}(?:भेज|भिज|लौटा|वापस|दे|पहुंचा)|जिस\\s?ने\\s+(?:(?:ये|यह|इसे)\\s+)?भेज[ाी].{0,8}उस(?:ीको|ी|को|के)(?:\\s+(?:को|के|पास|ही))*\\s+(?:भेज|भिज|लौटा|वापस|दे|पहुंचा)',
  ),
  rx(
    '\\bvan(?:dh?|th)a\\s+(?:edath|idath|vazhi|edam|idam)\\w*\\s+(?:thiru\\w*\\s+)?(?:anup|edu|kondu)\\w*|\\banup+(?:u|i)?na?\\s?va(?:nga|r)\\w*\\s*(?:k+[ue]\\w*|kitta\\w*)\\s+(?:thiru\\w*\\s+)?(?:anup+(?:i|u)|kudu(?:nga|th))\\w*|வந்த\\s*(?:இடத்து|எடத்து|வழி)\\S*\\s*(?:திருப்பி\\s*|திரும்ப\\s*)?(?:அனுப்ப|எடுத்து|கொண்டு)\\S*|அனுப்பின\\S*வ(?:ங்க|ர்)\\S*\\s*(?:திருப்பி\\s*|திரும்ப\\s*)?(?:அனுப்பி|அனுப்பு|கொடு|குடு)\\S*|(?:கடை\\S*|செல்லர்\\S*|விற்ப\\S*)\\s*(?:திருப்பி|திரும்ப)\\s*(?:கொடு|குடு|அனுப்ப)\\S*',
  ),
  rx(
    '\\blet\\s+(?:it|this|that|the (?:order|parcel|package))\\s+go\\s+back\\b|\\b(?:it|this|that|one|order|parcel|package|item|thing|product)\\s+(?:can|may|should|must|has to|needs to)\\s+(?:(?:just|simply|now|all|straight|please)\\s+)*go\\s+back\\b(?!\\s+to\\s+(?:the|my)\\s+(?:old|earlier|first|previous))|\\bgo\\s+back\\s+to\\s+(?:who(?:m|so)?ever|the (?:one|person|people|guys?) who|its (?:sender|owner|seller))\\b|\\b(?:they|you|u|seller|shop|brand|company|store|sender|owner)\\s+(?:can|may|should|could)\\s+(?:have|take|keep|get)\\s+(?:it|this|that|the (?:order|parcel|package))\\s+back\\b|\\b(?:seller|brand|sender)\\s+(?:can|may|should|could)\\s+(?:have|take|keep)\\s+(?:it|this|that|the (?:order|parcel|package))\\b',
  ),
  rx(
    '\\bno (?:point|sense|use)\\s+(?:in\\s+|of\\s+)?(?:bringing|sending|delivering)\\s+(?:it|this(?: one)?|that|the (?:order|parcel|package))(?:\\s+(?:now|again|anymore|any more))*(?=\\s*(?:$|[.,!]))',
  ),
  rx(
    '\\b(?:seller|bhejne\\s+wal\\w*)\\s+(?:ko|ke pa+s)\\s+(?:hi\\s+)?(?:(?:de|bhej|bhijwa|lauta|pahun?cha)\\s*(?:do|di?jiye|dena|dein)\\b|wapas)|\\b(?:dukaa?n\\s*(?:wal\\w*|dar)|company|shop\\s*wal\\w*)\\s+(?:ko|ke pa+s)\\s+(?:hi\\s+)?(?:lauta|wapas)|(?:सेलर|भेजने\\s*वाल\\S*)\\s+(?:को|के\\s+पास)\\s+(?:ही\\s+)?(?:(?:दे|भेज|भिजवा|लौटा|पहुंचा)\\s*(?:दो|दीजिए|देना|दें)|वापस)|(?:दुकान\\s*(?:वाल\\S*|दार)|कंपनी)\\s+(?:को|के\\s+पास)\\s+(?:ही\\s+)?(?:लौटा|वापस)',
  ),
  rx('वापस\\s*(?:भिज|मंग|लौटा|दे)|मत\\s*लाओ'),
  // "Let it go to those who sent it", "I have no plan to buy it now"
  rx(
    '(?:அனுப்ப?ு(?:ன|ச்ச)|அனுப்பிய|வித்த|விற்ற|செல்லர்|கடைக்|கம்பெனி)\\S*\\s*(?:கிட்ட\\S*\\s+|(?<=\\s))(?:\\S+\\s+){0,2}?(?:போகட்டும்|போய\\S*ட்டும்|கொடுத்துட\\S*|குடுத்துட\\S*|அனுப்பி\\S*)|(?:வாங்க|வாங்குற|எடுக்குற|எடுக்க)\\S*\\s+(?:ஐடியா|எண்ணம்|விருப்பம்|இஷ்டம்|மனசு)\\S*\\s+(?:\\S+\\s+){0,2}?இல்ல\\S*',
  ),
  rx(
    '\\b(?:anup+u?[nc]\\w*|sender|seller|company|kadai ?kaar\\w*)\\s*(?:kitta\\w*|k+[ue]\\w*)\\s+(?:\\w+\\s+){0,2}?(?:pogattum|poga?ttum|poi?da?ttum|poyidattum|anup+[iu]\\w*|thirup+i\\w*)\\b|\\b(?:va+ngu?ra|va+nga|eduk+u?ra|eduk+a)\\s+(?:idea|ennam|virup+am|ishtam|plan)\\s+(?:\\w+\\s+){0,2}?illa\\b',
  ),
  rx(
    "\\b(?:no|not any|don'?t have (?:any|the)|without)\\s+(?:more\\s+)?(?:plans?|intention|wish|idea|interest|mood)\\s+(?:to|of|in|on|for)\\s+(?:buy|tak|keep|accept|receiv|order)\\w*|\\b(?:let it|it can|it should|it may|let that|let this)\\s+(?:just\\s+)?go\\s+(?:back\\s+)?to\\s+(?:the\\s+|its\\s+)?(?:sender|seller|shop|store|company|warehouse|people who)|\\b(?:len[ea]|kharidn[ea]|rakhn[ea])\\s+k[ai]\\s+(?:(?:ab|koi|abhi)\\s+)?(?:ira+da|mann?|plan|mood|ichha)\\s+(?:(?:ab|hi|toh?|abhi)\\s+)*(?:nahi|nahin|nhi)\\b|(?:लेने|खरीदने|रखने)\\s+(?:का|की)\\s+(?:(?:अब|कोई|अभी)\\s+)?(?:इरादा|मन|प्लान|मूड|इच्छा)\\s+(?:(?:अब|ही|तो|अभी)\\s+)*नहीं",
  ),
  rx('\\bcancel\\w*'),
  rx('\\breturn(?: it| this| the| kar| karo|ing)?\\b'),
  rx('\\b(?:send|take) (?:it |this )?back\\b(?!\\s+to\\s+(?:me|us|my|our)\\b)'),
  // "Send this one back", "have it returned", "I ordered it twice by accident", "call off the delivery"
  rx(
    "\\b(?:send|take)\\s+(?:that|(?:this|that|the)\\s+(?:one|order|parcel|item|package|product|thing))\\s+back\\b(?!\\s+to\\s+(?:me|us|my|our)\\b)|\\b(?:have|get)\\s+(?:it|this|that|(?:this|that|the)\\s+(?:one|order|parcel|item|package|product))\\s+(?:sent back|returned)\\b(?!\\s+to\\s+(?:me|us|my|our)\\b)|\\border\\w*\\b.{0,20}\\b(?:twice|two times|double)\\b.{0,24}\\b(?:mistake\\w*|accident\\w*|one is enough|only (?:need|want) one|(?:need|want) only one)|\\b(?:mistake\\w*|accident\\w*)\\b.{0,16}\\border\\w*\\b.{0,12}\\b(?:twice|two times|double)\\b|\\bduplicate\\s+(?:order|parcel)\\b|\\b(?:it'?s|this is|its)\\s+a\\s+duplicate\\b(?!\\s+(?:key|shop|lock|copy))|\\bno use (?:for|of) (?:it|this|that)\\b|\\btoo late\\b.{0,30}\\b(?:over|passed|gone|no (?:need|use))\\b|\\bcall(?:ed|ing)?\\s+(?:(?:it|this)\\s+off\\b|off\\s+(?:the|this|my)\\s+(?:order|delivery|parcel)\\b)|\\b(?:scrap|forget|abort|revoke|withdraw)\\s+(?:the|this|my|that)\\s+(?:order|delivery|parcel|whole (?:thing|order))\\b",
  ),
  rx(
    '\\bgalti\\w*\\b.{0,16}\\b(?:do|2|double)\\s*(?:baar|bar|dafa|time)?\\s*order\\b|\\border\\b.{0,16}\\b(?:do|2)\\s*(?:baar|bar)\\b.{0,16}\\bgalti|गलती.{0,16}(?:दो|2|डबल)\\s*(?:बार|दफा)?\\s*ऑर्डर|ऑर्डर.{0,16}(?:दो|2)\\s*बार.{0,16}गलती|\\bthe+va+i?y?\\s*pada(?:la|lai|le|a?dhu|a?thu)\\b',
  ),
  rx('\\b(?:lauta|louta|lota|wapis|vapas|wapas) (?:do|dena|dijiye|de)\\b|(?:लौटा|वापिस)|\\btake it back\\b'),
  rx('\\brefus(?:e|ing)\\b(?!\\s+to\\s+(?:pay|talk|wait|give|use|open|share|believe))'),
  rx('\\breject\\b'),
  rx('\\bstop (?:the |this |my )?(?:delivery|order|parcel)'),
  rx(
    '(?:nahi|nahin|nhi)\\s*(?:chahiye|chaiye|chahie|chaheye|chaiyye|chahiy|mangta|lena|leni|lunga|lungi|loonga|loongi|lenge|leni|chahta|chahti|chahte)\\b',
  ),
  rx('(?:chahiye|chaiye|lena)\\s*(?:(?:hi|bhi)\\s*)?(?:nahi|nahin|nhi)'),
  rx('\\bmat\\s*(?:bhej\\w*|bhijwa\\w*|lao|lana|laiye)\\b'),
  rx(
    'wapas\\s*(?:le|bhej|bhij|kar|kr|lauta|manga|mangwa)|(?:vapas|vapis|wapis)\\s*(?:le|bhej|bhij|kar)|\\b(?:bhej|bhijwa|le|kar)\\s*(?:do|dijiye|jao|lo|dena|jaiye)\\s+(?:wapas|vapas|wapis|vapis)\\b',
  ),
  rx('नहीं\\s*(?:चाहिए|लेना|लेनी|लूंगा|लूंगी|लेंगे|चाहता|चाहती|चाहते)|(?:चाहिए|लेना)\\s*(?:(?:ही|भी)\\s*)?नहीं'),
  rx('रद्द|कैंसिल|रिटर्न|मत\\s*(?:भेजो|भेजना|लाओ)|(?:ऑर्डर|डिलीवरी|पार्सल)\\s*(?:को\\s*)?(?:बंद|रोक)\\s*(?:कर|दो|दीजिए)'),
  rx('\\b(?:order|delivery|parcel)\\s+(?:ko\\s+)?(?:band|rok|roko)\\s*(?:kar\\w*|do\\b|dijiye)'),
  rx('(?:ஆர்டர|டெலிவரி|பார்சல)\\S*\\s+(?:நிறுத்து|ஸ்டாப் பண்ணு)(?!\\S*ாத)'),
  rx('वापस\\s*(?:ले|भेज|कर)|वापस\\s+(?:(?:हो|चला|चली)\\s+)?(?:जाए|जाने\\s+दो|जाने\\s+दीजिए)(?![\\p{L}\\p{M}])'),
  rx('\\b(?:wapas|vapas|wapis|vapis)\\s+(?:(?:ho|chala|chali)\\s+)?(?:ja+ye|ja+ne\\s+(?:do|di?jiye))\\b'),
  rx('வேண்டாம்|வேணாம்|ரத்து|கேன்சல்|திருப்பி\\s*(?:அனுப்ப|எடு|கொண்டு)|ரிட்டர்ன்|தேவையில்ல|தேவை\\s*இல்ல'),
  rx('\\b(?:vendam|venam|venda|thevai illa|thevaiyillai)\\b'),
];
const TA_APP = '(?:யூபிஐ|யுபிஐ|ஜி\\s*பே|கூகுள்\\s*பே|(?:ஃபோன்|போன்)\\s*பே(?!ச)|பேடிஎம்|பேடியம்)';
const DONT_KNOW = rx(
  "\\b(?:i )?(?:don'?t|do not|dont|dnt) know\\b(?! (?:him|her|them|this person|any|who|how to|english|hindi|tamil|the pin|pin))|\\b(?:no idea|no clue|idk|dunno)\\b|\\b(?:pata|pta|patah|maloom|malum)\\s+(?:nahi|nahin|nhi|ni)\\b(?!\\s+(?:sahi|galat|theek|thik|mila|likha))|(?:पता|मालूम)\\s*नहीं(?!\\s*(?:सही|मिला|लिखा))|தெரியல|தெரியாது|தெரியவில்லை|\\b(?:theriyala|theriyathu|theriyadhu|theriyale)\\b",
);
/** Our summary ends with "or tell me what to change". This is the answer when nothing is wrong. "Change nahi chahiye" returns no parcel, and "no change" is not about money. */
const NOTHING_TO_CHANGE = [
  rx(
    "\\b(?:there(?:'s| is| are)\\s+)?(?:no|not any|without any|zero)\\s+(?:(?:more|other|further|any|such)\\s+)?changes?\\b(?:\\s+(?:is |are )?(?:needed|required|necessary|at all|from (?:my|our) side|from me|in (?:it|this|that|anything|the address|address|my address)))?(?!\\s+(?:for|with|left|of|in|to)\\b)|\\b(?:nothing|not a thing)\\s+(?:else\\s+|more\\s+)?(?:needs?\\s+)?(?:to\\s+(?:be\\s+)?|(?<=needs?\\s+))chang\\w+\\b|(?:don'?t|do not|no need to|need not|not)\\s+(?:want\\s+to\\s+|need\\s+to\\s+|have\\s+to\\s+)?change\\s+(?:anything|nothing|any\\s?thing|it|that|this)\\b|\\b(?:keep|leave)\\s+(?:it|everything|all|that|this)\\s+(?:as\\s+(?:it\\s+)?is|the same|like that|same)\\b",
  ),
  rx(
    '\\b(?:kuch+|koi|aur kuch+)\\s+(?:(?:bhi|aur)\\s+)?(?:(?:change|changes|badla+v|badal\\w*)\\s+(?:(?:karna|karne|karwana)\\s+(?:ki zarurat\\s+)?)?(?:nahi|nahin|nhi|mat)\\b(?!\\s+(?:hua|hui|hue|ho|aay?a|dikh\\w*)\\b)(?:\\s+(?:karna|karo|karni|kijiye|chahiye|chaiye|hai|he|h|karwana|hoga))?|(?:nahi|nahin|nhi|mat)\\s+(?:badalna|badlo|badaliye|badlna|change\\s+kar\\w*)(?:\\s+(?:hai|h))?)|\\b(?:change|changes|badla+v|badalna)\\s+(?:(?:karna|karne|karwana)\\s+)?(?:nahi|nahin|nhi|mat)\\s+(?:karna|karo|karni|kijiye|chahiye|chaiye|karwana|hoga|hai\\s+kuch+)\\b|\\bbadalna\\s+(?:nahi|nahin|nhi)\\b|\\bbadal\\w*\\s+ki\\s+(?:koi\\s+)?(?:zarurat|jarurat|zaroorat)\\s+(?:nahi|nahin|nhi)\\b(?:\\s+hai)?',
  ),
  rx(
    '(?:कुछ|कोई)\\s+(?:(?:भी|और)\\s+)?(?:(?:बदलाव|चेंज|बदलन[ाे])\\s+(?:(?:करन[ाे]|की)\\s+)?(?:जरूरत\\s+)?(?:नहीं|मत)(?!\\s*(?:हु|आय|दिख|हो\\s))|(?:नहीं|मत)\\s+(?:बदलना|बदलो|बदलिए|चेंज))(?:\\s+(?:करना|करो|चाहिए|है|होगा))*|(?:बदलाव|चेंज|बदलना)\\s+(?:नहीं|मत)\\s+(?:करना|करो|चाहिए|है)|बदलने\\s+की\\s+(?:कोई\\s+)?जरूरत\\s+नहीं(?:\\s+है)?',
  ),
  rx(
    '(?:எதுவும்|எதையும்|எதுவுமே|எதவும்|ஒண்ணும்|ஒன்னும்|ஒன்றும்)\\s+(?:மாத்த|மாற்ற|சேஞ்ச்)\\S*(?:\\s+(?:பண்ண|செய்ய)\\S*)?\\s*(?:வேண்டா|வேண்டிய|தேவை|இல்ல)\\S*(?:\\s+(?:இல்ல|தேவை)\\S*)?|(?:மாத்த|மாற்ற)\\S*\\s+(?:வேண்டிய\\S*\\s+)?(?:(?:எதுவும்|ஒண்ணும்|ஒன்னும்)\\s+)?(?:வேண்டா|தேவையில்ல|தேவை\\s+இல்ல|இல்ல)\\S*',
  ),
  rx(
    '\\b(?:[ey]*[td]h?uvum[ea]?|edhaiyum|onn?um[ea]?)\\s+(?:maa?th+\\w*|change)\\s*(?:pann\\w*\\s+)?(?:nu\\s+)?(?:vendam|venam|illa|thevai illa)\\b|\\b(?:maa?tha|maa?thanum|change)\\s+(?:pann\\w*\\s+)?(?:nu\\s+)?(?:(?:[ey]*[td]h?uvum[ea]?|onn?um[ea]?)\\s+)?(?:vendam|venam|thevai illa|(?<=um\\s+)illa)\\b',
  ),
];
const F: Record<string, RegExp[]> = {
  dont_know: [DONT_KNOW],
  want: [
    rx(
      '\\b(?:i|we|still|yes)\\s*(?:do\\s*)?(?:want|need)\\b(?!\\s+(?:to (?:cancel|return|talk|speak|know|ask|complain|see|check|refuse|stop)|(?:a |an |my |the |some )?(?:call|refund|money|discount|answer|explanation|reason|proof|compensation|number|somebody|someone|person|human|manager)))',
    ),
    // "I will keep it", "we'll take the parcel", "she wants it", "of course, want it": the answer to "do you still want it?"
    rx(
      "(?<!\\b(?:should|would|could|do|did|can|will|shall|must|may|if|unless|before|until|why|how|when|what|not|never|think|sure|doubt|know|whether)\\s)\\b(?:i|we|he|she|they|wife|husband|mother|father|mom|mum|dad|son|daughter|brother|sister|parents)(?:\\s?['’](?:ll|m|re|d|ve))?\\s+(?:(?:will|can|shall|would|am|are|is|do|does|still|also|really|definitely|surely|certainly|gladly|ready to|willing to|happy to|going to|like to|love to|have to|has to|want to|wants to|need to|just|only)\\s+)*(?:wants?|needs?|take|takes|taking|keep|keeping|accept|accepting|receive|receiving|collect|collecting|buy|buying|have(?<=\\bto have))\\s+(?:it|this|that|(?:the|my|this|our)\\s+(?:order|parcel|package|product|item|delivery|shipment|courier))\\b(?!\\s+(?:back|up|from|if|only if|unless|elsewhere|somewhere|offline|locally|outside|in (?:a |the |some )?(?:shop|store|market)|away|off|with you|for (?:free|\\d)|at \\d+ (?:rs|rupees)))",
    ),
    rx(
      '^\\W*(?:(?:yes|ok|okay|sure|please|pls|definitely|of course|still|absolutely|surely|certainly|really)\\W+)*(?:want|wanted|need|needed|required|keep|keeping|taking|accept|accepting|accepted)(?:\\s+(?:it|this|(?:the|my)\\s+(?:order|parcel|package|delivery)))?(?:\\W+(?:please|pls|now|urgently|urgent|sir|bro|madam|only))*\\W*$',
    ),
    rx(
      "\\b(?:it'?s|it is|this is|(?:order|parcel) is)\\s+(?:(?:very|really|still|urgently|badly|much)\\s+)*(?:needed|required|wanted|important|urgent)\\b|\\b(?:needed|required) (?:urgently|badly)\\b|\\blet (?:it|him|them|the (?:courier|parcel|order|boy|guy|man)) (?:come|bring|deliver)\\b|\\bonce more\\b(?! (?:you|and i)\\b)|\\bone more (?:time|try|attempt|chance)\\b|\\banother (?:try|attempt|chance)\\b",
    ),
    // "main rakh lunga", "le lenge", "lena hai"; not "bahar se le lunga" (they buy it elsewhere)
    rx(
      '(?<!\\b(?:nahi|nahin|nhi|mat|na|se|dusra|doosra|naya|aur|paise|paisa|kya|kyu|kyun|kaise)\\s)\\b(?:rakh|le|(?:accept|receive|collect|pick) (?:kar|kr))\\s+(?:l(?:u|oo|o)n?g[ai]|lenge|lega|legi|lu+n?|loon)\\b(?!\\s+(?:nahi|nahin|nhi)\\b)',
    ),
    rx(
      '(?<!\\b(?:nahi|nahin|nhi|mat|na|se|paise|paisa|kya|kyu|kyun|kaise|wapas|vapas|return)\\s)\\b(?:(?:lena|rakhna|mang(?:wa|a|va)na)\\s+(?:hai|h|hi hai|chaht\\w*|tha)\\b|manga\\s+(?:lo|l(?:u|oo)ng[ai]|lenge|do)\\b|bhijwa\\w*|(?:aane|ane)\\s+do\\b|le(?:ke|kar)?\\s+aa(?:o|na|iye|jao)\\b)(?!\\s+(?:nahi|nahin|nhi)\\b)|^\\W*(?:(?:haan|ji|ok|main|mai|mein|hum|zaroor|jarur|pakka|bilkul)\\W+)*(?:l(?:u|oo)ng[ai]|lenge|la do|la dena|lao|de do|de dena|de jao|de jana)\\W*$',
    ),
    rx(
      '(?<!(?:नहीं|मत|न|से|दूसरा|नया|पैसे|क्या|क्यों|कैसे|वापस)\\s)(?<![\\p{L}\\p{M}])(?:(?:रख|ले|(?:एक्सेप्ट|रिसीव|स्वीकार) कर)\\s+(?:ल(?:ूं|ुं|ू|ु)ग[ाी]|लेंगे|लेगा|लेगी|लूं)|(?:लेना|रखना|मंगवाना|मंगाना)\\s+(?:है|ही है|चाहत|था)|मंगा\\s+(?:लो|ल[ूु]|लेंगे|दो)|भिजवा|आने\\s+दो|ले(?:कर|के)?\\s+आ(?:ओ|ना|इए|जाओ))(?!\\S*\\s+नहीं)',
    ),
    rx(
      '(?:எடுத்து|வெச்சு|வச்சு|வைத்து|வச்சி|வெச்சி)(?:க்|கொள்)[\\p{L}\\p{M}]*(?:றேன்|றோம்|வேன்|வோம்|றன்)|\\b(?:va+n?gi?|eduth?u|edhuthu|vech?h?[ui]|vach?h?[ui])(?:k{0,2}[iua]?r[ae]n|k{0,2}[iua]?r[ao]m|kolgiren|kuven|i?duren|uren|uven)\\b',
    ),
    rx(
      '\\b(?:deliver|redeliver|re-deliver|send it|send again|try again|bring it|please come|come again|reschedule)\\w*\\b(?!\\s+(?:boy|guy|man|men|person|agent|partner|service|executive|wal[aei]|team|staff|company|attempt|charges?)\\b)',
    ),
    rx(
      '(?<!nahi |nahin |nhi |\\bshar[a]?m (?:aa?ni|honi|karni) )\\b(?:chahiye|chaiye|bhej do|bhejo|bhej dijiye|bhejna|bhej dena|aa jao|aa jaiye|aana|dobara|phir se)\\b',
    ),
    rx('(?<!नहीं |शर्म (?:आनी|होनी|करनी) )(?:चाहिए|भेज दीजिए|भेज दो|भेजो|भेजिए|भेजना|आ जाइए|आ जाओ|आइए|दोबारा|फिर से)'),
    rx('வேண்டும்|வேணும்|அனுப்பு|அனுப்புங்கள்|வாருங்கள்|வாங்க(?!\\s*மாட்)|கொண்டு வா|மீண்டும்'),
    rx('\\b(?:venum|(?:vaanga|vanga)(?!\\s+ma+t)|anuppunga|kondu vaanga)\\b'),
  ],
  prepaid: [
    rx('\\bonline\\s*(?:la|le|aa|a|ah)?\\s*(?:kat\\w*|pan\\w*|kudu\\w*|sel\\w*)|\\blink\\s*(?:anup\\w*|kudu\\w*|podu\\w*)'),
    rx('^\\W*(?:online|link|upi)(?: (?:please|pls|karo|se|payment|hi))?\\W*$'),
    rx(
      '\\bonline\\s+(?:(?:hi|bhi|only|also|is|would be|will be|payment)\\s+){0,2}(?:fine|ok|okay|good|better|best|works?|please|pls|theek|thik|sahi|chalega|accha|achha|seri|sari)\\b|\\bpre-?pay(?:ment)?\\b',
    ),
    // "not cash, online", "cash vendam, online", "online instead of cash"
    rx(
      '\\b(?:not|no)\\s+(?:in\\s+)?cash\\b[\\s,.]{1,3}(?:\\w+\\s+){0,2}online\\b|\\b(?:cash|panam|kaasu)\\s+(?:nahi|nahin|nhi|illa|vendam|venda|venam|venaam)\\b[\\s,.]{1,3}(?:\\w+\\s+){0,2}online\\b|\\bonline\\s+(?:instead of|rather than|and not|not)\\s+cash\\b',
    ),
    rx('\\b(?:pay|payment|paying)\\b.{0,14}\\b(?:online|upi|link|card|now|digitally|gpay|phonepe|paytm)\\b'),
    rx('\\bonline\\b.{0,12}(?:pay|payment|kar|de|transfer)'),
    rx(
      '\\b(?:upi|gpay|g pay|google pay|phone ?pe(?!\\s+(?:baat|call|bat[ao]\\w*|bol\\w*|msg|message|mat))|paytm|prepaid|pre-paid|net ?banking|qr code|qr)\\b',
    ),
    rx('\\b(?:payment|pay)\\s*link\\b|\\blink\\s*(?:bhej|send|do\\b|dedo)|\\bsend\\b.{0,10}\\blink\\b'),
    rx('\\b(?:debit|credit) card\\b|\\bby card\\b|\\bcard se\\b|\\blink se\\s+(?:pay|payment|paise)\\b(?!.{0,16}\\bnahi\\b)'),
    rx('ऑनलाइन|यूपीआई|लिंक\\s*(?:भेज|दे)|पेमेंट लिंक|गूगल\\s*पे|फोन\\s*पे(?!\\s*(?:बात|कॉल|बता|बोल|मैसेज))|जी\\s*पे(?![\\p{L}\\p{M}])|पेटीएम|कार्ड से'),
    rx(`ஆன்லைன|லிங்க|${TA_APP}|கார்டு`),
  ],
  // Not "he came without calling", "nobody called first": those are complaints.
  call_first: [
    rx(
      "(?<!\\b(?:not|never|nobody|no one|didn'?t|doesn'?t|don'?t|dont|didnt|without|no)\\s(?:\\w+\\s){0,2})\\b(?:call|phone|ring|inform|tell|text|message|a (?:call|ring)|let (?:me|us) know)\\b(?:\\s+\\w+){0,4}?\\s+(?:before\\s+(?:\\w+\\s+){0,2}?(?:com(?:e|es|ing)|deliver\\w*|reach\\w*|arriv\\w*|leav\\w*|start\\w*|visit\\w*)|(?:when|once)\\s+(?:you|he|they|u|the \\w+)\\s*(?:'?re|'?s|are|is|r)?\\s*(?:reach|arrive|come|here|near|down|at|get)\\w*|on (?:reaching|arrival|arriving))\\b",
    ),
    rx("(?<!\\b(?:not|never|didn'?t|didnt|without)\\s(?:\\w+\\s)?)\\b(?:call|phone|ring)(?:\\s+(?:me|us|him|her|once))?\\s+first\\b"),
    rx(
      '\\bbefore\\s+(?:\\w+\\s+)?(?:coming|come|comes|delivering|delivery|you come|reaching|arriving)\\b[\\s,]*(?:please\\s+|pls\\s+|just\\s+|kindly\\s+)?(?:call|phone|ring|inform|give (?:me|us) a (?:call|ring)|let me know)\\b',
    ),
    rx(
      '\\b(?:aane|nikalne|nikalne|pahu?n?chne|delivery|deliver karne|dene|lane|laane)\\s+(?:se|ke)\\s+(?:pehle|pahle).{0,18}\\b(?:call|phone|bata|inform|message)\\b(?!.{0,12}\\b(?:kiya|kiye|aaya|aayi|kyu\\w*)\\b)',
    ),
    rx(
      '\\b(?:pehle|pahle)\\s+(?:(?:ek|baar|mujhe|mujhko|mereko|mere ko|please|aap)\\s+)*(?:call|phone)\\s+(?:kar(?!t)\\w*|kr\\w*|maar\\w*)\\b(?!.{0,14}\\b(?:chahiye tha|tha|nahi)\\b)',
    ),
    rx(
      '\\b(?:call|phone)\\s+(?:kar\\s?ke|karke|krke|kar k|kr ke|kark)\\s+(?:hi\\s+)?(?:aa(?:na|ana|o|iye|iyega|jana| jana| jao|ye|yein)|aao|bhej\\w*|la(?:na|ana|o)|laana)\\b',
    ),
    rx(
      '\\b(?:pahu?n?ch\\s?(?:kar|ke|kr|kar ke)|aa\\s?ke|aake|aakar|neeche aa\\w*|gate (?:pe|par) aa\\w*)\\s+(?:\\w+\\s+){0,2}?(?:call|phone)\\s+(?:kar(?:o|na|dena|iye|iyega| do| dena| lena)|kr\\w*)\\b',
    ),
    rx('(?:आने|निकलने|पहुंचने|डिलीवरी|लाने|देने)\\s+(?:से|के)\\s+पहले.{0,18}(?:कॉल|फोन|बता|मैसेज)(?!.{0,12}(?:किया|किए|आया|क्यों))'),
    rx('पहले\\s+(?:(?:एक|बार|मुझे|मुझको|प्लीज)\\s+)*(?:कॉल|फोन)\\s+(?:कर(?!त)|मार)(?!.{0,16}(?:चाहिए था|नहीं))'),
    rx('(?:कॉल|फोन)\\s+(?:करके|कर के|कर)\\s+(?:ही\\s+)?(?:आ(?:ना|ओ|इए|इएगा|एं|ए| जाना)|भेज|ला(?:ना|ओ))'),
    rx('(?:पहुंच\\s?(?:कर|के)|आकर|आके|नीचे आ\\S*|गेट (?:पे|पर) आ\\S*)\\s+(?:\\S+\\s+){0,2}?(?:कॉल|फोन)\\s+कर(?:ना|ो|ें|िए|िएगा| देना| दो| लेना)'),
    rx(
      '(?:வர்?ற?(?:துக்கு|தற்கு)|வருவ(?:தற்கு|துக்கு)|வர|டெலிவரி(?:க்கு)?(?:\\s*(?:பண்ற|செய்யும்)\\S*)?)\\s*(?:முன்னாடி|முன்னால\\S*|முன்ன|முன்பு|முன்).{0,18}(?:கால்|ஃ?போன்|சொல்ல|அழை|கூப்பி)(?!.{0,10}(?:ல்ல|பண்ணல|வரல))',
    ),
    rx('(?:கால்|ஃ?போன்)\\s*(?:பண்ணிட்டு|பண்ணி|செய்துவிட்டு|செய்து|செஞ்சிட்டு|அடிச்சிட்டு|போட்டுட்டு)\\s*(?:வா|வர|அனுப்ப)(?!ரல)'),
    rx('(?:வந்ததும்|வந்தவுடன்|வந்துட்டு|வந்த\\s?உடனே|வந்தா|கிட்ட வந்து|கீழ வந்து)\\s*(?:\\S+\\s+)?(?:கால்|ஃ?போன்)\\s*(?:பண்ணு|பண்ணவும்|செய்யு|செய்யவும்|அடி|போடு)'),
    rx('(?:முதல்ல|முன்னாடியே)\\s*(?:ஒரு\\s*)?(?:கால்|ஃ?போன்)\\s*(?:பண்ணு|பண்ணவும்|செய்யு|அடி|போடு)'),
    rx(
      '\\b(?:va[r]+a?[dr]?h?[rt]?h?u?k*u*|varuva\\w*|vara|delivery(?:\\s?k+u)?(?:\\s+pan\\w*)?)\\s+(?:mu[n]+\\w*).{0,16}\\b(?:call|phone|soll\\w*|sollu\\w*)\\b(?!.{0,10}\\b(?:pannala|varala|illa)\\b)',
    ),
    rx('\\b(?:call|phone)\\s+(?:pan+i\\s?t+u|pan+i|pannitu|pannittu|panitu|adich\\w*)\\s+(?:va\\w*|anup\\w*)\\b(?<!varala)'),
    rx('\\b(?:van(?:dh|th|d|t)\\w*|keezha van\\w*)\\s+(?:\\w+\\s+)?(?:call|phone)\\s+pan+u\\w*\\b'),
  ],
  handover: [
    rx(
      '\\b(?:give|hand|leave|keep|drop)\\s+(?:(?:it|this|the (?:parcel|order|package))\\s+)?(?:over\\s+)?(?:to|with|at)\\s+(?:(?:the|my|our)\\s+)?(?:\\w+\\s+)?(?:watchman|guard|security|neighbou?rs?|reception\\w*|gate|front desk|concierge|brother|sister|mother|father|mom|mum|dad|wife|husband|son|daughter|parents|family|uncle|aunty?|maid|cook|driver|colleagues?|office boy|shopkeeper|next door|roommate|flatmate)\\b',
    ),
    rx(
      '\\b(?:they|he|she|someone|somebody|security|(?:the|my)\\s+\\w+)\\s+(?:can|will|could)\\s+(?:take|receive|collect|accept)\\s+(?:it|this|the (?:parcel|order|package))\\b(?!\\s+back\\b)',
    ),
    rx(
      '\\b(?:watchman|guard|security|padosi|pados|neighbou?r|mummy|papa|bhai|behen|bhabhi|biwi|wife|husband|bete|beti|chacha|uncle|aunty|reception|dukaa?n\\s*wal\\w*|shop\\s*wal\\w*|maid|driver)\\s+(?:ko|ke pa+s|par|pe)\\s+(?:(?:hi|bhi)\\s+)?(?:de|rakh|chh?od|pakda)\\s*(?:do|dena|dijiye|dijiyega|dein)\\b',
    ),
    rx(
      '(?:वॉचमैन|वाचमैन|गार्ड|सिक्योरिटी|पडोसी|पडोस|मम्मी|पापा|भाई|बहन|भाभी|पत्नी|पति|बेटे|अंकल|आंटी|रिसेप्शन|दुकान\\s*वाल\\S*)\\s+(?:को|के\\s+पास|पर|पे)\\s+(?:(?:ही|भी)\\s+)?(?:दे|रख|छोड|पकडा)\\s*(?:दो|देना|दीजिए|दीजिएगा|दें)',
    ),
    rx(
      '\\b(?:watchman|guard|security|pakkathu\\s+vee\\w+|amma|appa|akka|anna|thambi|thangachi|reception|kadai\\w*)\\s*(?:kitta\\w*|ku|la)?\\s+k[ou]d[ou](?:nga\\w*|th[iu]\\w*nga\\w*)?\\b|(?:வாட்ச்மேன்|செக்யூரிட்டி|கார்டு|பக்கத்து\\s*வீட்|அம்மா|அப்பா|அக்கா|அண்ணா|தம்பி|ரிசப்ஷன்|கடை)\\S*\\s*(?:கிட்ட\\S*\\s*)?(?:கொடு|குடு)(?:ங்க|த்துடுங்க|த்துருங்க|த்திடுங்க)',
    ),
  ],
  no_prepaid: [
    rx(
      '\\b(?:only|just) (?:cash|cod)\\b|\\b(?:cash|cod) (?:only|hi)\\b|(?:नकद|कैश|सीओडी)\\s*(?:ही|सिर्फ)(?![\\p{L}\\p{M}])|(?:सिर्फ|केवल)\\s*(?:नकद|कैश)|(?:பணம்|பணமா|கேஷ்)\\S*\\s*(?:தான்|மட்டும்)',
    ),
    rx(
      '\\b(?:online|upi|link|gpay)\\b.{0,24}\\b(?:scared|afraid|fear|risky|unsafe|dar|darr|bharosa nahi|trust nahi)\\b|\\b(?:scared|afraid|fear)\\b.{0,24}\\b(?:online|upi|link|gpay)\\b|(?:ऑनलाइन|यूपीआई|लिंक).{0,24}(?:डर|भरोसा नहीं)|(?:ஆன்லைன|லிங்க).{0,24}(?:பயம|நம்பிக்கை இல்ல)',
    ),
    rx(
      '\\b(?:online|upi|gpay|link)\\b.{0,20}\\b(?:theriyathu|theriyadhu|teriyathu|vendam|venam|mudiyathu|mudiyadhu|pudikala|nahi aata|nahi aati)\\b',
    ),
    rx(
      "(?:don'?t|do not|won'?t|will not|cannot|can'?t|not|never)\\s+(?:want\\s+to\\s+|like\\s+to\\s+|wish\\s+to\\s+|be able to\\s+)?(?:pay|use|do|trust|have|send|share|want|like)\\s[^,.;!?]{0,18}(?:online|upi|link|gpay|card|prepaid)",
    ),
    rx(
      '\\b(?:not (?:comfortable|used to|sure|good|happy)|uncomfortable|rather not|hate|refuse|avoid|scared|worried)\\b[^,.;!?]{0,18}\\b(?:online|upi|link|gpay|card)\\b|\\b(?:no|without)\\s+(?:any\\s+)?(?:online|upi|gpay|google pay|phone ?pe|paytm|link)\\b|\\bwhy\\s+(?:should i\\s+)?(?:pay\\s+)?(?:online|upi|link)\\b|\\bcash\\b[^,.;!?]{0,14}\\b(?:than|instead of|and not|not)\\s+(?:\\w+\\s+)?(?:online|upi|link|card)\\b|\\bonline\\s+(?:is\\s+)?never\\b',
    ),
    rx(
      '\\b(?:online|upi|gpay|google pay|phone ?pe|paytm|link)\\b[^,.;!?]{0,28}\\b(?:maa?t+(?:en|om)\\w*|mudiya\\w*|virumba\\w*|p[iu]dik?k?(?:a|ala|aathu|adhu|athu)\\w*|theriya\\w*|illai?|kida(?:i)?ya\\w*|kedaiya\\w*|ve?nda+m|vena+m|[bp]ayam\\w*)\\b',
    ),
    rx('\\b(?:online|upi|prepaid|link|gpay)\\b.{0,16}\\b(?:nahi|nahin|nhi|mat|not)\\b(?!\\s*tha)'),
    rx('(?:ऑनलाइन|यूपीआई|लिंक|गूगल\\s*पे|फोन\\s*पे|पेटीएम).{0,16}(?:नहीं|मत)'),
    rx(`(?:ஆன்லைன|லிங்க|${TA_APP})\\S*.{0,20}(?:வேண்டாம்|வேணாம்|முடியாது|மாட்ட|இல்லை|இல்ல|பிடிக்கா|பிடிக்கல|விரும்ப(?:ல|வில்லை)|தெரியா|கிடையா)`),
  ],
  no_cash: [
    rx('\\b(?:cash|panam|kaasu)\\s+(?:ve?nda+m|vena+m)\\b|(?:பணம்|கேஷ்|காசு)\\s*(?:வேண்டாம்|வேணாம்)|\\bnot?\\s+(?:in\\s+)?cash\\b'),
    rx('\\b(?:cash|paise|paisa)\\s+(?:ready|available|ghar pe|paas)\\s+(?:nahi|nahin|nhi|not)\\b|(?:नकद|कैश|पैसे|पैसा)\\s*(?:तैयार|रेडी|पास)\\s*नहीं'),
    rx(
      '\\b(?:kaasu|cash|panam)\\s+(?:ready\\s+|kaiyila\\s+)?(?:illa|illai|ila)\\b|\\b(?:kaasu|cash|panam)\\s*(?:ah|aa|a)?\\s+(?:kudu|thara)\\w*\\s+mudiy\\w*',
    ),
    rx("(?:didn'?t|did not|don'?t|do not|no|not)\\s+(?:have\\s+)?(?:enough\\s+|any\\s+|the\\s+)?(?:cash|money)"),
    rx('(?:cash|paise|paisa)\\s*(?:(?:ready|taiyar|taiyaar|tayyar)\\s+)?(?:nahi|nahin|nhi)'),
    rx('(?:नकद|कैश|पैसे|पैसा)\\s*नहीं'),
    rx('(?:பணம்|கேஷ்|காசு|ரொக்கம்)\\s*(?:ரெடி\\S*\\s*|கையில\\S*\\s*)?(?:இல்லை|இல்ல)|(?:பணமா|காசா|கேஷா|ரொக்கமா)\\S*\\s*\\S+\\s*(?:முடியா|முடியல)'),
    rx('(?:panam|cash|kaasu)\\s*(?:illa|illai)'),
  ],
  small_change: [
    rx(
      "\\b(?:ha[ds]|have|having|carry\\w*|carried|with|got|br(?:ing|ought)\\w*|g[ai]ve|giving|return\\w*)\\b(?:\\s+\\w+){0,3}?\\s+(?:no|not enough)\\s+(?:loose\\s+)?change\\b(?!\\s+(?:in|of|to|my|the)\\b)|(?:\\bnot|n'?t|\\bnever|\\bwithout|\\bno one|\\bnobody)\\s+(?:even\\s+)?(?:ha[ds]|have|having|carry\\w*|give|keep\\w*|return|get|got|arrange|bring)\\s+(?:me\\s+)?(?:back\\s+)?(?:the\\s+|any\\s+|enough\\s+|exact\\s+)?(?:loose\\s+)?change\\b(?!\\s+(?:in|of|to|my|the)\\b)",
    ),
    rx(
      '\\bno\\s+(?:loose\\s+)?change\\s+(?:for\\s+(?:a\\s+|my\\s+|the\\s+)?(?:rs|₹|\\d|note|five|two|hundred)|with\\s+(?:him|them|the|your|you)|left)\\b|\\bloose change\\b|\\bchange\\s+(?:for|of)\\s+(?:a\\s+|my\\s+|the\\s+)?(?:rs\\.?\\s*|₹\\s*)?(?:\\d{3,4}|note|five hundred|two thousand|hundred)\\b',
    ),
    rx(
      '\\b(?:chh?utt[aey]\\w?|khull[aey]\\w?|chil+ar|khudr[ae]|rezgari|(?:chh?u+t|khul)[ae]y?\\s+(?:pais\\w*|rupa?y\\w*))\\s+(?:(?:pais\\w*|rupa?y\\w*|bhi|hi|toh?)\\s+){0,2}(?:nahi|nahin|nhi|nai)\\b(?:\\s+(?:tha|the|thi|hai|h|mila|mile|diya|diye))?|\\b(?:pa+s|pass|pe|par)\\s+(?:(?:bhi|hi|toh?|\\d+|ka|ke|koi)\\s+){0,3}(?:change|khul[ae]|chh?ut[ae])\\s+(?:(?:bhi|hi|toh?)\\s+)?(?:nahi|nahin|nhi|nai)\\b(?:\\s+(?:tha|the|thi|hai|h))?|\\bchange\\s+(?:nahi|nahin|nhi|nai)\\s+(?:tha|the|thi|diya|de|mila|la\\w*|rakh\\w*)\\b|\\b(?:\\d{3,4}|note)\\s+k[aei]\\s+(?:bhi\\s+)?(?:change|chh?utt[ae]|khull[ae])\\b(?:\\s+(?:nahi|nahin|nhi|nai)\\b(?:\\s+(?:tha|the|thi|hai|h))?)?',
    ),
    rx(
      '(?:छुट्ट[ाे]|खुल्ल[ाे]|चिल्लर|रेजगारी|खुदरा|(?:खुल[ेा]|छुटे)\\s+(?:पैस|रुप)\\S*)\\s+(?:(?:पैस\\S*|रुप\\S*|भी|ही|तो)\\s+){0,2}नहीं(?:\\s+(?:था|थे|थी|है|हैं|मिल[ाे]|दिए|दिया))?|पास\\s+(?:\\S+\\s+){0,2}(?:चेंज|खुले|छुटे)\\s+(?:भी\\s+)?नहीं(?:\\s+(?:था|थे|थी|है|हैं))?|चेंज\\s+नहीं\\s+(?:था|थे|थी|दिया|मिला)|(?:\\d{3,4}|नोट)\\s+(?:का|के)\\s+(?:छुट्ट[ाे]|खुल्ल[ाे]|चेंज)',
    ),
    rx(
      '(?:சில்ல[றர](?:ை)?|சில்ற)\\S*\\s+(?:\\S+\\s+){0,2}?(?:இல்ல|கிடைக்க)\\S*|கிட்ட\\S*\\s+(?:\\S+\\s+){0,2}?சேஞ்ச்\\S*\\s+(?:இல்ல|கிடை)\\S*|(?:\\d{3,4}|நோட்டு)\\S*\\s+(?:சேஞ்ச்|சில்ல[றர])\\S*',
    ),
    rx(
      '\\bch?ill?[ae]r+a[iy]?\\s+(?:\\w+\\s+){0,2}?(?:il+a\\w*|kidaik\\w*)|\\b(?:kitta\\w*|kaila|kaiyila)\\s+(?:\\w+\\s+){0,2}?change\\s+(?:il+a\\w*|kidaik\\w*)|\\b(?:\\d{3,4}|note)\\s*(?:k+u\\s+)?(?:change|ch?ill?[ae]r+a[iy]?)\\b|\\b(?:kaasu|panam|cash)\\s+illama\\s+illa\\b|(?:காசு|பணம்)\\s+இல்லாம\\S*\\s+இல்ல\\S*',
    ),
  ],
  cash: [
    // "I will have it ready", "paise taiyar rakhunga"
    rx(
      "(?:\\b(?:will|shall|would|going to|gonna)|'ll)\\s+(?:have|keep|arrange|get|bring|withdraw)\\s+(?:(?:the|my|some|exact|full|correct|that|required)\\s+){0,2}(?:(?:cash|money|amount|change|payment)\\b(?!\\s+(?:back|refund|link)))|\\b(?:i|we)(?:\\s+will|'ll)\\s+(?:have|arrange)\\s+it\\b(?=\\s*(?:$|[,.!;]|ready|then|with me|by|this time|next time))|\\b(?:keep|have|get)\\s+it\\s+ready\\b|\\b(?:cash|money|amount|change)\\s+(?:is\\s+|will be\\s+|hai\\s+)?(?:now\\s+)?(?:ready|arranged|with me)\\b|\\b(?:i|we)\\s+(?:now\\s+)?(?:have|got|arranged|withdrew|kept)\\s+(?:(?:the|my|some|enough|exact)\\s+){0,2}(?:cash|money|amount|change)\\b(?!\\s*(?:problem|issue|back|trouble))",
    ),
    rx(
      '\\b(?:paisa|paise|paisey|rupa?y\\w*|rakam|amount|chh?utt[ae]|khull[ae])\\s+(?:(?:bhi|ab|ka|ke|toh?|main|mai|me|sab|pure|poore|exact)\\s+){0,2}(?:ready|taiya+r|tayy?a+r|rakh\\s*(?:d?unga|d?ungi|lunga|lungi|enge|denge|liye|liya|ta|ti)\\w*|rakh(?:unga|ungi|enge)|arrange|int[ae]za+m)\\b(?!\\s+(?:nahi|nahin|nhi))',
    ),
    rx('(?:पैस[ाे]|रुप[यए]\\S*|रकम|नकद|कैश|छुट्टे|खुल्ले)\\s+(?:(?:भी|अब|तो|का|मैं|पूरे)\\s+){0,2}(?:तैयार|रेडी|रख(?:ूंग\\S*|ेंगे|ा|े)|इंतजाम)(?!\\s*नहीं)'),
    rx('(?:பணம்|பணத்த|காசு|காச|சில்ல[றர]ை|அமவுண்ட்|தொகை)\\S*\\s+(?:\\S+\\s+){0,2}?(?:ரெடி|தயார|(?:எடுத்து\\s*)?(?:வச்சி|வெச்சி|வச்சு|வெச்சு))(?!\\S*\\s*இல்ல)'),
    rx(
      '\\b(?:panam|kaasu|ch?ill?[ae]r+a[iy]?|amount|change)\\s+(?:(?:ah|aa|sariya|correct|ellam)\\s+){0,2}(?:ready|thaya+r|v[ae]chi\\w*|v[ae]chu\\w*|edut?h+u\\s+v[ae]ch\\w*)\\b(?!\\s+illa)',
    ),
    rx(
      '\\b(?:cash|panam|kaasu)\\s*(?:ah|aa|a|la|le)?\\s*(?:tharen|ready|dha+n|tha+n|daan)\\b|\\b(?:kaiy?i?la|nerla)\\s+(?:cash|panam|kaasu)\\s+tharen\\b|\\bkaiy?i?la\\s+tharen\\b|\\bcash\\s+(?:me|mein)\\s+hi\\b|\\bcash\\b.{0,14}\\b(?:de\\s+)?denge\\b|\\bpais[ae]\\s+(?:ha+th|hath)\\b.{0,8}\\b(?:dunga|dungi|denge)\\b',
    ),
    rx(
      '(?:காசு|காசா|பணமா|பணத்தை?|கேஷா|ரொக்கமா|கையில|நேர்ல\\s*(?:காசு|பணம்|கேஷ்))\\S*\\s*(?:தர|தா|குடு|கொடு|கட்டு|கட்ட|செலுத்த)\\S*(?!\\S)(?!\\s*(?:முடியா|முடியல|மாட்ட|இல்ல|வேண்டாம்|வேணாம்))|(?:காசா|பணமா|கேஷா|ரொக்கமா)வே(?!\\S)(?!\\s*(?:\\S+\\s+)?(?:முடியா|முடியல|மாட்ட|இல்ல|வேண்டாம்|வேணாம்))|(?:पैस[ाे])\\s*हाथ\\s*(?:में|से)',
    ),
    rx('\\b(?:cash|panam|kaasu)\\s*(?:ah|a|la)?\\s*(?:tharen|tharren|taren|kudukuren|kudukkaren|ready)\\b'),
    rx('\\bcash\\b.{0,14}(?:ready|de dunga|dunga|dungi|dedunga|hai\\b|rakh|available|only|at door|on delivery|ke saath)'),
    rx('(?:pay|keep|have|give|arrange).{0,14}\\bcash\\b'),
    rx('\\bcod\\b'),
    rx('(?:नकद|कैश)\\s*(?:(?:ही|में|से)\\s*)*(?:दे|दूंगा|दूंगी|तैयार|है|रख)'),
    rx('(?:பணம்|கேஷ்)\\s*(?:தருகிறேன்|தரேன்|தயார்|கொடுக்கிறேன்|ரெடி|இருக்கு)|பணமாக'),
  ],
  human: [
    rx(
      '(?<!delivery |courier )\\b(?:human|real person|live agent|agent|executive|customer care|customer support|manager|supervisor|your team|someone from)\\b',
    ),
    rx('\\b(?:talk|speak)\\s+(?:to|with)\\b'),
    rx('(?<!\\b(?:can|will|to|should|guard|he|she|they)\\s)\\bcall me\\b(?!.{0,16}(?:before|when|once|on reaching))'),
    // "aane se pehle ek baar call karo" is for the courier
    rx(
      '(?<!\\b(?:pehle|pehele|tab|to|toh|aakar|aake|aake|pahunch\\w*|pohoch\\w*)\\s+(?:(?:ek|1|baar|bar|mujhe|zaroor|zarur|jarur)\\s+){0,3})\\b(?:mujhe call|call karo|call kijiye|phone karo|baat karni|baat karao|baat karwao|baat karna)\\b(?!.{0,12}pehle)',
    ),
    rx(
      '(?<!(?:पहले|तब|तो|आकर|आके|पहुंचकर|पहुंच कर)\\s+(?:(?:एक|बार|मुझे|जरूर)\\s+){0,3})(?:मुझे कॉल|कॉल करो|कॉल कीजिए|फोन करो|बात कर(?:नी|ाओ|वाओ|ना|वाइए|ाइए|वा दीजिए|ा दीजिए))|मैनेजर|अधिकारी|कस्टमर केयर',
    ),
    rx(
      '(?<!(?:முன்னாடி|முன்னால்?|முன்பு|முன்|போது|வந்ததும்|வந்தா|வந்தவுடன்|வந்து)\\s+(?:(?:ஒரு|தடவை|முறை|எனக்கு|ஒருமுறை)\\s+){0,3})(?:அழையுங்கள்|கால் பண்ணுங்க|போன் பண்ணுங்க)|பேச வேண்டும்|பேசணும்|மேனேஜர்',
    ),
  ],
  who: [
    rx(
      '\\bwho (?:is this|are you|r u|is it)\\b|\\bare you (?:a )?(?:real|bot|robot|genuine|human)\\b|\\bis this (?:a )?(?:scam|fraud|fake|genuine|real|spam|bot)\\b|\\bscam\\b|\\bfraud\\b',
    ),
    rx('\\bkaun (?:ho|hai|hain|bol|baat)\\b|\\baap kaun\\b|\\btum kaun\\b'),
    rx(
      '\\b(?:how|where)\\b[^.!?]{0,14}\\b(?:get|got|find|have)\\b[^.!?]{0,8}\\bmy (?:number|no|contact|details)\\b|\\bwho gave (?:you |u )?my (?:number|no)\\b|\\b(?:mera|meri|humara)\\s+(?:number|nambar|no|details?)\\b[^,.!?]{0,14}\\b(?:kaha+n?|kaise|kidhar|kisne|kis ne)\\b|\\b(?:kaha+n? se|kaise|kisne|kis ne)\\b[^,.!?]{0,10}\\b(?:mera|mila|diya)\\b[^,.!?]{0,6}\\b(?:number|nambar|no)\\b|(?:मेरा|हमारा)\\s+(?:नंबर|नम्बर)[^,.!?।]{0,14}(?:कहां|कैसे|किसने)|(?:என்|என்னோட)\\s*(?:நம்பர்|எண்|நம்பரு)\\S*[^,.!?]{0,10}(?:எப்படி|எங்க|யார்)|\\ben(?:noda)?\\s+(?:number|nambar)\\b[^,.!?]{0,10}\\b(?:epdi|eppadi|yaaru?|enga)\\b',
    ),
    rx(
      '\\b(?:asli|nakli|farzi|farji|genuine|real|fake)\\b[^,.!?]{0,14}\\b(?:hai|ho|kya|company|message|msg|call|number)\\b(?! (?:parcel|product))|\\bdhoka\\b|\\bdhokha\\b|\\bthagi\\b|\\botp\\b[^,.!?]{0,14}\\b(?:mang\\w*|nahi|mat|dunga|dungi|maang\\w*|share|tell|give|ask\\w*)\\b|असली|नकली|फर्जी|ठगी|ஏமாத்து|ஏமாற்று|ஏமாத்த|ஃப்ராட்|பிராடு|ப்ராடு|ஃபிராடு|ஸ்கேம்|\\bye+maa?th?u\\w*',
    ),
    rx('(?:आप|तुम)\\s*कौन|कौन\\s*(?:हो|हैं|बोल)|फ्रॉड|धोखा'),
    rx('(?:நீங்கள்|நீங்க|நீ)\\s*யார்|யார்\\s*(?:நீங்கள்|நீங்க|பேசுவது|இது)|மோசடி'),
  ],
  which: [
    rx(
      '(?:\\b(?:bhai|bhaiya|behen|bahan|didi|papa|mummy|beta|beti|husband|wife|pati|patni|brother|sister|son|daughter|father|mother|someone|kisi)\\b|भाई|बहन|पापा|मम्मी|बेटे|बेटी|पति|पत्नी|किसी)\\s*(?:ne|has|have|may have|might have|must have|ने)?\\s*(?:order|mangwa|manga|ऑर्डर|मंगवा|मंगा)',
    ),
    rx(
      '\\b(?:which|what)\\b.{0,8}\\b(?:order|product|item|parcel|package|delivery|courier)\\b|\\bwhat (?:is|did i|have i)\\b.{0,12}(?:in it|order|about)',
    ),
    rx('\\b(?:kaun\\s?sa|konsa|kaunsa|kya)\\s*(?:order|parcel|saman|samaan|product|item|courier)\\b|\\bkis cheez\\b|\\bisme kya\\b'),
    rx('(?:कौन\\s?सा|क्या)\\s*(?:ऑर्डर|पार्सल|सामान)|इसमें क्या'),
    rx('(?:எந்த|என்ன)\\s*(?:ஆர்டர்|பார்சல்|பொருள்)|இதில் என்ன'),
  ],
  amount: [
    rx('\\bhow much\\b|\\bwhat.{0,8}(?:amount|price|total)\\b|\\bamount\\s*\\?'),
    rx('\\bkitn[aei]\\b(?!\\s*(?:baar|din|time|bar))'),
    rx('कितन[ाेी](?!\\s*(?:बार|दिन))'),
    rx('எவ்வளவு|எத்தனை ரூபாய்'),
  ],
  status: [
    rx("\\bwhen (?:will|is|are|can|would)\\b|\\bwhere (?:is|'s)\\b|\\btrack\\w*\\b|\\bstatus\\b"),
    rx('\\bkab\\b|\\bkaha+n?\\b\\s*(?:hai|h\\b|tak|pahu)'),
    rx('(?<![\\p{L}\\p{M}])कब(?![\\p{L}\\p{M}])|कहां\\s*(?:है|तक|पहु)'),
    rx('எப்போது(?!\\s*வேண்டு)|எப்போ(?!து)|எங்கே|எங்க இருக்கு'),
  ],
  where: [
    rx(
      "\\bwhere(?:'s| is| are)?\\b(?!\\s+(?:do|can|should|will)\\s+(?:i|you|u)\\b).{0,24}\\b(?:parcel|order|package|delivery|courier|boy|guy|it|item)\\b|\\btrack\\w*\\b",
    ),
    rx(
      '\\b(?:parcel|order|courier|delivery|saman|samaan)\\b[^,.!?]{0,16}\\bkaha+n?\\b|\\bkaha+n?\\b[^,.!?]{0,10}\\b(?:parcel|order|courier|pahu\\w*)\\b',
    ),
    rx('(?:पार्सल|ऑर्डर|कूरियर|डिलीवरी|सामान)[^,.!?।]{0,16}कहां|कहां[^,.!?।]{0,10}(?:पार्सल|ऑर्डर|कूरियर|पहुं)'),
    rx('(?:பார்சல்|ஆர்டர்|கூரியர்|டெலிவரி|பொருள்)\\S*[^,.!?]{0,16}(?:எங்கே|எங்க)|(?:எங்கே|எங்க)[^,.!?]{0,8}(?:பார்சல்|ஆர்டர்|கூரியர்)'),
  ],
  why: [
    rx(
      '\\bwhy\\b[^,.!?]{0,20}\\b(?:need|want|ask\\w*|require\\w*)\\b[^,.!?]{0,20}\\b(?:address|pin ?code|landmark|location|details?)\\b|\\b(?:address|pin ?code|landmark|location)\\b[^,.!?]{0,16}\\b(?:kyu|kyun|kyo|kyon|kis ?liye|edhuku|ethukku|yen)\\b|(?:पता|पिनकोड|लैंडमार्क)[^,.!?।]{0,16}(?:क्यों|क्यूं|किसलिए)|(?:முகவரி|அட்ரஸ்|பின்கோடு)\\S*[^,.!?]{0,16}(?:எதுக்கு|ஏன்|எதற்கு)',
    ),
  ],
  /** Money asked at the door, rudeness, threats: a person has to look at this. */
  grievance: [
    rx(
      '\\bmisbehav\\w*|\\b(?:boy|guy|man|courier|driver|he|agent|person)\\b[^.!?]{0,24}\\b(?:was|is|very|so|too)\\s+(?:\\w+\\s+)?(?:rude|drunk|abusive|aggressive)\\b|\\b(?:abused|threatened|shouted at|yelled at|harassed|insulted)\\b|\\b(?:ask\\w*|demand\\w*|took|take|taking|want\\w*|charg\\w*)\\b[^.!?]{0,24}\\b(?:extra|bribe|tip)\\b',
    ),
    rx(
      '\\b(?:bad ?tam[ie]+z\\w*|gaali|gaaliyan|galiyan|gali (?:di|de|dete|bak\\w*)|dhamki)\\b|\\b(?:extra|zyada|jyada|upar se)\\s+(?:paise?|paisa|rupaye|rupees|cash|\\d+)\\b[^.!?]{0,14}\\b(?:ma?an?g\\w*|liy[ae]|le)\\b',
    ),
    rx('बदतमी[जज़]?[\\p{L}\\p{M}]*|गाली|धमकी|(?:एक्स्ट्रा|ज्यादा|ज़्यादा|ऊपर से)\\s+(?:पैसे|पैसा|रुपये)[^.!?।]{0,14}(?:मांग|लिए|ले)'),
    rx('மரியாதை\\s*(?:இல்லா|குறைவா)\\S*|திட்டின\\S*|மிரட்டின\\S*|(?:எக்ஸ்ட்ரா|கூடுதல்|அதிக)\\S*\\s+(?:பணம்|காசு|ரூபாய்)[^.!?]{0,14}(?:கேட்|வாங்கி)'),
  ],
  complaint: [
    rx('\\b(?:no ?one|nobody|no body|never|(?<!\\bdo )not)\\s+(?:even\\s+)?(?:came|come|called|call|visited|showed|attempted)\\b'),
    rx("\\b(?:didn'?t|did not)\\s+(?:even\\s+)?(?:come|call|ring|visit|attempt|deliver)\\b"),
    rx(
      "\\b(?:didn'?t|did not|dint|never|not|haven'?t|have not)\\s+(?:even\\s+|ever\\s+)?(?:get|got|receiv\\w*|had|have|hear|heard)\\s+(?:(?:a|any|one|single|even|the|your)\\s+){0,3}(?:call|calls|phone|ring|bell|knock|visit)\\b|\\bno (?:call|phone call|missed call|bell)s?\\b[^.!?]{0,14}\\b(?:came|come|received|on my)\\b|\\b(?:no ?one|nobody|no body)\\s+(?:even\\s+|ever\\s+)?(?:rang|rung|knocked|turned up|reached|contacted|phoned|showed up)\\b",
    ),
    rx(
      '\\b(?:galat|jhu?th?a?|jhoot\\w*|farzi|wrong)\\s+(?:likh\\w*|bol\\w*|entry|remark|update|status)\\b|गलत\\s*(?:लिखा|बोल)|தப்பா\\s*(?:எழுதி|போட்டு|சொல்)',
    ),
    rx(
      '\\bfake (?:attempt|remark|update|status)\\b|\\b(?:lied|liars?)\\b|(?<!\\b(?:parcel|order|package|packet|item|product|box|it|that|this|still|just|been)\\s+(?:(?:is|was|are|still|just)\\s+){0,2})\\blying\\b(?!\\s+(?:at|in|with|on|there|here|near|outside|around|idle)\\b)|^\\W*lies\\b|\\b(?:he|she|boy|guy|man|person|agent|rider|courier|they|all|these|pure|your)\\s+lies\\b|झूठ|\\bpoi\\s+sol+(?:u?ra+(?:ru|nga|n)|i\\w*|a+dh\\w*)|பொய்|\\bjhoot\\w*\\b|\\bi was (?:at )?home\\b|\\bwas (?:at )?home (?:all|whole)\\b',
    ),
    rx(
      '\\bkoi (?:bhi )?(?:nahi|nahin|nhi) aaya\\b|\\baaya hi nahi\\b|\\bcall (?:hi )?(?:nahi|nahin|nhi)\\s*(?:aaya|kiya|ki)\\b|\\bghar (?:pe|par) hi th',
    ),
    rx(
      '\\b(?:message|msg|call|otp|sms|phone)\\s+(?:hi\\s+|to\\s+|toh\\s+)?(?:nahi|nahin|nhi)\\s+(?:mila|mili|aaya|aayi|aya)\\b|(?:मैसेज|संदेश|कॉल|फोन|ओटीपी)\\s*(?:ही |तो )?नहीं\\s*(?:मिला|मिली|आया|आई)',
    ),
    rx('कोई (?:भी )?नहीं आया|आया ही नहीं|कॉल (?:ही )?नहीं|झूठ|घर पर ही था'),
    rx(
      '(?:கால|போன|ஃபோன)\\S*\\s+(?:\\S+\\s+)?வர(?:வே\\s*இல்ல\\S*|வில்லை|லை|ல)(?![\\p{L}\\p{M}])|யாரும்[^,.!?]{0,14}(?:பண்ணல|அடிக்கல|பண்ணலை|செய்யவில்லை)|\\b(?:call|phone|yaarum|yarum)\\b[^,.!?]{0,14}\\b(?:varala|varale|varalai|pannala|pannale|adikkala)\\b|யாரும் (?:வரவில்லை|வரல|வரலை)|(?:வரவே|வந்தே|வந்ததே)\\s*இல்ல[ைீ]?\\S*|(?:பையன்|பாய்|கூரியர்|டெலிவரி|ஆள்)\\S*[^,.!?]{0,14}வர(?:வில்லை|லை|ல)(?![\\p{L}\\p{M}])|பொய்|yaarum varala|\\bvarave ill\\w*',
    ),
  ],
  later: [
    DONT_KNOW,
    rx(
      '\\bruk(?:iye|iyega|na|en|ein|\\s+ja(?:o|iye|na))\\b|\\bth?[ae]+h+[ae]?r(?:o|iye|na)\\b|रुक(?:ो|िए|िये|िएगा|ें|ना|\\s+जा(?:ओ|इए|ना))(?![\\p{L}\\p{M}])|ठहर(?:ो|िए|िये|ें)(?![\\p{L}\\p{M}])|एक\\s+(?:मिनट|सेकंड|सेकेंड)|^[^\\p{L}]*(?:இல்ல\\S*\\s+|கொஞ்சம்\\s+|சற்று\\s+)*இருங்க|பொறுங்க|ஒரு\\s+(?:நிமிஷ|நிமிட)|வெயிட்\\s+பண்ணு|^\\W*(?:illa\\s+|konjam\\s+)*irunga\\b|\\b(?:oru\\s+(?:nimisham|nimidam)|porunga)\\b',
    ),
    rx(
      '\\b(?:tell|inform|update|reply|confirm|let) (?:you|u)? ?(?:know )?later\\b|\\blet (?:you|u) know\\b|\\bwill (?:tell|inform|check|confirm)\\b|\\bnot sure\\b|\\blet me (?:check|ask|think)\\b|\\b(?:wait|hold on|hang on|(?:one|1|a|ek) (?:sec|second|min|minute|moment|minit)|busy (?:now|right now))\\b|^\\W*later\\W*$|\\bmaybe later\\b|\\bnot now\\b',
    ),
    rx(
      '\\bbaad\\s?(?:me|mein)\\b|\\b(?:batata|batati|bataunga|bataungi|bata dunga|puch ke|puchh? kar|pooch ke|soch ke|sochke|sochna|ruko|abhi busy|dekht[aie] (?:h|hu|hun|hoon|hai|hain)|dekhenge|dekhunga|dekhungi)\\b',
    ),
    rx('बाद में|बताता|बताती|बताऊं|पूछ कर|पूछकर|सोच|रुको|अभी व्यस्त|देखत[ाीे] (?:हूं|है|हैं)|देखेंगे|देखूंग'),
    rx(
      'பிறகு சொல்|அப்புறம்|பின்னர்|யோசி|கேட்டு சொல்|பொறு|பார்க்கலாம்|பாக்கலாம்|பார்க்கிறேன்|பாக்குறேன்|\\bkazhi(?:chu|thu|ththu)\\b(?=\\s*(?:sol|va|$))|\\b(?:apram|apuram|solren|paa?k+alam|paa?kuren|paa?kren)\\b',
    ),
  ],
  wrong_person: [
    rx(
      "\\bwrong (?:number|person|no\\b)|\\bnot the right person\\b|(?<!\\b(?:house|flat|door|plot|shop|room|gate|building|street|road|sector|block|tower|pin|order|awb|tracking)\\s+)\\b(?:number|phone) (?:is )?(?:not|wrong)|\\bi don'?t know (?:him|her|them|this person|any(?!\\s+(?:\\w+\\s+)?(?:land ?marks?|places?|shops?|temples?|schools?|banks?|buildings?|roads?|streets?|areas?|time|slots?|days?|dates?|way|reason|details?|info|things?|of)\\b))\\b|\\bno (?:one|person) (?:by|of|with) (?:this|that) name\\b|\\bi am not (?:the |mr|mrs|ms)",
    ),
    rx(
      '\\bgalat (?:number|aadmi)\\b|\\bwrong no\\b|(?<!\\b(?:house|flat|door|plot|shop|room|gate|building|street|road|sector|block|tower|pin|order|makan|ghar)(?:\\s+ka)?\\s+)\\bnumber galat\\b|\\bis naam ka koi\\b',
    ),
    rx('(?<!(?:मकान|घर|फ्लैट|प्लॉट)(?: का)? )गलत (?:नंबर|आदमी)|रॉन्ग नंबर|इस नाम का कोई'),
    rx('ராங்\\s*நம்பர|தவறான (?:எண்|நம்பர)|தப்பான (?:எண்|நம்பர)|wrong number|\\b(?:thappana|thavarana|thappu)\\s+(?:number|nambar)'),
  ],
  received: [
    rx(
      '\\balready\\s+(?:received|got|delivered|have it|collected)\\b|\\b(?:received|got|collected)\\s+(?:it|the (?:order|parcel|package|item))\\b(?:\\s+already)?|\\b(?:was|has been|is) delivered\\b',
    ),
    rx('\\bmil (?:gaya|gya|chuka|gayi)\\b|\\bdeliver ho (?:gaya|chuka)\\b'),
    rx('मिल (?:गया|चुका|गई)|डिलीवर हो (?:गया|चुका)'),
    rx('கிடைத்துவிட்டது|கிடைச்சிடுச்ச|கிடைச்சிருச்ச|கிடைச்சுடுச்ச|கிடைத்தது|வந்துவிட்டது|வந்துடுச்ச|வந்துருச்ச|வந்துட்டது|kidachiduchu|vandhuduchu'),
  ],
  paid: [
    rx(
      '\\b(?:de|kar|bhar)\\s+(?:chuk[aei]|chuke)\\s+(?:h|hu|hun|hoon|hai|hain)\\b.{0,20}\\b(?:upi|online|gpay|phonepe|paytm|card|payment|paise|paisa)\\b|\\b(?:paise|paisa|payment|upi se|online)\\b.{0,40}\\b(?:de|kar|bhar)\\s+chuk[aei]\\b|(?:पैसे|पेमेंट|भुगतान|ऑनलाइन).{0,30}(?:दे|कर)\\s+चुक[ाेी]',
    ),
    rx("\\balready paid\\b|\\bpaid already\\b|\\bi (?:have |had |'ve )?paid\\b|\\bpayment (?:is )?(?:already )?(?:done|completed|made)\\b"),
    rx('\\b(?:payment|pay|paise)\\s*(?:pehle hi\\s*)?(?:kar (?:diya|chuka|chuki|di)|ho (?:gaya|gya|chuka)|de diy[ea])\\b'),
    rx('(?:भुगतान|पेमेंट|पैसे)\\s*(?:पहले ही\\s*)?(?:कर (?:दिया|चुका)|हो (?:गया|चुका)|दे दिए)'),
    rx('(?:ஏற்கனவே|முன்பே).{0,12}(?:பணம்|செலுத்)|பணம் (?:கட்டிட்டேன்|செலுத்திவிட்டேன்)'),
  ],
  address_ok: [
    rx('\\b(?:address|pata)\\s*(?:to|toh|is|bilkul)?\\s*(?:already\\s*)?(?:correct|right|same|sahi|theek|thik|fine|ok)\\b(?!\\s*(?:nahi|nahin|nhi))'),
    rx('\\b(?:same|correct|right|sahi|wahi) (?:address|pata)\\b(?!\\s*(?:is|hai|:))'),
    rx('पता\\s*(?:तो\\s*)?(?:बिल्कुल\\s*)?(?:सही|ठीक|वही)(?!\\s*नहीं)|वही पता'),
    rx('(?:முகவரி|அட்ரஸ்|விலாசம்)\\s*(?:சரி|அதே|கரெக்ட்|கரெக்டா|அதேதான்)|(?:அதே|சரியான) (?:முகவரி|அட்ரஸ்)(?! இல்ல)'),
  ],
  address_bad: [
    rx('\\b(?:address|pata)\\b.{0,12}\\bgalti\\b|\\b(?:mistake|error)\\b.{0,12}\\b(?:address|pin ?code)\\b|पते में.{0,8}गलती'),
    rx(
      "\\b(?:i|we|hum|main)\\b(?: have|'ve| ne| to)? (?:now )?(?:shifted|moved(?! (?:the|my|it)\\b))|\\b(?:ghar|house|makan)\\b.{0,12}\\b(?:badal|shift)|\\bshift (?:ho|kar) (?:gay|gai|ga|li)|(?:घर|मकान).{0,8}बदल|शिफ्ट (?:हो|कर) (?:ग|लि)|(?:வீடு|வீட்ட\\S*)\\s*(?:மாறி|மாத்தி|மாற்றி)|veedu maa?ri",
    ),
    rx(
      '\\b(?:address|location|pata(?!\\s*(?:nahi|nahin|nhi|hai|chal|karo)))\\b.{0,20}(?:wrong|incorrect|incomplete|change|new|galat|badal|update|different|nahi)',
    ),
    rx('\\b(?:change|new|update|wrong|different|naya|galat|dusre|doosre)\\b.{0,12}\\b(?:address|location|pata)\\b'),
    rx('पता.{0,14}(?:गलत|बदल|अधूरा|नया)|(?:नया|गलत|दूसर[ाे]) पत[ाे]'),
    rx('(?:முகவரி|அட்ரஸ்|விலாசம்)\\S*.{0,14}(?:தவறு|தப்பு|தப்பா|மாற்ற|மாத்த|மாறி|வேற)|(?:புதிய|புது|வேறு|வேற) (?:முகவரி|அட்ரஸ்)'),
    rx('(?:house|ghar|makan|flat).{0,10}(?:no|number).{0,14}(?:missing|galat|wrong|chhoot)|\\b(?:wrong|galat) (?:house|flat|door|plot|makan)\\b'),
    rx(
      '(?:मकान|घर|फ्लैट|प्लॉट)(?: का)?\\s*(?:नंबर|नम्बर|नं).{0,14}(?:गलत|छूट|अधूर)|(?:मकान|घर|फ्लैट|प्लॉट)(?: का)? गलत (?:नंबर|नम्बर)|(?:வீட்டு|கதவு|பிளாட்|ப்ளாட்)\\s*(?:எண்|நம்பர்)\\S*.{0,14}(?:தப்|தவற|விடுபட)',
    ),
  ],
  huh: [
    rx(
      "\\b(?:(?:did|do|does|could|can)\\s*(?:n'?t|not)|dint|dont|can'?t|cannot|not)\\s+(?:able to\\s+)?(?:understand|understood|get (?:it|you)|getting (?:it|you))\\b|\\bwhat (?:do|does) (?:you|u|this|that|it) mean\\b|\\bsamajh\\s*(?:me\\s+|mein\\s+|hi\\s+)?(?:nahi|nahin|nhi)\\b|\\bnahi\\s+samjh\\w*|\\b(?:kya|iska) matlab\\b|समझ\\s*(?:में\\s*|ही\\s*)?नहीं|नहीं\\s*समझ|(?:क्या|इसका) मतलब|புரியல|புரியவில்ல|\\bpuriya(?:la|le|lai|villai)\\b",
    ),
  ],
  exact: [
    rx(
      '\\bexact(?:ly)?\\b[^.!?]{0,20}\\btimes?\\b|\\btimes?\\b[^.!?]{0,14}\\bexact(?:ly)?\\b|\\b(?:what|which) (?:time|hour) (?:exactly |will|would|can|do|does|is he|are)\\b(?!.{0,20}\\b(?:slots?|available|have)\\b)|\\bkitne baje\\b|\\bkis (?:time|samay|waqt) (?:tak )?(?:aa|pahu)\\w*|कितने बजे|किस (?:समय|टाइम|वक्त) (?:तक )?(?:आ|पहुं)|எத்தனை மணி|எந்த (?:நேரத்து|டைமு)\\S* வரு|\\b(?:ethana|eththanai|ethanai|evlo)\\s+mani\\w*',
    ),
  ],
  slots: [
    rx(
      '\\b(?:what|which|any)\\b[^.!?]{0,14}\\b(?:slots?|timings?|times?|options?|days?)\\b[^.!?]{0,18}\\b(?:have|available|avail|free|there|possible|open|offer)\\b|\\b(?:slots?|timings?|options?)\\b[^.!?]{0,14}\\b(?:available|kya|kaun\\w*|batao|bata\\w*|hai|hain|irukku|iruku|enna)\\b|\\b(?:kaun ?s[aei]|kya|kon ?s[aei])\\s+(?:slots?|timings?|options?)\\b|(?:कौन\\s?(?:से|सा)|क्या)\\s+(?:स्लॉट|टाइमिंग|विकल्प)|(?:எந்த|என்ன)\\s+(?:ஸ்லாட்|டைமிங்|டைம்|நேரம்|நாள்)\\S*[^.!?]{0,16}(?:இருக்|கிடைக்|முடியும்)',
    ),
  ],
  thanks: [rx('\\b(?:thanks?|thank you|thx|tq|dhanyavad|dhanyawad|shukriya|nandri)\\b|धन्यवाद|शुक्रिया|நன்றி')],
  greeting: [rx('^\\W*(?:hi+|hello|hey|hlo|helo|namaste|namaskar|vanakkam|नमस्ते|नमस्कार|हेलो|வணக்கம்|ஹலோ)(?:\\s+(?:sir|madam|ji|there|bhai|जी))?\\W*$')],
  pin_same: [
    rx(
      '\\b(?:pin|pincode|pin code)\\b.{0,14}\\b(?:same|correct|right|sahi|wahi|theek)\\b|\\bsame (?:pin|pincode)\\b|पिन\\S*.{0,10}(?:सही|वही)|பின்\\S*.{0,10}(?:சரி|அதே)',
    ),
  ],
  no_landmark: [
    NO_LANDMARK,
    rx(
      "\\bno (?:such )?landmark\\b|\\blandmark\\b.{0,8}\\b(?:nahi|nahin|nhi|none|no)\\b(?!\\s+(?:likh|di[ay]|bata|daa?l|bol))|\\bnothing (?:near|nearby)\\b|\\b(?:don'?t|do not) (?:know|have).{0,12}landmark|(?:लैंडमार्क|निशानी).{0,8}नहीं(?!\\s+(?:लिख|दि|बता|डाल|बोल))|कोई लैंडमार्क नहीं|லேண்ட்மார்க்\\S*.{0,8}இல்லை",
    ),
  ],
  offtopic: [
    rx(
      '\\b(?:cricket|match|score|ipl|weather|mausam|(?:will|is) it (?:rain\\w*|be (?:hot|cold|sunny))|movie|song|joke|recommend|suggest|election|news|horoscope|recipe|hiring|vacanc\\w*|job (?:opening|offer|hai|chahiye|milega)|(?:gold|silver|petrol|diesel|sona|sone ka) (?:price|rate|ka rate|ka bhav|bhav|vilai|daam)|bitcoin|crypto|stock market|share market|lottery)\\b|\\bphone batao\\b',
    ),
    rx('मैच|क्रिकेट|मौसम|चुटकुला|गाना|फिल्म|सोने का (?:भाव|दाम|रेट)|नौकरी|लॉटरी'),
    rx('மேட்ச|கிரிக்கெட|வானிலை|ஜோக்|படம்|பாட்டு|தங்கம?\\S* (?:விலை|ரேட்)|லாட்டரி'),
  ],
};

/** "Your message reached me" is not "the parcel reached me". */
const GOT_MESSAGE = rx(
  '(?:\\b(?:message|msg|sms|call|otp|link)\\b|मैसेज|मेसेज|संदेश|कॉल|लिंक|ओटीपी).{0,14}(?:\\bmil (?:ga|gy|chuk)|मिल (?:ग|चु))|(?:மெசேஜ்|மேசேஜ்|செய்தி|கால்|லிங்க்).{0,14}(?:கிடை|வந்து)',
);

const YES = [
  'yes',
  'yess',
  'yeah',
  'yea',
  'yep',
  'yup',
  'ya',
  'y',
  'correct',
  'right',
  'ok',
  'okay',
  'okk',
  'okey',
  'k',
  'kk',
  'confirm',
  'confirmed',
  'sure',
  'fine',
  'done',
  'perfect',
  'good',
  'great',
  'exactly',
  'go ahead',
  'proceed',
  'agreed',
  'looks good',
  'works',
  'that works',
  'haan',
  'han',
  'ha',
  'haa',
  'haanji',
  'haan ji',
  'hanji',
  'ji',
  'ji haan',
  'sahi',
  'theek',
  'thik',
  'thek',
  'theek hai',
  'thik hai',
  'bilkul',
  'pakka',
  'kar do',
  'chalega',
  'zaroor',
  'हां',
  'जी',
  'हां जी',
  'सही',
  'ठीक',
  'बिल्कुल',
  'पक्का',
  'कर दो',
  'कर दीजिए',
  'ओके',
  'यस',
  'ஆம்',
  'ஆமாம்',
  'ஆமா',
  'சரி',
  'சரிதான்',
  'ஓகே',
  'ஓக்கே',
  'கண்டிப்பாக',
  'கரெக்ட்',
  'உறுதி',
  'seri',
  'sari',
  'aama',
  'aamaa',
  'aamam',
  'aamaam',
  'amaam',
  'amam',
  'aamanga',
  'aamaanga',
  'ஆமாங்க',
  'ama',
  'yas',
  'hn',
  'haan ji',
  'sari',
  'seringa',
  'sari nga',
  'ok nga',
  'कन्फर्म',
  'चलेगा',
  'கன்பார்ம் பண்ணுங்க',
  'கன்பார்ம் பண்ணிடுங்க',
  'கன்பார்ம் பண்ணிருங்க',
  'கன்பார்ம் செய்யுங்க',
];
const NO = [
  'no',
  'nope',
  'nah',
  'na',
  'not correct',
  'not right',
  'incorrect',
  'wrong',
  'nahi',
  'nahin',
  'nhi',
  'galat',
  'naa',
  'नहीं',
  'गलत',
  'ना',
  'இல்லை',
  'இல்ல',
  'தவறு',
  'தப்பு',
  'illa',
  'illai',
  'thappu',
];
/** A yes with a "but not" behind it: "ok but not tomorrow", "theek hai par subah nahi", "சரி ஆனா காலைல வேண்டாம்". */
const YES_BUT_NOT =
  /(?:\b(?:but|lekin|magar|(?<!\b(?:ghar|yahan?|wahan?|jagah|time|gate|number|office|kaam|phone)\s)par|except)\b|लेकिन|मगर|(?<!(?:घर|यहां|यहाँ|वहां|वहाँ|जगह|समय|टाइम|गेट|नंबर|ऑफिस|काम|फोन)\s)(?<!\p{L})पर(?![\p{L}\p{M}])|ஆனா(?:ல்)?)(?![\s,]*(?:(?:if|in case|incase|agar|अगर|यदि)(?!\p{L}|\s+(?:possible|you can|u can|ho sake|ho paye|हो सके))))(?!.*இல்ல(?:ன்னா|ேன்னா|ாட்டி|ாவிட்டால்)).*(?:\b(?:not|no|don'?t|mat|nahi|nahin|nhi)\b|नहीं|मत|வேண்டாம்|வேணாம்|வேண்டா|இல்ல)/isu;
/** The same in Tamil with Latin letters. "Aana" is "but" there and "come" in Hindi, so the refusal has to be Tamil too. */
const AANA_NOT = /\baana+l?\b.*\b(?:venam|vendam|illa|mudiy\w*|pann?a?dh\w*)\b/isu;
export const yesButNot = (raw: string) => {
  const t = norm(raw);
  return YES_BUT_NOT.test(t) || AANA_NOT.test(t);
};
const YES_RE = words(YES),
  NO_RE = words(NO),
  YES_ALL = words(YES, 'gu'),
  NO_ALL = words(NO, 'gu');
/** Words that never carry a day or a time. */
const FILLER = words(
  [
    'a',
    'an',
    'the',
    'i',
    'me',
    'my',
    'we',
    'you',
    'u',
    'ur',
    'your',
    'it',
    'its',
    "it's",
    'this',
    'that',
    'is',
    'am',
    'are',
    'be',
    'will',
    'would',
    'can',
    'could',
    'should',
    'shall',
    'may',
    'do',
    'in',
    'on',
    'at',
    'by',
    'for',
    'to',
    'of',
    'and',
    'or',
    'so',
    'but',
    'with',
    'then',
    'only',
    'also',
    'please',
    'pls',
    'plz',
    'kindly',
    'just',
    'any',
    'some',
    'time',
    'timing',
    'slot',
    'deliver',
    'delivery',
    'delivered',
    'redeliver',
    'come',
    'send',
    'bring',
    'give',
    'make',
    'want',
    'need',
    'prefer',
    'better',
    'best',
    'free',
    'available',
    'home',
    'there',
    'here',
    'order',
    'parcel',
    'package',
    'courier',
    'boy',
    'guy',
    'sir',
    'madam',
    'mam',
    'bro',
    'bhai',
    'bhaiya',
    'yaar',
    'hi',
    'hello',
    'hey',
    'thanks',
    'thank',
    'around',
    'after',
    'before',
    'between',
    'if',
    'possible',
    "i'll",
    'im',
    "i'm",
    'good',
    'fine',
    'works',
    'work',
    'suits',
    'ok',
    'ko',
    'ke',
    'ka',
    'ki',
    'k',
    'me',
    'mein',
    'main',
    'mai',
    'pe',
    'par',
    'se',
    'tak',
    'hai',
    'h',
    'hain',
    'hu',
    'hun',
    'hoon',
    'to',
    'toh',
    'bhi',
    'hi',
    'aana',
    'aa',
    'aao',
    'aajao',
    'aaiye',
    'jana',
    'jao',
    'jaana',
    'bhej',
    'bhejo',
    'bhejna',
    'bhejdo',
    'bhejiye',
    'dena',
    'dijiye',
    'de',
    'dedo',
    'do',
    'lao',
    'lana',
    'kar',
    'karo',
    'karna',
    'karwa',
    'karwao',
    'kr',
    'krdo',
    'mujhe',
    'mera',
    'hum',
    'ghar',
    'rahunga',
    'rahungi',
    'rahenge',
    'milunga',
    'milungi',
    'baje',
    'ji',
    'aur',
    'phir',
    'fir',
    'wapas',
    'dobara',
    'chalega',
    'sakte',
    'sakta',
    'ho',
    'hoga',
    'wala',
    'wale',
    'time',
    'को',
    'के',
    'का',
    'की',
    'में',
    'पे',
    'पर',
    'से',
    'तक',
    'है',
    'हैं',
    'हूं',
    'तो',
    'भी',
    'ही',
    'आना',
    'आ',
    'आओ',
    'जाना',
    'जाओ',
    'जाइए',
    'आइए',
    'भेज',
    'भेजो',
    'भेजना',
    'भेजिए',
    'दो',
    'देना',
    'दीजिए',
    'दे',
    'लाओ',
    'कर',
    'करो',
    'करना',
    'करवा',
    'मुझे',
    'मेरा',
    'मैं',
    'हम',
    'घर',
    'रहूंगा',
    'रहूंगी',
    'रहेंगे',
    'और',
    'फिर',
    'डिलीवरी',
    'डिलिवरी',
    'पार्सल',
    'ऑर्डर',
    'भाई',
    'भैया',
    'प्लीज',
    'कृपया',
    'बजे',
    'टाइम',
    'समय',
    'चलेगा',
    'सकते',
    'हो',
    'होगा',
    'டெலிவரி',
    'பண்ணுங்க',
    'பண்ணு',
    'செய்யுங்க',
    'வாங்க',
    'வா',
    'வரலாம்',
    'வர',
    'கொண்டு',
    'அனுப்பு',
    'கொடுங்க',
    'குடுங்க',
    'வேணும்',
    'வேண்டும்',
    'நான்',
    'எனக்கு',
    'வீட்டுல',
    'வீட்டில்',
    'இருப்பேன்',
    'இருக்கேன்',
    'மணி',
    'நேரம்',
    'ப்ளீஸ்',
    'தயவு',
    'செய்து',
    'பார்சல்',
    'ஆர்டர்',
    'நல்லது',
    'போதும்',
    'அப்ப',
    'ல',
    'லா',
    'vaanga',
    'vanga',
    'kondu',
    'anuppunga',
    'pannunga',
    'venum',
    'naan',
    'enakku',
    'veetla',
    'iruppen',
    'irukken',
    'mani',
    'maniku',
    'la',
    'ku',
    'nga',
    'thaan',
    'dhan',
    'kudunga',
    'tharunga',
    'varalam',
    'sollunga',
  ],
  'gu',
);
const YES_NEG = rx(
  "\\b(?:not|isn'?t|nahi|nahin)\\s+(?:correct|right|ok|okay|sahi|theek|thik|fine|good|sure)\\b|\\b(?:sahi|theek|thik|correct|right|ok)\\s+(?:nahi|nahin|nhi|not)\\b|(?:सही|ठीक)\\s*नहीं|சரி\\s*(?:இல்லை|இல்ல|கிடையாது)|சரியில்லை",
);
const WAPAS_SEND = rx('(?:wapas|wapis|vapas|वापस|वापिस|திருப்பி)\\s*\\S*\\s*(?:bhej|send|भेज|அனுப்ப)');
/** "Wapas bhejo, mujhe chahiye": here "wapas" means "again". */
const WANTS_IT = rx(
  '\\b(?:mujhe|mujhko|humko|hame|humein)\\s+(?:(?:ye|yeh|wo|woh|parcel|order|to|toh)\\s+)*chahiye\\b(?!\\s+(?:nahi|nahin|nhi))|(?:मुझे|मुझको|हमको|हमें)\\s+(?:(?:ये|यह|वो|वह|पार्सल|ऑर्डर|तो)\\s+)*चाहिए(?!\\s+नहीं)',
);
const NEUTRAL_NO =
  /\bno (?:problems?|issues?|worries|objections?|doubts?)\b|\b(?:koi|kuch) (?:baat|dikkat|dikat|problem|issue|tension|pareshani|takleef) (?:nahi|nahin|nhi)\b|(?:कोई|कुछ) (?:बात|दिक्कत|परेशानी|समस्या|प्रॉब्लम|तकलीफ) नहीं|பரவாயில்லை|பரவால்ல|(?:பிரச்சனை|பிரச்சினை|ப்ராப்ளம்)(?:யும்|மும்|ும்)?\s*(?:இல்லை|இல்ல)(?![\p{L}\p{M}])|\b(?:problem|prachanai|prachana|pirachanai|issue)(?:um|yum)?\s+(?:illa|illai|ila)\b/gu;

/** "I don't understand Hindi", "hindi nahi aati": the one language they do not want. */
const NOT_LANG_BEFORE = /(?:don'?t|do not|dont|dnt|not|can'?t|cannot|cant|no)\s+(?:\w+\s+){0,3}$/u,
  NOT_LANG_AFTER =
    /^\s*(?:(?:me|mein|mai|bhi|samajh|bolna|padhna|में|समझ|मुझे|மொழி)\s+)*(?:nahi|nahin|nhi|not|mat|नहीं|मत|theriyathu|theriyadhu|theriyala|புரிய|தெரிய|வேண்டா|வேணா)/u;
const ASK_LANG: [RegExp, Lang][] = [
  [rx('\\b(?:in |speak |use |write )?english\\b(?:.{0,10}(?:please|pls|me|mein|only))?|अंग्रेजी|ஆங்கில'), 'en'],
  [rx('\\bhindi\\b|हिंदी|हिन्दी'), 'hi'],
  [rx('\\btamil\\b|தமிழ்'), 'ta'],
];

/** "Come from gate no 2", "give it to flat 6": this number is no day and no time. */
const PLACE_NO =
  /(?<![\p{L}\p{M}])(?:gate|flat|floor|house|room|door|shop|tower|block|building|lift|unit|makan|ghar|गेट|फ्लैट|मकान|घर|कमरा|கேட்|பிளாட்|வீட்டு|வீடு|கதவு)\s*(?:(?:no|number|num|नंबर|नं|எண்|நம்பர்)\.?)?\s*\d{1,3}(?!\d)|(?<!\d)\d{1,2}\s*(?:(?:st|nd|rd|th|ஆம்|ஆவது|வது)\s*)?(?:(?:no|number|number wale|நம்பர்)\s*)?(?:floor|manzil|wing|flat|ghar|मंजिल|फ्लैट|மாடி|வீட்ட)/giu;

export function understandRules(raw: string, now: number, base: string | null = null): Nlu {
  const flags = new Set<Flag>();
  let full = norm(raw);
  full = full.replace(/\bnon[\s-]*stop(?!\p{L})/gu, 'always'); // "your boy is non stop calling me"
  const lang = detectLang(raw);
  const n: Nlu = { flags, yes: false, no: false, date: null, slot: null, far: false, flexible: false, lang, askLang: null, source: 'rules' };
  // What is left when "don't stop" and "don't call" are cut out.
  let goOn = false;
  const said = full.replace(DONT_STOP, ' , '),
    noCalls = said.replace(NO_CALLS, ' , ');
  full = full.replace(DONT_STOP, (m: string, ...a: unknown[]) => {
    const at = a.findIndex((x) => typeof x === 'number'),
      i = a[at] as number,
      all = a[at + 1] as string;
    if (PARCEL_BEFORE.test(all.slice(0, i)) || PARCEL_AFTER.test(all.slice(i + m.length))) return m; // "don't stop the delivery"
    goOn = true;
    return WRITES.test(all) ? ' , ' : m;
  });
  const threat = THREAT.test(noCalls) && !NOTHING_CAME.test(noCalls);
  const stops = (STOP_MSG.some((r) => r.test(noCalls)) || (threat && ENOUGH.test(noCalls) && !GO_ON.test(noCalls))) && !CALL_INSTEAD.test(said);
  if (isPlainStop(noCalls) || (stops && !notThen(said) && !wantsOtherNumber(noCalls))) {
    flags.add('stop');
    return n;
  }
  const write = noCalls !== said && WRITES.test(noCalls);
  if (stops || threat) flags.add('stop_maybe');
  if (goOn || write) flags.add('greeting'); // nothing to do, but not off-topic either: the question again

  let t = full.replace(NEUTRAL_NO, ' ').replace(/\byes or no\b|\bhaa*n ya na+(?:hi)?\b|(?<![\p{L}\p{M}])हां या (?:ना|नहीं)(?![\p{L}\p{M}])/gu, ' ');
  if (THUMBS_UP.test(clean(raw))) {
    n.yes = true;
    return n;
  }
  // "Do it", on its own
  if (
    /^[^\p{L}]*(?:pann(?:u|idu|iru|alaa?m)(?:nga|ngo)?|seiy(?:u|idu)(?:nga|ngal)|பண்(?:ணு|ணிடு|ணிரு)ங்க\S*|செய்யுங்க\S*|போட்டுடுங்க|கன்பார்ம்)[^\p{L}\p{M}]*$/u.test(
      full,
    )
  ) {
    n.yes = true;
    return n;
  }
  if (THUMBS_DOWN.test(clean(raw))) {
    n.no = true;
    return n;
  }
  let rude = t.replace(MYSELF, ' ');
  if (!AT_PEOPLE.test(rude) && (WENT_WRONG.test(rude) || WENT_WRONG_2.test(rude))) {
    const mild = rude.replace(SOUR_G, ' ');
    if (mild !== rude) flags.add('complaint');
    rude = mild;
  }
  if (ABUSE.test(rude) || INSULT.some((r) => r.test(rude))) flags.add(ABOUT_COURIER.test(full) ? 'complaint' : 'abuse');
  let same = false;
  for (const re of F.small_change!.some((r) => r.test(full)) ? [] : NOTHING_TO_CHANGE)
    if (re.test(t)) {
      same = true;
      t = t.replace(new RegExp(re.source, 'giu'), ' , ');
    }
  // "No messages in the morning" is no wish for a morning, and "message mat bhejo" sends no parcel back.
  const noWish = (s: string) => s.replace(PART_OF, (part) => (MESSAGES.test(part) && !PARCEL.test(part) ? ' ' : part));
  if (stops) t = noWish(t);
  for (const re of STOP_MAYBE)
    if (re.test(write ? noCalls : said)) {
      flags.add('stop_maybe');
      t = noWish(t).replace(re, ' ');
    }
  t = t.replace(/(?:\bchh?oo?t|\bchh?ut|छूट)\s*(?:ga[yi]\w*|gy[aie]\w*|ja\w*|गय\S*|गई\S*|जा\S*)/gu, ' missing ');
  for (const re of PROMISE) {
    if (t.search(re) >= 0) {
      flags.add('promise');
      t = t.replace(re, ' ');
    }
  }

  const w = parseWhen(t, now, base);
  n.date = w.date;
  n.slot = w.slot;
  n.far = w.far;
  n.flexible = w.flexible;
  n.not = w.not;
  t = w.rest;
  // Without a time of day or "deliver", a day next to "function" or "busy" is a day to stay away from.
  const day = full.match(BUSY_DAY);
  if (day && BUSY.test(full) && !n.slot && !PAST.test(full) && !/deliver|bhej|send|come|aa(?:na|o|jao)\b|भेज|डिलीवर|அனுப்பு|கொண்டு/u.test(full)) {
    flags.add('busy');
    n.avoid = parseWhen(day[0], now, base).date;
    n.date = null; // "that day": the engine knows which one
  }

  // Without another day in the same message, the engine knows which day they mean.
  if (NOT_THAT_DAY.test(t) && !n.date) flags.add('busy');
  t = t.replace(new RegExp(NOT_THAT_DAY.source, 'giu'), ' ').replace(new RegExp(NOT_THAT_TIME.source, 'giu'), ' ');

  if (NOT_NOW.test(t) || ((n.date || n.slot) && NOT_NOW_BUT.test(t))) {
    t = t.replace(NOT_NOW, ' ').replace(NOT_NOW_BUT, ' ');
    if (!n.date && !n.slot) flags.add('later');
  }
  for (const re of NOT_RTO)
    if (re.test(t)) {
      flags.add('keep');
      t = t.replace(re, ' ');
    }
  // "nobody was home", "could not pick up": the "no" in it answers nothing.
  for (const re of MISSED)
    if (re.test(full)) {
      flags.add('missed');
      t = t.replace(re, ' , ');
    }
  if (DAMAGED.some((r) => r.test(t))) flags.add('damaged');
  const paymentNo = F.no_prepaid!.some((r) => r.test(t));
  const t2 = t;
  if (NOT_ORDERED.some((r) => r.test(t2))) {
    flags.add('rto');
    flags.add('not_ordered');
  }
  const rtoText = [...(paymentNo ? F.no_prepaid! : []), F.no_cash![0]!].reduce((x, r) => x.replace(r, ' '), t);
  const about = NO_TO_CASH.reduce((x, r) => x.replace(r, ' '), rtoText);
  if (RTO.some((r) => r.test(about))) {
    flags.add('rto');
    // "I refuse" tells what happened. "Reject kar do" asks for something.
    if (!RTO.some((r) => r.test(about.replace(/\b(?:refus|reject)\w*(?!\s+(?:kar do|kar dijiye|karo|kijiye|it\b|this\b|the\b|pann))/gu, ' '))))
      flags.add('refused');
  }
  if (DONT_DELIVER.test(full)) flags.add('rto');
  const soft = SOFT_NO.some((r) => r.test(about));
  for (const [k, res] of Object.entries(F))
    if (res.some((r) => r.test(k === 'who' || k === 'complaint' || k === 'status' || k === 'human' || k === 'received' ? full : t2)))
      flags.add(k as Flag);
  // "Give it to the shop next door, I will take it from the shop" is no refusal.
  if (soft && !flags.has('handover') && !flags.has('keep') && !LEAVE_IT_AT.test(full)) flags.add('rto');
  if (GOT_MESSAGE.test(full)) flags.delete('received');
  // "Call me first, then come" is no request to talk to a person.
  if (flags.has('call_first') && flags.has('human')) {
    const rest = F.call_first!.reduce((x, r) => x.replace(r, ' '), full);
    if (!F.human!.some((r) => r.test(rest))) flags.delete('human');
  }
  if (
    /(?:\bnot|n't|\bnever|\byet to)\s+(?:\w+\s+)?(?:receiv|got|get|collect|deliver)|(?:nahi|nahin|nhi)\s*(?:mila|mili|aaya)|नहीं\s*(?:मिला|मिली|आया)|கிடைக்கவில்லை|கிடைக்கல/iu.test(
      full,
    )
  )
    flags.delete('received');
  if (flags.has('no_prepaid')) flags.delete('prepaid');
  if (flags.has('no_cash')) flags.delete('cash');
  if (flags.has('small_change')) {
    flags.add('cash');
    flags.delete('no_cash');
  }
  if (flags.has('address_ok')) flags.delete('address_bad');
  if (flags.has('paid')) flags.delete('prepaid');

  if (flags.has('abuse') && flags.has('want') && !F.want!.some((r) => r.test(t2.replace(/\bdelivery\b|டெலிவரி/gu, ' ')))) flags.delete('want');
  if (flags.has('offtopic') && !n.slot && !flags.has('want')) n.date = null; // "how is the weather today"
  if (flags.has('rto') && WAPAS_SEND.test(t2)) {
    if (WANTS_IT.test(full) && !RTO.some((r) => r.test(about.replace(WAPAS_SEND, ' ')))) flags.delete('rto');
    else if (!/dobara|phir se|दोबारा|फिर से|மீண்டும்/iu.test(t2)) flags.delete('want');
  }

  n.unsure = /(?<!\d)\d{1,2}(?!\d)/.test(t.replace(PLACE_NO, ' ')) || /\b(?:wait|hold on|hang on|ruk\w*|instead)\b|रुक|ठहर|இருங்க|பொறுங்க/u.test(t);
  // "Kal nahi chalega", "aise kaise chalega": no yes. The day went out with parseWhen(), so look at the whole message.
  const notSo = full.match(/(?:\b(nahi|kaise|kab|kyu\w*)|(नहीं)|कैसे|कब|क्यों)\s+(?:\S+\s+)?(?:chalega|चलेगा)/u);
  if (notSo) t = t.replace(/\bchalega\b|चलेगा/gu, ' ');
  const neg = YES_NEG.test(t) || putRight(full) || Boolean(notSo && (notSo[1] === 'nahi' || notSo[2]) && !n.not?.date && !n.not?.slot);
  n.yes = !neg && YES_RE.test(t);
  n.no =
    neg ||
    NO_RE.test(
      t.replace(
        new RegExp(
          RTO.concat(
            SOFT_NO,
            NOT_ORDERED,
            F.no_prepaid!,
            F.no_cash!,
            F.small_change!,
            F.complaint!,
            F.no_landmark!,
            F.dont_know!,
            F.address_ok!,
            F.address_bad!,
          )
            .map((r) => r.source)
            .join('|'),
          'giu',
        ),
        ' ',
      ),
    );
  if (n.yes && !n.date && !n.slot && onlyIfHome(full)) {
    n.yes = false;
    flags.add('dont_know');
  }
  if (same) {
    flags.add('address_ok');
    n.yes = !flags.has('rto') && !flags.has('address_bad');
    if (n.yes) n.no = false;
  }
  if (n.yes && n.no) n.yes = /^\W*(?:yes|haan|ha|ji|ok|हां|जी|ஆம்|ஆமா)/u.test(t) ? true : false;
  if (n.yes && n.no) n.no = false;
  if (full.split(' ').length <= 10) {
    const refused = new Set<Lang>();
    for (const [re, l] of ASK_LANG) {
      const m = full.match(re);
      if (!m) continue;
      const name = m[0].match(/english|hindi|tamil|\P{ASCII}+/u)!,
        at = m.index! + name.index!;
      if (NOT_LANG_BEFORE.test(full.slice(0, at)) || NOT_LANG_AFTER.test(full.slice(at + name[0].length))) refused.add(l);
      else n.askLang = l;
    }
    if (!n.askLang && refused.size) n.askLang = refused.has('en') ? (lang && lang !== 'en' ? lang : 'hinglish') : 'en';
    if (refused.size) {
      n.no = false;
      flags.delete('later');
      flags.delete('dont_know');
    }
  }
  n.unknown =
    t
      .replace(YES_ALL, ' ')
      .replace(NO_ALL, ' ')
      .replace(FILLER, ' ')
      .match(/(?<![\p{L}\p{M}\p{N}])[\p{L}][\p{L}\p{M}']*/gu)?.length ?? 0;
  return n;
}

/** "Wait", "hold on", "ruko", "one minute". */
const HOLD_ON = rx(
  '\\b(?:wait|hold on|hang on|ruk\\w*|tehr\\w*|thehr\\w*|(?:one|1|a|ek) (?:sec|second|min|minute|moment|minit)|iru(?:nga|ngo)?|poru(?:nga)?)\\b|रुक|ठहर|एक (?:मिनट|सेकंड)|இருங்க|பொறுங்க|நில்லுங்க|ஒரு (?:நிமிஷ|நிமிட)',
);
/** "By mistake", "that is not what I said", "don't do it": they take back what they said last. */
const UNDO = rx(
  "\\b(?:don'?t|do not|dnt)\\s+(?:do|save|confirm|process|proceed|change|update|go ahead)\\b|\\bmat\\s+(?:kar\\w*|kr\\w*|kijiye|save)\\b|\\b(?:confirm|save|karo|process)\\s+(?:mat|na|nahi)\\s+(?:kar\\w*|kr\\w*|kijiye)|\\b(?:by mistake|mistakenly|wrongly|galti se|galti ho ga\\w*|wrong (?:day|date|time|slot|one|answer|button|address)|galat (?:din|time|day|date|address|bol\\w*|likh\\w*|ho ga\\w*|hai)|(?:that'?s|that is|thats|this is|its|it'?s) (?:wrong|not right|not correct)|not what i|i (?:didn'?t|did not|dint) (?:say|mean|want) (?:that|this|it)|undo|revert|cancel that|scratch that|forget (?:it|that)|changed my mind|thappa (?:sol\\w*|pott?\\w*))\\b|मत\\s*(?:करो|करना|कीजिए)|गलती से|गलती हो ग|गलत (?:दिन|समय|टाइम|बोल|लिख|हो ग|है)|(?:பண்ண|செய்ய|போட)ா(?:த|தீ)\\S*|தப்பா (?:சொல்|போட்டு|அனுப்பி)|தவறுதலா",
);
/** "Don't come", "don't book it": against a booking, but not against a return. */
const NO_VISIT = rx(
  "\\b(?:don'?t|do not|dnt)\\s+(?:come|book|send anyone|schedule)\\b|\\bmat\\s+(?:aana|aao|aaiye|book)\\b|\\b(?:book|booking)\\s+(?:mat|na|nahi)\\s+(?:kar\\w*|kr\\w*|kijiye)|मत\\s*(?:आना|आओ|आइए)|வராத\\S*|வர\\s*வேண(?:்டா|ா)ம்|\\bva+ra+(?:dh?|th?)+[ei]+(?:n+g+[ao]*)?\\b",
);
/** "Not confirmed yet?", "how long should I wait", "abhi tak reply nahi aaya": they are waiting for us. */
const STILL_WAITING = rx(
  "\\b(?:how (?:long|much (?:time|longer))|kab tak|kitn[aei] (?:der|time|wait)|abhi tak|abhi bhi|still|yet|since|been waiting)\\b|\\b(?:not|no|haven'?t|hasn'?t|didn'?t|nahi|nahin|nhi)\\s+(?:\\w+\\s+)?(?:confirmed|confirmation|reply|replied|response|updated?|received|hua|hui|aaya|aayi|mila|mili)\\b|\\b(?:confirm|reply|response|message|msg|update|book|booking|save)\\s+(?:nahi|nahin|nhi)\\s+(?:hua|hui|aaya|aayi|mila|mili)\\b|अभी तक|कब तक|कितन[ाेी] (?:देर|टाइम|समय)|(?:कन्फर्म|रिप्लाई|जवाब|मैसेज|बुक) नहीं (?:हुआ|हुई|आया|मिला)|इंतज़?ार|இன்னும்|எவ்வளவு நேரம்|(?:பதில்|கன்ஃபர்ம்|மெசேஜ்)\\S* (?:வரல|ஆகல|வரவில்லை)",
);
/** "That was by mistake." */
export const takesBack = (raw: string) => UNDO.test(norm(raw));
/** Said while their last decision is still being saved: "no", "wait", "not that", "I will tell you later"? */
export function secondThoughts(raw: string, n: Nlu, plan: 'booking' | 'return'): boolean {
  const t = norm(raw).replace(NEUTRAL_NO, ' '),
    f = n.flags;
  if (UNDO.test(t) || (plan === 'booking' && NO_VISIT.test(t))) return true;
  if (STILL_WAITING.test(t)) return false;
  if (HOLD_ON.test(t) || (f.has('later') && !n.yes)) return true;
  return n.no && !(['thanks', 'status', 'stop_maybe', 'abuse', 'huh', 'no_landmark'] as const).some((x) => f.has(x));
}

/** What these mean does not depend on the other words. */
const CLEAR: Flag[] = ['human', 'abuse', 'paid', 'received', 'amount', 'promise', 'offtopic', 'grievance', 'prepaid'];
/** How sure are the local rules? If false and an LLM is configured, the masked text goes to it. */
export function rulesAreEnough(raw: string, n: Nlu): boolean {
  const f = n.flags;
  if (f.has('stop')) return true;
  const count = norm(raw).split(/\s+/).length;
  const actions = Number(f.has('rto')) + Number(f.has('prepaid')) + Number(Boolean(n.date || n.slot));
  const known = actions > 0 || n.yes || n.no || f.size > 0 || n.far || n.flexible || n.askLang;
  if (!known) return false;
  if (n.unsure || actions > 1 || (n.yes && n.no) || (f.has('rto') && f.has('want'))) return false;
  if (f.has('abuse') && actions > 0) return false;
  if (n.no && (n.unknown ?? 0) > 1) return false; // "koi aaya nahi": more than a plain no
  if (n.yes && yesButNot(raw)) return false;
  if (Boolean(n.date) !== Boolean(n.slot) && n.unknown && [...f].every((x) => x === 'want' || x === 'greeting' || x === 'thanks')) return false; // half an answer, and words nobody could place
  // One phrase we know among five words we do not: "ya i refused. it came too late, already bought from a shop" is no plain yes.
  const plain = CLEAR.some((x) => f.has(x)) || Boolean(n.date && n.slot);
  return count <= 14 && (plain || (n.unknown ?? 0) < 5);
}

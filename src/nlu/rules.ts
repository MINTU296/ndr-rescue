import type { Slot } from '../tms/client.ts';
import { clean, detectLang, norm, words, type Lang } from './text.ts';
import { parseWhen } from './when.ts';

export type Flag =
  | 'stop' | 'abuse' | 'promise' | 'rto' | 'want' | 'keep' | 'prepaid' | 'no_prepaid' | 'cash' | 'no_cash' | 'human'
  | 'who' | 'which' | 'amount' | 'status' | 'complaint' | 'later' | 'wrong_person' | 'received' | 'paid' | 'address_ok'
  | 'stop_maybe' | 'address_bad' | 'thanks' | 'greeting' | 'not_ordered' | 'pin_same' | 'no_landmark' | 'offtopic';

export type Nlu = {
  flags: Set<Flag>; yes: boolean; no: boolean;
  date: string | null; slot: Slot | null; far: boolean; flexible: boolean;
  /** Something was said that we did not understand (a leftover number, "wait"), so a "yes" in the same message is not safe. */
  unsure?: boolean;
  lang: Lang | null; askLang: Lang | null; source: 'rules' | 'llm';
};

const rx = (s: string) => new RegExp(s, 'iu');

// STOP. "bus stop", "don't stop the delivery" and "stop the order" are not opt-outs.
const STOP_EXACT = rx('^\\W*(?:please\\s+)?(?:stop|stop it|stop now|stop stop|stop all|stop please|unsubscribe|opt[ -]?out|band karo|band kar do|bandh karo|stop karo|stop kar do|roko|स्टॉप|बंद करो|बंद करें|बंद कीजिए|बंद कर दो|रोकें|ஸ்டாப்|நிறுத்து|நிறுத்துங்கள்|நிறுத்தவும்|niruthu|niruthunga)(?:\\s+please)?\\W*$');
const MSG = '(?:messag\\w*|msgs?|texts?|texting|sms|whats\\s?app\\w*|contact\\w*|मैसेज|मेसेज|संदेश|व्हाट्सएप|व्हाट्सऐप|एसएमएस)';
const TA_MSG = '(?:மெ(?:சே|ஸே|செ|ஸெ)ஜ|மேசேஜ|செய்தி|எஸ்எம்எஸ்)';
const STOP_MSG = [
  rx(`(?<!bus |don't |dont |not )\\bstop\\b.{0,20}(?:${MSG}|sending|bhejna|spam|calling|bothering|disturbing)`),
  rx(`${MSG}.{0,20}(?:\\bmat\\b|\\bband\\b|\\bbandh\\b|\\bna kar|\\bnahi chahiye|\\bstop\\b|मत|बंद|नहीं चाहिए|vendam|anuppatheenga|anupadheenga)`),
  // Only these words may stand in between: "never got a message" and "I don't have whatsapp" are not opt-outs.
  rx(`(?:don'?t|do not|never|no more|no longer|stop)\\s+(?:(?:ever|to see|you|dare|want|need|wish|like|send|sending|write|keep|again|me|us|to|get|receive|any|more|your|ur|these|those|this|such|further|of|the|all)\\s+){0,7}(?!(?:contact|messag|text|whatsapp)\\w*ed\\b)${MSG}(?!.{0,12}(?:before|until|till))`),
  rx(`\\b(?:quit|cease|enough (?:of|with))\\b.{0,20}(?:${MSG}|sending|spamming|bothering|disturbing)`),
  rx('\\b(?:take|get|remove|delete|drop|cut)\\s+(?:me|my (?:number|no|contact|name|phone))\\b.{0,24}\\b(?:off|from|out of)\\b.{0,20}\\b(?:list|lists|database|db|system|records?|group|this|here|contacts?)\\b'),
  rx("(?:don'?t|do not|never|no longer|not)\\b.{0,20}\\bhear (?:anything )?from (?:you|u|this)\\b"),
  rx("(?:\\bstop\\b|\\bno more\\b|don'?t (?:want|send)|do not (?:want|send))\\s.{0,14}\\b(?:notifications?|alerts?|reminders?)\\b"),
  rx(`${MSG}.{0,20}\\b(?:na|nahi|nahin|nhi)\\s+(?:bhejo|bhejna|bhejiye|bhejiyega|bhejein|bheje|bhejen|karo|karna|karein|kijiye|kijiyega)\\b`),
  rx(`${MSG}.{0,20}(?<![\\p{L}\\p{M}])(?:न|ना|नहीं)\\s*(?:भेजो|भेजना|भेजें|भेजिए|भेजे|करो|करना|करें|कीजिए)`),
  rx('(?<!house |flat |ghar ka )\\b(?:number|no|nambar)\\b.{0,14}\\b(?:hata|delete|nikal)\\s*(?:do|dijiye|dena|den|de|o|kar\\w*)\\b'),
  rx('(?<!मकान |घर का )नंबर.{0,14}(?:हटा|निकाल|डिलीट)'), rx('(?:நம்பர|எண்ண?ை).{0,34}(?:எடுத்து|நீக்|டெலிட்)'),
  rx(`${TA_MSG}\\S*.{0,25}(?:அனுப்பாத|அனுப்பாம|போடாத|பண்ணாத|வேண்டா|வேணாம்|நிறுத்)`), rx('தொடர்பு\\s*கொள்ளாத|தொடர்பு\\s*கொள்ள\\s*வேண்டாம்'),
  rx(`(?:\\bmat\\b|मत|\\bband\\b|बंद).{0,8}${MSG}`),
  rx('(?:மெசேஜ்|மேசேஜ்|செய்தி|மெஸேஜ்)\\S*.{0,25}(?:அனுப்பாத|வேண்டாம்|நிறுத்)'),
  rx('\\b(?:unsubscribe|opt[ -]?out|remove my number|remove me)\\b'),
  rx(`${TA_MSG}\\S*.{0,25}(?:வரக்\\s*கூடாது|வர(?:வே)?\\s*(?:வேண்டா|வேணாம்))`), rx('^(?!.*(?:பொருள|ஆர்டர|ஐட்டம|பார்சல)).*(?:லிஸ்ட்|பட்டியல)\\S*.{0,30}(?:எடுத்து|எடுங்க|நீக்|தூக்)'),
  rx('\\b(?:mera|meri|mujhe|mujhko|hame|humein|hamara|naam|number)\\b.{0,24}\\blist se\\b.{0,14}\\b(?:hata|nikal|delete)|\\blist se\\b.{0,8}\\b(?:mera|mujhe|hame|naam|number)\\b.{0,24}\\b(?:hata|nikal|delete)'),
  rx('(?:मेरा|मुझे|हमें|हमारा|नाम|नंबर).{0,24}(?:लिस्ट|सूची) से.{0,14}(?:हटा|निकाल|डिलीट)|(?:लिस्ट|सूची) से.{0,8}(?:मेरा|मुझे|हमें|नाम|नंबर).{0,24}(?:हटा|निकाल|डिलीट)'),
  rx(`${MSG}.{0,12}(?:\\b(?:nahi|nahin|nhi|na)\\s+aa(?:na|ne|ye|yein?|e)\\s+(?:chahiye|chaiye|chahie)\\b(?!\\s*th)|(?<![\\p{L}\\p{M}])(?:नहीं|न|ना)\\s*(?:आना|आने|आए|आएं)\\s*चाहिए)`),
  rx('^\\W*stop\\b\\W+(?!the\\b|this\\b|my\\b|delivery|order|parcel|ye |yeh )'),
];
/** Might mean "no more messages". Too costly to guess either way, so the agent asks. */
const STOP_MAYBE = [
  rx("\\bleave me alone\\b|(?:don'?t|do not|stop)\\s+(?:\\w+\\s+)?(?:disturb|bother|harass|trouble|spam|annoy)\\w*|\\b(?:block|report)(?:ing)?\\s+(?:you|u|this|your number)\\b|\\bspam(?:ming|mers?)?\\b"),
  rx("(?:don'?t|do not|never)\\s+(?:ever\\s+)?call\\b(?!.{0,16}(?:before|until|till))|\\b(?:call|phone|disturb)\\s+(?:mat|na)\\s+(?:kar\\w*|kijiye)\\b|\\bblock kar"),
  rx('(?:डिस्टर्ब|कॉल|फोन)\\s*(?:मत|न|ना)\\s*(?:कर|कीजिए)|ब्लॉक कर'), rx('தொந்தரவு|டிஸ்டர்ப்|பிளாக் பண்ண'),
];
const THUMBS_UP = /^[\s\p{P}]*(?:👍|👌|✅|☑|💯|🆗)[\s\p{P}\p{Emoji_Modifier}\uFE0F👍👌✅💯🙏😊🙂]*$/u, THUMBS_DOWN = /^[\s\p{P}]*(?:👎|❌)[\s\p{P}\p{Emoji_Modifier}\uFE0F👎❌]*$/u;
const ABUSE = words(['useless', 'idiot', 'idiots', 'stupid', 'stupids', 'fool', 'fools', 'moron', 'morons', 'bekaar', 'bekar', 'bakwas', 'bakwaas', 'pagal', 'go to hell', 'worst', 'pathetic', 'bloody', 'shut up',
  'nonsense', 'chor', 'kamine', 'kamina', 'kameene', 'harami', 'saala', 'saale', 'sala', 'sale log', 'bc', 'mc', 'bkl', 'chutiya', 'chutiye', 'madarchod', 'bhenchod', 'behenchod', 'bsdk', 'gandu', 'kutta', 'kutte', 'fuck', 'fucking', 'fuck off',
  'bastard', 'bastards', 'shit', 'bullshit', 'asshole', 'dimaag mat', 'dimag mat', 'dimaag kharab', 'dimag kharab', 'pareshan mat', 'tang mat', 'wasting my time', 'waste my time', 'get lost', 'baar baar message', 'baar baar msg', 'bhaad me', 'bhad me',
  'बेकार', 'पागल', 'बकवास', 'चोर', 'कमीने', 'कमीना', 'हरामी', 'साले', 'साला', 'कुत्ते', 'चूतिया', 'चूतिये', 'मादरचोद', 'परेशान मत', 'तंग मत', 'दिमाग मत', 'दिमाग खराब', 'भाड़ में', 'निकम्मे', 'घटिया',
  'பயனற்ற', 'முட்டாள்', 'தொல்லை', 'நாயே', 'நாய்கள்', 'மடையன்', 'மோசமான', 'மூடு', 'வேஸ்ட்', 'loosu', 'muttal', 'thollai', 'waste fellows']);

const PROMISE = [
  words(['discount', 'discounts', 'diskount', 'cashback', 'cash back', 'refund', 'refunds', 'money back', 'compensation', 'compensate', 'coupon', 'voucher', 'free delivery', 'free shipping', 'free gift', 'free of cost', 'for free', 'free me', 'free mein', 'muft', 'less price',
    'reduce the price', 'reduce price', 'lower price', 'kam karo', 'kam kar do', 'daam kam', 'paise kam', 'price kam', 'rate kam', 'paise wapas', 'paisa wapas', 'paise vapas', 'chhoot', 'chhut', 'chhoot do', 'some offer', 'any offer', 'offer do', 'koi offer',
    'डिस्काउंट', 'छूट', 'रिफंड', 'पैसे वापस', 'पैसा वापस', 'कम करो', 'कम कर दो', 'दाम कम', 'मुफ्त', 'फ्री में', 'கூப்பன்', 'कैशबैक',
    'தள்ளுபடி', 'டிஸ்கவுண்ட்', 'ரீஃபண்ட்', 'பணத்தை திரும்ப', 'பணம் திரும்ப', 'இலவச', 'விலையை குறை', 'விலை குறை', 'thallupadi', 'vilai kammi'], 'gu'),
  /\d+\s*(?:%|percent|rs|rupees|rupaye|₹)\s*(?:off|discount|kam|less|chhoot)/giu, /\b\d+\s*% ?/giu,
];
const NOT_RTO = [
  rx("(?:don'?t|do not|didn'?t|did not|never|not|no need to|why)\\s+(?:want\\s+to\\s+|wish\\s+to\\s+|ever\\s+|you\\s+)?(?:cancel\\w*|return\\w*|refuse\\w*|reject\\w*|send (?:it )?back)"),
  rx('(?:cancel|return|wapas|refuse|reject|mana)\\s*(?:mat|nahi|nahin|nhi|na)\\b(?:\\s*(?:karo|karna|kiya|kijiye|bhejo|bhejna|kar[no]a?))?'),
  rx('(?:कैंसिल|रद्द|वापस|रिटर्न|मना)\\s*(?:मत|नहीं|न)(?![\\p{L}\\p{M}])(?:\\s*(?:करो|करना|किया|कीजिए|भेजो|भेजना|करें))?'),
  rx('(?:ரத்து|கேன்சல்|திருப்பி|ரிட்டர்ன்)\\s*(?:அனுப்ப|செய்ய|பண்ண)?\\s*(?:\\S*ாதீர்கள்|வேண்டாம்|வில்லை|செய்யவில்லை|ல)'),
];
/** "I don't want the hassle of cash" refuses the cash, not the parcel. */
const NO_TO_CASH = [
  rx("(?:don'?t|do not|not)\\s+(?:want|like|have|need)\\w*\\s+(?:to\\s+)?(?:\\w+\\s+){0,3}(?:cash|cod)\\b"),
  rx('\\b(?:cash|cod)\\b[^,.;]{0,20}\\b(?:nahi|nahin|nhi)\\s*(?:chahiye|karna|dena|hoga)?'),
  rx('(?:कैश|नकद|सीओडी)[^,.;।]{0,24}नहीं\\s*(?:चाहिए|करना|देना|होगा)?'), rx('(?:கேஷ்|பணம்|பணமா)[^,.;]{0,20}(?:வேண்டாம்|வேணாம்)'),
];
const NOT_ORDERED = [
  rx("(?:never|didn'?t|did not|haven'?t|have not|not)\\s+(?:even\\s+)?(?:order|place|book|buy)\\w*"), rx('\\bnot my (?:order|parcel|package)\\b'), rx('\\bno such order\\b'),
  rx('order\\s*(?:hi|to|toh|toh hi)?\\s*(?:nahi|nahin|nhi)'), rx('(?:nahi|nahin|nhi)\\s*(?:order|mangwaya|mangaya|mangvaya|mangayi|mangwayi|kiya order)'), rx('(?:mangwaya|mangaya|mangvaya)\\s*(?:hi\\s*)?(?:nahi|nahin|nhi)'),
  rx('ऑर्डर\\s*(?:ही\\s*|तो\\s*)?नहीं'), rx('नहीं\\s*(?:मंगवाया|मंगाया|मंगवाई|मंगाई|किया ऑर्डर)'), rx('(?:मंगवाया|मंगाया)\\s*(?:ही\\s*)?नहीं'),
  rx('ஆர்டர்\\s*(?:செய்யவில்லை|செய்யல|பண்ணல|பண்ணவில்லை|பண்ணலை|போடல|போடவில்லை)'), rx('order\\s*(?:pannala|pannale|panala|podala|seiyala)'),
];
const RTO = [
  rx("(?:don'?t|do not|no longer|not)\\s+(?:want|need|require|interested|accept)\\w*(?!\\s+to\\s+(?:pay|talk|wait|miss|give|use))"), rx('\\bnot interested\\b'), rx('\\bcancel\\w*'), rx('\\breturn(?: it| this| the| kar| karo|ing)?\\b'), rx('\\b(?:send|take) (?:it |this )?back\\b'),
  rx('\\b(?:lauta|louta|lota|wapis|vapas|wapas) (?:do|dena|dijiye|de)\\b|(?:लौटा|वापिस)|\\btake it back\\b'), rx('\\brefus(?:e|ing)\\b'), rx('\\breject\\b'), rx('\\bstop (?:the |this |my )?(?:delivery|order|parcel)'), rx('(?:nahi|nahin|nhi)\\s*(?:chahiye|chaiye|chahie|chaheye|lena|lunga|lungi|chahta|chahti)'), rx('(?:chahiye|chaiye|lena)\\s*(?:hi\\s*)?(?:nahi|nahin|nhi)'), rx('mat\\s*(?:bhejo|bhejna|lao|lana)'),
  rx('wapas\\s*(?:le|bhej|kar|kr)|(?:vapas|vapis|wapis)\\s*(?:le|bhej|kar)'), rx('नहीं\\s*(?:चाहिए|लेना|लूंगा|लूंगी|चाहता|चाहती)|(?:चाहिए|लेना)\\s*(?:ही\\s*)?नहीं'), rx('रद्द|कैंसिल|रिटर्न|मत\\s*(?:भेजो|भेजना|लाओ)'), rx('वापस\\s*(?:ले|भेज|कर)'),
  rx('வேண்டாம்|வேணாம்|ரத்து|கேன்சல்|திருப்பி\\s*(?:அனுப்ப|எடு|கொண்டு)|ரிட்டர்ன்|தேவையில்ல|தேவை\\s*இல்ல'), rx('\\b(?:vendam|venam|venda|thevai illa|thevaiyillai)\\b'),
];
const TA_APP = '(?:யூபிஐ|யுபிஐ|ஜி\\s*பே|கூகுள்\\s*பே|(?:ஃபோன்|போன்)\\s*பே(?!ச)|பேடிஎம்|பேடியம்)';
const F: Record<string, RegExp[]> = {
  want: [rx("\\b(?:i|we|still|yes)\\s*(?:do\\s*)?(?:want|need)\\b(?! (?:to (?:cancel|return|talk|speak)))"), rx('\\b(?:deliver|redeliver|re-deliver|send it|send again|try again|bring it|please come|come again|reschedule)\\w*\\b'), rx('(?<!nahi |nahin |nhi )\\b(?:chahiye|chaiye|bhej do|bhejo|bhej dijiye|bhejna|bhej dena|aa jao|aa jaiye|aana|dobara|phir se)\\b'),
    rx('(?<!नहीं )(?:चाहिए|भेज दीजिए|भेज दो|भेजो|भेजिए|भेजना|आ जाइए|आ जाओ|आइए|दोबारा|फिर से)'), rx('வேண்டும்|வேணும்|அனுப்பு|அனுப்புங்கள்|வாருங்கள்|வாங்க|கொண்டு வா|மீண்டும்'), rx('\\b(?:venum|vaanga|vanga|anuppunga|kondu vaanga)\\b')],
  prepaid: [rx('\\bonline\\s*(?:la|le|aa|a|ah)?\\s*(?:kat\\w*|pan\\w*|kudu\\w*|sel\\w*)|\\blink\\s*(?:anup\\w*|kudu\\w*|podu\\w*)'), rx('^\\W*(?:online|link|upi)(?: (?:please|pls|karo|se|payment|hi))?\\W*$'), rx('\\b(?:pay|payment|paying)\\b.{0,14}\\b(?:online|upi|link|card|now|digitally|gpay|phonepe|paytm)\\b'), rx('\\bonline\\b.{0,12}(?:pay|payment|kar|de|transfer)'), rx('\\b(?:upi|gpay|g pay|google pay|phone ?pe(?!\\s+(?:baat|call|bat[ao]\\w*|bol\\w*|msg|message|mat))|paytm|prepaid|pre-paid|net ?banking|qr code|qr)\\b'), rx('\\b(?:payment|pay)\\s*link\\b|\\blink\\s*(?:bhej|send|do\\b|dedo)|\\bsend\\b.{0,10}\\blink\\b'), rx('\\b(?:debit|credit) card\\b|\\bby card\\b|\\bcard se\\b'),
    rx('ऑनलाइन|यूपीआई|लिंक\\s*(?:भेज|दे)|पेमेंट लिंक|गूगल\\s*पे|फोन\\s*पे(?!\\s*(?:बात|कॉल|बता|बोल|मैसेज))|जी\\s*पे(?![\\p{L}\\p{M}])|पेटीएम|कार्ड से'), rx(`ஆன்லைன|லிங்க|${TA_APP}|கார்டு`)],
  no_prepaid: [rx('\\b(?:online|upi|gpay|link)\\b.{0,20}\\b(?:theriyathu|theriyadhu|teriyathu|vendam|venam|mudiyathu|mudiyadhu|pudikala|nahi aata|nahi aati)\\b'), rx("(?:don'?t|do not|won'?t|will not|cannot|can'?t|not)\\s+(?:want\\s+to\\s+|like\\s+to\\s+|wish\\s+to\\s+|be able to\\s+)?(?:pay|use|do|trust|have)\\s.{0,12}(?:online|upi|link|gpay|card|prepaid)"), rx('\\b(?:online|upi|prepaid|link|gpay)\\b.{0,16}\\b(?:nahi|nahin|nhi|mat|not)\\b(?!\\s*tha)'), rx('(?:ऑनलाइन|यूपीआई|लिंक|गूगल\\s*पे|फोन\\s*पे|पेटीएम).{0,16}(?:नहीं|मत)'), rx(`(?:ஆன்லைன|லிங்க|${TA_APP})\\S*.{0,20}(?:வேண்டாம்|வேணாம்|முடியாது|மாட்டேன்|இல்லை|இல்ல)`)],
  no_cash: [rx('\\b(?:cash|panam|kaasu)\\s*(?:ah|a|la)?\\s*(?:tharen|tharren|taren|kudukuren|kudukkaren|ready)\\b'), rx('\\b(?:kaasu|cash|panam)\\s+(?:illa|illai|ila)\\b'), rx("(?:didn'?t|did not|don'?t|do not|no|not)\\s+(?:have\\s+)?(?:enough\\s+|any\\s+|the\\s+)?(?:cash|change|money)"), rx('(?:cash|paise|paisa)\\s*(?:nahi|nahin|nhi)'), rx('(?:नकद|कैश|पैसे|पैसा)\\s*नहीं'), rx('(?:பணம்|கேஷ்|காசு)\\s*(?:இல்லை|இல்ல)'), rx('(?:panam|cash|kaasu)\\s*(?:illa|illai)')],
  cash: [rx("\\bcash\\b.{0,14}(?:ready|de dunga|dunga|dungi|dedunga|hai\\b|rakh|available|only|at door|on delivery|ke saath)"), rx('(?:pay|keep|have|give|arrange).{0,14}\\bcash\\b'), rx('\\bcod\\b'), rx('(?:नकद|कैश)\\s*(?:दे|दूंगा|दूंगी|तैयार|है|रख)'), rx('(?:பணம்|கேஷ்)\\s*(?:தருகிறேன்|தரேன்|தயார்|கொடுக்கிறேன்|ரெடி|இருக்கு)|பணமாக')],
  human: [rx('(?<!delivery |courier )\\b(?:human|real person|live agent|agent|executive|customer care|customer support|manager|supervisor|your team|someone from)\\b'), rx('\\b(?:talk|speak)\\s+(?:to|with)\\b'), rx('\\bcall me\\b(?!.{0,16}(?:before|when|once|on reaching))'), rx('(?<!pehle )\\b(?:mujhe call|call karo|call kijiye|phone karo|baat karni|baat karao|baat karwao|baat karna)\\b(?!.{0,12}pehle)'), rx('(?<!पहले )(?:मुझे कॉल|कॉल करो|कॉल कीजिए|फोन करो|बात कर(?:नी|ाओ|वाओ|ना))|मैनेजर|कस्टमर केयर'), rx('(?:அழையுங்கள்|கால் பண்ணுங்க|போன் பண்ணுங்க|பேச வேண்டும்|பேசணும்|மேனேஜர்)')],
  who: [rx("\\bwho (?:is this|are you|r u|is it)\\b|\\bare you (?:a )?(?:real|bot|robot|genuine|human)\\b|\\bis this (?:a )?(?:scam|fraud|fake|genuine|real|spam|bot)\\b|\\bscam\\b|\\bfraud\\b"), rx('\\bkaun (?:ho|hai|hain|bol|baat)\\b|\\baap kaun\\b|\\btum kaun\\b'), rx('(?:आप|तुम)\\s*कौन|कौन\\s*(?:हो|हैं|बोल)|फ्रॉड|धोखा'), rx('(?:நீங்கள்|நீங்க|நீ)\\s*யார்|யார்\\s*(?:நீங்கள்|நீங்க|பேசுவது|இது)|மோசடி')],
  which: [rx('\\b(?:which|what)\\b.{0,8}\\b(?:order|product|item|parcel|package|delivery|courier)\\b|\\bwhat (?:is|did i|have i)\\b.{0,12}(?:in it|order|about)'), rx('\\b(?:kaun\\s?sa|konsa|kaunsa|kya)\\s*(?:order|parcel|saman|samaan|product|item|courier)\\b|\\bkis cheez\\b|\\bisme kya\\b'), rx('(?:कौन\\s?सा|क्या)\\s*(?:ऑर्डर|पार्सल|सामान)|इसमें क्या'), rx('(?:எந்த|என்ன)\\s*(?:ஆர்டர்|பார்சல்|பொருள்)|இதில் என்ன')],
  amount: [rx('\\bhow much\\b|\\bwhat.{0,8}(?:amount|price|total)\\b|\\bamount\\s*\\?'), rx('\\bkitn[aei]\\b(?!\\s*(?:baar|din|time|bar))'), rx('कितन[ाेी](?!\\s*(?:बार|दिन))'), rx('எவ்வளவு|எத்தனை ரூபாய்')],
  status: [rx("\\bwhen (?:will|is|are|can|would)\\b|\\bwhere (?:is|'s)\\b|\\btrack\\w*\\b|\\bstatus\\b"), rx('\\bkab\\b|\\bkaha+n?\\b\\s*(?:hai|h\\b|tak|pahu)'), rx('(?<![\\p{L}\\p{M}])कब(?![\\p{L}\\p{M}])|कहां\\s*(?:है|तक|पहु)'), rx('எப்போது(?!\\s*வேண்டு)|எப்போ(?!து)|எங்கே|எங்க இருக்கு')],
  complaint: [rx("\\b(?:no ?one|nobody|no body|never|not)\\s+(?:even\\s+)?(?:came|come|called|call|visited|showed|attempted)\\b"), rx("\\b(?:didn'?t|did not)\\s+(?:even\\s+)?(?:come|call|ring|visit|attempt|deliver)\\b"), rx('\\bfake (?:attempt|remark|update|status)\\b|\\blying\\b|\\bjhoot\\w*\\b|\\bi was (?:at )?home\\b|\\bwas (?:at )?home (?:all|whole)\\b'), rx('\\bkoi (?:bhi )?(?:nahi|nahin|nhi) aaya\\b|\\baaya hi nahi\\b|\\bcall (?:hi )?(?:nahi|nahin|nhi)\\s*(?:aaya|kiya|ki)\\b|\\bghar (?:pe|par) hi th'), rx('कोई (?:भी )?नहीं आया|आया ही नहीं|कॉल (?:ही )?नहीं|झूठ|घर पर ही था'), rx('யாரும் (?:வரவில்லை|வரல|வரலை)|வரவே இல்லை|பொய்|yaarum varala')],
  later: [rx("\\b(?:tell|inform|update|reply|confirm|let) (?:you|u)? ?(?:know )?later\\b|\\blet (?:you|u) know\\b|\\bwill (?:tell|inform|check|confirm)\\b|\\bnot sure\\b|\\blet me (?:check|ask|think)\\b|\\b(?:wait|busy (?:now|right now))\\b|^\\W*later\\W*$|\\bmaybe later\\b|\\bnot now\\b"), rx('\\bbaad\\s?(?:me|mein)\\b|\\b(?:batata|batati|bataunga|bataungi|bata dunga|puch ke|puchh? kar|pooch ke|soch ke|sochke|ruko|abhi busy)\\b'), rx('बाद में|बताता|बताती|बताऊं|पूछ कर|पूछकर|सोच|रुको|अभी व्यस्त'), rx('பிறகு சொல்|அப்புறம்|பின்னர்|யோசி|கேட்டு சொல்|பொறு|apram|apuram|solren')],
  wrong_person: [rx('\\bwrong (?:number|person|no\\b)|\\bnot the right person\\b|\\b(?:number|phone) (?:is )?(?:not|wrong)|\\bi don\'?t know (?:him|her|them|this person|any)\\b|\\bno (?:one|person) (?:by|of|with) (?:this|that) name\\b|\\bi am not (?:the |mr|mrs|ms)'), rx('\\bgalat (?:number|aadmi)\\b|\\bwrong no\\b|\\bnumber galat\\b|\\bis naam ka koi\\b'), rx('गलत (?:नंबर|आदमी)|रॉन्ग नंबर|इस नाम का कोई'), rx('ராங்\\s*நம்பர்|தவறான (?:எண்|நம்பர்)|தப்பான நம்பர்|wrong number')],
  received: [rx('\\balready\\s+(?:received|got|delivered|have it|collected)\\b|\\b(?:received|got|collected)\\s+(?:it|the (?:order|parcel|package|item))\\b(?:\\s+already)?|\\b(?:was|has been|is) delivered\\b'), rx('\\bmil (?:gaya|gya|chuka|gayi)\\b|\\bdeliver ho (?:gaya|chuka)\\b'), rx('मिल (?:गया|चुका|गई)|डिलीवर हो (?:गया|चुका)'), rx('கிடைத்துவிட்டது|கிடைச்சிடுச்ச|கிடைச்சிருச்ச|கிடைச்சுடுச்ச|கிடைத்தது|வந்துவிட்டது|வந்துடுச்ச|வந்துருச்ச|வந்துட்டது|kidachiduchu|vandhuduchu')],
  paid: [rx("\\balready paid\\b|\\bpaid already\\b|\\bi (?:have |had |'ve )?paid\\b|\\bpayment (?:is )?(?:already )?(?:done|completed|made)\\b"), rx('\\b(?:payment|pay|paise)\\s*(?:pehle hi\\s*)?(?:kar (?:diya|chuka|chuki|di)|ho (?:gaya|gya|chuka)|de diy[ea])\\b'), rx('(?:भुगतान|पेमेंट|पैसे)\\s*(?:पहले ही\\s*)?(?:कर (?:दिया|चुका)|हो (?:गया|चुका)|दे दिए)'), rx('(?:ஏற்கனவே|முன்பே).{0,12}(?:பணம்|செலுத்)|பணம் (?:கட்டிட்டேன்|செலுத்திவிட்டேன்)')],
  address_ok: [rx('\\b(?:address|pata)\\s*(?:to|toh|is|bilkul)?\\s*(?:already\\s*)?(?:correct|right|same|sahi|theek|thik|fine|ok)\\b(?!\\s*(?:nahi|nahin|nhi))'), rx('\\b(?:same|correct|right|sahi|wahi) (?:address|pata)\\b(?!\\s*(?:is|hai|:))|\\bno change in address\\b'), rx('पता\\s*(?:तो\\s*)?(?:बिल्कुल\\s*)?(?:सही|ठीक|वही)(?!\\s*नहीं)|वही पता'), rx('முகவரி\\s*(?:சரி|அதே|சரியானது|சரியாக)|அதே முகவரி')],
  address_bad: [rx('\\b(?:address|location|pata(?!\\s*(?:nahi|nahin|nhi|hai|chal|karo)))\\b.{0,20}(?:wrong|incorrect|incomplete|change|new|galat|badal|update|different|nahi)'), rx('\\b(?:change|new|update|wrong|different|naya|galat|dusre|doosre)\\b.{0,12}\\b(?:address|location|pata)\\b'), rx('पता.{0,14}(?:गलत|बदल|अधूरा|नया)|(?:नया|गलत|दूसर[ाे]) पत[ाे]'), rx('முகவரி\\S*.{0,14}(?:தவறு|தப்பு|மாற்ற|மாத்த|வேற)|(?:புதிய|வேறு) முகவரி'), rx('(?:house|ghar|makan|flat).{0,10}(?:no|number).{0,14}(?:missing|galat|wrong|chhoot)')],
  thanks: [rx('\\b(?:thanks?|thank you|thx|tq|dhanyavad|dhanyawad|shukriya|nandri)\\b|धन्यवाद|शुक्रिया|நன்றி')],
  greeting: [rx('^\\W*(?:hi+|hello|hey|hlo|helo|namaste|namaskar|vanakkam|नमस्ते|नमस्कार|हेलो|வணக்கம்|ஹலோ)(?:\\s+(?:sir|madam|ji|there|bhai|जी))?\\W*$')],
  pin_same: [rx('\\b(?:pin|pincode|pin code)\\b.{0,14}\\b(?:same|correct|right|sahi|wahi|theek)\\b|\\bsame (?:pin|pincode)\\b|पिन\\S*.{0,10}(?:सही|वही)|பின்\\S*.{0,10}(?:சரி|அதே)')],
  no_landmark: [rx("\\bno (?:such )?landmark\\b|\\blandmark\\b.{0,8}\\b(?:nahi|nahin|nhi|none|no)\\b|\\bnothing (?:near|nearby)\\b|\\b(?:don'?t|do not) (?:know|have).{0,12}landmark|(?:लैंडमार्क|निशानी).{0,8}नहीं|कोई लैंडमार्क नहीं|லேண்ட்மார்க்\\S*.{0,8}இல்லை")],
  offtopic: [rx('\\b(?:cricket|match|score|ipl|weather|movie|song|joke|recommend|suggest|election|news|horoscope|recipe)\\b|\\bphone batao\\b'), rx('मैच|क्रिकेट|मौसम|चुटकुला|गाना|फिल्म'), rx('மேட்ச|கிரிக்கெட|வானிலை|ஜோக்|படம்|பாட்டு')],
};

/** "Your message reached me" is not "the parcel reached me". */
const GOT_MESSAGE = rx('(?:\\b(?:message|msg|sms|call|otp|link)\\b|मैसेज|मेसेज|संदेश|कॉल|लिंक|ओटीपी).{0,14}(?:\\bmil (?:ga|gy|chuk)|मिल (?:ग|चु))|(?:மெசேஜ்|மேசேஜ்|செய்தி|கால்|லிங்க்).{0,14}(?:கிடை|வந்து)');

const YES = ['yes', 'yess', 'yeah', 'yea', 'yep', 'yup', 'ya', 'y', 'correct', 'right', 'ok', 'okay', 'okk', 'okey', 'k', 'kk', 'confirm', 'confirmed', 'sure', 'fine', 'done', 'perfect', 'good', 'great', 'exactly', 'go ahead', 'proceed', 'agreed', 'looks good', 'works', 'that works',
  'haan', 'han', 'ha', 'haa', 'haanji', 'haan ji', 'hanji', 'ji', 'ji haan', 'sahi', 'theek', 'thik', 'thek', 'theek hai', 'thik hai', 'bilkul', 'pakka', 'kar do', 'chalega', 'zaroor', 'हां', 'जी', 'हां जी', 'सही', 'ठीक', 'बिल्कुल', 'पक्का', 'कर दो', 'कर दीजिए', 'ओके', 'यस',
  'ஆம்', 'ஆமாம்', 'ஆமா', 'சரி', 'சரிதான்', 'ஓகே', 'ஓக்கே', 'கண்டிப்பாக', 'கரெக்ட்', 'உறுதி', 'seri', 'sari', 'aama', 'aamaa', 'aamam', 'ama', 'sari', 'seringa', 'sari nga', 'ok nga'];
const NO = ['no', 'nope', 'nah', 'na', 'not correct', 'not right', 'incorrect', 'wrong', 'nahi', 'nahin', 'nhi', 'galat', 'naa', 'नहीं', 'गलत', 'ना', 'இல்லை', 'இல்ல', 'தவறு', 'தப்பு', 'illa', 'illai', 'thappu'];
const YES_RE = words(YES), NO_RE = words(NO);
const YES_NEG = rx("\\b(?:not|isn'?t|nahi|nahin)\\s+(?:correct|right|ok|okay|sahi|theek|thik|fine|good|sure)\\b|\\b(?:sahi|theek|thik|correct|right|ok)\\s+(?:nahi|nahin|nhi|not)\\b|(?:सही|ठीक)\\s*नहीं|சரி\\s*(?:இல்லை|இல்ல|கிடையாது)|சரியில்லை");
const WAPAS_SEND = rx('(?:wapas|wapis|vapas|वापस|वापिस|திருப்பி)\\s*\\S*\\s*(?:bhej|send|भेज|அனுப்ப)');
const NEUTRAL_NO = /\bno (?:problem|issue|issues|worries)\b|\bkoi baat nahi\b|कोई बात नहीं|பரவாயில்லை|பிரச்சனை இல்லை/gu;

const ASK_LANG: [RegExp, Lang][] = [
  [rx('\\b(?:in |speak |use |write )?english\\b(?:.{0,10}(?:please|pls|me|mein|only))?|अंग्रेजी|ஆங்கில'), 'en'],
  [rx('\\bhindi\\b|हिंदी|हिन्दी'), 'hi'],
  [rx('\\btamil\\b|தமிழ்'), 'ta'],
];

export function understandRules(raw: string, now: number, base: string | null = null): Nlu {
  const flags = new Set<Flag>();
  const full = norm(raw);
  const lang = detectLang(raw);
  const n: Nlu = { flags, yes: false, no: false, date: null, slot: null, far: false, flexible: false, lang, askLang: null, source: 'rules' };
  if (STOP_EXACT.test(full) || STOP_MSG.some((r) => r.test(full)) || /^\W*STOP\W*$/.test(clean(raw))) { flags.add('stop'); return n; }

  let t = full.replace(NEUTRAL_NO, ' ');
  if (THUMBS_UP.test(clean(raw))) { n.yes = true; return n; }
  if (THUMBS_DOWN.test(clean(raw))) { n.no = true; return n; }
  if (ABUSE.test(t)) flags.add('abuse');
  if (STOP_MAYBE.some((r) => r.test(full))) flags.add('stop_maybe');
  for (const re of PROMISE) { if (t.search(re) >= 0) { flags.add('promise'); t = t.replace(re, ' '); } }

  const w = parseWhen(t, now, base);
  n.date = w.date; n.slot = w.slot; n.far = w.far; n.flexible = w.flexible;
  t = w.rest;

  for (const re of NOT_RTO) if (re.test(t)) { flags.add('keep'); t = t.replace(re, ' '); }
  const paymentNo = F.no_prepaid!.some((r) => r.test(t));
  const t2 = t;
  if (NOT_ORDERED.some((r) => r.test(t2))) { flags.add('rto'); flags.add('not_ordered'); }
  const rtoText = paymentNo ? t.replace(F.no_prepaid![1]!, ' ').replace(F.no_prepaid![2]!, ' ').replace(F.no_prepaid![3]!, ' ').replace(F.no_prepaid![0]!, ' ') : t;
  if (RTO.some((r) => r.test(NO_TO_CASH.reduce((x, r) => x.replace(r, ' '), rtoText)))) flags.add('rto');
  for (const [k, res] of Object.entries(F)) if (res.some((r) => r.test(k === 'complaint' || k === 'status' || k === 'human' || k === 'received' ? full : t2))) flags.add(k as Flag);
  if (GOT_MESSAGE.test(full)) flags.delete('received');
  if (/(?:\bnot|n't|\bnever|\byet to)\s+(?:\w+\s+)?(?:receiv|got|get|collect|deliver)|(?:nahi|nahin|nhi)\s*(?:mila|mili|aaya)|नहीं\s*(?:मिला|मिली|आया)|கிடைக்கவில்லை|கிடைக்கல/iu.test(full)) flags.delete('received');
  if (flags.has('no_prepaid')) flags.delete('prepaid');
  if (flags.has('no_cash')) flags.delete('cash');
  if (flags.has('address_ok')) flags.delete('address_bad');
  if (flags.has('paid')) flags.delete('prepaid');

  if (flags.has('rto') && WAPAS_SEND.test(t2) && !/dobara|phir se|दोबारा|फिर से|மீண்டும்/iu.test(t2)) flags.delete('want');

  n.unsure = /(?<!\d)\d{1,2}(?!\d)/.test(t) || /\b(?:wait|hold on|hang on|ruk\w*|instead)\b|रुक|ठहर|இருங்க|பொறுங்க/u.test(t);
  const neg = YES_NEG.test(t);
  n.yes = !neg && YES_RE.test(t);
  n.no = neg || NO_RE.test(t.replace(new RegExp(RTO.concat(NOT_ORDERED, F.no_prepaid!, F.no_cash!, F.complaint!, F.no_landmark!, F.address_ok!, F.address_bad!).map((r) => r.source).join('|'), 'giu'), ' '));
  if (n.yes && n.no) n.yes = /^\W*(?:yes|haan|ha|ji|ok|हां|जी|ஆம்|ஆமா)/u.test(t) ? true : false;
  if (n.yes && n.no) n.no = false;
  for (const [re, l] of ASK_LANG) if (re.test(full) && full.split(' ').length <= 8) n.askLang = l;
  return n;
}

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
  return count <= 14;
}

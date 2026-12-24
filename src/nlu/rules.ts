import type { Slot } from '../tms/client.ts';
import { clean, detectLang, norm, words, type Lang } from './text.ts';
import { parseWhen } from './when.ts';
import { NO_LANDMARK } from './address.ts';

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
  | 'pin_same'
  | 'no_landmark'
  | 'offtopic'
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
const MSG = '(?:messag\\w*|msgs?|msgin?g|msging|sandesh|texts?|texting|sms|whats\\s?app\\w*|contact\\w*|मैसेज|मेसेज|संदेश|व्हाट्सएप|व्हाट्सऐप|एसएमएस)';
const TA_MSG = '(?:மெ(?:சே|ஸே|செ|ஸெ)ஜ|மேசேஜ|செய்தி|எஸ்எம்எஸ்)';
const STOP_MSG = [
  rx(
    `(?:\\bband|बंद|\\brok|रोक)\\s+(?:kar\\w*|kr\\w*|kijiye|do|कर\\S*|कीजिए|दो|दीजिए)(?:\\s+(?:do|dijiye|de|दो|दीजिए))?\\s+(?:(?:ab|ye|yeh|ye sab|sab|saare|apne|aap|aise|itne|faltu|मुझे|mujhe|अब|ये|यह|सब|सारे|अपने|ऐसे|इतने|फालतू)\\s+){0,4}${MSG}`,
  ),
  rx(`^\\W*(?:(?:aur|ab|और|अब)\\s+)+(?:koi\\s+|कोई\\s+)?${MSG}\\s+(?:nahi|nahin|nhi|mat|नहीं|मत)(?:\\s+(?:please|pls|plz|bhai|yaar|ji|प्लीज))?\\W*$`),
  rx('\\b(?:lose|forget|erase)\\s+(?:my|this)\\s+(?:number|no|contact|phone)\\b'),
  rx(
    '\\b(?:msg|message|sms|text)\\w*\\b.{0,24}\\bni(?:ru|r)(?:th|t|tt)+u\\w*|\\bni(?:ru|r)(?:th|t|tt)+u\\w*.{0,16}\\b(?:msg|message|sms|text)\\w*\\b',
  ), // "msg anupardha niruthunga"
  rx(
    `(?<!bus |don't |dont |not |non |non-)\\bstop\\b.{0,20}(?:${MSG}|communicat\\w*|correspondence|sending|bhejna|spam|calls\\b|bothering|disturbing|harassing|bugging|pestering|annoying|irritating)`,
  ),
  rx("(?<!don't |dont |not )\\bstop calling\\b(?!\\s*(?:at|in|before|after|when|during|between)\\b)"),
  rx(`\\b(?:na|mat|nahi)\\s+(?:koi\\s+)?${MSG}\\s+(?:kar\\w*|kr\\w*|bhej\\w*)\\b`),
  rx(`^\\W*(?:please |pls )?no\\s+(?:more\\s+|further\\s+)?${MSG}(?:\\s+(?:please|pls|plz|to me|again))?\\W*$`),
  rx(`^(?!.*\\b(?:want|deliver\\w*|chahiye|bhej\\w*|send|bring)\\b).*\\bcancel\\w*\\s+(?:(?:all|these|the|this|your|ur|my)\\s+){0,2}${MSG}`),
  rx(`\\b(?:nahi|nahin|nhi|na|mat)\\s+(?:bhejo|bhejna|karo|karna|chahiye)\\s+(?:koi\\s+)?${MSG}`),
  rx(`\\bbas\\s+karo?\\b.{0,12}${MSG}`),
  rx(`(?:रोक|बंद कर)\\S*(?:\\s+(?:दो|दीजिए|करो))?\\s+(?:ये |यह |अब )*${MSG}`),
  rx(
    '\\b(?:msg|message|messages|sms|whatsapp)\\b.{0,20}\\b(?:pann?a?dh?in?ga|pann?a?dh?e|anu?ppa?dh?(?:ee?|i)n?ga|anu?ppa?dh?e|podadh?ee?nga|vend?a+m|venam)\\b',
  ),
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
  rx('(?<!house |flat |ghar ka )\\b(?:number|no|nambar)\\b.{0,14}\\b(?:hata|delete|nikal)\\s*(?:do|dijiye|dena|den|de|o|kar\\w*)\\b'),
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
/** "Don't message, just call me": they do want to be contacted, by a person. */
const CALL_INSTEAD = rx(
  "(?<!don'?t |dont |not |never |or |nor |and |mat )\\b(?:(?:just|only|please|pls|instead)\\s+)?call me\\b|\\b(?:sirf|bas)\\s+(?:call|phone)\\s+kar|(?:\\bmat\\b|\\bna\\b|\\bnahi\\b|मत|नहीं)[^,.]{0,12}[,.]?\\s*(?<!\\b(?:na|mat|nahi|aur|ya|और|न)\\s+)(?:call|phone|fone|कॉल|फोन)\\s+(?:kar\\w*|kr\\w*|kijiye|करो|करना|कीजिए|कर\\s)|(?:வேண்டாம்|வேணாம்|அனுப்பாத\\S*)[,.\\s]+(?:கால்|போன்)\\s+(?:பண்ணுங்க|பண்ணு|செய்)",
);
/** Might mean "no more messages". Too costly to guess either way, so the agent asks. */
const STOP_MAYBE = [
  rx('^\\W*(?:please\\s+|pls\\s+)?no more(?:\\s+(?:of\\s+)?(?:these|this|it|that))?(?:\\s+(?:please|pls|plz|thanks|thank you|ok|bro))*\\W*$'),
  rx(
    '(?:எதுவும்|எதுவுமே|ஒண்ணும்|ஒன்னும்|ஒன்றும்)\\s*(?:அனுப்ப\\s*(?:வேண்டா|வேணா)\\S*|அனுப்பாத\\S*|அனுப்பாதீ\\S*)|\\b(?:edhuvum|ethuvum|onnum)\\s+(?:anup\\w*|vendam|venam)',
  ),
  rx(`\\b(?:roz roz|roz|daily|every ?day|baar baar|bar bar|itne|kitne|too many|so many)\\b.{0,12}${MSG}|(?:रोज|बार बार|इतने|कितने).{0,12}${MSG}`),
  rx(
    "\\bleave me alone\\b|(?:don'?t|do not|stop)\\s+(?:\\w+\\s+)?(?:disturb|bother|harass|trouble|spam|annoy)\\w*|\\b(?:block|report)(?:ing)?\\s+(?:you|u|me|this|your number)\\b|(?:don'?t|\\bdnt|do not|never)\\s+send\\s+(?:me\\s+)?(?:anything|any\\s?more)\\b(?!\\s+(?:today|tomorrow|before|until|till|now|on|to))|\\b(?:kuch|kuchh)\\s+(?:bhi\\s+)?(?:mat|na)\\s+bhej\\w*|^\\s*(?:end|quit)\\s*[.!]*\\s*$|\\bspam(?:ming|mers?)?\\b",
  ),
  rx(
    "(?:don'?t|do not|never)\\s+(?:ever\\s+)?call\\b(?!.{0,16}(?:before|until|till))|\\b(?:call|phone|disturb)\\s+(?:mat|na)\\s+(?:kar\\w*|kijiye)\\b|\\bblock kar",
  ),
  rx('(?:डिस्टर्ब|कॉल|फोन)\\s*(?:मत|न|ना)\\s*(?:कर|कीजिए)|ब्लॉक कर'),
  rx('தொந்தரவு|டிஸ்டர்ப்|பிளாக் பண்ண'),
];
const THUMBS_UP = /^[\s\p{P}]*(?:👍|👌|✅|☑|💯|🆗)[\s\p{P}\p{Emoji_Modifier}\uFE0F👍👌✅💯🙏😊🙂]*$/u,
  THUMBS_DOWN = /^[\s\p{P}]*(?:👎|❌)[\s\p{P}\p{Emoji_Modifier}\uFE0F👎❌]*$/u;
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
  'pareshan mat',
  'tang mat',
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
  'परेशान मत',
  'तंग मत',
  'दिमाग मत',
  'दिमाग खराब',
  'भाड़ में',
  'निकम्मे',
  'घटिया',
  'பயனற்ற',
  'முட்டாள்',
  'தொல்லை',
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
  'thollai',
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
];
/** "I never said I don't want it", "நான் வேண்டாம்னு சொல்லவே இல்ல": the courier wrote it, the customer denies it. */
const NEVER_SAID = [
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
    '(?:வேண்டா|வேணா|ரிஜெக்ட்|ரத்து|கேன்சல்|மறுக்|மறுத்|ரிட்டர்ன்)\\S*(?:\\s*(?:னு|ன்னு|என்று|என))?\\s*(?:நான்\\s*)?(?:சொல்ல|பண்ண|செய்ய|போட)(?:வே\\s*இல்ல\\S*|வில்லை|லை|ல)(?![\\p{L}\\p{M}])|மறுக்க(?:வே\\s*இல்ல\\S*|வில்லை|லை|ல)(?![\\p{L}\\p{M}])',
  ),
  rx('\\b(?:vendam|venam|venaam|reject|cancel|return)\\s*(?:nu|nnu|endru)?\\s*(?:naan\\s+)?(?:solla|panna|seiya)(?:ve\\s*ill\\w*|l[ae]|vill?ai)\\b'),
];
/** "I have a function tomorrow", "kal shaadi hai": a day that does not suit them, not the day they want. */
const BUSY = rx(
  "\\b(?:function|wedding|marriage|sha+di|exam|interview|busy|travel+ing|out of (?:station|town|city)|not (?:at |be |be at )?(?:home|available)|won'?t be (?:at )?(?:home|there|available))\\b|शादी|फंक्शन|व्यस्त|बिजी|கல்யாண|ஃபங்ஷன்|பங்ஷன்|விசேஷ|பிஸி|வெளியூர்|(?:ghar|घर)\\s+(?:pe|par|पर|पे)\\s+(?:nahi|nahin|nhi|नहीं)\\s+(?:hu|hun|hoon|rahu\\w*|rahenge|रहूं\\S*|रहेंगे|हूं)",
);
const BUSY_DAY = rx(
  '(?<![\\p{L}\\p{M}])(?:(?:on )?that day|us din|उस दिन|அன்னைக்கு|அன்று|tomorrow|tmrw|tmr|tmw|kal|कल|naalai\\w*|nalaik\\w*|today|aaj|आज|parso|parson|परसों|day after tomorrow)(?![\\p{L}\\p{M}])|நாளை\\S*|நாளைக்கு|இன்னைக்கு|இன்று',
);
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
  rx('(?:ரத்து|கேன்சல்|திருப்பி|ரிட்டர்ன்)\\s*(?:அனுப்ப|செய்ய|பண்ண)?\\s*(?:\\S*ாதீர்கள்|வேண்டாம்|வில்லை|செய்யவில்லை|ல)'),
];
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
  rx('ஆர்டர\\S*\\s*(?:எதுவும்\\s*|எதுவுமே\\s*|ஒண்ணும்\\s*)?(?:செய்ய|பண்ண|போட)(?:வில்லை|வே இல்லை|லை|ல)|(?:வாங்க|கேட்க)(?:வே இல்லை|வேயில்லை)'),
  rx('order\\s*(?:pannala|pannale|panala|podala|seiyala)'),
];
const MISSED = [
  rx(
    "\\b(?:no ?one|nobody|no body|none|we|i|he|she)\\s+(?:was|were|wasn'?t|weren'?t)\\s+(?:not\\s+)?(?:there|at (?:home|the house|my place|office)|home|available|in|around|reachable|in town)\\b(?! (?:all|whole))|\\b(?:was|were)\\s+(?:out|away|asleep|sleeping|travell?ing|driving|busy|in (?:a |the )?(?:meeting|office|hospital|class|bath\\w*|shower|train|metro|temple))\\b",
  ),
  rx(
    "\\b(?:could|did|can|would)\\s*(?:not|n'?t|nt)\\s+(?:be able to\\s+)?(?:pick|answer|attend|take|hear|open|see|reach)\\b(?:\\s+(?:up|it|the|ur|your|his|any|my|call|calls|phone|door|bell)){0,4}|\\bmissed\\s+(?:the |your |ur |his |a |that )?(?:call|calls|delivery|courier|it)\\b",
  ),
  rx(
    '\\b(?:phone|mobile|cell)\\s+(?:was|is|were)?\\s*(?:on )?(?:silent|switched off|switch off|dead|off|not with me|not working|not reachable)\\b|\\bno (?:network|signal)\\b',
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
const RTO = [
  rx("(?:don'?t|do not|no longer|not)\\s+(?:want|need|require|interested|accept)\\w*(?!\\s+to\\s+(?:pay|talk|wait|miss|give|use))"),
  rx('\\bnot interested\\b'),
  rx('(?:zarurat|zaroorat|jarurat|jaroorat|jrurat)\\s*(?:hi\\s*)?(?:nahi|nahin|nhi)|(?:ज[़]?रूरत)\\s*(?:ही\\s*)?नहीं'),
  rx('தேவைப்பட(?:ாது|ல|வில்லை|ாத)'),
  rx('\\bcancel\\w*'),
  rx('\\breturn(?: it| this| the| kar| karo|ing)?\\b'),
  rx('\\b(?:send|take) (?:it |this )?back\\b'),
  rx('\\b(?:lauta|louta|lota|wapis|vapas|wapas) (?:do|dena|dijiye|de)\\b|(?:लौटा|वापिस)|\\btake it back\\b'),
  rx('\\brefus(?:e|ing)\\b'),
  rx('\\breject\\b'),
  rx('\\bstop (?:the |this |my )?(?:delivery|order|parcel)'),
  rx('(?:nahi|nahin|nhi)\\s*(?:chahiye|chaiye|chahie|chaheye|lena|lunga|lungi|chahta|chahti)'),
  rx('(?:chahiye|chaiye|lena)\\s*(?:(?:hi|bhi)\\s*)?(?:nahi|nahin|nhi)'),
  rx('mat\\s*(?:bhejo|bhejna|lao|lana)'),
  rx('wapas\\s*(?:le|bhej|kar|kr)|(?:vapas|vapis|wapis)\\s*(?:le|bhej|kar)'),
  rx('नहीं\\s*(?:चाहिए|लेना|लूंगा|लूंगी|चाहता|चाहती)|(?:चाहिए|लेना)\\s*(?:(?:ही|भी)\\s*)?नहीं'),
  rx('रद्द|कैंसिल|रिटर्न|मत\\s*(?:भेजो|भेजना|लाओ)|(?:ऑर्डर|डिलीवरी|पार्सल)\\s*(?:को\\s*)?(?:बंद|रोक)\\s*(?:कर|दो|दीजिए)'),
  rx('\\b(?:order|delivery|parcel)\\s+(?:ko\\s+)?(?:band|rok|roko)\\s*(?:kar\\w*|do\\b|dijiye)'),
  rx('(?:ஆர்டர|டெலிவரி|பார்சல)\\S*\\s+(?:நிறுத்து|ஸ்டாப் பண்ணு)(?!\\S*ாத)'),
  rx('वापस\\s*(?:ले|भेज|कर)'),
  rx('வேண்டாம்|வேணாம்|ரத்து|கேன்சல்|திருப்பி\\s*(?:அனுப்ப|எடு|கொண்டு)|ரிட்டர்ன்|தேவையில்ல|தேவை\\s*இல்ல'),
  rx('\\b(?:vendam|venam|venda|thevai illa|thevaiyillai)\\b'),
];
const TA_APP = '(?:யூபிஐ|யுபிஐ|ஜி\\s*பே|கூகுள்\\s*பே|(?:ஃபோன்|போன்)\\s*பே(?!ச)|பேடிஎம்|பேடியம்)';
const DONT_KNOW = rx(
  "\\b(?:i )?(?:don'?t|do not|dont|dnt) know\\b(?! (?:him|her|them|this person|any|who|how to|english|hindi|tamil|the pin|pin))|\\b(?:no idea|no clue|idk|dunno)\\b|\\b(?:pata|pta|patah|maloom|malum)\\s+(?:nahi|nahin|nhi|ni)\\b(?!\\s+(?:sahi|galat|theek|thik|mila|likha))|(?:पता|मालूम)\\s*नहीं(?!\\s*(?:सही|मिला|लिखा))|தெரியல|தெரியாது|தெரியவில்லை|\\b(?:theriyala|theriyathu|theriyadhu|theriyale)\\b",
);
const F: Record<string, RegExp[]> = {
  dont_know: [DONT_KNOW],
  want: [
    rx('\\b(?:i|we|still|yes)\\s*(?:do\\s*)?(?:want|need)\\b(?! (?:to (?:cancel|return|talk|speak)))'),
    rx(
      '\\b(?:deliver|redeliver|re-deliver|send it|send again|try again|bring it|please come|come again|reschedule)\\w*\\b(?!\\s+(?:boy|guy|man|men|person|agent|partner|service|executive|wal[aei]|team|staff|company|attempt|charges?)\\b)',
    ),
    rx('(?<!nahi |nahin |nhi )\\b(?:chahiye|chaiye|bhej do|bhejo|bhej dijiye|bhejna|bhej dena|aa jao|aa jaiye|aana|dobara|phir se)\\b'),
    rx('(?<!नहीं )(?:चाहिए|भेज दीजिए|भेज दो|भेजो|भेजिए|भेजना|आ जाइए|आ जाओ|आइए|दोबारा|फिर से)'),
    rx('வேண்டும்|வேணும்|அனுப்பு|அனுப்புங்கள்|வாருங்கள்|வாங்க|கொண்டு வா|மீண்டும்'),
    rx('\\b(?:venum|vaanga|vanga|anuppunga|kondu vaanga)\\b'),
  ],
  prepaid: [
    rx('\\bonline\\s*(?:la|le|aa|a|ah)?\\s*(?:kat\\w*|pan\\w*|kudu\\w*|sel\\w*)|\\blink\\s*(?:anup\\w*|kudu\\w*|podu\\w*)'),
    rx('^\\W*(?:online|link|upi)(?: (?:please|pls|karo|se|payment|hi))?\\W*$'),
    rx('\\b(?:pay|payment|paying)\\b.{0,14}\\b(?:online|upi|link|card|now|digitally|gpay|phonepe|paytm)\\b'),
    rx('\\bonline\\b.{0,12}(?:pay|payment|kar|de|transfer)'),
    rx(
      '\\b(?:upi|gpay|g pay|google pay|phone ?pe(?!\\s+(?:baat|call|bat[ao]\\w*|bol\\w*|msg|message|mat))|paytm|prepaid|pre-paid|net ?banking|qr code|qr)\\b',
    ),
    rx('\\b(?:payment|pay)\\s*link\\b|\\blink\\s*(?:bhej|send|do\\b|dedo)|\\bsend\\b.{0,10}\\blink\\b'),
    rx('\\b(?:debit|credit) card\\b|\\bby card\\b|\\bcard se\\b'),
    rx('ऑनलाइन|यूपीआई|लिंक\\s*(?:भेज|दे)|पेमेंट लिंक|गूगल\\s*पे|फोन\\s*पे(?!\\s*(?:बात|कॉल|बता|बोल|मैसेज))|जी\\s*पे(?![\\p{L}\\p{M}])|पेटीएम|कार्ड से'),
    rx(`ஆன்லைன|லிங்க|${TA_APP}|கார்டு`),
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
      "(?:don'?t|do not|won'?t|will not|cannot|can'?t|not)\\s+(?:want\\s+to\\s+|like\\s+to\\s+|wish\\s+to\\s+|be able to\\s+)?(?:pay|use|do|trust|have)\\s.{0,12}(?:online|upi|link|gpay|card|prepaid)",
    ),
    rx('\\b(?:online|upi|prepaid|link|gpay)\\b.{0,16}\\b(?:nahi|nahin|nhi|mat|not)\\b(?!\\s*tha)'),
    rx('(?:ऑनलाइन|यूपीआई|लिंक|गूगल\\s*पे|फोन\\s*पे|पेटीएम).{0,16}(?:नहीं|मत)'),
    rx(`(?:ஆன்லைன|லிங்க|${TA_APP})\\S*.{0,20}(?:வேண்டாம்|வேணாம்|முடியாது|மாட்டேன்|இல்லை|இல்ல)`),
  ],
  no_cash: [
    rx('\\b(?:cash|paise|paisa)\\s+(?:ready|available|ghar pe|paas)\\s+(?:nahi|nahin|nhi|not)\\b|(?:नकद|कैश|पैसे|पैसा)\\s*(?:तैयार|रेडी|पास)\\s*नहीं'),
    rx('\\b(?:kaasu|cash|panam)\\s+(?:illa|illai|ila)\\b'),
    rx("(?:didn'?t|did not|don'?t|do not|no|not)\\s+(?:have\\s+)?(?:enough\\s+|any\\s+|the\\s+)?(?:cash|change|money)"),
    rx('(?:cash|paise|paisa)\\s*(?:nahi|nahin|nhi)'),
    rx('(?:नकद|कैश|पैसे|पैसा)\\s*नहीं'),
    rx('(?:பணம்|கேஷ்|காசு)\\s*(?:இல்லை|இல்ல)'),
    rx('(?:panam|cash|kaasu)\\s*(?:illa|illai)'),
  ],
  cash: [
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
    rx('(?<!pehle )\\b(?:mujhe call|call karo|call kijiye|phone karo|baat karni|baat karao|baat karwao|baat karna)\\b(?!.{0,12}pehle)'),
    rx('(?<!पहले )(?:मुझे कॉल|कॉल करो|कॉल कीजिए|फोन करो|बात कर(?:नी|ाओ|वाओ|ना|वाइए|ाइए|वा दीजिए|ा दीजिए))|मैनेजर|अधिकारी|कस्टमर केयर'),
    rx('(?:அழையுங்கள்|கால் பண்ணுங்க|போன் பண்ணுங்க|பேச வேண்டும்|பேசணும்|மேனேஜர்)'),
  ],
  who: [
    rx(
      '\\bwho (?:is this|are you|r u|is it)\\b|\\bare you (?:a )?(?:real|bot|robot|genuine|human)\\b|\\bis this (?:a )?(?:scam|fraud|fake|genuine|real|spam|bot)\\b|\\bscam\\b|\\bfraud\\b',
    ),
    rx('\\bkaun (?:ho|hai|hain|bol|baat)\\b|\\baap kaun\\b|\\btum kaun\\b'),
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
    rx('\\b(?:no ?one|nobody|no body|never|not)\\s+(?:even\\s+)?(?:came|come|called|call|visited|showed|attempted)\\b'),
    rx("\\b(?:didn'?t|did not)\\s+(?:even\\s+)?(?:come|call|ring|visit|attempt|deliver)\\b"),
    rx('\\bfake (?:attempt|remark|update|status)\\b|\\blying\\b|\\bjhoot\\w*\\b|\\bi was (?:at )?home\\b|\\bwas (?:at )?home (?:all|whole)\\b'),
    rx(
      '\\bkoi (?:bhi )?(?:nahi|nahin|nhi) aaya\\b|\\baaya hi nahi\\b|\\bcall (?:hi )?(?:nahi|nahin|nhi)\\s*(?:aaya|kiya|ki)\\b|\\bghar (?:pe|par) hi th',
    ),
    rx(
      '\\b(?:message|msg|call|otp|sms|phone)\\s+(?:hi\\s+|to\\s+|toh\\s+)?(?:nahi|nahin|nhi)\\s+(?:mila|mili|aaya|aayi|aya)\\b|(?:मैसेज|संदेश|कॉल|फोन|ओटीपी)\\s*(?:ही |तो )?नहीं\\s*(?:मिला|मिली|आया|आई)',
    ),
    rx('कोई (?:भी )?नहीं आया|आया ही नहीं|कॉल (?:ही )?नहीं|झूठ|घर पर ही था'),
    rx(
      'யாரும் (?:வரவில்லை|வரல|வரலை)|(?:வரவே|வந்தே|வந்ததே)\\s*இல்ல[ைீ]?\\S*|(?:பையன்|பாய்|கூரியர்|டெலிவரி|ஆள்)\\S*[^,.!?]{0,14}வர(?:வில்லை|லை|ல)(?![\\p{L}\\p{M}])|பொய்|yaarum varala|\\bvarave ill\\w*',
    ),
  ],
  later: [
    DONT_KNOW,
    rx(
      '\\b(?:tell|inform|update|reply|confirm|let) (?:you|u)? ?(?:know )?later\\b|\\blet (?:you|u) know\\b|\\bwill (?:tell|inform|check|confirm)\\b|\\bnot sure\\b|\\blet me (?:check|ask|think)\\b|\\b(?:wait|busy (?:now|right now))\\b|^\\W*later\\W*$|\\bmaybe later\\b|\\bnot now\\b',
    ),
    rx('\\bbaad\\s?(?:me|mein)\\b|\\b(?:batata|batati|bataunga|bataungi|bata dunga|puch ke|puchh? kar|pooch ke|soch ke|sochke|ruko|abhi busy)\\b'),
    rx('बाद में|बताता|बताती|बताऊं|पूछ कर|पूछकर|सोच|रुको|अभी व्यस्त'),
    rx('பிறகு சொல்|அப்புறம்|பின்னர்|யோசி|கேட்டு சொல்|பொறு|apram|apuram|solren'),
  ],
  wrong_person: [
    rx(
      "\\bwrong (?:number|person|no\\b)|\\bnot the right person\\b|\\b(?:number|phone) (?:is )?(?:not|wrong)|\\bi don'?t know (?:him|her|them|this person|any)\\b|\\bno (?:one|person) (?:by|of|with) (?:this|that) name\\b|\\bi am not (?:the |mr|mrs|ms)",
    ),
    rx('\\bgalat (?:number|aadmi)\\b|\\bwrong no\\b|\\bnumber galat\\b|\\bis naam ka koi\\b'),
    rx('गलत (?:नंबर|आदमी)|रॉन्ग नंबर|इस नाम का कोई'),
    rx('ராங்\\s*நம்பர்|தவறான (?:எண்|நம்பர்)|தப்பான நம்பர்|wrong number'),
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
    rx(
      '\\b(?:same|correct|right|sahi|wahi) (?:address|pata)\\b(?!\\s*(?:is|hai|:))|\\bno change in address\\b|\\b(?:nothing|no need) to change\\b|\\bkuch(?:h)? (?:bhi )?(?:change|badal\\w*) (?:nahi|nahin|nhi|mat)\\b',
    ),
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
    rx('(?:house|ghar|makan|flat).{0,10}(?:no|number).{0,14}(?:missing|galat|wrong|chhoot)'),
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
      "\\bno (?:such )?landmark\\b|\\blandmark\\b.{0,8}\\b(?:nahi|nahin|nhi|none|no)\\b|\\bnothing (?:near|nearby)\\b|\\b(?:don'?t|do not) (?:know|have).{0,12}landmark|(?:लैंडमार्क|निशानी).{0,8}नहीं|कोई लैंडमार्क नहीं|லேண்ட்மார்க்\\S*.{0,8}இல்லை",
    ),
  ],
  offtopic: [
    rx(
      '\\b(?:cricket|match|score|ipl|weather|movie|song|joke|recommend|suggest|election|news|horoscope|recipe|hiring|vacanc\\w*|job (?:opening|offer|hai|chahiye|milega)|(?:gold|silver|petrol|diesel|sona|sone ka) (?:price|rate|ka rate|ka bhav|bhav|vilai|daam)|bitcoin|crypto|stock market|share market|lottery)\\b|\\bphone batao\\b',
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
const NEUTRAL_NO = /\bno (?:problem|issue|issues|worries)\b|\bkoi baat nahi\b|कोई बात नहीं|பரவாயில்லை|பிரச்சனை இல்லை/gu;

/** "I don't understand Hindi", "hindi nahi aati": the one language they do not want. */
const NOT_LANG_BEFORE = /(?:don'?t|do not|dont|dnt|not|can'?t|cannot|cant|no)\s+(?:\w+\s+){0,3}$/u,
  NOT_LANG_AFTER =
    /^\s*(?:(?:me|mein|mai|bhi|samajh|bolna|padhna|में|समझ|मुझे|மொழி)\s+)*(?:nahi|nahin|nhi|not|mat|नहीं|मत|theriyathu|theriyadhu|theriyala|புரிய|தெரிய|வேண்டா|வேணா)/u;
const ASK_LANG: [RegExp, Lang][] = [
  [rx('\\b(?:in |speak |use |write )?english\\b(?:.{0,10}(?:please|pls|me|mein|only))?|अंग्रेजी|ஆங்கில'), 'en'],
  [rx('\\bhindi\\b|हिंदी|हिन्दी'), 'hi'],
  [rx('\\btamil\\b|தமிழ்'), 'ta'],
];

export function understandRules(raw: string, now: number, base: string | null = null): Nlu {
  const flags = new Set<Flag>();
  let full = norm(raw);
  full = full.replace(/\bnon[\s-]*stop(?!\p{L})/gu, 'always'); // "your boy is non stop calling me"
  const lang = detectLang(raw);
  const n: Nlu = { flags, yes: false, no: false, date: null, slot: null, far: false, flexible: false, lang, askLang: null, source: 'rules' };
  if (isPlainStop(full) || (STOP_MSG.some((r) => r.test(full)) && !CALL_INSTEAD.test(full))) {
    flags.add('stop');
    return n;
  }

  let t = full.replace(NEUTRAL_NO, ' ');
  if (THUMBS_UP.test(clean(raw))) {
    n.yes = true;
    return n;
  }
  if (THUMBS_DOWN.test(clean(raw))) {
    n.no = true;
    return n;
  }
  if (ABUSE.test(t)) flags.add('abuse');
  for (const re of STOP_MAYBE)
    if (re.test(full)) {
      flags.add('stop_maybe');
      t = t.replace(re, ' ');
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
  t = w.rest;
  // Without a time of day or "deliver", a day next to "function" or "busy" is a day to stay away from.
  const day = full.match(BUSY_DAY);
  if (day && BUSY.test(full) && !n.slot && !PAST.test(full) && !/deliver|bhej|send|come|aa(?:na|o|jao)\b|भेज|डिलीवर|அனுப்பு|கொண்டு/u.test(full)) {
    flags.add('busy');
    n.avoid = parseWhen(day[0], now, base).date;
    n.date = null; // "that day": the engine knows which one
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
  const rtoText = paymentNo ? F.no_prepaid!.reduce((x, r) => x.replace(r, ' '), t) : t;
  if (RTO.some((r) => r.test(NO_TO_CASH.reduce((x, r) => x.replace(r, ' '), rtoText)))) flags.add('rto');
  if (DONT_DELIVER.test(full)) flags.add('rto');
  for (const [k, res] of Object.entries(F))
    if (res.some((r) => r.test(k === 'who' || k === 'complaint' || k === 'status' || k === 'human' || k === 'received' ? full : t2)))
      flags.add(k as Flag);
  if (GOT_MESSAGE.test(full)) flags.delete('received');
  if (
    /(?:\bnot|n't|\bnever|\byet to)\s+(?:\w+\s+)?(?:receiv|got|get|collect|deliver)|(?:nahi|nahin|nhi)\s*(?:mila|mili|aaya)|नहीं\s*(?:मिला|मिली|आया)|கிடைக்கவில்லை|கிடைக்கல/iu.test(
      full,
    )
  )
    flags.delete('received');
  if (flags.has('no_prepaid')) flags.delete('prepaid');
  if (flags.has('no_cash')) flags.delete('cash');
  if (flags.has('address_ok')) flags.delete('address_bad');
  if (flags.has('paid')) flags.delete('prepaid');

  if (flags.has('abuse') && flags.has('want') && !F.want!.some((r) => r.test(t2.replace(/\bdelivery\b|டெலிவரி/gu, ' ')))) flags.delete('want');
  if (flags.has('offtopic') && !n.slot && !flags.has('want')) n.date = null; // "how is the weather today"
  if (flags.has('rto') && WAPAS_SEND.test(t2) && !/dobara|phir se|दोबारा|फिर से|மீண்டும்/iu.test(t2)) flags.delete('want');

  n.unsure = /(?<!\d)\d{1,2}(?!\d)/.test(t) || /\b(?:wait|hold on|hang on|ruk\w*|instead)\b|रुक|ठहर|இருங்க|பொறுங்க/u.test(t);
  const neg = YES_NEG.test(t);
  n.yes = !neg && YES_RE.test(t);
  n.no =
    neg ||
    NO_RE.test(
      t.replace(
        new RegExp(
          RTO.concat(NOT_ORDERED, F.no_prepaid!, F.no_cash!, F.complaint!, F.no_landmark!, F.dont_know!, F.address_ok!, F.address_bad!)
            .map((r) => r.source)
            .join('|'),
          'giu',
        ),
        ' ',
      ),
    );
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
  if (Boolean(n.date) !== Boolean(n.slot) && n.unknown && [...f].every((x) => x === 'want' || x === 'greeting' || x === 'thanks')) return false; // half an answer, and words nobody could place
  // One phrase we know among five words we do not: "ya i refused. it came too late, already bought from a shop" is no plain yes.
  const plain = CLEAR.some((x) => f.has(x)) || Boolean(n.date && n.slot);
  return count <= 14 && (plain || (n.unknown ?? 0) < 5);
}

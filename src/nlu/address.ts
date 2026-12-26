import { isKnown } from './common.ts';
import { clean, norm, words } from './text.ts';
import { parseWhen } from './when.ts';

/**
 * Addresses are parsed here, locally, and never sent to an LLM (client's legal constraint).
 * What the parser cannot find, the agent asks for one field at a time.
 */
export type AddressParts = {
  line1?: string;
  landmark?: string;
  pincode?: string;
  badPincode?: string;
  city?: string;
  rest: string;
  /** "400013 is wrong", without the right one. */ pinWrong?: boolean;
  /** "Please add a landmark", without saying which. */ wantsLandmark?: boolean;
};

export const CITY_BY_PIN: Record<string, string> = {
  '400': 'Mumbai',
  '110': 'Delhi',
  '560': 'Bengaluru',
  '302': 'Jaipur',
  '411': 'Pune',
  '641': 'Coimbatore',
  '226': 'Lucknow',
  '500': 'Hyderabad',
  '600': 'Chennai',
  '800': 'Patna',
};
const CITY_RE =
  /^(?:mumbai|bombay|(?:new )?delhi|bengaluru|bangalore|jaipur|pune|coimbatore|kovai|lucknow|hyderabad|chennai|patna|मुंबई|दिल्ली|नई दिल्ली|बेंगलुरु|जयपुर|पुणे|लखनऊ|हैदराबाद|चेन्नई|पटना|சென்னை|கோயம்புத்தூர்|கோவை|மும்பை|பெங்களூரு)$/iu;
const STATE_RE = /^(?:india|maharashtra|karnataka|rajasthan|tamil ?nadu|telangana|bihar|uttar pradesh|up|u\.p\.?|भारत|तमिलनाडु|தமிழ்நாடு)$/iu;

const PIN_WORD = '(?:pin\\s*-?\\s*codes?|pincodes?|pin|zip\\s*code|zip|postal code|पिन\\s*कोड|पिन|பின்\\s*கோடு|பின்கோடு|பின்|அஞ்சல் குறியீடு)';
const PIN_KEYED = new RegExp(
  `(?<![\\p{L}])${PIN_WORD}(?:\\s*(?:is|hai|है|no\\.?|number|:|-|=|should be|to|ko|correct|sahi))*\\s*[:\\-]?\\s*(\\d[\\d ]{1,8}\\d)(?!\\d)`,
  'iu',
);
const PIN_BARE = /(?<![\d+/-])([1-9]\d{2}\s?\d{3})(?!\s?\d)/u;
const PIN_ALL = /(?<![\d+/-])[1-9]\d{2}\s?\d{3}(?!\s?\d)/gu;
/** "400013 nahi 400021", "not 400013", "400013 is wrong": the customer rules this pincode out. */
const PIN_NO_AFTER =
  /^\s*(?:(?:is|was|hai|है|to|तो|wala|वाला|ye|yeh)\s+)?(?:nahi|nahin|nhi|(?<=(?:is|was)\s+)not(?!\s*(?:\d|pin))|wrong|incorrect|galat|old|purana|नहीं|गलत|पुराना|இல்ல\S*|தப்ப?ு?\S*|தவறு|illai?|thappu)(?![\p{L}\p{M}])(?:\s*(?:hai|है|tha|था))?/iu;
const PIN_NO_BEFORE =
  /(?:\bnot|\binstead of|\bwas|\bgalat|\bwrong|\bold|\bpurana|गलत|पुराना|தப்பான|பழைய)\s*(?:pin\s*code|pincode|pin|पिन\s*कोड|पिनकोड|पिन|பின்\s*கோடு)?\s*$/iu;
const PIN_SHORT_END = /(?:^|[,\s-])(0\d{5}|\d{3}\s\d{2}|\d{4,5}|\d{7,8})(?=\s*(?:hai|है)?\s*[.।]?\s*$)/iu;

const END = '(?=\\s*(?:[,;\\n]|(?<!(?<![\\p{L}])(?:st|dr|mr|mrs|smt|sr|jr))\\.(?:\\s|$)|।|$))'; // "opp. St. Thomas Church" does not end at "St."
/** What people call a landmark when they label one. */
const LM_WORD =
  '(?:land\\s*marks?|लैंडमार्क|लैण्डमार्क|लेंडमार्क|லேண்ட்\\s?மார்க்[\\p{L}\\p{M}]*|nisha+ni|निशानी|pehcha+n|पहचान|அடையாளம்|அடையாள(?:த்துக்கு|த்திற்கு|மாக|மா)|adaiyaa?lam|adayaa?lam)';
const LM_KEY = new RegExp(`(?<![\\p{L}])${LM_WORD}\\s*(?:is|hai|है|:|-)*\\s*([^,;\\n]+?)(?:\\s+(?:hai|है))?${END}`, 'iu');
const LM_PRE = new RegExp(
  `(?<![\\p{L}])(?:just\\s+)?(near(?:\\s*by| to)?|opposite(?: to)?|opp\\.?(?: to)?|behind|beside|next to|close to|adjacent to|in front of|above|नियर)\\s+(?:the\\s+)?([^,;\\n]+?)${END}`,
  'iu',
);
const LM_POST = new RegExp(
  `([^,;\\n।]+?)\\s+(ke?\\s+pa+s+|ke?\\s+sa+mne?y?|ke?\\s+(?:pe+|pi+)ch+h?e?y?|ke?\\s+ba+gal(?:\\s+me(?:in)?)?|ke?\\s+(?:nazdeek|najdeek|nazdik|najdik)|ke?\\s+side\\s+me(?:in)?|ke?\\s+(?:upa+r|uper|niche|neeche)|के\\s+(?:ऊपर|नीचे)|के\\s+पास|के\\s+सामने|के\\s+पीछे|के\\s+बगल(?:\\s+में)?|के\\s+नज[़]?दीक|அருகில்|அருகே|அருகாமையில்|எதிரில்|எதிரே|எதிர்ல|பின்னால்|பின்னாடி|பின்புறம்|பக்கத்தில்|பக்கத்துல|பக்கம்|(?:முன்னாடி|முன்னால்|கிட்ட|kitta)(?=\\s*(?:[,.;]|$|இருக்கு|தான்|irukku|dhaan))|pakkath?ula|pakkathil|pakkam|ethiril|ethirla|arugil)(?![\\p{L}\\p{M}])(?:\\s+(?:hai|है|wala|wali))?`,
  'iu',
);

const HOUSE_CUE =
  /(?<![\p{L}])(?:flat|house|plot|door|shop|room|block|tower|wing|floor|h\.?\s?no|d\.?\s?no|no\.|sector|street|st\.|road|rd\.?|lane|gali|gully|cross|main(?= (?:road|rd|st|street|gate|baza+r|market|chowk|cross)(?![\p{L}]))|\d+(?:st|nd|rd|th)? main|nagar|colony|society|apartments?|apts?|residency|residence|villa|bhavan|bhawan|niwas|enclave|layout|extension|extn|phase|stage|marg|chowk|vihar|puram|salai|theru|makan|ghar no|मकान|फ्लैट|प्लॉट|सेक्टर|गली|नगर|कॉलोनी|रोड|मार्ग|अपार्टमेंट|தெரு|நகர்|வீடு|சாலை|பிளாட்|எண்)(?![\p{L}\p{M}])/iu;
const HOUSE_NO = /(?<![\p{L}\p{N}])(?:[A-Za-z]{0,3}[-/ ]?\d{1,5}(?:[-/]?[A-Za-z0-9]{1,4})?)(?![\p{N}])/u;
export const looksLikeAddress = (s: string) => {
  const c = clean(s);
  return HOUSE_CUE.test(c) || (/,/.test(c) && HOUSE_NO.test(c)) || LM_KEY.test(c);
};
/** "Vitthal Niwas, Kothrud": a building or an area, without a number. */
export const looksLikeName = (s: string) =>
  HOUSE_CUE.test(s) ||
  /(?<![\p{L}\p{M}])(?:निवास|भवन|सदन|कुंज|विला|हाइट्स|रेसिडेंसी|टावर|टॉवर|अपार्टमेंट|सोसायटी|सोसाइटी|चॉल|वाड़ी|वाडी|मोहल्ला|पेठ|இல்லம்|நிவாஸ்|பவன்|டவர்ஸ்|அபார்ட்மெண்ட்)(?![\p{L}\p{M}])/u.test(
    norm(s),
  ) ||
  /\b(?:sadan|kunj|heights|towers?|chawl|wadi|mohalla|peth|illam)\b/i.test(s);
/** "No landmark as such", "லேண்ட்மார்க் எதுவும் இல்ல" */
export const NO_LANDMARK =
  /\b(?:no|not any|without(?: any)?)\s+(?:such\s+|any\s+|nearby\s+|specific\s+|big\s+)?landmarks?\b(?:\s+(?:as such|nearby|near ?by|here|there|to (?:tell|give|mention)))*|\blandmark\s+(?:(?:mattum|edhuvum|ethuvum|onnum|dhaan|nu)\s+)*(?:illai?|ille|kidaiy\w+)\b|\blandmark\s+(?:(?:koi|kuch|kuchh|to|toh|as such|aisa|khaas|khas|hi|bas)\s+)*(?:nahi|nahin|nhi|none|nothing)\b(?!\s+(?:likh|di[ay]|bata|daa?l|bol))(?:\s+hai\b)?|\bkoi\s+(?:khaas\s+|khas\s+)?landmark\s+(?:nahi|nahin|nhi)\b(?:\s+hai\b)?|(?:कोई\s+)?(?:लैंडमार्क|निशानी)\s+(?:(?:कोई|कुछ|तो|ऐसा|खास)\s+)*नहीं(?!\s+(?:लिख|दि|बता|डाल|बोल))(?:\s+है)?|லேண்ட்மார்க்\S*\s+(?:(?:எதுவும்|ஒன்னும்|ஒன்றும்|எதுவுமே|அப்படி|மட்டும்|தான்)\s+)*(?:இல்ல(?:ை|ீங்க|ங்க)?|கிடையாது)/iu;
export const hasHouseNumber = (line1: string) => /\d/.test(line1);

/** "House no 27/B", "A-9", "घर नंबर 77": a house, but no street yet. */
export const isBareHouse = (s: string) =>
  /^(?:(?:my|the|mera|मेरा)\s+)?(?:(?:flat|house|door|plot|shop|room|h|d|makan|ghar(?: ka)?|मकान|फ्लैट|घर(?: का)?|प्लॉट|வீட்டு|வீடு|கதவு|பிளாட்)\s*\.?\s*)?(?:(?:no|number|num|nambar|नंबर|नं|எண்|நம்பர்)\.?\s*)?[:#-]?\s*[a-z]{0,2}[-/ ]?\d{1,5}(?:[-/]?[a-z0-9]{1,4}){0,3}$/iu.test(
    s.trim(),
  );
export const hasOwnNumber = (line1: string) => houseNumberIn(line1) !== undefined;
/** A house and where it is, so it can stand for a whole address. "Gate no 2" and "flat 6" cannot. */
export const isWhole = (line1: string) =>
  hasOwnNumber(line1) && !onlyFloor(line1) && (/,/.test(line1) || AREA_WORD.test(line1) || looksLikeName(line1.replace(/^\s*\S+\s*/u, '')));
const FLOOR =
  /(?<![\p{L}\p{M}\p{N}])(?:(?:\d{1,2}\s?(?:st|nd|rd|th)?|ground|first|second|third|fourth|fifth|sixth|seventh|eighth|ninth|tenth|top|last|pehli|pahli|dusri|doosri|teesri|tisri|chauthi|paanchvi|panchvi|पहली|दूसरी|तीसरी|चौथी|पांचवीं|पाँचवीं|முதல்|இரண்டாவது|ரெண்டாவது|மூன்றாவது|மூணாவது|நான்காவது|நாலாவது|ஐந்தாவது)\s+(?:floor|manzil|manjil|mala|maala|मंजिल|मंज़िल|माला|फ्लोर|மாடி|ஃப்ளோர்|தளம்)|(?:[a-h]\s+(?:wing|block|tower)|(?:wing|tower|block)\s+[a-h0-9]{1,2})|(?:ए|बी|सी|डी|ई|एफ)\s+(?:विंग|ब्लॉक|टावर|टॉवर)|(?:विंग|ब्लॉक|टावर|टॉवर)\s+(?:ए|बी|सी|डी|ई|एफ|\d{1,2})|(?:ஏ|பி|சி|டி|ஈ)\s+(?:விங்|பிளாக்|டவர்)|(?:விங்|பிளாக்|டவர்)\s+(?:ஏ|பி|சி|டி|ஈ|\d{1,2}))(?![\p{L}\p{M}\p{N}])/iu;
/** "We are in tower 4": a floor, a wing or a tower, and no other name or number. */
export const onlyFloor = (s: string) => {
  const rest = norm(s.replace(FLOOR, ' '));
  return FLOOR.test(s) && !/\d/.test(rest) && (rest.match(/[\p{L}\p{M}]+/gu) ?? []).every((w) => isKnown(w) || w.length < 3);
};
/** "Yes. Second floor": a detail that belongs behind the address they have just confirmed. */
export const floorIn = (s: string) => clean(s).match(FLOOR)?.[0] ?? null;

const COMPLAINT =
  /(?:wrong|incorrect|incomplete|missing|\bmissed|not correct|not (?:there|mentioned|written|given)|forgot|left out|galat|adhura|\bbh(?:oo?|u+)l\b|(?:chh?oo?t|chh?ut|reh|miss ho)\s+g[ay]|(?:nahi|nahin|nhi)\s+(?:tha|thi|likha|likhi|diya|dala)\b|गलत|अधूरा|छूट|भूल|रह गया|नहीं\s*(?:था|थी|लिखा|दिया|डाला)|தப்ப|தவறு|தவறான|\bthapp[au]\b|\bthavar(?:u|aana)\b|முழுமை|விடுபட்ட|விட்டு\s*(?:போ|ப்போ)|மறந்து)/iu;
const WAIT =
  /(?<!\d)\d{1,2}\s*(?:-\s*\d{1,2}\s*)?(?:mi?ns?|minutes?|se?cs?|seconds?|hours?|hrs?|ghant[ae]|मिनट|सेकंड|घंट[ाे]|நிமிஷம்|நிமிடம்|நிமிடங்கள்)(?![\p{L}\p{M}])/iu; // "give me 5 minutes, ok"
/** "the guard can call me on 98...": for the courier, but no part of the address. */
const PHONE_TALK =
  /(?:\b(?:call|phone|ring|contact|whatsapp|mobile|number|no)\b|कॉल|फोन|मोबाइल|போன்|கால்).{0,24}\d{5}|(?<!\d)[6-9]\d{4}\s?\d{5}(?!\d)/iu;
const MOVED = /\b(?:moved|shifted)\b|\bshift (?:ho|kar)|शिफ्ट (?:हो|कर)|மாறி(?:ட்ட|விட்ட)/iu; // "we moved to a new house." is not the new address
/** "... usse pehle koi ghar pe nahi hoga": about the day, not about the place. */
const NOBODY_HOME =
  /\b(?:koi|kuch|hum|main|nobody|no one|yaarum)\b.*\b(?:nahi|nahin|nhi|hoga|honge|rahega|rahenge|milega|home|there|illa\w*)\b|(?:कोई|हम|मैं)(?![\p{L}\p{M}]).*(?:नहीं|होगा|रहेगा|मिलेगा)|யாரும்.*(?:இருக்க|இல்ல)/iu;
const LM_TA = new RegExp(
  `(?:^|[,;\\n]\\s*)(?:(?:பக்கத்துல|பக்கத்தில்|அருகில்|எதிரில்|எதிரே|எதிர்ல|பின்னாடி|முன்னாடி)\\s+([^,;\\n]+?)(?:\\s+(?:இருக்கு|இருக்கிறது|உள்ளது))?|(?:pakkath?ula|pakkathil|arugil|ethirla|ethiril|edhirla|edhiril|pinnadi|munnadi)\\s+([^,;\\n]+?)\\s+(?:irukk?u|iruku))${END}`,
  'iu',
);
/** "paas mein Reliance Fresh hai": the place comes after the "near" word. */
const LM_HI = new RegExp(
  `(?:^|[,;\\n]\\s*)(?:(?:mere\\s+)?ghar\\s+ke\\s+|(?:मेरे\\s+)?घर\\s+के\\s+)?(?:pa+s|bagal|sa+mne|pe+che|pi+che|पास|बगल|सामने|पीछे)(?:\\s+(?:hi|ही))?(?:\\s+(?:me|mein|main|में))?\\s+(?!(?:me|mein|main|में|se|से|wal[aie]|cash|pais[ae]|money|change|nahi|वाल[ाेी]|कैश|पैस[ाे]|नकद|नहीं)(?![\\p{L}\\p{M}]))([^,;\\n]+?)(?<!nahi|nhi|नहीं)\\s+(?:hai|hain|h|है|हैं)${END}`,
  'iu',
);
/** "... Sitapur Road pe hai ghar", "... is my address": talk around the address. */
const TALK_END =
  /\s+(?:(?:pe|par|mein|me|main|में|पर|पे)(?:\s+(?:hi|to|mera|hamara|apna|ghar|makan|hai|hain|h|r[ae]ht[aei]|hu|hun|hoon|hum|ab|abhi|ही|घर|मकान|मेरा|हमारा|है|हैं|रहता|रहते|रहती|हूं|हूँ|हम|अब))+|is\s+(?:my|our|the)\s+(?:(?:new|correct|right|current|full)\s+)*(?:address|place|home|house|flat)|(?:mera|hamara|yahi|yeh?)\s+(?:(?:naya|sahi)\s+)?(?:ghar|address|pata)(?:\s+hai)?|(?:मेरा|हमारा|यही)\s+(?:(?:नया|सही)\s+)?(?:घर|पता)(?:\s+है)?)[\s.।]*$/iu;
/** "before 6 o'clock" and "two days ago" use the same Tamil word as "in front of"; "to my mother" the same as "near". */
const NOT_A_PLACE = (m: RegExpMatchArray) => {
  if (!/முன்னா/u.test(m[2]!)) return /^(?:என்|உங்க|நம்ம|en|unga)$/iu.test(m[1]!.trim());
  const w = parseWhen(m[1]!, Date.now());
  return Boolean(w.date || w.slot || w.far) || /(?:றதுக்கு|தற்கு|நாள்|நேரம்)$/u.test(m[1]!);
};
/** "landmark galat h, hanuman mandir ke paas": what follows the word "landmark" is a complaint, not a place. */
const NOT_A_LANDMARK =
  /^(?:(?:is|was|bhi|to|toh|भी|तो)\s+)*(?:galat|wrong|incorrect|missing|sahi|theek|thik|correct|right|nahi|nahin|nhi|not|change|badal\w*|गलत|ग़लत|सही|ठीक|नहीं|बदल\S*|தப்பு|தவறு\S*|சரி\S*|இல்ல\S*|thapp[au]|maa?th\w*|மாத்\S*|மாற்\S*)(?![\p{L}\p{M}])[^\d]{0,14}$/iu;
const isAfterPlace = (s: string) => {
  const m = s.match(LM_POST);
  return Boolean(m && !NOT_A_PLACE(m));
};
/** Names a place near the customer. The LLM must not see these either. */
export const mentionsPlace = (s: string) => {
  const c = clean(s);
  return LM_KEY.test(c) || LM_PRE.test(c) || LM_TA.test(c) || LM_HI.test(c) || isAfterPlace(c);
};
const UNIT_LABEL = /(?:no|number|नंबर|எண்)\.?\s*$/iu;
const ADDRESS_WORD = /(?:address|pin\s?code|पिन|பின்|\bpata\b|house|ghar|number|पता|घर|नंबर|முகவரி|வீட்டு|எண்|\bvee[dt]+u\b|\bmugavari\b|\bvilasam\b)/iu;
const LEAD =
  /^(?:\s|[:,.\-]|(?:sahi|sahii|correct|right|asli|सही|असली)\s+(?:wal[ai]|one|address|pata|वाला|पता|एड्रेस|अड्रेस)\s+(?:hai|is|h|है)(?![\p{L}\p{M}])|(?:சரியானது|சரியான\s+(?:அட்ரஸ்|முகவரி))(?![\p{L}\p{M}])|(?:(?:sahi|सही|correct|right|baa?ki|बाकी|bas|बस|ye|yeh|ये|यह|rest)\s+(?:hai|है|is|one|sab|सब)|baa?ki|बाकी|(?:bas|बस)(?!\s*(?:stop|stand|depot|adda|स्टॉप|स्टैंड|अड्डा|डिपो))|(?:hum|main|हम|मैं)(?=\s+(?:r[ae]ht|रहत))|just(?=\s+(?:the|my|a|it|add|change|update|near|opposite|opp|behind|beside|next|send|deliver|bring|put|write)\b)|oh|oops|hi|hello|hey|well|wait|no wait|ruko|रुको|today|aaj|(?:rehta|rehti|rehte|rahta|rahti|rahte)\s+(?:hu|hun|hoon|hai|hain|h)|(?:रहता|रहती|रहते)\s+(?:हूँ|हूं|हैं)|இருக்கு|இருக்கிறது|yes|no|ok(?:ay)?|sorry|likho|likh lo|likhiye|note (?:karo|kar lo|down)|लिखो|लिखिए|लिख लो|haan|nahi|ji|please|pls|actually|so|and|aur|the|my|mera|mere|हाँ|हां|नहीं|मेरा|माफ़? ?कीजिए|மன்னிக்கவும்|என்|ஆம்|இல்லை)(?![\p{L}\p{M}])|(?:it(?:'?s| is| should be| must be)|(?:the )?(?:correct|right|actual) one is|should be|(?:(?:my |our |the )?(?:new |current )?(?:place|home|house|flat|location)|i am|i'm|(?:we|i)(?: have|'ve)? (?:moved|shifted)|(?:we|i) (?:now )?(?:live|stay))(?: now)?(?: (?:is|at|in|to))+|(?:the |my |new |naya |sahi |correct |right |full |complete |poora |pura |delivery |updated )*(?:address|pata)(?: (?:is|hai|should be|ka|yeh hai|ye hai))*|(?:नया |सही |पूरा )*(?:पता|एड्रेस|अड्रेस|ऐड्रेस)(?: (?:है|यह है|ये है))?|(?:புதிய |புது |சரியான |முழு )*(?:முகவரி|அட்ரஸ்|அட்ரெஸ்|விலாசம்))(?![\p{L}\p{M}])|(?:(?:courier|delivery)\s*(?:wal[eo]n?|boy|guy|man|bhaiya|bhai)?\s*(?:ko|se)\s+)?(?:bol|bata|keh)(?:o|na|iye|iyega|\s+(?:do|dena|dijiye|dijiyega))(?:\s+k[ie])?(?=\s+\p{L})|(?:(?:कूरियर|डिलीवरी)\s*(?:वाले|बॉय|भैया)?\s*(?:को|से)\s+)?(?:बोल|बता|कह)(?:ो|ना|िए|\s+(?:दो|देना|दीजिए))(?:\s+कि)?(?=\s+\p{L})|(?:deliver|send|bring|bhejo|bhej do)\s+(?:it\s+)?(?:to|at|here)?(?![\p{L}])|(?:change|update)\s+(?:it\s+|to\s+|the\s+|my\s+|address\s+)*)+/iu;
const HOUSE_LABEL =
  /^(?:(?:the|my|mera|मेरा)\s+)?(?:flat|house|door|plot|shop|room|h|d|makan|ghar(?:\s+ka)?|मकान|फ्लैट|घर(?:\s+का)?|प्लॉट|வீட்டு|வீடு|கதவு|பிளாட்|veetu|veedu|kadhavu)(?![\p{L}\p{M}])\s*\.?\s*(?:(?:no|number|num|nambar|नंबर|नम्बर|नं|எண்|நம்பர்|en)(?![\p{L}\p{M}])\.?)?/iu;
/** "yes but ...", "sab sahi hai bas ...", "the address is correct only ...": what they want changed comes after it. */
const FINE =
  '(?:sahi|theek|thik|correct|right|fine|ok|okay|good|same|perfect|accurate|सही|ठीक|वही|சரி(?:தான்|யா(?:க|ன)?|யாக)?|seri|sari)(?:\\s+(?:hi\\s+|ही\\s+)?(?:hai|h|है|dhaan|dhan|than|தான்|இருக்கு|irukku))?';
const ALL =
  '(?:all|everything(?:\\s+else)?|the rest|rest(?:\\s+all)?|sab(?:\\s+kuch)?|baa?ki(?:\\s+sab)?|सब(?:\\s+कुछ)?|बाकी(?:\\s+सब)?|எல்லாம்|மத்ததெல்லாம்|மற்றதெல்லாம்|மற்றவை|ellam|mathadhellam)';
const ADDR = '(?:(?:the|this|my|mera|hamara|मेरा|हमारा|என்|எங்க)\\s+)?(?:address|pata|पता|एड्रेस|अड्रेस|அட்ரஸ்|முகவரி|விலாசம்)';
const BUT = '(?:but|lekin|magar|except(?:\\s+for)?|only|just|sirf|kewal|bas|लेकिन|मगर|सिर्फ|सिर्फ़|केवल|बस|ஆனா(?:ல்)?|aana(?:l)?)';
/** "Only" before one of these leads to a correction. "Just Dial building" and "Only Heights" are names. */
const PART =
  "(?:the|my|mera|meri|a|one|ek|it|its|it's|add|change|update|make|correct|land\\s*mark|flat|house|door|plot|room|shop|ghar|makan|gali|street|pin|pincode|number|no|लैंडमार्क|मकान|फ्लैट|घर|पिन|पिनकोड|गली|नंबर|एक|வீட்டு|வீடு|கதவு|பிளாட்|பின்கோடு|லேண்ட்மார்க்|ஒரு)";
const BUT_LEAD = new RegExp(
  `^(?:[\\s,.:;-]*(?:${BUT}(?=\\s*(?:$|,)|\\s+${PART}(?![\\p{L}\\p{M}]))|(?:but|lekin|magar|except(?:\\s+for)?|लेकिन|मगर|ஆனா(?:ல்)?)|(?:par|पर)(?=\\s|$)|(?:${ADDR}\\s+)?(?:(?:is|to|toh|तो)\\s+)?(?:${ALL}\\s+)?(?:(?:is|are)\\s+)?${FINE}(?=\\s*(?:$|[,.।]|${BUT}(?![\\p{L}\\p{M}])))|(?:bhai(?:ya)?|sir|madam|bro|भाई|सर|मैडम|சார்|அண்ணா)(?=\\s*(?:,|(?:mera|my|hamara|naya|new|address|pata|yeh?|please|haan|nahi|मेरा|हमारा|पता|ये|यह|एड्रेस|என்|எங்க|அட்ரஸ்)(?![\\p{L}\\p{M}]))))(?![\\p{L}\\p{M}]))+`,
  'iu',
);
/** Nothing but "rest is same", "baaki sab theek hai". */
const ONLY_FINE = new RegExp(
  `^(?:\\s|[,.:;-]|(?:it|its|it's|that|thats|that's|this|is|are|hai|h|है|the|${ADDR}|${ALL}|${FINE})(?![\\p{L}\\p{M}]))+$`,
  'iu',
);
/** The same about its parts: "house and street are fine", "makan number aur gali dono sahi hain", "street correct". */
const PARTS_FINE = new RegExp(
  `^(?=.*(?<![\\p{L}\\p{M}])${FINE})(?:\\s|[,.:;-]|(?:it|its|it's|that|this|is|are|both|and|also|bhi|hai|hain|h|है|हैं|भी|the|my|mera|meri|dono|दोनों|aur|और|ka|ki|ke|का|की|के|name|naam|नाम|number|no|nambar|नंबर|street|road|lane|gali|gully|area|building|society|colony|house|flat|door|plot|ghar|makan|landmark|pin|pincode|गली|सड़क|सडक|मकान|घर|इलाका|पिनकोड|लैंडमार्क|தெரு|வீடு|வீட்டு|எண்|நம்பர்|பேர்|ரெண்டும்|பின்கோடு|theru|veedu|veetu|peru|rendum|${ADDR}|${ALL}|${FINE})(?![\\p{L}\\p{M}]))+$`,
  'iu',
);
export const onlyFine = (s: string) => ONLY_FINE.test(s) || PARTS_FINE.test(s);
/** Words of a sentence: who does what, and when. A house, a street or an area has none of them, or one by chance. */
const SPEECH = words(
  [
    ...`i,i'm,im,i'll,ill,we,we're,you,your,he,she,they,it,its,it's,am,is,are,was,were,be,will,won't,wont,would,can,can't,cant,cannot,could,don't,dont,doesn't,doesnt,didn't,didnt,not,never,please,pls,plz,come,comes,coming,came,call,calling,me,him,ring,bell,bring,send,give,keep,leave,collect,receive,because,so,if,when,then,that,there,free,busy,till,until,only,very,properly,twice,work,working,works,someone,somebody,nobody,anyone,mother,father,wife,husband,brother,sister,neighbour,neighbor,watchman,guard,courier,delivery,boy,guy,trouble,rude,last time,time,reach,lift,already,bought,got,thing,late,too,same,if possible,going out,ur,u,must,have,has,had,gone,went,go,found,find,lost,sorry,thank,thanks,maybe,probably`.split(
      ',',
    ),
    ...`mai,main na,main nahi,main ghar,main bahar,mujhe,mere,hum,humko,humein,aap,koi,kuch,nahi,nahin,nhi,mat,agar,toh,phir,kyunki,kyuki,isliye,jab,tab,abhi,pehle,baad,raha,rahe,rahi,rahega,rahegi,rahenge,rahengi,rehta,rehte,rehti,hoga,hogi,honge,hongi,hu,hun,hoon,hai,hain,tha,thi,kar,karo,karna,karke,karein,kijiye,kijiyega,lena,lo,de,do,dena,dedo,dijiye,dijiyega,aana,aao,aaye,aaoge,aate,aane,aana,jana,jao,bhejo,bhejna,milega,milegi,milu,milunga,milungi,chahiye,phone,ghar pe,ghar par,mummy,papa,wahan,yahan,ko,liya,diya,kiya,gaya,gya,gayi,aaya,badal,bahar`.split(
      ',',
    ),
    ...`मैं,मुझे,मेरे,हम,हमें,आप,कोई,कुछ,नहीं,मत,अगर,तो,फिर,लेकिन,क्योंकि,इसलिए,जब,तब,अभी,पहले,बाद,रहा,रहे,रही,रहेगा,रहेगी,रहेंगे,रहेंगी,होगा,होगी,होंगे,हूं,है,हैं,था,थी,कर,करो,करना,करके,करें,कीजिए,कीजिएगा,लेना,लो,दे,दो,देना,दीजिए,दीजिएगा,आना,आओ,आए,आते,आने,जाना,जाओ,भेजो,भेजना,मिलेगा,मिलेगी,चाहिए,फोन,कॉल,घर पर,घर पे,मम्मी,पापा,को,लिया,दिया,किया,गया,गई,आया,बदल,बाहर`.split(
      ',',
    ),
    ...`நான்,நாங்க,நாங்கள்,நீங்க,நீங்கள்,எனக்கு,யாரும்,யாராவது,இருப்பா,இருக்க,இருக்கே,இருக்கா,இருப்போ,இருக்கு,இல்ல,வேண்டா,வராதீ,வாங்க,வரும்,வரதுக்கு,வருவதற்கு,முன்னாடி,முன்பு,போன்,கால் ப,பண்ணு,பண்ணி,கூப்பிடு,சொல்லு,கொடு,அம்மா,அப்பா,அப்புறம்,வரணும்,நடந்து,நடந்தே,ஏறி,ஏறணும்,போகணும்`.split(
      ',',
    ),
    ...`naan,naanga,neenga,enakku,yaarum,iruppaanga,irukka,irukken,irukku,illa,vendam,varaadheenga,vaanga,varum,varumbodhu,varradhukku,munnadi,pannunga,pannitu,sollunga,kudunga,amma,appa,varanum,varanam,nadandhu,nadanthu,nadandhe,yeri,yeranum,irangi,poganum,kudukanum`.split(
      ',',
    ),
  ],
  'gu',
);
/** "ghar ka number sab sahi", "only the pin got misprinted": says whether the address is right, and is none. */
const JUDGED = words(
  `all,right,wrong,correct,incorrect,fine,ok,okay,rest,just,misprinted,printed,print,typed,mistyped,written,mentioned,given,should,put,write,use,sahi,galat,theek,thik,sab,baaki,baki,bas,sirf,dono,chhap,chhapa,likha,likh,likho,adhura,reh,hona,bilkul,pura,सही,गलत,ठीक,सब,बाकी,बस,सिर्फ,दोनों,छप,छपा,लिखा,लिख,लिखो,अधूरा,रह,होना,बिल्कुल,சரி,தப்பு,தப்பா,தவறு,எல்லாம்,மட்டும்,போடுங்க,மாத்துங்க,seri,sari,thappu,thappa,ellam,mattum,matha,podunga,maathunga`.split(
    ',',
  ),
  'gu',
);
const AREA_WORD =
  /(?<![\p{L}])(?:road|rd|street|marg|nagar|colony|vihar|enclave|layout|extension|puram|salai|theru|chowk|sector|phase|society|apartments?|apts?|residency|रोड|मार्ग|नगर|कॉलोनी|विहार|सेक्टर|चौक|தெரு|நகர்|சாலை|ரோடு)(?![\p{L}\p{M}])/iu;
/** "i am not at home tomorrow so dont come then", "aane se pehle call kar lena": meant for us or for the courier, and no part of the address. */
export const isSpeech = (s: string) => {
  if (/^\s*(?:sorry|apolog\w+|thanks?|thank you|माफ\S*|धन्यवाद|மன்னி\S*|நன்றி)(?![\p{L}\p{M}])[^\d,]*$/iu.test(s)) return true;
  if (PARTS_FINE.test(s)) return true;
  const t = stripTalk(s),
    x = norm(t),
    said = new Set([...(x.match(SPEECH) ?? []), ...(x.match(JUDGED) ?? [])]).size;
  if (said >= 2 + 2 * Number(AREA_WORD.test(t)) + Number(/\d/.test(t))) return true;
  // One such word is enough when no other word could be the name of a place.
  return (
    said > 0 && !/\d/.test(t) && !AREA_WORD.test(t) && !FLOOR.test(t) && (x.match(/[\p{L}\p{M}]+/gu) ?? []).every((w) => isKnown(w) || w.length < 3)
  );
};
/** Takes off what comes before the address or the correction itself: "yes but the", "sab sahi hai bas". */
function stripTalk(s: string): string {
  for (let t = s.trim(); ;) {
    if (HOUSE_FIX.test(t)) return t; // "flat is 6"
    const said = t.replace(BUT_LEAD, '').trim(),
      next = said === t ? t.replace(LEAD, '').trim() : said;
    if (next === t) return t;
    t = next;
  }
}
const TRAIL = /(?:\s+(?:is\s+)?(?:right\s+)?next door|\s+(?:hai|hain|है|हैं|please|pls|ok|and|aur|और|at|par|pe|में|mein|ஆகும்)|[\s,.;:।-])+$/iu;

export const hasWhen = (s: string) => {
  const w = parseWhen(s, Date.now());
  return Boolean(w.date || w.slot || w.far || w.not.date || w.not.slot); // also a day they cannot be there
};
/** "Kohinoor hotel and pls deliver tomorrow morning" -> the place, and the talk about the day. */
function cutTalk(s: string): [string, string] {
  for (const m of s.matchAll(
    /\s+(?=(?:and|aur|please|pls|plz|kindly|deliver|send|bring|come|bhej\w*|delivery|और|कृपया|भेज\S*|डिलीवरी|மற்றும்|டெலிவரி)\s)/giu,
  )) {
    const talk = s.slice(m.index);
    if (m.index >= 2 && !HOUSE_FIX.test(stripTalk(talk)) && (hasWhen(talk) || isSpeech(talk))) return [s.slice(0, m.index).trim(), talk.trim()];
  }
  return [s, ''];
}
/** "9/4, Nehru Nagar" or "12/3 Adyar" is a house, "9/4 evening" is a date. */
function isHouseNumber(s: string, next: string | undefined): boolean {
  const m = /^\d{1,2}[/-]\d{1,2}[/-](?:20)?2\d(?!\d)/u.test(s) ? null : s.match(/^\d{1,4}(?:\s?[/-]\s?\d{1,4}[a-z]?){1,3}(?:\s+(.+))?$/iu),
    after = m?.[1] ?? next ?? '';
  return Boolean(
    m && (after.match(/\p{L}/gu)?.length ?? 0) >= 3 && !hasWhen(after) && !/^(?:ko|ke|se|tak|or|ya|को|के|से|तक|या|அன்று)(?![\p{L}\p{M}])/iu.test(after),
  );
}
/** The number of a street, floor or cross is not the number of the house. */
const NOT_HOUSE_BEFORE =
    /(?:street|road|rd|st|sector|cross|main|gali|lane|phase|stage|block|ward|gate|सेक्टर|गली|रोड|தெரு|சாலை)\.?\s*(?:no|number|num|नंबर|எண்)?\.?\s*$/iu,
  NOT_HOUSE_AFTER = /^\s*(?:st|nd|rd|th|வது|ஆவது|वीं|वां)(?![\p{L}\p{M}])/iu;
const houseNumberIn = (line1: string) =>
  [...line1.matchAll(new RegExp(HOUSE_NO.source, 'gu'))].find(
    (m) =>
      !NOT_HOUSE_BEFORE.test(line1.slice(0, m.index)) && !NOT_HOUSE_AFTER.test(line1.slice(m.index + m[0].length)) && !/(?:st|nd|rd|th)$/i.test(m[0]),
  );
/** Between "house number" and the right number, and after it. */
const FIX_FILL =
    "(?:[\\s,.:;=।-]|[a-z]{0,2}[-/ ]?\\d{1,5}[a-z]?\\s+(?:nahi|nahin|nhi|illai?|नहीं|இல்ல|இல்லை)(?![\\p{L}\\p{M}])|not\\s+\\d{1,5}[a-z]?[\\s,]+(?:but\\s+)?|(?:not|nahi|nahin|nhi|नहीं)(?=\\s+(?:there|mentioned|written|given|right|correct|tha|thi|likha|diya|hai|sahi|था|थी|लिखा|दिया|है|सही)(?![\\p{L}\\p{M}]))|(?:missing|there|mentioned|written|given|left|out|likha|likhna|likhi|diya|reh|chhut|chhoot|chut|chhutt|bhool|bhul|gaya|gayi|gya|tha|thi|लिखा|लिखना|दिया|रह|छूट|भूल|गया|गई|था|थी|है|விட்டு|விடுபட்டு|போச்சு|போயிடுச்சு|இருக்கு|irukku|vittu|pochu|poiduchu)(?![\\p{L}\\p{M}])|(?:is|was|hai|h|है|the|it|its|it's|that|should|must|be|to|ko|toh|wrong|incorrect|galat|change|update|correct|sahi|right|actually|only|now|ab|sorry|karke|mattum|thappu|गलत|ग़लत|सही|को|तो|अब|बदलकर|மட்டும்|தப்பு|தவறு|சரியானது)(?![\\p{L}\\p{M}]))*",
  FIX_TAIL =
    '(?:[\\s,.!।]|(?:hai|h|है|hoga|hona chahiye|kar ?do|karo|kar dijiye|kar dena|kijiye|likho|likh do|likhna|likhiye|होगा|होना चाहिए|कर दो|कर दीजिए|करो|लिखो|लिख दो|लिखिए|please|pls|only|hi|ही|dhaan|than|தான்|ஆகும்|மாத்துங்க|மாத்திடுங்க|போடுங்க|bhai|sir)(?![\\p{L}\\p{M}]))*',
  /** "51, typed it ulta", "21, மாத்தி அடிச்சிட்டேன்": why it was wrong before. No second number, and no landmark. */
  SLIP =
    '(?:[\\s,.;!।-]+(?![^\\d]*(?:near|opp|behind|beside|next to|pa+s|sa+mne|pakkath|ethir|edhir|पास|सामने|பக்கத்|எதிர|அருகி))(?=[^\\d]*(?<![\\p{L}\\p{M}])(?:(?:typed?|typing|typo|mis-?typed|mistake\\w*|ulta|reversed?|swapped|interchanged|galti|galat|wrong\\w*|sorry|maa?thi|thappa)(?![\\p{L}\\p{M}])|उल्टा|उलटा|गलती|गलत|மாத்தி|மாற்றி|தப்ப|தவற))[^\\d]{2,60})?',
  HOUSE_FIX = new RegExp(`${HOUSE_LABEL.source}(${FIX_FILL})([a-z]{0,2}[-/ ]?\\d{1,5}(?:[-/]?[a-z0-9]{1,4}){0,3})${FIX_TAIL}${SLIP}$`, 'iu');
/** "no, flat number is 14", "all good except the flat number, its 14": changes the house number in an address we already have. "door no is 16-11-511" adds it when there was none. */
export function fixHouseNumber(line1: string, text: string): string | null {
  const said = stripTalk(aboutParts(text)),
    m = said.match(HOUSE_FIX);
  if (!m) return null;
  const old = houseNumberIn(line1),
    no = m[2]!;
  const unit =
    /^(?:the |my |mera |मेरा )?(?:flat|room|shop|फ्लैट|பிளாட்)/iu.test(said) && !/(?<![\p{L}])(?:flat|room|shop|unit|apt|फ्लैट|பிளாட்)/iu.test(line1); // "flat 5" in "22 Lake Road"
  if (old && !unit) return line1.slice(0, old.index!) + old[0].match(/^\s*/)![0] + no + line1.slice(old.index! + old[0].length);
  if (unit) return `${said.match(/(?:flat|room|shop|फ्लैट|பிளாட்)/iu)![0]} ${no}, ${line1}`;
  return `${m[1]!.trim() || /\s(?:ka|का)\s/iu.test(said) ? no : said}, ${line1}`;
}
/** Without the pincode, and without "the rest is right": what is left says what is wrong. */
function aboutParts(text: string): string {
  const t = clean(text)
    .replace(
      new RegExp(
        `(?:(?<![\\p{L}\\p{M}])(?:and|also|aur|और|with)\\s+)?(?<![\\p{L}\\p{M}])${PIN_WORD}(?:\\s+[\\p{L}\\p{M}]+){0,3}?\\s*[:=-]?\\s*[1-9]\\d{2}\\s?\\d{3}(?!\\d)(?:\\s+(?:hai|karo|kar do|kar dijiye|hoga|hona chahiye|है|करो|कर दो|होगा|nu maathunga|dhaan|தான்|please|pls)(?![\\p{L}\\p{M}]))*`,
        'giu',
      ),
      ' , ',
    )
    .replace(PIN_ALL, ' , ');
  return t
    .split(/(?<=[,;\n।]|(?<=[^\s.]{2,})\.(?=\s|$))/u)
    .filter((x) => !onlyFine(x.replace(/[,;\n।.\s]+$/u, '')))
    .join('')
    .replace(/(?:\s*,)+\s*$/u, '')
    .trim();
}
/** They correct one part of the address, and the rest of it is right. */
export const onlyPart = (s: string) =>
  COMPLAINT.test(s) || new RegExp(`(?<![\\p{L}\\p{M}])(?:${BUT}|mattum|மட்டும்|baa?ki|बाकी|rest)(?![\\p{L}\\p{M}])`, 'iu').test(s);
/** "plot 86 not 88", "88 nahi 86", "not A wing, B wing": swaps one piece of an address we already have. Null when the old piece is not in it. */
export function swapInAddress(line1: string, said: string): string | null {
  const t = aboutParts(said);
  return swapPiece(line1, t) ?? swapNamed(line1, t) ?? longerPiece(line1, t);
}
/** "It is Hill Road East" for "Hill Road": the part we have, with more to it. */
function longerPiece(line1: string, said: string): string | null {
  const now = stripTalk(said).replace(/[\s,.!]*(?:hai|h|है|please|pls|தான்|dhaan)?[\s,.!]*$/iu, ''),
    low = now.toLowerCase();
  if (now.length > 40 || /[,\d]/.test(now) || isSpeech(now)) return null;
  const old = line1
    .split(/\s*,\s*/)
    .find(
      (x) =>
        x.length > 4 &&
        !/\d/.test(x) &&
        low !== x.toLowerCase() &&
        new RegExp(`^(?:[\\p{L}\\p{M}]+\\s+)?${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}(?:\\s+[\\p{L}\\p{M}]+){0,2}$`, 'iu').test(now),
    );
  return old ? line1.replace(old, () => now) : null;
}
/** "Yes but add Bandra West", "Bandra West bhi likh do": one more part for the address. */
export function addedPart(said: string): string | null {
  const t =
      clean(said)
        .split(/[,.;।\n]/)
        .map((x) => stripTalk(x).trim())
        .filter(Boolean)
        .pop() ?? '',
    m =
      t.match(
        /^(?:also\s+)?(?:add|include|write|mention|put)\s+(?:also\s+)?(.{3,40}?)(?:\s+(?:also|too|as well|please|pls|in (?:the |my )?address|to (?:the |my )?address))*$/iu,
      ) ??
      t.match(
        /^(.{3,40}?)\s+(?:(?:bhi|also|भी|kuda|கூட|um)\s+)?(?:(?:likh|add|daal|dal|jod|mention)\w*(?:\s+(?:kar\w*|do|de\w*|di?jiye\w*|lo|lena|li?jiye))*|(?:लिख|जोड़|डाल|ऐड)\S*(?:\s+(?:कर\S*|दो|देना|दीजिए|लो|लेना))*|podunga|pottukonga|serthukonga|போடுங்க|போட்டுக்கோங்க|சேர்த்துக்கோங்க)$/iu,
      ),
    part = m?.[1]?.replace(/\s+(?:bhi|also|भी|kuda|கூட)$/iu, '').trim();
  if (!part || isSpeech(part) || new RegExp(LM_WORD, 'iu').test(part) || /\d{6}/.test(part)) return null;
  return (norm(part).match(/[\p{L}\p{M}]+/gu) ?? []).some((w) => w.length > 2 && !isKnown(w)) ? part : null;
}
const PART_WORD =
    '(?:land ?mark|street|road|lane|gali|building|society|apartment|flat|house|door|room|floor|wing|tower|block|sector|area|colony|locality|pin ?code|pin|address|pata|spelling|number|लैंडमार्क|सड़क|सडक|रोड|गली|बिल्डिंग|सोसायटी|फ्लैट|मकान|घर|मंजिल|विंग|टावर|इलाका|पिन ?कोड|पता|नंबर|லேண்ட்மார்க்|தெரு|ரோடு|பில்டிங்|வீட்டு|வீடு|நம்பர்|எண்|பின்கோடு|அட்ரஸ்|theru|veedu|veetu)',
  WRONG_WORD =
    "(?:wrong|incorrect|missing|not (?:correct|right|there)|isn'?t (?:correct|right)|galat|thappu|thappa|adhura|badal\\w*|change|गलत|अधूर\\S*|बदल\\S*|தப்ப\\S*|தவறு\\S*|மாத்த\\S*|maa?th\\w*)",
  PART_WRONG = new RegExp(
    `(?<![\\p{L}\\p{M}])${PART_WORD}(?![\\p{L}\\p{M}])(?:\\s+[\\p{L}\\p{M}']+){0,3}?\\s+${WRONG_WORD}(?![\\p{L}\\p{M}])|(?<![\\p{L}\\p{M}])${WRONG_WORD}\\s+(?:(?:the|my|in)\\s+){0,2}${PART_WORD}(?![\\p{L}\\p{M}])`,
    'iu',
  ),
  ALL_BUT =
    /(?<![\p{L}\p{M}])(?:except|other than|apart from|excluding|ke alawa|ke siwa|chhod\s?kar|के अलावा|के सिवा|छोड़कर|छोडकर|தவிர\S*|thavira)(?![\p{L}\p{M}])/iu,
  BUT_WORD = /(?<![\p{L}\p{M}])(?:but|lekin|magar|par|only|just|bas|sirf|लेकिन|मगर|पर|बस|सिर्फ|ஆனா(?:ல்)?|aana(?:l)?)(?=\s)/iu,
  IS_NAMED = new RegExp(
    `(?<![\\p{L}\\p{M}])${PART_WORD}(?!\\s+(?:me|mein|main|ke|par|pe|k[oa]|में|के|पर|को|ல|la)(?![\\p{L}\\p{M}]))(?:\\s+[\\p{L}\\p{M}\\d]+){0,4}?\\s+(?:is|hai|है|dhaan|தான்)(?![\\p{L}\\p{M}])`,
    'iu',
  );
/** "Yes, but the landmark is wrong", "all right except the street name", "ok but it is Hill Road East": a yes that has something against the address. */
export function objectsTo(said: string, line1: string, landmark: string | null | undefined): boolean {
  const t = norm(said);
  if (onlyFine(t)) return false;
  if (PART_WRONG.test(t) || ALL_BUT.test(t)) return true;
  const but = t.match(BUT_WORD);
  if (!but) return false;
  const after = t.slice(but.index! + but[0].length).trim();
  if (!after || onlyFine(after) || ORDER.test(after)) return false;
  const ours = new Set(
    (norm(`${line1} ${landmark ?? ''}`).match(/[\p{L}\p{M}]{4,}/gu) ?? []).filter((w) => !new RegExp(`^${PART_WORD}$`, 'iu').test(w)),
  );
  return IS_NAMED.test(after) || (after.match(/[\p{L}\p{M}]{4,}/gu) ?? []).some((w) => ours.has(w));
}
/** What the parts of an address are called, by kind. */
const KIND = {
    street:
      'road|rd|street|st|lane|gali|galli|gully|marg|cross|theru|veedhi|veethi|salai|sandhu|रोड|सड़क|सडक|मार्ग|गली|लेन|स्ट्रीट|தெரு|சாலை|ரோடு|ரோட்|வீதி|சந்து|ஸ்ட்ரீட்|லேன்',
    building:
      'building|bldg|apartments?|apts?|apt|villas?|palace|towers?|heights|niwas|nivas|residency|residence|bhavan|bhawan|society|complex|chawl|sadan|kunj|mansion|illam|बिल्डिंग|अपार्टमेंट|निवास|भवन|सदन|कुंज|सोसायटी|सोसाइटी|हाइट्स|टावर|टॉवर|रेसिडेंसी|चॉल|विला|பில்டிங்|அபார்ட்மெண்ட்|அப்பார்ட்மெண்ட்|டவர்ஸ்|நிவாஸ்|இல்லம்|பவன்|வில்லா',
    area: 'nagar|colony|vihar|puram|layout|extension|extn|enclave|sector|phase|mohalla|peth|ganj|bagh|wadi|area|नगर|कॉलोनी|विहार|पुरम|सेक्टर|फेज|मोहल्ला|पेठ|गंज|बाग|एरिया|நகர்|காலனி|புரம்|பேட்டை|பாக்கம்|ஏரியா',
  } as const,
  KINDS = Object.keys(KIND) as (keyof typeof KIND)[],
  LETTER = '\\p{L}\\p{M}',
  ANY_KIND = KINDS.map((k) => KIND[k]).join('|');
export const kindOf = (s: string) =>
  KINDS.find((k) =>
    new RegExp(`(?<![${LETTER}])(?:${KIND[k]})(?![${LETTER}])[\\s.]*(?:(?:no|number|नंबर)?[\\s.]*\\d+[a-z]?)?\\s*$`, 'iu').test(s.trim()),
  );
/** "Hill Road" in "Flat 3, Rose Villa, Hill Road": where the one street, building or area of an address stands. Null when there is none or more than one. */
function spanOf(line1: string, kind: keyof typeof KIND): { at: number; text: string; word: string } | null {
  const found = [
    ...line1.matchAll(
      new RegExp(
        `(?<![${LETTER}\\p{N}])(?!(?<=\\d\\s)[a-h]\\s+\\p{L}{2})(?:(?!(?:${ANY_KIND})(?![${LETTER}]))(?:\\d+(?:st|nd|rd|th)|\\p{L}[${LETTER}.'’-]*)[ ]+)*(${KIND[kind]})(?![${LETTER}])\\.?(?:\\s*(?:no\\.?\\s*|number\\s*|नंबर\\s*)?\\d+[a-z]?(?![\\p{L}\\p{N}]))?`,
        'giu',
      ),
    ),
  ];
  if (found.length === 1) return { at: found[0]!.index, text: found[0]![0], word: found[0]![1]! };
  if (found.length || kind !== 'building') return null;
  // "Rose Garden" in "Flat 3, Rose Garden, Hill Road": a building without such a word is the one piece that is nothing else.
  const pieces = [...line1.matchAll(/[^,]+/g)].map((m) => ({ at: m.index + m[0].match(/^\s*/)![0].length, text: m[0].trim(), word: '' }));
  const odd = pieces.slice(0, -1).filter((x) => !/\d/.test(x.text) && !kindOf(x.text) && !FLOOR.test(x.text));
  return odd.length === 1 ? odd[0]! : null;
}
/** Puts a street in the place of the street, a building in the place of the building, an area in the place of the area. */
export function swapKind(line1: string, now: string, kind = kindOf(now)): string | null {
  const old = kind && spanOf(line1, kind);
  if (!kind || !old) return null;
  let name = now.trim();
  if (/^\d+[a-z]?$/iu.test(name) || (kindOf(name) !== kind && old.word && kind !== 'building'))
    name = /^\d/.test(name) ? `${old.word} ${name}` : `${name} ${old.word}`; // "Waroda" for "Hill Road"
  if (old.text.toLowerCase() === name.toLowerCase()) return null;
  return line1.slice(0, old.at) + name + line1.slice(old.at + old.text.length);
}
/** One part more for an address we have: a bare number is the house, a street takes the place of the street, and everything else goes behind it. */
export function placeIn(line1: string, part: string): string {
  if (line1.toLowerCase().includes(part.toLowerCase())) return line1;
  const floor = onlyFloor(part) ? floorIn(part) : null;
  if (floor) return `${line1}, ${floor}`;
  if (isBareHouse(part)) return fixHouseNumber(line1, `house no ${houseNumberIn(part)?.[0].trim() ?? part}`) ?? `${line1}, ${part}`;
  return swapKind(line1, part) ?? `${line1}, ${part}`;
}
/** "street name is Waroda road", "building is Rose Palace", "gali ka naam Nehru gali hai": they name the part, so what we have of that kind goes. */
const PART_LABEL = {
    street: 'street|road|lane|gali|galli|gully|marg|theru|salai|रोड|सड़क|सडक|गली|मार्ग|स्ट्रीट|தெரு|சாலை|ரோடு|ஸ்ட்ரீட்',
    building: 'building|society|apartment|tower|chawl|complex|बिल्डिंग|सोसायटी|सोसाइटी|अपार्टमेंट|பில்டிங்|அபார்ட்மெண்ட்',
    area: 'area|colony|locality|mohalla|nagar|एरिया|इलाका|इलाक़ा|कॉलोनी|मोहल्ला|ஏரியா|காலனி',
  } as const,
  PART_NAMED = (label: string) =>
    new RegExp(
      `(?<![${LETTER}])(?:${label})(?![${LETTER}])(?:\\s+(?:ka|ki|का|की|oda|ஓட))?(?:\\s+(?:name|naam|नाम|peru?|பேர்|பேரு|பெயர்)(?![${LETTER}])|(?=\\s*[:=])|(?=\\s+(?:is|should|will|must|has|galat|wrong)(?![${LETTER}])))${FIX_FILL}([\\p{L}\\d][^,;.।\\n]{0,38}?)(?:\\s+(?:hai|h|है|hoga|होगा|dhaan|than|தான்|please|pls|now|only|instead))*\\s*(?=[,;.।\\n]|\\s(?:not|and|aur|but|lekin|और)\\s|$)`,
      'iu',
    );
function swapNamed(line1: string, said: string): string | null {
  for (const kind of KINDS) {
    const now = said.match(PART_NAMED(PART_LABEL[kind]))?.[1]?.replace(/^(?:spell?ed|spelt|written|called|named)\s+(?:as\s+)?/iu, '');
    if (!now || onlyFine(now) || (!kindOf(now) && !/^\d+[a-z]?$/iu.test(now) && (now.match(/[\p{L}\p{M}]+/gu) ?? []).every((w) => isKnown(w))))
      continue;
    const swapped = swapKind(line1, now, kind);
    if (swapped) return swapped;
  }
  return null;
}
function swapPiece(line1: string, all: string): string | null {
  for (const said of new Set([all, ...all.split(/(?<=[^\s.]{2,})[.।!?](?:\s+|$)|\n/u)])) {
    const swapped = said.trim() ? swapWords(line1, said) : null;
    if (swapped) return swapped;
  }
  return null;
}
function swapWords(line1: string, said: string): string | null {
  const t = said
    .replace(/^(?:(?:no|nahi|sorry|oops|wait|no wait|actually|its|it's|it is|arre|अरे|नहीं|இல்ல)[\s,.]+)+/iu, '')
    .replace(/[\s,.]*(?:hai|h|है|please|pls|sorry|தான்)?[\s,.!]*$/iu, '');
  const swap = (now: string, old: string) => {
    const word = (s: string) =>
        stripTalk(s)
          .replace(/^(?:is|its|it's|the|but)\s+/iu, '')
          .replace(/^(?:(?:the|my)\s+)?(?:street|road|area|colony|building|society|name)(?:\s+name)?\s+(?:is|hai|है)\s+/iu, ''),
      [n, o] = [word(now), word(old)];
    if (!n || !o || n.length > 40 || onlyFine(n)) return null;
    const kind = kindOf(n);
    /** "street Lakshmi illa, Saraswathi Street" for "Lakshmi Street": the word both have must not stand there twice. */
    const find = (x: string) =>
      new RegExp(
        `(?<![\\p{L}\\p{N}])${x.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/\s+/g, '\\s*')}(?![\\p{L}\\p{M}\\p{N}])${kind && !kindOf(x) ? `(?:\\s+(?:${KIND[kind]})(?![\\p{L}\\p{M}]))?` : ''}`,
        'iu',
      );
    const bare = o.replace(new RegExp(`^(?:${ANY_KIND})\\s+(?=\\p{L})`, 'iu'), ''),
      re = [find(o), find(bare)].find((x) => x.test(line1));
    if (!re) return kind && kind === (kindOf(o) ?? kind) ? swapKind(line1, n) : null; // the old name is spelled another way
    const label = n.match(/^([\p{L}.]+\s+)(?=\S*\d)/u)?.[1]; // "plot 86 not 88": "plot" is already there
    return line1.replace(
      re,
      label && !/^\p{L}+\s/u.test(o) && new RegExp(`${label.trim().replace(/\./g, '\\.')}\\W*(?:no\\W*)?${o}`, 'iu').test(line1)
        ? n.slice(label.length)
        : n,
    );
  };
  const en = t.match(/^(.+?)[\s,]+(?:and )?(?:not|instead of)\s+(.+)$/iu),
    first = t.match(/^not\s+(.+?)[\s,]+(?:but\s+|its\s+|it's\s+)?((?:\S+\s+)?\S+)$/iu),
    hi = t.match(/^(.+?)\s+(?:nahi|nahin|nhi|नहीं|இல்ல|இல்லை|illa|illai|ki jagah|ke badle|की जगह|के बदले)[\s,]+(.+)$/iu),
    last = t.match(/^(.+?)(?:\s+(?:hai|h|है))?\s*,\s*(.+?)\s+(?:nahi|nahin|nhi|नहीं|இல்ல|இல்லை|illa|illai)$/iu),
    to = t.match(/^(?:.*[\s,])?(?:change|replace|correct|update)\s+(.+?)\s+(?:to|with|by)\s+(.+)$/iu);
  return (
    (en && swap(en[1]!, en[2]!)) ??
    (first && swap(first[2]!, first[1]!)) ??
    (hi && swap(hi[2]!, hi[1]!)) ??
    (last && swap(last[1]!, last[2]!)) ??
    (to && swap(to[2]!, to[1]!)) ??
    null
  );
}

/** "flat 12 shanti apartment vikas marg metro pillar 33 ke samne", all in one breath: the place starts after the last street or area. Null when that cannot be told. */
const WHOLE_ADDRESS = /^(?:flat|house|h\.?\s?no|plot|door|shop|room|makan|ghar no|#|\d|[a-z]-?\d|मकान|फ्लैट|घर नं|प्लॉट|வீட்டு எண்|கதவு|பிளாட்)/iu;
const AREA_END =
  /(?<![\p{L}])(?:road|rd|marg|nagar|colony|street|vihar|enclave|layout|puram|society|apartments?|apt|residency|heights|salai|theru|मार्ग|रोड|नगर|कॉलोनी|विहार|अपार्टमेंट|சாலை|ரோடு|நகர்|தெரு|(?:gali|lane|sector|phase|block|cross|गली|सेक्टर)(?:\s*(?:no|number|नंबर|नं)\.?)?\s*\d+)(?![\p{L}\p{M}])/giu;
function splitWhole(s: string): [string, string] | null {
  const cut = [...s.matchAll(AREA_END)].map((m) => m.index + m[0].length).findLast((at) => /^\s+\p{L}/u.test(s.slice(at)));
  return cut ? [s.slice(0, cut).trim(), s.slice(cut).trim()] : null;
}

/** "landmark likhna bhool gaya", "landmark daalna tha", "லேண்ட்மார்க் சொல்ல மறந்துட்டேன்": they have one and did not give it. */
const LM_GIVE =
    '(?:(?:(?:daal|dal|likh|likhwa|bata|bol|jod|dalwa|dilwa|chhod)(?:na|ne|ana)|dena|dene|(?:add|mention|update|include)(?:\\s+kar(?:na|ne))?|(?:डाल|लिख|लिखवा|बता|बोल|जोड़|जोड|डलवा|दे)(?:ना|ने)|(?:ऐड|एड)(?:\\s+कर(?:ना|ने))?)(?:\\s+(?:hi|to|toh|bhi|ही|तो|भी))?)',
  LM_LEFT =
    `(?:${LM_GIVE}\\s+)?(?:(?:main|mai|mein|maine|hum|humne|मैं|मैंने|हम|हमने)\\s+)?(?:bhoo?l|bhul+|reh|rah|chh?oo?t|chh?ut|miss|भूल|रह|छूट|मिस)(?![\\p{L}\\p{M}])(?:\\s+(?:hi|kar|ho|gaya|gayi|gya|gyi|gaye|gai|tha|thi|the|hai|h|diya|main|mai|maine|ही|कर|हो|गया|गयी|गई|गए|था|थी|थे|है|दिया|मैं|मैंने)(?![\\p{L}\\p{M}]))*` +
    `|${LM_GIVE}\\s+(?:tha|thi|hai|h|chahiye|था|थी|है|चाहिए)` +
    '|(?:nahi|nahin|nhi|नहीं)\\s+(?:likh|di|bata|bat|daa?l|bol|लिख|दि|बता|डाल|बोल)(?:a|aya|ya|i|ा|ाया|या|ी)(?![\\p{L}\\p{M}])(?:\\s+(?:tha|thi|hai|h|maine|humne|था|थी|है|मैंने|हमने)(?![\\p{L}\\p{M}]))*' +
    '|(?:(?:solla|poda|kudukka|ezhudha|ezhutha|serkka|சொல்ல|போட|குடுக்க|கொடுக்க|எழுத|சேர்க்க)\\s+)?(?:mara(?:n|nn)th?dh?u?t\\w*|mara(?:n|nn)dh?u\\w*|vittu\\w*|மறந்\\S*|விட்டு\\S*)' +
    '|(?:sollala|podala|kudukkala|ezhudhala|ezhuthala|சொல்லல|போடல|குடுக்கல|கொடுக்கல|எழுதல)[\\p{L}\\p{M}]*';
const LM_ADD =
  `${LM_LEFT}|` +
  '(?:add|daal|dal|daalo|dalo|jod|jodo|likh|likho|update|mention|include|note|laga|change|badal|badlo|badalna|बदल|बदलो|बदलना|डाल|डालो|जोड़|जोड़ो|जोड|लिख|लिखो|ऐड|एड|नोट)(?:\\s+(?:kar\\s+|कर\\s+)?(?:karo|kar|karna|karni|karein|do|de|dena|dijiye|lo|lena|lijiye|kijiye|hai|करो|कर|करना|करनी|दो|दे|देना|दीजिए|दीजिये|लो|लेना|लीजिए|कीजिए|है))*' +
  '|(?:(?:add|include|update|note)\\s+)?(?:maathunga|maaththunga|maathidunga|maathanum|மாத்துங்க|மாத்திடுங்க|மாத்தணும்|மாற்றுங்கள்|pannunga|pannidunga|pannanum|podunga|pottukonga|serthukonga|serthudunga|ezhudhunga|பண்ணுங்க|பண்ணிடுங்க|பண்ணிக்கோங்க|பண்ணணும்|போடுங்க|போட்டுக்கோங்க|சேர்த்துக்கோங்க|சேர்த்துடுங்க|சேருங்க|சேர்க்கவும்|சேர்க்கணும்|சேர்த்துக்கொள்ளுங்கள்|எழுதுங்க|எழுதிக்கோங்க)' +
  '|(?:add|include|update|mention|note)';
const LM_ASKED = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:${LM_WORD}(?:\\s+(?:ko|bhi|hi|only|ek|mattum|to|toh|को|भी|ही|एक|तो|மட்டும்|ஒண்ணு))*\\s+(?:${LM_ADD})|(?:(?:(?:i|we)\\s+(?:have\\s+|had\\s+|just\\s+)?)?(?:forgot|forgotten|missed|skipped|left out)\\s+(?:to\\s+)?)?(?:add|put|include|mention|write|note|give|change|update|correct|tell|needs?|needed|requires?|wants?|asked for|(?<=(?:forgot|forgotten|missed|skipped|left out)\\s+)(?:about|out)?)(?:\\s*(?:you|the|a|one|my|this|another|some|new|following|down)(?![\\p{L}]))*\\s*${LM_WORD}(?:\\s+(?:as|is|to|called|named))?)(?![\\p{L}\\p{M}])`,
  'iu',
);
const LM_AS = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:add|put|include|mention|write|note|use|take|keep|consider|give)\\s+(?:the\\s+)?([^,;.\\n]+?)\\s+(?:as|for)\\s+(?:the |a |my |nearest )*${LM_WORD}(?![\\p{L}\\p{M}])`,
  'iu',
);
const NOW_WRITE =
  "(?:[\\s,:;=-]+(?:(?:(?:you can|pls|please|just|kindly|it is|it's|its|is|hai|है|ek|एक|one|as|put|write|use|take|add|mention|keep|give|enter)|(?:likh\\w*|note)(?:\\s+(?:karo|kar|lo|do|lijiye|dijiye))*|(?:लिख\\S*|नोट)(?:\\s+(?:करो|कर|लो|दो|लीजिए|दीजिए))*)(?![\\p{L}\\p{M}])))*[\\s,:;=-]*(?=[\\p{L}\\p{M}\\d\"'])";
/** "for landmark put City Mall", "निशानी के लिए, City Mall", "the nearest landmark is City Mall", "as landmark you can write City Mall" */
const LM_FORMS = new RegExp(
  `(?<![\\p{L}\\p{M}])(?:for\\s+(?:the\\s+|a\\s+|my\\s+)*${LM_WORD}|as\\s+(?:the\\s+|a\\s+)*${LM_WORD}(?=\\s*(?:[,:]|you |write|put|use|take|mention))|(?:the\\s+|my\\s+|our\\s+)*(?:nearest|closest|nearby|main|best)\\s+${LM_WORD}` +
    `|${LM_WORD}\\s+(?:ke\\s+(?:li?ye|lie|taur\\s+p(?:ar|e))|के\\s+(?:लिए|लिये|तौर\\s+पर)|k+u|will be|would be|should be|can be|is|was)|அடையாள(?:த்துக்கு|த்திற்கு|மாக|மா)|(?<=(?:^|[,;.।\\n])\\s*)${LM_WORD}(?=\\s*[,:-]))(?![\\p{L}\\p{M}])${NOW_WRITE}`,
  'iu',
);
/** "Kapali temple venaam, ration kadai", "not the church, it is Mehboob studio": what is not the landmark comes first. */
const NO_THIS = '(?:(?:not|no)\\s+[^,;\\n]{2,40}|[^,;\\n]{2,40}?\\s+(?:nahi|nahin|nhi|venaa?m|vendaa?m|illai?|नहीं|வேண்டாம்|வேணாம்|இல்ல|இல்லை))',
  LM_NOT_FIRST = new RegExp(`(landmark:)\\s*${NO_THIS}\\s*[,;.]\\s*(?:(?:but|its|it's|it is|instead|balki|बल्कि)\\s+)*(?=[^,;\\n]*\\p{L})`, 'iu');
/** "landmark bhi add karna hai": they want one, but do not say which. */
const ONLY_ADD = new RegExp(`^\\s*(?:(?:bhi|also|too|भी|to|toh|तो)\\s+)*(?:${LM_ADD})[\\s.!।]*$`, 'iu');
/** What is left of a place when the words around it are taken off: "paas mein ... hai", "... likh do", "... nu podunga". */
const cleanPlace = (v: string) =>
  v
    .replace(
      /\s+(?:nu|nnu|endru|enru|ன்னு|னு|என்று|என்னு)\s+(?:pod\w*|ezhud\w*|vai\w*|maat\w*|sol\w*|போடு\S*|எழுது\S*|வை\S*|மாத்து\S*|மாற்று\S*|சொல்\S*)[\s.]*$|\s+(?:(?:(?:likh\w*|add|note|daal\w*|dal do|लिख\S*|डाल\S*|ऐड|नोट)(?:\s+(?:kar\w*|do|de\w*|dijiye\w*|lo|le\w*|lijiye\w*|कर\S*|दो|दे\S*|दीजिए\S*|लो|ले\S*|लीजिए\S*))*|(?:kar|rakh)\s*(?:do|dijiye|dena|lo)|kar(?:o|iye)|rakho|(?:कर|रख)\s*(?:दो|दीजिए|देना|लो)|करो|रखो|रखिए)|pod[au]\w*|maa?th\w*|போடு\S*|பண்ணு\S*|மாத்\S*)[\s.]*$/iu,
      '',
    )
    .replace(/^(?:there(?:'s| is)|we have|you(?:'ll| will| can)?\s+(?:see|find))\s+(?:an?\s+|the\s+|one\s+)?/iu, '')
    .replace(
      /^(?:it['’]?s|it is|we(?:['’]re| are)|i(?:['’]m| am)|(?:my|our|the) (?:house|home|building|place) is)\s+(?=(?:right|just|near|opp|behind|beside|next|close)(?![\p{L}]))(?:right\s+|just\s+)?/iu,
      '',
    )
    .replace(/^(?:near|opposite|opp\.?|behind|beside|next to|close to)\s+(?:to\s+)?(?:the\s+)?/iu, '')
    .replace(
      /^(?:(?:(?:mere|hamare)\s+)?(?:ghar\s+ke\s+)?(?:pa+s|bagal|sa+mne|pe+che|pi+che)\s+(?:hi\s+)?(?:me|mein|main)\s+|(?:(?:मेरे|हमारे)\s+)?(?:घर\s+के\s+)?(?:पास|बगल|सामने|पीछे)\s+(?:ही\s+)?(?:में\s+)?|(?:பக்கத்துல|பக்கத்தில்|அருகில்|எதிரில்|எதிர்ல|பின்னாடி|pakkath?ula|pakkathil|ethirla|ethiril|edhirla)\s+)(?:(?:ek|एक|oru|ஒரு)\s+)?/iu,
      '',
    )
    .replace(LM_POST, '$1')
    .replace(/^the\s+/iu, '')
    .trim();
/** "a petrol pump next to it", "SBI is opposite our building": the place comes before the word, and after it only the customer's own house. */
const NEXT_TO_US =
    /(?<=^|[,;.\n])\s*(?:(?:there(?:'s| is)|we have|you(?:'ll| will| can)?\s+(?:see|find))\s+)?(?:an?\s+|the\s+|one\s+)?([^,;.\n]{3,40}?)\s+(?:is\s+)?(?:(?:right|just|exactly)\s+)?(?:next to|near|opposite(?: to)?|behind|beside|close to|in front of|across from|adjacent to)\s+(?:it|us|me|(?:my|our|the)\s+(?:house|home|building|place|flat|apartment|gate))(?![\p{L}])/iu,
  /** "City Library is next door" */
  IS_NEAR =
    /(?<=^|[,;.\n])\s*(?:there(?:'s| is)\s+)?(?:an?\s+|the\s+|one\s+)?([^,;.\n]{3,40}?)\s+(?:is|are)\s+(?:(?:right|just|very|quite)\s+)*(?:next door|near ?by|close ?by|near|opposite|behind|in front|across the (?:road|street)|(?:at|on|in) the corner)(?=\s*(?:[,.;!\n]|$))/iu;

/** "landmark add karo, SBI bank ke bagal mein" asks for a landmark to be added, so what follows is the landmark: "landmark: SBI bank ke bagal mein". Null when they do not say which. */
function addLandmark(t: string): string | null {
  const as = t.match(LM_AS);
  if (as) return `${t.slice(0, as.index!)} , landmark: ${as[1]} , ${t.slice(as.index! + as[0].length)}`;
  const m = t.match(LM_ASKED);
  if (!m) return t;
  const before = t.slice(0, m.index!),
    after = t.slice(m.index! + m[0].length).replace(/^[\s,:;.।-]+/, ''),
    clause = before.match(/[^,;.।\n]*$/)![0],
    place = stripTalk(clause)
      .replace(/\s*(?:ko|को|as|aur|and|और)\s*$/iu, '')
      .trim();
  if (place.length > 2 && (isAfterPlace(clause) || LM_PRE.test(clause) || /\s(?:ko|को)\s*$/iu.test(clause)))
    return `${before.slice(0, before.length - clause.length)} landmark: ${place} , ${after}`;
  if (!after) return null;
  return `${before} , landmark: ${after}`;
}
/** They put one part of the address right, or add a landmark, whatever the chat is about. */
export const fixesPart = (s: string) => {
  const t = clean(s);
  return (
    !NO_LANDMARK.test(t) &&
    (LM_ASKED.test(t) ||
      LM_AS.test(t) ||
      new RegExp(`${LM_WORD}\\s*(?:is|hai|है|:|-)\\s*\\S`, 'iu').test(t) ||
      t.split(/[,;.।\n]/).some((x) => new RegExp(`^.*${LM_WORD}\\s+\\S`, 'iu').test(x) && (isAfterPlace(x) || LM_PRE.test(x))) ||
      (onlyPart(t) && HOUSE_FIX.test(stripTalk(t))))
  );
};

/** What people name when they are asked what is near them. */
const PLACE = words(
  [
    ...`temple,mandir,masjid,mosque,church,gurudwara,gurdwara,dargah,school,vidyalaya,college,university,hospital,clinic,nursing home,bank,atm,market,bazaar,bazar,mall,park,garden,ground,maidan,stadium,station,metro,depot,bus stop,bus stand,petrol pump,petrol bunk,pump,bunk,theatre,theater,cinema,talkies,hotel,restaurant,dhaba,cafe,bakery,sweets,store,stores,shop,showroom,supermarket,kirana,dairy,medical,chemist,pharmacy,library,post office,police station,thana,court,gym,signal,chowk,chauraha,circle,flyover,bridge,pul,lake,talab,water tank,tanki,mandapam,marriage hall,kalyana mandapam,banquet,statue,kovil,koil,palli,palli koodam,marundhu kadai,kadai,crossing,junction,naka,office,workshop,garage,salon,parlour`.split(
      ',',
    ),
    ...`मंदिर,मस्जिद,गुरुद्वारा,चर्च,दरगाह,स्कूल,विद्यालय,कॉलेज,अस्पताल,हॉस्पिटल,क्लिनिक,बैंक,एटीएम,बाजार,मार्केट,मॉल,पार्क,बगीचा,मैदान,स्टेडियम,स्टेशन,मेट्रो,बस स्टॉप,बस स्टैंड,पेट्रोल पंप,सिनेमा,टॉकीज,होटल,ढाबा,बेकरी,दुकान,स्टोर,डेयरी,मेडिकल,केमिस्ट,डाकघर,पोस्ट ऑफिस,थाना,चौक,चौराहा,सर्कल,फ्लाईओवर,पुल,तालाब,टंकी,मूर्ति,ऑफिस`.split(
      ',',
    ),
    ...`கோவில்,கோயில்,மசூதி,சர்ச்,தேவாலயம்,பள்ளி,ஸ்கூல்,கல்லூரி,காலேஜ்,மருத்துவமனை,ஆஸ்பத்திரி,ஹாஸ்பிடல்,வங்கி,பேங்க்,ஏடிஎம்,சந்தை,மார்க்கெட்,பூங்கா,பார்க்,மைதானம்,ஸ்டேஷன்,மெட்ரோ,பஸ் ஸ்டாப்,பஸ் ஸ்டாண்ட்,பேருந்து நிலையம்,பெட்ரோல் பங்க்,தியேட்டர்,ஹோட்டல்,பேக்கரி,கடை,மெடிக்கல்,ஸ்டோர்,மண்டபம்,சிக்னல்,பாலம்,ஏரி,குளம்`.split(
      ',',
    ),
  ],
  'giu',
);
/** "School", "petrol pump": something that can stand near a house. */
export const namesPlace = (s: string) => s.search(PLACE) >= 0;
const NOTHING_NEAR =
  /\b(?:nothing|none|nope|dunno|no idea|not (?:really|sure|that i know|as such)|(?:do not|don'?t|dont|can'?t|cannot|cant) (?:know|have|think|remember)|there(?:'s| is| are) (?:no|not)|there(?:'s| is)n'?t|isn'?t (?:any|one|a)|no (?:\w+ ){0,3}(?:near\w*|around|here|there|close ?by))\b|\b(?:kuch+|koi|aisa)\b.{0,24}\b(?:nah?i|nahin|nhi|nai)\b|\b(?:pata|malum|maloom|yaad)\s+(?:nah?i|nahin|nhi)\b|\b(?:nah?i|nahin|nhi)\s+(?:pata|malum|maloom|hai)\b|(?:कुछ|कोई|ऐसा).{0,24}नहीं|(?:पता|मालूम|याद)\s+नहीं|नहीं\s+(?:पता|मालूम|है)|(?:ஒண்ணு|ஒன்னு|ஒன்று|எதுவு|ஏது|அப்படி).{0,24}(?:இல்ல|கிடையா)|தெரிய(?:ாது|ல|வில்லை)|\b(?:onn?um\w*|ethuvum\w*|edhuvum\w*|yedhuvum\w*|apdi)\b.{0,24}\b(?:illa\w*|kidaiy\w+)\b|\btheriya(?:la|lai|thu|dhu)\b/iu;
/** Said to us or about the building, so no name of a place. */
const NO_NAME = words(
  `come,coming,came,call,reach,reached,ask,asking,show,shows,see,tell,find,finds,know,knows,give,leave,ring,will,can,should,already,enough,sure,correct,right,fine,please,pls,map,maps,location,you,your,he,him,they,deliver,delivery,bring,send,kaafi,kafi,naam,karo,karna,kar,lena,dena,aana,aao,aake,batao,bata,bhejo,dhundh,mil,milega,jayega,puch,poochh,pooch,samajh,chalega,sahi,theek,new area,नाम,काफी,करो,करना,कर,लेना,देना,आना,आओ,बताओ,भेजो,मिल,पूछ,समझ,सही,ठीक,வாங்க,வந்து,கால்,போன்,சொல்,கேளு,கேட்டு,போதும்,சரி,vaanga,vandhu,call pannunga,sollunga,kelunga,podhum,sari`.split(
    ',',
  ),
  'iu',
);
/** "Leave it at the shop next door" tells the courier what to do. The shop is no landmark. */
const ORDER = words(
  `leave,give,hand,handover,drop,keep,ring,call,phone,come,wait,collect,pick,de dena,de do,dedo,de dijiye,rakh,rakhna,rakhwa,chhod,chod,bula,aana,aa jana,दे देना,दे दो,दे दीजिए,रख,छोड़,बुला,आना,கொடு,குடு,வெச்சு,வச்சு,விட்டு,kudu,kodu,vechu,vachu,vaanga`.split(
    ',',
  ),
);
const NEAR_LEAD =
    /^(?:(?:yes|yeah|ya|haan|ha|ok|okay|hmm|there(?:'s| is| are)|we have|you(?:'ll| will| can)? (?:see|find)|it(?:'s| is)|its|look for|near(?:by| to)?|next to|opposite|behind|beside|the|a|an|one|some|ek|bas|just|only|yahan|yaha|wahan|idhar|paas|pass|mein|me|saamne|mere|hamare|ghar|ke|हाँ|हां|एक|बस|यहाँ|यहां|पास|में|सामने|मेरे|हमारे|घर|के|ஆம்|ஆமா|ஒரு|இங்க|பக்கத்துல|பக்கத்தில்|எதிர்ல|எதிரில்|inga|oru|pakkath?ula|pakkathil|ethirla|ethiril|edhirla|(?:enga\s+)?veet+[ua](?:kku)?)(?![\p{L}\p{M}])[\s,.:]*)+/iu,
  NEAR_TAIL =
    /(?:[\s,.!।]+(?:(?:is|are|just|right|opposite|nearby|near ?by|near|close ?by|next door|in front|behind|here|there|around|outside|hai|hain|h|he|padta|padti|ke|ki|ka|paas|pass|saamne|samne|bagal|mein|me|है|हैं|के|पास|सामने|बगल|में|இருக்கு|irukku|iruku|பக்கத்துல|அருகில்|எதிர்ல)(?![\p{L}\p{M}])))+[\s,.!।]*$/iu;
/** The answer to "is a landmark near?": its name, null if there is none, undefined if it is about something else. */
export function landmarkIn(text: string, a: Pick<AddressParts, 'landmark' | 'line1'> | null): string | null | undefined {
  const t = clean(text),
    name = (s: string | undefined) => {
      const x = s?.replace(NEAR_LEAD, '').replace(NEAR_TAIL, '').trim();
      return x && /[\p{L}\p{M}]{2}/u.test(x) && !NO_NAME.test(norm(x)) && !NOTHING_NEAR.test(norm(x)) && !isSpeech(x) ? x : undefined;
    },
    /** "no idea, there is a big temple on the corner": from the words around the place. */
    place = () => {
      for (const part of t.split(/[,;.।\n!?]+|\s+(?:but|only|except|lekin|sirf|लेकिन|सिर्फ|ஆனா)\s+/iu)) {
        const m = [...part.matchAll(PLACE)][0];
        if (!m || NOTHING_NEAR.test(norm(part)) || ORDER.test(norm(part))) continue;
        const before = part.slice(0, m.index).split(/\s+/).filter(Boolean),
          kept: string[] = [];
        for (let w = before.pop(); w && kept.length < 3 && name(w); w = before.pop()) kept.unshift(w);
        return [...kept, m[0].trim() + part.slice(m.index + m[0].length).match(/^[\p{L}\p{M}]*/u)![0]].join(' ');
      }
    };
  if (NO_LANDMARK.test(t) || NOTHING_NEAR.test(norm(t))) return place() ?? null;
  return name(a?.landmark) ?? name(a?.line1) ?? place();
}

/** Not after "no.", "st." or "opp.", which are short for something. */
export const sentencesOf = (t: string) =>
  t
    .replace(/[\s,]+([.।])(?=\s|$)/gu, '$1')
    .split(
      /(?<=[!?।\n])\s*|(?<=[^\s.]{2,}[.])(?<!(?<![\p{L}\p{M}])(?:no|st|rd|nd|th|nr|mr|dr|jn|fl|co|ph|pl|bl|sec|opp|apt|soc|bldg|ext|extn|jr|sr|डॉ|नं)[.])\s+/iu,
    )
    .map((s) => s.trim())
    .filter(Boolean);

/** "Indira Nagar nahi, Vikas Nagar": the first half is what they do not mean. */
const NOT_THIS = new RegExp(`^${NO_THIS}[\\s.]*$`, 'iu');

export function parseAddress(raw: string, opts: { force?: boolean } = {}): AddressParts {
  // "ghar shift kar liya h. new address ...": this "h." is a word, not an initial.
  let t = clean(raw).replace(
    /((?:li?ya|ga?ya|kiya|diya|raha|rahe|rahi|hua|gaye|gayi|galat|sahi|badla|nahi|nhi|address|pata|rehta|rehte|rehti)\s+)(?:h|hu|hai|hain|hun)\.(?=\s)/giu,
    '$1hai!',
  );
  t = t.replace(/(?<![\p{L}\p{N}])(?=[\doO]*\d)(?=[\doO]*[oO])[1-9][\doO]{5}(?![\p{L}\p{N}])/gu, (m) => m.replace(/[oO]/g, '0')); // "4OOO13"
  const out: AddressParts = { rest: t };

  /** Takes the pincode out and ends the part before it: "near Kohinoor hotel 411011 and deliver tomorrow". */
  const cutPin = (before: string, after: string) =>
    /^\s*[.!?।]/u.test(after)
      ? `${before}\n${after.replace(/^[\s.!?।]+/u, '')}`
      : before + (/^\s*(?:ke|के|hai|है|$|[,;])/iu.test(after) ? ' ' : ' , ') + after;
  const said = [...t.matchAll(PIN_ALL)].map((x) => ({
    text: x[0],
    at: x.index,
    no: PIN_NO_AFTER.test(t.slice(x.index + x[0].length)) || PIN_NO_BEFORE.test(t.slice(0, x.index)),
  }));
  if (said.length > 1 || said[0]?.no) {
    const right = said.findLast((x) => !x.no);
    if (right) out.pincode = right.text.replace(/\s/g, '');
    else out.pinWrong = true;
    for (const x of said.reverse()) {
      const after = t.slice(x.at + x.text.length);
      t = cutPin(
        t.slice(0, x.at).replace(PIN_NO_BEFORE, ' '),
        x.no ? after.replace(PIN_NO_AFTER, ' ') : after.replace(/^\s*(?:hoga|hogi|hona chahiye|hai|है|होगा|h|dhaan|தான்|ஆகும்)(?![\p{L}\p{M}])/iu, ' '),
      );
    }
    t = t
      .replace(
        new RegExp(
          `(?<![\\p{L}])(?:sorry\\s+)?${PIN_WORD}(?:\\s*(?:is|hai|है|to|:|-|=|it|no\\.?|number|sorry|ko|change|update|from))*\\s*(?=,|$)`,
          'iu',
        ),
        ' ',
      )
      .replace(
        /(?:^|,)\s*(?:no wait|wait|oops|hold on|my bad|ruko|रुको|இருங்க|it is|its|it's|sorry|se|to|from|change|instead|actually|but|lekin|balki|बल्कि|से|को)\s*(?=,|$)/giu,
        ',',
      );
  }
  const keyed = said.length > 1 || out.pinWrong ? null : t.match(PIN_KEYED);
  const bare = keyed || out.pincode || out.pinWrong ? null : t.match(PIN_BARE);
  const short = keyed || bare || out.pincode || out.pinWrong || !(opts.force || looksLikeAddress(t)) ? null : t.match(PIN_SHORT_END);
  const m = keyed ?? bare ?? short;
  if (m) {
    const digits = m[1]!.replace(/\s/g, '');
    if (/^[1-9]\d{5}$/.test(digits)) out.pincode = digits;
    else out.badPincode = digits;
    t = cutPin(t.slice(0, m.index!), t.slice(m.index! + m[0].length));
  }

  t = t.replace(NO_LANDMARK, ' ').replace(/\.(?:\s*\.)+/g, '.'); // what is left where the pincode was
  const lm = addLandmark(t);
  if (lm === null) {
    out.wantsLandmark = true;
    t = t.replace(LM_ASKED, ' ');
  } else t = lm;
  t = t.replace(LM_FORMS, (m, at: number) => (ONLY_ADD.test(t.slice(at + m.length)) ? m : ' , landmark: ')).replace(LM_NOT_FIRST, '$1 ');
  for (const re of [NEXT_TO_US, IS_NEAR])
    t = t.replace(re, (m, place: string) => (isSpeech(place) || HOUSE_CUE.test(place) ? m : ` , landmark: ${place}`));

  // Sentence by sentence: complaints ("The address is wrong.") and other talk are not address text.
  const sentences = sentencesOf(t);
  const keep: string[] = [],
    rest: string[] = [];
  for (const s of sentences) {
    const isTalk =
      (!/[,;:]/.test(s) && !LM_KEY.test(s) && !namesPlace(s.match(LM_HI)?.[1] ?? s.match(LM_TA)?.[2] ?? '') && isSpeech(s)) ||
      (WAIT.test(s) && !HOUSE_CUE.test(s)) ||
      (COMPLAINT.test(s) && ADDRESS_WORD.test(s) && !/[:,]/.test(s)) ||
      (MOVED.test(s) && !/\d/.test(s));
    if (!isTalk && (looksLikeAddress(s) || LM_PRE.test(s) || LM_TA.test(s) || LM_HI.test(s) || isAfterPlace(s) || (opts.force && !/\?$/.test(s))))
      keep.push(s);
    else rest.push(s);
  }
  let a = keep.join(', ');
  // "Address galat hai, B-17 ..." or "House no is missing: B-17 ..." with the complaint in the same sentence.
  const first = a.match(/^[^,:]*(?:[,:]\s*|$)/)![0];
  if (COMPLAINT.test(first) && ADDRESS_WORD.test(first)) a = a.slice(first.length);
  // "naya likho: C-17, ..." The label goes; "landmark:", "Flat no:" and a building name stay.
  a = a.replace(/^([^,:\d]{2,40}):\s*/u, (m, l: string) =>
    LM_KEY.test(l + ' x') || UNIT_LABEL.test(l) || (HOUSE_CUE.test(l) && !/address|pata|पता|முகவரி/iu.test(l)) ? m : '',
  );

  // "B wing not A wing, B wing 1102": only what is right.
  a = a.replace(
    /(?<=^|[,;\n])\s*([^,;\n]{1,30}?)\s+not\s+([^,;\n]{1,30}?)\s*(?=[,;\n]|$)([\s\S]*)/iu,
    (m, right: string, wrong: string, more: string) =>
      /\d|wing|block|tower|floor|gate|sector|phase/iu.test(wrong)
        ? more.toLowerCase().includes(right.trim().toLowerCase())
          ? more.replace(/^[,;\s]+/, ' ')
          : ` ${right}${more}`
        : m,
  );
  const wrongMark = a.match(LM_KEY);
  if (wrongMark && NOT_A_LANDMARK.test(wrongMark[1]!))
    a = a.slice(0, wrongMark.index!) + ', ' + a.slice(wrongMark.index! + wrongMark[0].length).replace(/^[\s,.;]+/, '');
  for (const re of [LM_KEY, LM_PRE, LM_TA, LM_HI, LM_POST]) {
    const lm = a.match(re);
    if (!lm || (re === LM_POST && NOT_A_PLACE(lm))) continue;
    let v = (re === LM_PRE ? lm[2]! : (lm[1] ?? lm[2]!))
      .replace(TRAIL, '')
      .replace(re === LM_POST ? LEAD : /^$/, '')
      .replace(re === LM_POST ? /^(?:ghar|makan|house|घर|मकान|வீடு)\s+(?=\S)/iu : /^$/, '')
      .trim();
    if (re === LM_KEY || re === LM_HI || re === LM_TA) v = cleanPlace(v);
    if (re === LM_POST && WHOLE_ADDRESS.test(v) && v.split(/\s+/).length >= 5) {
      const parts = splitWhole(v);
      if (!parts) break; // keep it all as the address; the agent asks for a landmark
      out.landmark = parts[1];
      a = a.slice(0, lm.index!) + ' ' + parts[0] + ' ,' + a.slice(lm.index! + lm[0].length);
      break;
    }
    if (v.length >= 2) {
      out.landmark = v;
      a = a.slice(0, lm.index!) + ',' + a.slice(lm.index! + lm[0].length);
    }
    break;
  }
  if (out.landmark) {
    const [place, talk] = cutTalk(out.landmark);
    out.landmark = place;
    if (talk) rest.push(talk);
  }
  const segs = a
    .split(/[,;\n]+/)
    .map((s) => {
      if (onlyFine(s)) return s;
      const [place, talk] = cutTalk(s.trim());
      if (talk) rest.push(talk);
      return place;
    })
    .filter((s) => {
      const talk = isSpeech(s) || onlyFine(s) || ((NOT_THIS.test(s) || COMPLAINT.test(s)) && !/\d/.test(s));
      if (talk) rest.push(s);
      return !talk;
    })
    .map((s) =>
      stripTalk(s)
        .replace(TALK_END, '')
        .replace(TRAIL, '')
        .replace(/^(?:the\s+|my\s+)?(flat|house|plot|shop|room|door)\s+is\s+(?=\S*\d\S*$)/iu, '$1 ')
        .trim(),
    )
    .filter(
      (s) =>
        s &&
        !onlyFine(s) &&
        !/^(?:no|number|landmark|(?:(?:wal[ai]|ghar|makan|वाली|घर) )?(?:gali|lane|road|street|building|area|side|गली|रोड)|(?:(?:இருக்கு|என்|எங்க|my|mera|hamara|मेरा|हमारा)\s*)*(?:வீடு|ghar|makan|house|home|घर|मकान))$/iu.test(
          s,
        ),
    );
  const line: string[] = [];
  for (const [i, s] of segs.entries()) {
    if (PHONE_TALK.test(s) && !(HOUSE_CUE.test(s) && /^\S*\d/.test(s))) rest.push(s);
    else if (!/\d/.test(s) && (MOVED.test(s) || NOBODY_HOME.test(s))) rest.push(s);
    else if (isHouseNumber(s, segs[i + 1])) line.push(s);
    else if (CITY_RE.test(s)) out.city = s;
    else if (STATE_RE.test(s)) continue;
    else if (!HOUSE_CUE.test(s)) {
      // "deliver tomorrow evening" in the middle of an address
      if (hasWhen(s)) rest.push(s);
      else line.push(s);
    } else line.push(s);
  }
  let line1 = line.join(', ').slice(0, 200);
  const tail = line1.match(/^(.{5,}?)[\s-]+([\p{L}\p{M}]+)$/u); // "C-52 Malviya Nagar jaipur"
  if (tail && CITY_RE.test(tail[2]!)) {
    line1 = tail[1]!;
    out.city ??= tail[2]!;
  }
  if (line1.length >= 2 && /[\p{L}\p{N}]/u.test(line1)) out.line1 = line1;
  if (out.pincode && !out.city) out.city = CITY_BY_PIN[out.pincode.slice(0, 3)];
  out.rest = norm(rest.join(' ')).replace(/^[\s,.;]+|[\s,;]+$/g, '');
  return out;
}

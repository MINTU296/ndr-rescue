import { clean, norm } from './text.ts';
import { parseWhen } from './when.ts';

/**
 * Addresses are parsed here, locally, and never sent to an LLM (client's legal constraint).
 * What the parser cannot find, the agent asks for one field at a time.
 */
export type AddressParts = { line1?: string; landmark?: string; pincode?: string; badPincode?: string; city?: string; rest: string;
  /** "400013 is wrong", without the right one. */ pinWrong?: boolean };

export const CITY_BY_PIN: Record<string, string> = {
  '400': 'Mumbai', '110': 'Delhi', '560': 'Bengaluru', '302': 'Jaipur', '411': 'Pune', '641': 'Coimbatore', '226': 'Lucknow', '500': 'Hyderabad', '600': 'Chennai', '800': 'Patna',
};
const CITY_RE = /^(?:mumbai|bombay|(?:new )?delhi|bengaluru|bangalore|jaipur|pune|coimbatore|kovai|lucknow|hyderabad|chennai|patna|मुंबई|दिल्ली|नई दिल्ली|बेंगलुरु|जयपुर|पुणे|लखनऊ|हैदराबाद|चेन्नई|पटना|சென்னை|கோயம்புத்தூர்|கோவை|மும்பை|பெங்களூரு)$/iu;
const STATE_RE = /^(?:india|maharashtra|karnataka|rajasthan|tamil ?nadu|telangana|bihar|uttar pradesh|up|u\.p\.?|भारत|तमिलनाडु|தமிழ்நாடு)$/iu;

const PIN_WORD = '(?:pin\\s*-?\\s*codes?|pincodes?|pin|zip\\s*code|zip|postal code|पिन\\s*कोड|पिन|பின்\\s*கோடு|பின்கோடு|பின்|அஞ்சல் குறியீடு)';
const PIN_KEYED = new RegExp(`(?<![\\p{L}])${PIN_WORD}(?:\\s*(?:is|hai|है|no\\.?|number|:|-|=|should be|to|ko|correct|sahi))*\\s*[:\\-]?\\s*(\\d[\\d ]{1,8}\\d)(?!\\d)`, 'iu');
const PIN_BARE = /(?<![\d+/-])([1-9]\d{2}\s?\d{3})(?!\s?\d)/u;
const PIN_ALL = /(?<![\d+/-])[1-9]\d{2}\s?\d{3}(?!\s?\d)/gu;
/** "400013 nahi 400021", "not 400013", "400013 is wrong": the customer rules this pincode out. */
const PIN_NO_AFTER = /^\s*(?:(?:is|was|hai|है|to|तो|wala|वाला|ye|yeh)\s+)?(?:nahi|nahin|nhi|(?<=(?:is|was)\s+)not(?!\s*(?:\d|pin))|wrong|incorrect|galat|old|purana|नहीं|गलत|पुराना|இல்ல\S*|தப்ப?ு?\S*|தவறு|illai?|thappu)(?![\p{L}\p{M}])(?:\s*(?:hai|है|tha|था))?/iu;
const PIN_NO_BEFORE = /(?:\bnot|\binstead of|\bwas|\bgalat|\bwrong|\bold|\bpurana|गलत|पुराना|தப்பான|பழைய)\s*(?:pin\s*code|pincode|pin|पिन\s*कोड|पिनकोड|पिन|பின்\s*கோடு)?\s*$/iu;
const PIN_SHORT_END = /(?:^|[,\s-])(\d{4,5}|\d{7,8})(?=\s*(?:hai|है)?\s*[.।]?\s*$)/iu;

const END = '(?=\\s*(?:[,;\\n]|(?<!(?<![\\p{L}])(?:st|dr|mr|mrs|smt|sr|jr))\\.(?:\\s|$)|।|$))'; // "opp. St. Thomas Church" does not end at "St."
const LM_KEY = new RegExp(`(?<![\\p{L}])(?:land\\s*mark|लैंडमार्क|லேண்ட்மார்க்|அடையாளம்|nishani|निशानी)\\s*(?:is|hai|है|:|-)*\\s*([^,;\\n]+?)(?:\\s+(?:hai|है))?${END}`, 'iu');
const LM_PRE = new RegExp(`(?<![\\p{L}])(?:just\\s+)?(near(?:\\s*by| to)?|opposite(?: to)?|opp\\.?(?: to)?|behind|beside|next to|close to|adjacent to|in front of|above|नियर)\\s+(?:the\\s+)?([^,;\\n]+?)${END}`, 'iu');
const LM_POST = new RegExp(`([^,;\\n।]+?)\\s+(ke?\\s+pa+s+|ke\\s+sa+mne?y?|ke\\s+(?:pe+|pi+)ch+h?e?y?|ke\\s+ba+gal(?:\\s+me(?:in)?)?|ke\\s+nazdeek|के\\s+पास|के\\s+सामने|के\\s+पीछे|के\\s+बगल(?:\\s+में)?|के\\s+नज[़]?दीक|அருகில்|அருகே|அருகாமையில்|எதிரில்|எதிரே|எதிர்ல|பின்னால்|பின்னாடி|பின்புறம்|பக்கத்தில்|பக்கத்துல|பக்கம்|(?:முன்னாடி|முன்னால்|கிட்ட|kitta)(?=\\s*(?:[,.;]|$|இருக்கு|தான்|irukku|dhaan))|pakkath?ula|pakkathil|pakkam|ethiril|ethirla|arugil)(?![\\p{L}\\p{M}])(?:\\s+(?:hai|है|wala|wali))?`, 'iu');

const HOUSE_CUE = /(?<![\p{L}])(?:flat|house|plot|door|shop|room|block|tower|wing|floor|h\.?\s?no|d\.?\s?no|no\.|sector|street|st\.|road|rd\.?|lane|gali|gully|cross|main(?= (?:road|rd|st|street|gate|baza+r|market|chowk|cross)(?![\p{L}]))|\d+(?:st|nd|rd|th)? main|nagar|colony|society|apartments?|apts?|residency|residence|villa|bhavan|bhawan|niwas|enclave|layout|extension|extn|phase|stage|marg|chowk|vihar|puram|salai|theru|makan|ghar no|मकान|फ्लैट|प्लॉट|सेक्टर|गली|नगर|कॉलोनी|रोड|मार्ग|अपार्टमेंट|தெரு|நகர்|வீடு|சாலை|பிளாட்|எண்)(?![\p{L}\p{M}])/iu;
const HOUSE_NO = /(?<![\p{L}\p{N}])(?:[A-Za-z]{0,3}[-/ ]?\d{1,5}(?:[-/]?[A-Za-z0-9]{1,4})?)(?![\p{N}])/u;
export const looksLikeAddress = (s: string) => {
  const c = clean(s);
  return HOUSE_CUE.test(c) || (/,/.test(c) && HOUSE_NO.test(c)) || LM_KEY.test(c);
};
export const hasHouseNumber = (line1: string) => /\d/.test(line1);

const COMPLAINT = /(?:wrong|incorrect|incomplete|missing|\bmissed|not correct|not (?:there|mentioned|written|given)|forgot|left out|galat|adhura|\bbh(?:oo?|u+)l\b|(?:chh?oo?t|chh?ut|reh|miss ho)\s+g[ay]|(?:nahi|nahin|nhi)\s+(?:tha|thi|likha|likhi|diya|dala)\b|गलत|अधूरा|छूट|भूल|रह गया|नहीं\s*(?:था|थी|लिखा|दिया|डाला)|தப்ப|தவறு|தவறான|முழுமை|விடுபட்ட|விட்டு\s*(?:போ|ப்போ)|மறந்து)/iu;
const MOVED = /\b(?:moved|shifted)\b|\bshift (?:ho|kar)|शिफ्ट (?:हो|कर)|மாறி(?:ட்ட|விட்ட)/iu; // "we moved to a new house." is not the new address
const LM_TA = new RegExp(`(?:^|[,;\\n]\\s*)(?:பக்கத்துல|பக்கத்தில்|அருகில்|எதிரில்|எதிரே|எதிர்ல|பின்னாடி|முன்னாடி)\\s+([^,;\\n]+?)(?:\\s+(?:இருக்கு|இருக்கிறது|உள்ளது))?${END}`, 'iu');
/** "paas mein Reliance Fresh hai": the place comes after the "near" word. */
const LM_HI = new RegExp(`(?:^|[,;\\n]\\s*)(?:(?:mere\\s+)?ghar\\s+ke\\s+)?(?:pa+s|bagal|sa+mne|pe+che|pi+che|पास|बगल|सामने|पीछे)(?:\\s+(?:hi|ही))?(?:\\s+(?:me|mein|main|में))?\\s+(?!(?:me|mein|main|में|wal[aie]|cash|pais[ae]|money|change|nahi|वाल[ाेी]|कैश|पैस[ाे]|नकद|नहीं)(?![\\p{L}\\p{M}]))([^,;\\n]+?)(?<!nahi|nhi|नहीं)\\s+(?:hai|hain|h|है|हैं)${END}`, 'iu');
/** "... Sitapur Road pe hai ghar", "... is my address": talk around the address. */
const TALK_END = /\s+(?:(?:pe|par|mein|me|main|में|पर|पे)(?:\s+(?:hi|to|mera|hamara|apna|ghar|makan|hai|hain|h|r[ae]ht[aei]|hu|hun|hoon|hum|ab|abhi|ही|घर|मकान|मेरा|हमारा|है|हैं|रहता|रहते|रहती|हूं|हूँ|हम|अब))+|is\s+(?:my|our|the)\s+(?:(?:new|correct|right|current|full)\s+)*(?:address|place|home|house|flat)|(?:mera|hamara|yahi|yeh?)\s+(?:(?:naya|sahi)\s+)?(?:ghar|address|pata)(?:\s+hai)?|(?:मेरा|हमारा|यही)\s+(?:(?:नया|सही)\s+)?(?:घर|पता)(?:\s+है)?)[\s.।]*$/iu;
/** "before 6 o'clock" and "two days ago" use the same Tamil word as "in front of"; "to my mother" the same as "near". */
const NOT_A_PLACE = (m: RegExpMatchArray) => {
  if (!/முன்னா/u.test(m[2]!)) return /^(?:என்|உங்க|நம்ம|en|unga)$/iu.test(m[1]!.trim());
  const w = parseWhen(m[1]!, Date.now());
  return Boolean(w.date || w.slot || w.far) || /(?:றதுக்கு|தற்கு|நாள்|நேரம்)$/u.test(m[1]!);
};
const isAfterPlace = (s: string) => { const m = s.match(LM_POST); return Boolean(m && !NOT_A_PLACE(m)); };
/** Names a place near the customer. The LLM must not see these either. */
export const mentionsPlace = (s: string) => { const c = clean(s); return LM_KEY.test(c) || LM_PRE.test(c) || LM_TA.test(c) || LM_HI.test(c) || isAfterPlace(c); };
const UNIT_LABEL = /(?:no|number|नंबर|எண்)\.?\s*$/iu;
const ADDRESS_WORD = /(?:address|pin\s?code|पिन|பின்|\bpata\b|house|ghar|number|पता|घर|नंबर|முகவரி|வீட்டு|எண்)/iu;
const LEAD = /^(?:\s|[:,.\-]|(?:(?:sahi|सही|correct|right|baa?ki|बाकी|bas|बस|ye|yeh|ये|यह|rest)\s+(?:hai|है|is|one|sab|सब)|baa?ki|बाकी|(?:bas|बस)(?!\s*(?:stop|stand|depot|adda|स्टॉप|स्टैंड|अड्डा|डिपो))|(?:hum|main|हम|मैं)(?=\s+(?:r[ae]ht|रहत))|oh|oops|hi|hello|hey|well|wait|no wait|ruko|रुको|today|aaj|(?:rehta|rehti|rehte|rahta|rahti|rahte)\s+(?:hu|hun|hoon|hai|hain|h)|(?:रहता|रहती|रहते)\s+(?:हूँ|हूं|हैं)|இருக்கு|இருக்கிறது|yes|no|ok(?:ay)?|sorry|likho|likh lo|likhiye|note (?:karo|kar lo|down)|लिखो|लिखिए|लिख लो|haan|nahi|ji|please|pls|actually|so|and|aur|the|my|mera|mere|हाँ|हां|नहीं|मेरा|माफ़? ?कीजिए|மன்னிக்கவும்|என்|ஆம்|இல்லை)(?![\p{L}\p{M}])|(?:it(?:'?s| is| should be| must be)|(?:the )?(?:correct|right|actual) one is|should be|(?:(?:my |our |the )?(?:new |current )?(?:place|home|house|flat|location)|i am|i'm|(?:we|i)(?: have|'ve)? (?:moved|shifted)|(?:we|i) (?:now )?(?:live|stay))(?: now)?(?: (?:is|at|in|to))+|(?:the |my |new |naya |sahi |correct |right |full |complete |poora |pura |delivery |updated )*(?:address|pata)(?: (?:is|hai|should be|ka|yeh hai|ye hai))*|(?:नया |सही |पूरा )*पता(?: (?:है|यह है))?|(?:புதிய |புது |சரியான |முழு )*முகவரி)(?![\p{L}\p{M}])|(?:deliver|send|bring|bhejo|bhej do)\s+(?:it\s+)?(?:to|at|here)?(?![\p{L}])|(?:change|update)\s+(?:it\s+|to\s+|the\s+|my\s+|address\s+)*)+/iu;
const TRAIL = /(?:\s+(?:hai|hain|है|हैं|please|pls|ok|and|aur|और|at|par|pe|में|mein|ஆகும்)|[\s,.;:।-])+$/iu;

const hasWhen = (s: string) => { const w = parseWhen(s, Date.now()); return Boolean(w.date || w.slot || w.far); };
/** "Kohinoor hotel and pls deliver tomorrow morning" -> the place, and the talk about the day. */
function cutTalk(s: string): [string, string] {
  for (const m of s.matchAll(/\s+(?=(?:and|aur|please|pls|plz|kindly|deliver|send|bring|come|bhej\w*|delivery|और|कृपया|भेज\S*|डिलीवरी|மற்றும்|டெலிவரி)\s)/giu)) {
    if (m.index >= 2 && hasWhen(s.slice(m.index))) return [s.slice(0, m.index).trim(), s.slice(m.index).trim()];
  }
  return [s, ''];
}
/** "9/4, Nehru Nagar" or "12/3 Adyar" is a house, "9/4 evening" is a date. */
function isHouseNumber(s: string, next: string | undefined): boolean {
  const m = s.match(/^\d{1,4}\s?[/-]\s?\d{1,4}[a-z]?(?:\s+(.+))?$/iu), after = m?.[1] ?? next ?? '';
  return Boolean(m && (after.match(/\p{L}/gu)?.length ?? 0) >= 3 && !hasWhen(after) && !/^(?:ko|ke|se|tak|or|ya|को|के|से|तक|या|அன்று)(?![\p{L}\p{M}])/iu.test(after));
}
/** The number of a street, floor or cross is not the number of the house. */
const NOT_HOUSE_BEFORE = /(?:street|road|rd|st|sector|cross|main|gali|lane|phase|stage|block|ward|gate|सेक्टर|गली|रोड|தெரு|சாலை)\.?\s*(?:no|number|num|नंबर|எண்)?\.?\s*$/iu, NOT_HOUSE_AFTER = /^\s*(?:st|nd|rd|th|வது|ஆவது|वीं|वां)(?![\p{L}\p{M}])/iu;
const houseNumberIn = (line1: string) => [...line1.matchAll(new RegExp(HOUSE_NO.source, 'gu'))].find((m) => !NOT_HOUSE_BEFORE.test(line1.slice(0, m.index)) && !NOT_HOUSE_AFTER.test(line1.slice(m.index + m[0].length)) && !/(?:st|nd|rd|th)$/i.test(m[0]));
/** "no, flat number is 14" changes the house number in an address we already have. "door no is 16-11-511" adds it when there was none. */
export function fixHouseNumber(line1: string, said: string): string | null {
  const m = said.match(/^(?:(?:the|my|mera|मेरा)\s+)?(?:flat|house|door|plot|shop|room|h|d|makan|ghar(?: ka)?|मकान|फ्लैट|घर(?: का)?|வீட்டு|கதவு|பிளாட்)\s*\.?\s*(?:no\.?|number|num|nambar|नंबर|नं\.?|எண்|நம்பர்)?\s*(is|hai|है|:|-|to)?\s*([a-z]{0,2}[-/ ]?\d{1,5}(?:[-/]?[a-z0-9]{1,4}){0,3})$/iu);
  if (!m) return null;
  const old = houseNumberIn(line1), no = m[2]!;
  const unit = /^(?:the |my |mera |मेरा )?(?:flat|room|shop|फ्लैट|பிளாட்)/iu.test(said) && !/(?<![\p{L}])(?:flat|room|shop|unit|apt|फ्लैट|பிளாட்)/iu.test(line1); // "flat 5" in "22 Lake Road"
  if (old && !unit) return line1.slice(0, old.index!) + no + line1.slice(old.index! + old[0].length);
  return `${m[1] || /\s(?:ka|का)\s/iu.test(said) ? no : said}, ${line1}`;
}

export function parseAddress(raw: string, opts: { force?: boolean } = {}): AddressParts {
  let t = clean(raw);
  const out: AddressParts = { rest: t };

  /** Takes the pincode out and ends the part before it: "near Kohinoor hotel 411011 and deliver tomorrow". */
  const cutPin = (before: string, after: string) => /^\s*[.!?।]/u.test(after) ? `${before}\n${after.replace(/^[\s.!?।]+/u, '')}` : before + (/^\s*(?:ke|के|hai|है|$|[,;])/iu.test(after) ? ' ' : ' , ') + after;
  const said = [...t.matchAll(PIN_ALL)].map((x) => ({ text: x[0], at: x.index, no: PIN_NO_AFTER.test(t.slice(x.index + x[0].length)) || PIN_NO_BEFORE.test(t.slice(0, x.index)) }));
  if (said.length > 1 || said[0]?.no) {
    const right = said.findLast((x) => !x.no);
    if (right) out.pincode = right.text.replace(/\s/g, ''); else out.pinWrong = true;
    for (const x of said.reverse()) {
      const after = t.slice(x.at + x.text.length);
      t = cutPin(t.slice(0, x.at).replace(PIN_NO_BEFORE, ' '), x.no ? after.replace(PIN_NO_AFTER, ' ') : after.replace(/^\s*(?:hoga|hogi|hona chahiye|hai|है|होगा|h|dhaan|தான்|ஆகும்)(?![\p{L}\p{M}])/iu, ' '));
    }
    t = t.replace(new RegExp(`(?<![\\p{L}])(?:sorry\\s+)?${PIN_WORD}(?:\\s*(?:is|hai|है|to|:|-|=|it|no\\.?|number|sorry|ko|change|update|from))*\\s*(?=,|$)`, 'iu'), ' ').replace(/(?:^|,)\s*(?:no wait|wait|oops|hold on|my bad|ruko|रुको|இருங்க|it is|its|it's|sorry|se|to|from|change|instead|actually|but|lekin|balki|बल्कि|से|को)\s*(?=,|$)/giu, ',');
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

  t = t.replace(/\.(?:\s*\.)+/g, '.'); // what is left where the pincode was

  // Sentence by sentence: complaints ("The address is wrong.") and other talk are not address text.
  const sentences = t.replace(/[\s,]+([.।])(?=\s|$)/gu, '$1').split(/(?<=[!?।\n])\s*|(?<=[^\s.]{2,}[.])(?<!(?<![\p{L}\p{M}])(?:no|st|rd|nd|th|nr|mr|dr|jn|fl|co|ph|pl|bl|sec|opp|apt|soc|bldg|ext|extn|jr|sr|डॉ|नं)[.])\s+/iu).map((s) => s.trim()).filter(Boolean);
  const keep: string[] = [], rest: string[] = [];
  for (const s of sentences) {
    const isTalk = (COMPLAINT.test(s) && ADDRESS_WORD.test(s) && !/[:,]/.test(s)) || (MOVED.test(s) && !/\d/.test(s));
    if (!isTalk && (looksLikeAddress(s) || LM_PRE.test(s) || LM_TA.test(s) || LM_HI.test(s) || isAfterPlace(s) || (opts.force && !/\?$/.test(s)))) keep.push(s);
    else rest.push(s);
  }
  let a = keep.join(', ');
  // "Address galat hai, B-17 ..." or "House no is missing: B-17 ..." with the complaint in the same sentence.
  const first = a.match(/^[^,:]*(?:[,:]\s*|$)/)![0];
  if (COMPLAINT.test(first) && ADDRESS_WORD.test(first)) a = a.slice(first.length);
  // "naya likho: C-17, ..." The label goes; "landmark:", "Flat no:" and a building name stay.
  a = a.replace(/^([^,:\d]{2,40}):\s*/u, (m, l: string) => (LM_KEY.test(l + ' x') || UNIT_LABEL.test(l) || (HOUSE_CUE.test(l) && !/address|pata|पता|முகவரி/iu.test(l)) ? m : ''));

  for (const re of [LM_KEY, LM_PRE, LM_TA, LM_HI, LM_POST]) {
    const lm = a.match(re);
    if (!lm || (re === LM_POST && NOT_A_PLACE(lm))) continue;
    let v = (re === LM_PRE ? lm[2]! : lm[1]!).replace(TRAIL, '').replace(re === LM_POST ? LEAD : /^$/, '').replace(re === LM_POST ? /^(?:ghar|makan|house|घर|मकान|வீடு)\s+(?=\S)/iu : /^$/, '').trim();
    if (re === LM_KEY) v = v.replace(/^(?:near|opposite|opp\.?|behind|beside|next to)\s+(?:the\s+)?/iu, '').replace(LM_POST, '$1').trim();
    if (v.length >= 2) { out.landmark = v; a = a.slice(0, lm.index!) + ',' + a.slice(lm.index! + lm[0].length); }
    break;
  }
  if (out.landmark) { const [place, talk] = cutTalk(out.landmark); out.landmark = place; if (talk) rest.push(talk); }
  const segs = a.split(/[,;\n]+/).map((s) => { const [place, talk] = cutTalk(s.trim()); if (talk) rest.push(talk); return place; }).map((s) => s.trim().replace(LEAD, '').replace(TALK_END, '').replace(TRAIL, '').trim()).filter((s) => s && !/^(?:no|number|landmark|(?:(?:wal[ai]|ghar|makan|वाली|घर) )?(?:gali|lane|road|street|building|area|side|गली|रोड)|(?:(?:இருக்கு|என்|எங்க|my|mera|hamara|मेरा|हमारा)\s*)*(?:வீடு|ghar|makan|house|home|घर|मकान))$/iu.test(s));
  const line: string[] = [];
  for (const [i, s] of segs.entries()) {
    if (isHouseNumber(s, segs[i + 1])) line.push(s);
    else if (CITY_RE.test(s)) out.city = s;
    else if (STATE_RE.test(s)) continue;
    else if (!HOUSE_CUE.test(s)) { // "deliver tomorrow evening" in the middle of an address
      const w = parseWhen(s, Date.now());
      if (w.date || w.slot || w.far) rest.push(s); else line.push(s);
    } else line.push(s);
  }
  let line1 = line.join(', ').slice(0, 200);
  const tail = line1.match(/^(.{5,}?)[\s-]+([\p{L}\p{M}]+)$/u); // "C-52 Malviya Nagar jaipur"
  if (tail && CITY_RE.test(tail[2]!)) { line1 = tail[1]!; out.city ??= tail[2]!; }
  if (line1.length >= 2 && /[\p{L}\p{N}]/u.test(line1)) out.line1 = line1;
  if (out.pincode && !out.city) out.city = CITY_BY_PIN[out.pincode.slice(0, 3)];
  out.rest = norm(rest.join(' ')).replace(/^[\s,.;]+|[\s,;]+$/g, '');
  return out;
}

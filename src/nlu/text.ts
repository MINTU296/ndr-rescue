import { oneSpelling } from './spelling.ts';

export type Lang = 'en' | 'hi' | 'hinglish' | 'ta';

/** Keeps case (addresses need it) but makes digits, quotes and invisible characters uniform. */
export function clean(s: string): string {
  return s
    .normalize('NFC')
    .replace(/[\u200B-\u200F\u2060\uFEFF]/g, '')
    .replace(/[\uFF01-\uFF5E]/g, (d) => String.fromCharCode(d.charCodeAt(0) - 0xfee0)) // ＳＴＯＰ, as some keyboards write it
    .replace(/[०-९]/g, (d) => String(d.charCodeAt(0) - 0x0966))
    .replace(/[௦-௯]/g, (d) => String(d.charCodeAt(0) - 0x0be6))
    .replace(/[‘’`´]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[–—]/g, '-')
    .replace(/[^\S\n]+/g, ' ') // every kind of space: a long run of them made some patterns take a minute
    .replace(/ ?\n[ \n]*/g, '\n')
    .trim();
}
/** "Wapas hi bhej do", "mat hi bhejo": "hi" only adds weight, but it stands between two words that the rules look for side by side. */
const WEIGHT =
  /(?<![\p{L}\p{M}])((?:wapas|vapas|wapis|vapis|return|वापस|वापिस|रिटर्न)\s+(?:hi|hee|to|toh|ही|तो)|(?:nahi|nahin|nhi|mat|नहीं|मत)\s+(?:hi|hee|ही))\s+(?=(?:le|la|bhej|bhij|kar|kr|de|do|ja|chal|mang|laut|rakh|ho|aa|chahiye|chaiye|ले|ला|भेज|भिज|कर|दे|दो|जा|चल|मंग|लौट|रख|हो|आ|चाहिए)[\p{L}\p{M}]*)/gu;
/** Lower-cased, nukta-free, chandrabindu -> anusvara, and one spelling per word. Lexicon entries go through the same function. */
export function norm(s: string): string {
  return oneSpelling(
    clean(s)
      .normalize('NFD')
      .replace(/\u093C/g, '')
      .normalize('NFC')
      .replace(/ँ/g, 'ं')
      .toLowerCase()
      .replace(/([a-z])\1{2,}/g, '$1$1'),
  ).replace(WEIGHT, (_, x: string) => x.replace(/\s+\S+$/u, '') + ' ');
}

const L = '(?<![\\p{L}\\p{M}\\p{N}])';
const R = '(?![\\p{L}\\p{M}\\p{N}])';
const TAMIL = /[\u0B80-\u0BFF]/;
/** Whole-word matcher that works for Devanagari. Tamil entries match as stems, because Tamil adds suffixes. */
export function words(src: string[], flags = 'u'): RegExp {
  const all = src.map(norm).sort((a, b) => b.length - a.length),
    gap = (w: string) => w.replace(/ /g, '\\s+');
  const whole = all.filter((w) => !TAMIL.test(w)).map(gap),
    stems = all.filter((w) => TAMIL.test(w)).map((w) => gap(w.length > 3 ? w.replace(/்$/, '') : w));
  // The word-boundary checks appear once, not once per word. Per word, compiling took seconds and froze the server on the first message.
  return new RegExp(`${L}(?:${[whole.length ? `(?:${whole.join('|')})${R}` : '', ...stems].filter(Boolean).join('|')})`, flags);
}

const HINGLISH = words(
  [
    'hai',
    'hain',
    'hoon',
    'hu',
    'nahi',
    'nahin',
    'nhi',
    'kal',
    'parso',
    'parson',
    'ko',
    'mein',
    'ka',
    'ki',
    'bhai',
    'bhaiya',
    'karo',
    'kar',
    'karna',
    'haan',
    'han',
    'theek',
    'thik',
    'sahi',
    'aaj',
    'shaam',
    'subah',
    'dopahar',
    'mujhe',
    'mera',
    'mere',
    'meri',
    'ghar',
    'chahiye',
    'kya',
    'kyun',
    'kyu',
    'aur',
    'abhi',
    'bhej',
    'bhejo',
    'bhejna',
    'tum',
    'aap',
    'jao',
    'aao',
    'aana',
    'galat',
    'wapas',
    'pehle',
    'baad',
    'paas',
    'toh',
    'yeh',
    'ye',
    'woh',
    'koi',
    'maine',
    'batao',
    'bekaar',
    'bekar',
    'pagal',
    'lunga',
    'dunga',
    'raat',
    'gaya',
    'tha',
    'thi',
    'wala',
    'kaun',
    'kab',
    'kahan',
    'kitna',
    'bilkul',
    'band',
    'mat',
    'accha',
    'acha',
    'yaar',
    'ji',
    'liye',
    'se',
    'kiya',
    'baje',
    'din',
    'sakta',
    'sakte',
    'sakti',
    'raha',
    'rahe',
    'rahi',
    'hum',
    'naya',
    'pata',
    'galti',
    'h',
    'karunga',
    'karungi',
    'karenge',
    'karein',
    'dungi',
    'denge',
    'lungi',
    'lenge',
    'dobara',
    'badalna',
    'badal',
    'kijiye',
    'dijiye',
    'bhejiye',
    'warna',
    'varna',
    'kardo',
    'krdo',
    'kr do',
    'karwa',
    'karwao',
    'karwana',
    'karwado',
    'karva',
    'karvao',
    'de do',
    'dedo',
    'bhejdo',
    'chahie',
  ],
  'gu',
);
const TANGLISH = words(
  [
    'naalai',
    'nalaikku',
    'naalaiku',
    'naalaikku',
    'maalai',
    'kaalai',
    'vendam',
    'venam',
    'venum',
    'vaanga',
    'illa',
    'illai',
    'irukku',
    'seri',
    'aama',
    'aamaa',
    'anuppunga',
    'pannunga',
    'pannala',
    'innaiku',
    'enna',
    'epo',
    'eppo',
    'mudiyathu',
    'mudiyadhu',
    'konjam',
    'ungal',
    'enaku',
    'enakku',
    'saayangalam',
    'mathiyam',
    'marunaal',
    'unga',
    'veetu',
    'veedu',
    'solren',
    'apram',
    'tharen',
    'kaasu',
    'panam',
    'kaalaila',
    'maalaila',
    'niruthunga',
    'idhu',
    'adhu',
    'edhu',
    'yaaru',
    'naan',
    'naanga',
    'neenga',
    'romba',
    'kitta',
    'epdi',
    'epadi',
    'eppadi',
    'eppo',
    'ippo',
    'ippove',
    'innum',
    'innoru',
    'pakkathula',
    'pakkathu',
    'pakkam',
    'thappu',
    'thappa',
    'kudu',
    'podu',
    'podunga',
    'varen',
    'varum',
    'varala',
    'varanga',
    'varaanga',
    'varalama',
  ],
  'gu',
);
/** Tamil in Latin letters adds its endings to the word: "pannadheenga", "kettutu", "veetla". Not Panna, Anupam, Vandhana, pottery or solution. */
const TA_STEMS =
  /(?<![\p{L}\p{M}\p{N}])(?:pann(?:u|a[dlr]|ave|it|id|ir|in|re)\w*|panna(?=\s+(?:ven|mudi|num|la\b|ka|po))|soll[aiu]\w*|solr\w+|sonn[ae]\w*|anupp(?:a|i|u(?!r))\w*|anup(?:u|i)(?:ng|tt?|d)\w*|k[ou]d[ou](?:ng(?!all)|kk|th|pp)\w*|van(?:dh|th)(?!ana)\w*|varu(?:v|ng)\w*|vara(?:dh|tt)\w*|pott(?:r|u|en|id)\w*|kett(?:u|en|a)\w*|iru(?:k|nd|nth|ng)\w*|vee(?:t|tt)(?:l|u)\w*|theri(?:y|nj|nch)\w*|mudi(?:y|nj|nch|ch)\w*|vaang\w*|vangi[tnk]\w*|edu(?:ng|th|kk)\w*)/gu;
const ENGLISH = words(
  [
    'the',
    'is',
    'are',
    'please',
    'want',
    'i',
    'my',
    'deliver',
    'tomorrow',
    'today',
    'evening',
    'morning',
    'afternoon',
    'it',
    'was',
    'can',
    'this',
    'that',
    'you',
    'not',
    'wrong',
    'send',
    'when',
    'what',
    'who',
    'where',
    'how',
    'and',
    'will',
    'have',
    'after',
    'near',
    'pay',
    'did',
    "don't",
    'dont',
    'never',
    'me',
    'your',
    'to',
    'cancel',
    'return',
    'come',
  ],
  'gu',
);

/** English words Hinglish uses too ("to" is also "toh"), so they do not outvote a Hindi word: "discount do warna return". */
const BORROWED = words(['return', 'cancel', 'pay', 'to'], 'gu');

/** Language of this message, or null when it is too short or neutral to tell ("ok", "STOP", "560038"). */
export function detectLang(raw: string): Lang | null {
  const t = norm(raw);
  const count = (re: RegExp) => (t.match(re) ?? []).length;
  const dev = count(/[\u0900-\u097F]/gu),
    tam = count(/[\u0B80-\u0BFF]/gu);
  if (tam > 1 && tam >= dev) return 'ta';
  if (dev > 1) return 'hi';
  const ta = count(TANGLISH) + count(TA_STEMS),
    hin = count(HINGLISH),
    en = count(ENGLISH);
  if (ta > 0 && ta >= hin) return 'ta';
  if (hin > 0 && (hin >= 2 || hin >= en - count(BORROWED))) return 'hinglish';
  if (en > 0) return 'en';
  return null;
}
export const hasUnsupportedScript = (s: string) => /[\u0980-\u0B7F\u0C00-\u0D7F\u0600-\u06FF]/.test(s);

const TN = /chennai|coimbatore|madurai|salem|trichy|tiruchirappalli/i;
const HINDI_BELT = /delhi|lucknow|patna|jaipur|kanpur|varanasi|bhopal|indore|gurugram|noida/i;
export function openingLang(pref: string | null | undefined, city: string): Lang {
  const p = (pref ?? '').toLowerCase();
  if (p === 'hi' || p === 'hindi') return 'hi';
  if (p === 'ta' || p === 'tamil') return 'ta';
  if (p === 'hinglish') return 'hinglish';
  if (p) return 'en';
  return TN.test(city) ? 'ta' : HINDI_BELT.test(city) ? 'hinglish' : 'en';
}

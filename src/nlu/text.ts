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
    .replace(/[ \t\u00A0]+/g, ' ')
    .trim();
}
/** Lower-cased, nukta-free, chandrabindu -> anusvara. Lexicon entries go through the same function. */
export function norm(s: string): string {
  return clean(s)
    .normalize('NFD')
    .replace(/\u093C/g, '')
    .normalize('NFC')
    .replace(/ँ/g, 'ं')
    .toLowerCase()
    .replace(/([a-z])\1{2,}/g, '$1$1');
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
    'panna',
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
  ],
  'gu',
);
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
  const ta = count(TANGLISH),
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

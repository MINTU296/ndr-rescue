import type { Slot } from '../tms/client.ts';
import { norm, words } from './text.ts';

// ---- Calendar (IST) ----
const IST = 5.5 * 3600_000;
export const istNow = (now: number) => new Date(now + IST); // read with getUTC*
export const isoDay = (now: number, offset = 0) => new Date(now + IST + offset * 86400_000).toISOString().slice(0, 10);
export const weekday = (iso: string) => new Date(iso + 'T00:00:00Z').getUTCDay();
const SLOT_ENDS: Record<Slot, number> = { morning: 12, afternoon: 16, evening: 20 };

export type DateProblem = 'sunday' | 'too_far' | 'past';
export function checkDate(iso: string, slot: Slot | null, now: number): DateProblem | null {
  if (iso < isoDay(now)) return 'past';
  if (iso > isoDay(now, 3)) return 'too_far';
  if (weekday(iso) === 0) return 'sunday';
  if (iso === isoDay(now)) {
    const h = istNow(now).getUTCHours();
    if (h >= (slot ? SLOT_ENDS[slot] : SLOT_ENDS.evening)) return 'past';
  }
  return null;
}
/** Days the customer can still pick. */
export function openDays(now: number, slot: Slot | null = null): string[] {
  return [0, 1, 2, 3].map((o) => isoDay(now, o)).filter((d) => !checkDate(d, slot, now));
}

// ---- Mentions ----
type Mention = {
  kind: 'date' | 'slot';
  value: string;
  start: number;
  end: number;
  dropped?: boolean;
  /** They said no to it. */ refused?: boolean;
  /** Said no to together with the day before it: "not tomorrow evening". */ withDay?: boolean;
};

/** People type these words in many ways ("tommorow", "tmrrw", "thrusday"). A list never holds them all, so the common slips are put right first. */
const SPELLING: [RegExp, string][] = [
  [/(?<![a-z])(?:t[ou]?m+[aeo]?r+[aeo]?w+|t[ou]m+[aeo]?r+[ao]|tmrr?o?w?|2m+[ao]?r+[aeo]?w*)(?![a-z])/gu, 'tomorrow'],
  [/(?<![a-z])day\s*(?:af+t*[eau]?r+|afte|aft)\s*(?=tomorrow|tom\b|kal\b)/gu, 'day after '],
  [/(?<![a-z])n+a+l+a+(?:nn?a?i*k+|nn?i?k+)[aeiu]+(?![a-z])/gu, 'naalanaikku'],
  [/(?<![a-z])n+a+l+a*[iy]*(?:k+[aeiu]*)?\s*(?:ku\s+)?ma+r+u\s*n+a+l+(?:[aeiou]*k+[aeiu]*)?(?![a-z])/gu, 'naalanaikku'], // "naalaiku marunaal"
  [/நாளை(?:க்கு)?\s*மறு\s*நாள/gu, 'நாளன்னைக்கு'],
  [/(?<![a-z])kl(?=\s+(?:su?bah?|sha*m|dopahar|raat|morning|evening|afternoon|ko|tak)(?![a-z]))/gu, 'kal'],
  [/(?<![a-z])pa?rso+n?(?![a-z])/gu, 'parso'],
  [/\b((?:any|every|each|all) day|days?) after(?=\s+\d)/gu, '$1 , after'],
  [/\bday after(?=\s+\d)/gu, 'day , after'],
  [/\b(morning|afternoon|evening|night)s\b/gu, '$1 '],
  [/\baf(?:tr|ter|t)no+n\b/gu, 'afternoon'],
  [/\b(\d{1,2})\s*o['’]?\s?clo?ck\b/gu, '$1 baje'],
  [
    /\b(?:first thing|early)\s+(?:in the morning\s+)?(tomorrow|tmrw?|kal|today|on \p{L}+day)\b|\b(tomorrow|tmrw?|kal|day after tomorrow|\p{L}+day)\s+(?:first thing|early)\b(?!\s+(?:evening|afternoon))/gu,
    '$1$2 morning',
  ],
  [/(?<![a-z])we[dn]+[ae]?n?e?sd[ae]?y(?![a-z])/gu, 'wednesday'],
  [/(?<![a-z])th(?:u|ur|ru|rus|urs|u?r?e?s)d[ae]?y(?![a-z])/gu, 'thursday'],
  [/(?<![a-z])fr[iy]?da?y(?![a-z])/gu, 'friday'],
  [/(?<![a-z])sat[aeu]?r?d[ae]?y(?![a-z])/gu, 'saturday'],
  [/(?<![a-z])t[ue]+[se]+d[ae]?y(?![a-z])/gu, 'tuesday'],
  [/(?<![a-z])mo?nd[ae]?y(?![a-z])/gu, 'monday'],
];
/** "shukrwar", "guruwaar", "budhvr": the vowels come and go, the consonants stay. */
const VAAR: Record<string, string> = {
  rvvr: 'sunday',
  tvr: 'sunday',
  smvr: 'monday',
  mnglvr: 'tuesday',
  bdvr: 'wednesday',
  grvr: 'thursday',
  vrvr: 'thursday',
  brhsptvr: 'thursday',
  vrhsptvr: 'thursday',
  skrvr: 'friday',
  skrvrv: 'friday',
  snvr: 'saturday',
  snvvr: 'saturday',
};
const weekdayBySound = (w: string) =>
  VAAR[
    w
      .replace(/w/g, 'v')
      .replace(/([sdbp])h/g, '$1')
      .replace(/[aeiouy]/g, '')
      .replace(/(.)\1+(?=.)/g, (m, c) => (c === 'v' ? m : c))
  ] ?? w;
/** Hours in words: "छह बजे", "dhai baje", "baarah se do ke beech", "ஆறு மணி". Only where an hour is meant: "do din" stays two days. */
const HOUR_WORDS: Record<string, string> = {
  एक: '1',
  दो: '2',
  तीन: '3',
  चार: '4',
  पांच: '5',
  पाँच: '5',
  छह: '6',
  छः: '6',
  छे: '6',
  सात: '7',
  आठ: '8',
  नौ: '9',
  दस: '10',
  ग्यारह: '11',
  बारह: '12',
  डेढ़: '1',
  डेढ: '1',
  ढाई: '2',
  ek: '1',
  do: '2',
  teen: '3',
  char: '4',
  chaar: '4',
  panch: '5',
  paanch: '5',
  chhe: '6',
  che: '6',
  chah: '6',
  chhah: '6',
  saat: '7',
  aath: '8',
  nau: '9',
  das: '10',
  dus: '10',
  gyarah: '11',
  gyara: '11',
  barah: '12',
  baarah: '12',
  bara: '12',
  dedh: '1',
  derh: '1',
  dhai: '2',
  dhaai: '2',
  adhai: '2',
  ஒரு: '1',
  ரெண்டு: '2',
  இரண்டு: '2',
  மூணு: '3',
  மூன்று: '3',
  நாலு: '4',
  நான்கு: '4',
  அஞ்சு: '5',
  ஐந்து: '5',
  ஆறு: '6',
  ஏழு: '7',
  எட்டு: '8',
  ஒன்பது: '9',
  பத்து: '10',
  பதினொரு: '11',
  பன்னிரண்டு: '12',
  பன்னெண்டு: '12',
};
const HW = Object.keys(HOUR_WORDS)
    .map(norm)
    .sort((a, b) => b.length - a.length)
    .join('|'),
  HOUR_OF = Object.fromEntries(Object.entries(HOUR_WORDS).map(([k, v]) => [norm(k), v]));
const HALF_PAST = /(?<![\p{L}\p{M}])(?:साढ[़]?े|सवा|sa+dh?e|sava|sawa)\s+(?=\S+\s*(?:बजे|baje|bje))/gu;
const WORD_HOUR = new RegExp(`(?<![\\p{L}\\p{M}])(${HW})(?=\\s*(?:बजे|बजने|baje|bje|bajey|மணி|mani(?![a-z])))`, 'gu');
const WORD_HOURS = new RegExp(
  `(?<![\\p{L}\\p{M}])(${HW}|\\d{1,2})(\\s*(?:se|से|to|-)\\s*)(${HW}|\\d{1,2})(?=\\s*(?:बजे|baje|bje|के बीच|ke be+ch|ke bich))`,
  'gu',
);
const DAY_WORDS: [RegExp, number][] = [
  [words(['narson', 'tarson', 'narso', 'tarso', 'नरसों', 'तरसों', 'नरसो', 'तरसो'], 'gu'), 3],
  [
    words(
      [
        'day after tomorrow',
        'day after tmrw',
        'day after tmr',
        'day after tom',
        'dayafter tomorrow',
        'day after',
        'parso',
        'parson',
        'parsoo',
        'parsu',
        'परसों',
        'परसो',
        'डे आफ्टर टुमॉरो',
        'நாளை மறுநாள்',
        'நாளைமறுநாள்',
        'நாளை மறு நாள்',
        'நாளன்னைக்கு',
        'நாளன்னைக்கே',
        'நாளன்று',
        'naalai marunaal',
        'nalai marunal',
        'naalanaikku',
        'nalannaiku',
      ],
      'gu',
    ),
    2,
  ],
  [
    words(
      [
        'tomorrow',
        'tommorow',
        'tommorrow',
        'tomorow',
        'tmrw',
        'tmr',
        'tmrow',
        'tomo',
        '2moro',
        '2morrow',
        'kal',
        'कल',
        'टुमॉरो',
        'टुमारो',
        'டுமாரோ',
        'நாளை',
        'நாளைக்கு',
        'நாளைக்கே',
        'naalai',
        'nalai',
        'naalaiku',
        'nalaiku',
        'nalaikku',
        'naalaikku',
        'nalaki',
        'naalaki',
        'nalikku',
        'naliku',
      ],
      'gu',
    ),
    1,
  ],
  [
    words(
      [
        'today',
        'tonight',
        'aaj',
        'aj',
        'आज',
        'टुडे',
        'டுடே',
        'இன்று',
        'இன்னைக்கு',
        'இன்னைக்கே',
        'இன்னிக்கு',
        'இன்னிக்கே',
        'இன்றைக்கு',
        'இன்றைக்கே',
        'இன்றே',
        'innaiku',
        'innaikku',
        'indru',
      ],
      'gu',
    ),
    0,
  ],
];
/** "This evening" is today, but "nobody came this morning" asks for nothing. */
const PART = '(?:morning|afternoon|evening|eve|noon|night)\\b',
  THIS_PART = new RegExp(`\\bthis\\s+(?=${PART})`, 'gu'),
  PART_TODAY = new RegExp(`\\b(?:this|today)\\s+(?:in the\\s+)?${PART}`, 'gu'),
  CLAUSE_END = /[.!?,;\n।]/u,
  DID = /\b(?:did|didn'?t|never|nobody|no ?one)\b/u,
  WENT =
    /\b(?:was|were|had|came|called|rang|left|went|got|waited|reached|visited|knocked|tried|missed|returned|received|saw|told|said|cancell?ed|refused|attempted|happened)\b/gu,
  MEANT = /\b(?:was|were)\s+(?:supposed|meant|scheduled|promised|to|going)\b/u,
  ASKS = /\b(?:come|deliver|redeliver|send|bring|try|reschedule|book|please|pls|again|ask\w*|want\w*|request\w*)\b/u;
const happened = (t: string, at: number) => {
  const from = Math.max(...['.', '!', '?', ',', ';', '\n', '।'].map((x) => t.lastIndexOf(x, at))) + 1,
    len = t.slice(at).search(CLAUSE_END),
    clause = t.slice(from, len < 0 ? undefined : at + len),
    past = [...clause.matchAll(WENT)].at(-1);
  return DID.test(clause) || MEANT.test(clause) || (past !== undefined && !ASKS.test(clause.slice(past.index)));
};
const NOW_DELIVER =
  /(?:(?:deliver|send|bring|come)\s+(?:it\s+)?(?:right\s+)?now|abhi\s+(?:bhej|aa\b|aao|deliver|la\b)|अभी\s+(?:भेज|आ|ला)|இப்போ\S*\s+(?:அனுப்|வா|கொண்டு))/gu;
const WEEKDAYS: [RegExp, number][] = (
  [
    [['sunday', 'itvaar', 'itwar', 'itwaar', 'ravivar', 'ravivaar', 'raviwar', 'रविवार', 'इतवार', 'संडे', 'சண்டே', 'ஞாயிறு', 'ஞாயிற்று', 'nyayiru'], 0],
    [['monday', 'mon', 'somvar', 'somvaar', 'somwar', 'सोमवार', 'मंडे', 'மண்டே', 'திங்கள்', 'திங்கட்', 'thingal', 'thingal kizhamai', 'thingakizhamai'], 1],
    [
      [
        'tuesday',
        'tue',
        'tues',
        'mangalvar',
        'mangalvaar',
        'mangalwar',
        'mangal ko',
        'मंगलवार',
        'मंगल को',
        'ट्यूजडे',
        'டியூஸ்டே',
        'டூஸ்டே',
        'செவ்வாய்',
        'sevvai',
      ],
      2,
    ],
    [
      [
        'wednesday',
        'wed',
        'budhvar',
        'budhvaar',
        'budhwar',
        'budh ko',
        'बुधवार',
        'बुध को',
        'वेडनेसडे',
        'वेन्सडे',
        'வெட்னஸ்டே',
        'வென்ஸ்டே',
        'புதன்',
        'budhan',
        'puthan',
        'pudhan',
        'budhan kizhamai',
        'puthan kizhamai',
      ],
      3,
    ],
    [
      [
        'thursday',
        'thu',
        'thurs',
        'guruvar',
        'guruvaar',
        'guruwar',
        'veervar',
        'veerwar',
        'virvar',
        'guru ko',
        'brihaspativar',
        'brihaspatiwar',
        'brahaspativar',
        'vrihaspativar',
        'bruhaspativar',
        'गुरुवार',
        'गुरूवार',
        'गुरु को',
        'बृहस्पतिवार',
        'ब्रहस्पतिवार',
        'बृहस्पति को',
        'वीरवार',
        'थर्सडे',
        'தர்ஸ்டே',
        'வியாழ',
        'வியாழன்',
        'வியாழக்',
        'viyazhan',
        'vyazhan',
        'viyalan',
        'vyalan',
        'viyazhakizhamai',
      ],
      4,
    ],
    [
      [
        'friday',
        'fri',
        'shukravar',
        'shukrawar',
        'shukravaar',
        'shukra ko',
        'शुक्रवार',
        'शुक्र को',
        'फ्राइडे',
        'ஃப்ரைடே',
        'பிரைடே',
        'ப்ரைடே',
        'வெள்ளி',
        'velli',
        'velli kizhamai',
        'vellikizhamai',
        'vellikilamai',
      ],
      5,
    ],
    [
      [
        'saturday',
        'sat',
        'shanivar',
        'shaniwar',
        'shanivaar',
        'shani ko',
        'शनिवार',
        'शनि को',
        'सैटरडे',
        'சாட்டர்டே',
        'சனிக்கிழமை',
        'சனி',
        'sani kizhamai',
      ],
      6,
    ],
  ] as [string[], number][]
).map(([w, d]) => [words(w, 'gu'), d]);
// "not tomorrow, the day after that": counted from the day just mentioned.
const NEXT_DAY = words(
  [
    'next day',
    'the next day',
    'the day after that',
    'day after that',
    'following day',
    'uske agle din',
    'agle din',
    'uske baad wale din',
    'उसके अगले दिन',
    'अगले दिन',
    'அதற்கு அடுத்த நாள்',
    'அடுத்த நாள்',
    'adutha naal',
  ],
  'gu',
);
const PREV_DAY = words(
  [
    'the day before that',
    'day before that',
    'a day before that',
    'one day before that',
    'one day before',
    'a day before',
    'one day earlier',
    'a day earlier',
    'usse ek din pehle',
    'us se ek din pehle',
    'uske ek din pehle',
    'ek din pehle',
    '1 din pehle',
    'usse pehle wale din',
    'उससे एक दिन पहले',
    'उसके एक दिन पहले',
    'एक दिन पहले',
    '1 दिन पहले',
    'அதற்கு முந்தைய நாள்',
    'அதற்கு முந்தின நாள்',
    'அதுக்கு முந்தின நாள்',
    'முந்தைய நாள்',
    'முந்தின நாள்',
    'ஒரு நாள் முன்னாடி',
    'ஒரு நாள் முன்பு',
    'oru naal munnadi',
  ],
  'gu',
);
/** "Call me one day before" is not a new delivery day. */
/** "a day before Christmas", "क्रिसमस से एक दिन पहले": the day named next to it is the one to count from. */
const DAY_BEFORE = /(?<![\p{L}])(?:(?:the|a|one|1)\s+)?day\s+(?:before|prior to)\s+(?:the\s+)?(?!tomorrow|yesterday|that\b)/gu;
const NOTICE = /\b(?:call|inform|tell|msg|message|notify|phone|bata\w*)\b|बता|कॉल|फोन|சொல்|கால்|போன்/u;
// Holidays people name instead of a date: [month, day].
const HOLIDAYS: [RegExp, number, number][] = [
  [words(['christmas eve', 'xmas eve'], 'gu'), 12, 24],
  [
    words(
      ['christmas day', 'christmas', 'xmas day', 'xmas', 'x-mas', 'bada din', 'bade din', 'क्रिसमस', 'बड़ा दिन', 'बड़े दिन', 'கிறிஸ்துமஸ்', 'கிறிஸ்மஸ்'],
      'gu',
    ),
    12,
    25,
  ],
  [words(["new year's eve", 'new years eve', 'new year eve'], 'gu'), 12, 31],
  [words(["new year's day", 'new years day', 'new year day', 'new year', 'naya saal', 'नया साल', 'नए साल', 'புத்தாண்டு'], 'gu'), 1, 1],
  [words(['republic day', 'गणतंत्र दिवस', 'குடியரசு தினம்'], 'gu'), 1, 26],
  [words(['independence day', 'स्वतंत्रता दिवस', 'சுதந்திர தினம்'], 'gu'), 8, 15],
];
const WEEKEND = words(['weekend', 'weekends', 'week end', 'वीकेंड', 'வீக்கெண்ட்', 'வீக்எண்ட்'], 'gu');
const FAR = words(
  [
    'next week',
    'next month',
    'after a week',
    'one week',
    'a week later',
    'week later',
    'month end',
    'agle hafte',
    'agle hafta',
    'agle week',
    'agle mahine',
    'ek hafte',
    'hafte baad',
    'अगले हफ्ते',
    'अगले सप्ताह',
    'अगले महीने',
    'एक हफ्ते',
    'அடுத்த வாரம்',
    'அடுத்த மாதம்',
    'ஒரு வாரம்',
    'adutha vaaram',
  ],
  'gu',
);
const NUM: Record<string, number> = {
  one: 1,
  two: 2,
  three: 3,
  four: 4,
  five: 5,
  ek: 1,
  do: 2,
  teen: 3,
  char: 4,
  chaar: 4,
  paanch: 5,
  एक: 1,
  दो: 2,
  तीन: 3,
  चार: 4,
  पांच: 5,
  ஒரு: 1,
  இரண்டு: 2,
  ரெண்டு: 2,
  மூன்று: 3,
  மூணு: 3,
};
const COUNT =
  '(?:\\d{1,2}|a|an|one|two|three|four|five|six|seven|ten|few|couple of|many|several|ek|do|teen|chaar|char|paanch|panch|kai|kitne|kuch|एक|दो|तीन|चार|पांच|कई|कितने|कुछ|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு|நாலு|அஞ்சு|பல|oru|rendu|renda|moonu|naalu|anju|pala)';
const SPAN_EN = `${COUNT}\\s*(?:days?|weeks?|months?)`,
  SPAN_HI = `${COUNT}\\s*(?:din|dino|dinon|hafte|hafta|hafton|week|mahine|mahina)`,
  SPAN_DEV = `${COUNT}\\s*(?:दिन|दिनों|हफ्ते|हफ्ता|हफ्तों|महीने|महीना)`;
/** "5 days late", "waiting since 3 days", "4 din ho gaye", "மூணு நாள் ஆச்சு": how long it took so far. That is no day to deliver. */
const SO_FAR = [
  `\\b(?:since|waiting(?: for)?|waited(?: for)?|been|been waiting(?: for)?|past|last|already|delay(?:ed)? (?:by|of)|late by|more than|over|almost|nearly|it'?s|it is)\\s+(?:(?:the|for|already|been|almost|nearly|over|more than|past|last|about|around)\\s+)*${SPAN_EN}(?!\\s+(?:from now|later|after))\\b`,
  `(?<![\\p{L}\\p{N}])${SPAN_EN}\\s+(?:(?:is|has|have|are|already|now)\\s+)*(?:late|delay\\w*|ago|back|already|now|passed|over|gone|overdue|(?:and|but)\\s+(?:still|no|nothing|nobody|not)|since|waiting)\\b`,
  `(?<![\\p{L}\\p{N}])${SPAN_HI}\\s+(?:se(?!\\s+(?:pehle|pahle))|(?:to\\s+|toh\\s+)?ho\\s?(?:ga\\w*|gy\\w*|chuk\\w*|rah\\w*)|late|lat|beet\\w*|bit\\w*|nikal\\w*|guzar\\w*|lag\\s?(?:ga\\w*|gy\\w*)|upar)\\b`,
  `(?<![\\p{L}\\p{M}\\p{N}])${SPAN_DEV}\\s+(?:से(?!\\s+पहले)|(?:तो\\s+)?हो\\s?(?:ग|चुक|रह)\\S*|लेट|बीत\\S*|निकल\\S*|गुजर\\S*|लग\\s?ग\\S*|ऊपर)`,
  `(?<![\\p{L}\\p{M}\\p{N}])${COUNT}\\s*(?:(?:நாளா|வாரமா|மாசமா|மாதமா)(?:க|வே)?(?![\\p{L}\\p{M}])|(?:நாள்|நாளு|நாட்கள்|வாரம்|மாசம்|மாதம்)\\s*(?:ஆச்சு|ஆகுது|ஆகிடுச்சு|ஆயிடுச்சு|ஆகி|ஆயி|லேட்|தாமத|வெயிட்|காத்து|தாண்டி)\\S*)`,
  `\\b${COUNT}\\s*(?:(?:naala|naalaa|naalaga|vaarama|vaaramaa|maasama)\\b|(?:naal|naalu|vaaram|varam|maasam)\\s+(?:a+chu|aagudhu|aagi\\w*|aayi\\w*|late|wait\\w*|thaandi\\w*)\\b)`,
  // "10 din pehle order kiya tha". But "Friday nahi, usse ek din pehle" names a day.
  `(?<!(?:\\bse|\\busse|से|उससे|விட|\\bvida)\\s+)(?<![\\p{L}\\p{M}\\p{N}])(?:${SPAN_HI}\\s+(?:pehle|pahle)|${SPAN_DEV}\\s+पहले|${COUNT}\\s*(?:நாள்|வாரம்|மாசம்|மாதம்)\\s*(?:முன்னாடி|முன்னால|முன்பு|முன்)|${COUNT}\\s*(?:naal|vaaram|varam|maasam)\\s+(?:munnadi|munnala|munadi))(?=\\s+(?:(?:hi|to|toh|bhi|ही|तो|भी|ye|yeh|maine|मैंने|naan|நான்)\\s+)*(?:order|mang\\w*|bol\\w*|aay?a\\w*|aaye|kiya|diya|van\\w*|sonn\\w*|ऑर्डर|मंग\\S*|बोल\\S*|आय\\S*|आए|किया|दिया|ஆர்டர்|வந்த\\S*|சொன்ன\\S*|வாங்க\\S*))`,
].map((x) => new RegExp(x, 'gu'));
/** "I am away for 5 days", "out of town for a week" */
const AWAY_FOR =
  /\b(?:away|out|out of (?:town|station|city)|travell?ing|on leave|on vacation|on holiday|not (?:there|home|at home|in town|available|here))\s+for\s+(?:(?:the\s+)?(?:next\s+)?(?:[4-9]|[1-9]\d|four|five|six|seven|ten)\s+days|(?:a|one|two|the)\s+(?:weeks?|months?))\b|(?<![\p{L}\p{N}])(?:(?:[4-9]|[1-9]\d|chaar|char|paanch)\s+din|(?:ek|do)\s+(?:hafte|hafta|mahine))\s+(?:ke liye|k liye)\s+(?:bahar|baahar|out|gaon|gaanv)\b|(?:(?:[4-9]|[1-9]\d|चार|पांच)\s+दिन|(?:एक|दो)\s+(?:हफ्ते|महीने))\s+(?:के लिए)\s+(?:बाहर|गांव)|\b(?:in|after)\s+(?:a |one |two |three |couple of |a couple of |few |a few |\d\s*)(?:weeks?|months?)\b|(?:ஒரு|இரண்டு|ரெண்டு|\d)\s*(?:வாரம்|வாரத்து\S*|மாசம்|மாதம்)\s*(?:கழித்து|கழிச்சு|அப்புறம்|பிறகு)|\b(?:oru|rendu|\d)\s*(?:vaaram|varam|maasam)\s*(?:kazhich\w*|kalich\w*|apr?am|apparam|appuram|piragu)\b/gu;
const REL =
  /(?<![\p{L}\p{N}])(?:(?:in|after)\s+)?(\d{1,2}|one|two|three|four|five|ek|do|teen|chaar|char|paanch|एक|दो|तीन|चार|पांच|ஒரு|இரண்டு|ரெண்டு|மூன்று|மூணு)\s*(?:days?|din|dino|दिन|दिनों|நாள்|நாட்கள்|நாளில்|naal|நாளுக்கு|naaluku|naalukku)(?:\s*(?:later|baad|அப்புறம்|கழிச்சு|ku apr?am|ku appuram|apr?am|appuram|ke baad|के बाद|बाद|கழித்து|பிறகு|kazhichu))?/gu;
const MONTHS: Record<string, number> = {
  jan: 1,
  feb: 2,
  mar: 3,
  apr: 4,
  may: 5,
  jun: 6,
  jul: 7,
  aug: 8,
  sep: 9,
  oct: 10,
  nov: 11,
  dec: 12,
  जनवरी: 1,
  दिसंबर: 12,
  दिसम्बर: 12,
  ஜனவரி: 1,
  டிசம்பர்: 12,
};
const MON =
  'jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|june?|july?|aug(?:ust)?|sept?(?:ember)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?|जनवरी|दिसंबर|दिसम्बर|ஜனவரி|டிசம்பர்';
const D_MON = new RegExp(`(?<!\\d)(\\d{1,2})(?:st|nd|rd|th)?\\s*(?:of\\s+)?(${MON})(?![a-z])`, 'gu');
const MON_D = new RegExp(`(?<![a-z])(${MON})\\s*(\\d{1,2})(?:st|nd|rd|th)?(?!\\d)`, 'gu');
const D_ONLY =
  /(?<!\d)(\d{1,2})(?:st|nd|rd|th|\s*(?:ko|को)(?![\p{L}\p{M}])|\s*(?:tareekh|tarikh|tareek|तारीख|தேதி|ஆம் தேதி|ம் தேதி))(?!\s*(?:floor|cross|main|street|road|lane|block|stage|phase|sector|avenue|manzil))(?![a-z\d])/gu;
const DMY = /(?<![\d/])(\d{1,2})[/.-](\d{1,2})(?:[/.-](\d{2,4}))?(?![\d/])/gu;

const SLOT_WORDS: [RegExp, Slot][] = [
  [
    words(
      [
        'morning',
        'mrng',
        'mrg',
        'forenoon',
        'first half',
        'subah',
        'subha',
        'subeh',
        'savere',
        'sawere',
        'saveray',
        'savera',
        'sabere',
        'sabera',
        'sawera',
        'subh',
        'suba',
        'sube',
        'सुबह',
        'सवेरे',
        'सुबे',
        'मॉर्निंग',
        'मोर्निंग',
        'मार्निंग',
        'மார்னிங்',
        'மோர்னிங்',
        'மாணிங்',
        'காலை',
        'காலையில்',
        'kaalai',
        'kaalaila',
        'kalaila',
        'kalaiyil',
        'kaalaiyil',
        'kaalaile',
        'kaalaiku',
      ],
      'gu',
    ),
    'morning',
  ],
  [
    words(
      [
        'afternoon',
        'noon',
        'after noon',
        'lunch time',
        'लंच',
        'லஞ்ச்',
        'lunch',
        'khana khane ke baad',
        'khane ke baad',
        'खाना खाने के बाद',
        'second half',
        'dopahar',
        'dopehar',
        'dupahar',
        'duphar',
        'dophar',
        'dopeher',
        'dopahr',
        'dupeher',
        'दोपहर',
        'दुपहर',
        'आफ्टरनून',
        'अफ्टरनून',
        'आफ़्टरनून',
        'ஆப்டர்நூன்',
        'ஆஃப்டர்நூன்',
        'அஃப்டர்நூன்',
        'அப்டர்நூன்',
        'ஆப்டர் நூன்',
        'மத்தியான',
        'மதியம்',
        'மத்தியானம்',
        'பிற்பகல்',
        'mathiyam',
        'madhiyam',
        'madiyam',
        'mathiyanam',
        'madhyanam',
        'mathiyaanam',
        'madhiyaanam',
      ],
      'gu',
    ),
    'afternoon',
  ],
  [
    words(
      [
        'evening',
        'evng',
        'eve',
        'night',
        'tonight',
        'shaam',
        'sham',
        'saam',
        // "shyam ko bhejna" is the evening, "shyam ko de dena" is a person
        'shyam (?:ko|tak|me|mein)(?! (?:de|dedo|dena|dijiye|do|bol|bata|call|phone|pakda|milega))',
        'raat',
        'rat ko',
        'raathiri',
        'rathiri',
        'saayandhiram',
        'sayandhiram',
        'saayandram',
        'saayanthiram',
        'sayanthiram',
        'saayandharam',
        'sayantharam',
        'eveng',
        'evining',
        'evenin',
        'evnin',
        'evning',
        'शाम',
        'सायं',
        'रात',
        'ईवनिंग',
        'इवनिंग',
        'ईव्निंग',
        'नाइट',
        'ஈவினிங்',
        'ஈவ்னிங்',
        'ஈவினிங',
        'ஈவ்நிங்',
        'நைட்',
        'ராத்திரி',
        'சாயந்தரம்',
        'சாயந்தர',
        'சாயங்கால',
        'சாயந்திர',
        'மாலை',
        'மாலையில்',
        'இரவு',
        'சாயங்காலம்',
        'சாயந்திரம்',
        'maalai',
        'malaiyil',
        'maalaila',
        'malaila',
        'saayangalam',
        'sayangalam',
        'saayangaalam',
        'sayangaalam',
        'sayantharam',
        'saayandharam',
        'saayantharam',
        'sayandharam',
        'sayanthiram',
        'saayanthiram',
        'saindhram',
        'sayandram',
        'evening la',
        'after office',
        'after work',
        'office ke baad',
        'ऑफिस के बाद',
        'ஆபீஸ் முடிஞ்சு',
        'office mudinju',
        'office mudinjadhum',
      ],
      'gu',
    ),
    'evening',
  ],
];
const TIME =
  /(?<![\d:/-])(after|before|by|till|around)?\s*(\d{1,2})(?:[:.](\d{2}))?(?:\s*(?:-|to|se|and|से)\s*(\d{1,2}))?\s*((?:am|pm)(?![a-z])|a\.m\.?|p\.m\.?|baje|bje|bajey|bajhe|o'?clock|बजे|மணி\S*|mani(?:ku|kku|ki)?(?![a-z]))(?:\s*(?:(ke baad|के बाद|baad|बाद|க்கு மேல்|க்கு பிறகு|பிறகு)|(se pehle|से पहले|tak|तक|க்குள்)))?/gu;
const BARE_TIME = /\b(after|before|by|around|at|post)\s+(\d{1,2})(?![\d:]|\s*(?:days?|din|hours?|hrs?|weeks?|mins?|%|rs|\/|-))/gu;
const BETWEEN = /\b(?:between|btw|from)\s+(\d{1,2})\s*(?:-|to|and|&)\s*(\d{1,2})(?!\d)\s*((?:am|pm)(?![a-z]))?/gu;
/** "I work till 6, any time after that": after 6. */
const AFTER_THAT =
  /\b(?:till|until|upto|up to|by|at)\s+(\d{1,2})(?::\d{2})?\s*(am|pm)?\b(?=[^.!?]{0,30}\b(?:after that|afterwards|post that)\b)|(?<![\d:])(\d{1,2})(?::\d{2})?\s*(?:baje\s+|बजे\s+)?(?:tak|तक)(?![\p{L}\p{M}])(?=[^.!?।]{0,30}(?:\b(?:uske|iske)\s+baad\b|(?:उसके|इसके)\s+बाद))/gu;
// "10-11" and "1 to 2" are hours, not 10 November. "2-3 days" is neither.
const HOURS =
  /(?<![\d/.:-])(\d{1,2})\s*(?:-|to|se|से)\s*(\d{1,2})(?![\d/.:-]|\s*(?:days?|din|दिन|நாள்|weeks?|hours?|hrs?|ghante|floor|st\b|nd\b|rd\b|th\b))/gu;
const CLOCK = /(?<![\d:/-])(\d{1,2}):([0-5]\d)(?![\d:])/gu;
const GREETING =
  /(?:good|gud|gd|happy)\s*(?:morning|afternoon|evening|night|mrng)|शुभ\s*(?:प्रभात|संध्या|रात्रि)|காலை\s*வணக்கம்|மாலை\s*வணக்கம்|(?:happy|merry)\s+(?:christmas|xmas|new year)/gu;
export const FLEX = words([
  'anytime',
  'any time',
  'any slot',
  'whole day',
  'all day',
  'full day',
  'kabhi bhi',
  'kisi bhi time',
  'kisi bhi samay',
  'koi bhi time',
  'pura din',
  'poora din',
  'din bhar',
  'कभी भी',
  'किसी भी समय',
  'पूरा दिन',
  'दिन भर',
  'எப்போது வேண்டுமானாலும்',
  'எப்ப வேணும்னாலும்',
  'எந்த நேரமும்',
  'eppo venumnalum',
]);

/** "I was at home all day" is a complaint, not "any time suits me". */
const ALL_DAY = /\b(?:all|whole|full|p[ou]+r[ae])\s+(?:day|din)\b|\bdin bhar\b|पूर[ाे] दिन|दिन भर/u,
  WAS_THERE = /\b(?:was|were|waited|waiting|tha|thi|intezaa?r)\b|\bwait (?:kiya|kar)|\bghar p\S+ the\b|था|थी|थे|इंतज/u;

const NEG_AFTER = new RegExp(
  words([
    'nahi',
    'nahin',
    'nhi',
    'mat',
    'not',
    "isn't",
    "won't",
    'wont',
    "can't",
    'cant',
    'cannot',
    "doesn't",
    'no',
    'busy',
    'bahar',
    'outside',
    'travelling',
    'traveling',
    'unavailable',
    'tha',
    'thi',
    'was',
    'नहीं',
    'मत',
    'था',
    'थी',
    'थे',
    'बाहर',
    'व्यस्त',
    'முடியாது',
    'வேண்டாம்',
    'இல்லை',
    'மாட்டேன்',
    'இல்ல',
    'வேணாம்',
    'வேண்டா',
    'வராத',
    'வர வேண்டா',
    'முடியல',
    'na aana',
    'na aao',
    'na aaye',
    'na aaiye',
    'na bhejna',
    'na bhejo',
    'na karna',
    'न आना',
    'ना आना',
    'न आओ',
    'ना आओ',
    'न आएं',
    'ना आएं',
    'न भेजना',
    'ना भेजना',
    'mudiyathu',
    'mudiyadhu',
    'mudiyaathu',
    'mudiyaadhu',
    'mudiyadu',
    'mudiyala',
    'mudiyale',
    'vendam',
    'vendaam',
    'venam',
    'venaam',
    'illa',
  ]).source + '|\\bva+ra+(?:dh?|th?)+[ei]+(?:n+g+[ao]*)?\\b',
  'u',
);
/** "tomorrow evening I have a meeting", "kal shaam ko shaadi hai". Not "after my meeting". */
const PLANS_AFTER =
  /^\W*(?:(?:ko|को|because|as|coz|i|we|mera|meri|mere|hamare|hamari|mujhe|have|hv|has|got|will be|am|are|at|in|on|a|an|my|some|our|the|ek|ghar (?:pe|par|me|mein)|मेरा|मेरी|हमारी|हमारा|हमारे|एक|घर (?:में|पे|पर)|எனக்கு|வீட்டுல|வீட்ல|ஒரு|enakku|oru)\s+){0,5}(?:meetings?|class|exam|interview|function|wedding|sha+di|marriage|flight|train|appointment|party|duty|shift|pu?ooja|puja|kalya+nam|vise(?:sh|s)am|मीटिंग|क्लास|परीक्षा|एग्जाम|इंटरव्यू|फंक्शन|शादी|फ्लाइट|ट्रेन|पूजा|पार्टी|ड्यूटी|மீட்டிங்|கிளாஸ்|பரீட்சை|எக்ஸாம்|இன்டர்வியூ|ஃபங்ஷன்|பங்ஷன்|விசேஷம்|கல்யாணம்|ஃப்ளைட்|பார்ட்டி|டூட்டி)(?![\p{L}\p{M}])(?!.*(?:\b(?:baad|after|pehle|before|over|khatam|lands?|ends?|finish\w*|till|tak|apram|appuram)\b|बाद|पहले|खत्म|तक|அப்புறம்|பிறகு|முன்|முடிஞ்ச|முடிந்த))/u;
const AWAY = /^\s*(?:have|busy|away|out)\b/u,
  /** "busy tomorrow", "away in the evening". Not "going out for christmas lunch", which names no day to stay away from. */
  AWAY_THEN = /^\s*(?:busy|away|out)\s+(?:(?:on|in|this|the|at)\s+){0,2}$/u;
const WAS = /\b(?:tha|thi|was)\b|था|थी|थे/u;
const NEG_BEFORE =
  /(?:\bnot|n't|\bcannot|\bcant|\bwont|\bdont|\bno ?one|\bnobody|\bno(?=\s+(?!wait|make|change|actually|its?\b|it's|i (?:want|need|prefer)|rather|sorry|only|instead|put|book|keep|do it|let'?s|can (?:you|u)|how about|better|just|deliver|come|send|bring|sir|madam|bro|bhai|yaar|no\b|ji\b|thanks|i am|i will|kal|aaj)\S*\s)|\bhave (?:a |an |my |some )?(?:call|meeting|class|exam|work|appointment|flight|function|wedding|shift)|\bbusy|\baway|\bout)\s(?:(?!\b(?:come|deliver|send|bring|redeliver|please|so|but|make|change|instead)\b).){0,28}$/u;
/** "don't deliver today" */
const NEG_VERB = /\b(?:don'?t|do not|never)\s+(?:deliver|send|come|bring)(?:\s+(?:it|this|the (?:parcel|order)))?(?:\s+on)?\s*$/u;
/** "no morning" rules the morning out. "no tomorrow evening" and "no wait evening" correct the last answer. */
const NO_SLOT = /\bno\s$/u;

const CORRECTED_DAY = /\b(?:not|nahi|nahin|nhi|instead)\b|नहीं|இல்ல/u;
const CORRECTED = /\b(?:no|nahi|nahin|nhi|wait|ruk\w*|actually|sorry|rather|balki|illa|illai)\b|नहीं|रुक|बल्कि|सॉरी|இல்ல|வேண்டாம்|வேணாம்|இருங்க/u;

const NEXT = /(?<![\p{L}\p{M}])(?:next|agl[aei]|अगल[ाेी]|அடுத்த|adutha)\s+$/u,
  COMING = /(?<![\p{L}\p{M}])(?:coming|upcoming|aane\s*wal[aei]|आने\s*वाल[ाेी]|வர்ற|வரும்|varra|varum)\s+$/u;
const NEXT_WEEK =
  /(?<![\p{L}\p{M}])(?:next\s+week(?:'?s)?|agl[aei]\s+(?:hafte|hafta|week)|अगले\s+(?:हफ्ते|सप्ताह|वीक)|அடுத்த\s+வாரம\S*|adutha\s+vaaram)(?:\s+(?:on|ke?|ki|के|की|la|ல))?/u;
const NEXT_WEEK_BEFORE = new RegExp(NEXT_WEEK.source + '[\\s,]*$', 'u'),
  NEXT_WEEK_AFTER = new RegExp('^\\s*' + NEXT_WEEK.source, 'u');
/** "friday" said on a Friday is today. "next friday" never is, and "next week friday" is a day of next week, counted from Monday. */
function resolveWeekday(d: number, now: number, before = '', after = '') {
  const today = istNow(now).getUTCDay(),
    ahead = (d - today + 7) % 7;
  if (NEXT_WEEK_BEFORE.test(before) || NEXT_WEEK_AFTER.test(after)) return isoDay(now, 7 - ((today + 6) % 7) + ((d + 6) % 7));
  return isoDay(now, (ahead < 2 && NEXT.test(before)) || (ahead === 0 && COMING.test(before)) ? ahead + 7 : ahead);
}
function resolveDayOfMonth(day: number, month: number | null, now: number): string | null {
  if (day < 1 || day > 31) return null;
  for (let o = 0; o < 62; o++) {
    const iso = isoDay(now, o);
    if (Number(iso.slice(8)) === day && (month === null || Number(iso.slice(5, 7)) === month)) return iso;
  }
  return month === null ? null : '9999-12-31';
}
function hourToSlot(h: number, mer: string | undefined, before: boolean): Slot | null {
  if (h > 23) return null;
  const pm = mer?.startsWith('p'),
    am = mer?.startsWith('a');
  if (pm && h < 12) h += 12;
  else if (am && h === 12) h = 0;
  else if (!am && !pm && h >= 1 && h <= 8) h += 12; // "5 baje" is 5 pm; nobody asks for a 5 am delivery
  const x = before ? h - 0.5 : h;
  return x < 12 ? 'morning' : x < 16 ? 'afternoon' : 'evening';
}

/** "subah 2 baje" and "kal dopahar 2 baje, subah nahi": the hour follows the time of day said next to it, not one elsewhere in the message. */
const DAYPART =
  /(?<![\p{L}\p{M}])(?:(subah|subha|सुबह|காலை\S*|kaalai\S*|morning)|dopahar|dopehar|दोपहर|மதிய\S*|afternoon|noon|shaam|sham|raat|शाम|रात|மாலை\S*|இரவு|evening|night)(?![\p{L}\p{M}])/gu;
function isMorningHour(t: string, at: number, end: number): boolean {
  const clause = t
      .slice(0, at)
      .split(/[.!?,;\n।]/)
      .at(-1)!,
    last = [...clause.matchAll(DAYPART)].at(-1) ?? t.slice(end).match(/^\s*(?:ko |in the |को )?(?:(subah|सुबह|காலை\S*|morning))(?![\p{L}\p{M}])/u);
  return Boolean(last?.[1]);
}
/** "bank opens only at 10", "office 9 baje khulta hai": an hour about something else than the delivery. */
const OTHER_HOUR =
  /\b(?:opens?|opening|closes?|closing|starts?|begins?|ends?|bank|school|college|flight|train|exam|shift|duty|khul\w*|shuru)\b|खुल|शुरू|ड्यूटी|திறக்|ஆரம்பி|டூட்டி/u;

export type When = {
  date: string | null;
  slot: Slot | null;
  far: boolean;
  flexible: boolean;
  /** The day and the time of day they said no to: "ok but not tomorrow". */ not: { date: string | null; slot: Slot | null };
  rest: string;
};

const HOUR = "(\\d{1,2}(?::\\d{2})?(?:\\s*(?:am|pm)(?![a-z])|\\s*o'?clock)?)";
/** "Don't come before 6", "nobody is home till 5", "6 baje tak koi nahi hota": from that hour on. Not "6 baje tak nahi aaya", which is a complaint. */
const NOT_BEFORE: RegExp[] = [
  `(?<!\\b(?:did|have|has|had|was|were)\\s)\\b(?:don'?t|do not|dont|not|no (?:use|point|sense)|nobody|no ?one|won'?t|can'?t|cannot|no body)\\b(?![^.,!?;]{0,30}\\b(?:after|came|called|got|get|reached|showed|turned|received|rang)\\b)[^.,!?;\\d]{0,30}?\\b(?:before|till|until)\\s+${HOUR}`,
  `\\b(?:before|till|until)\\s+${HOUR}\\s+(?:nobody|no ?one|no body|i'?m not|i am not|we are not|we'?re not|not)\\b`,
  '(?<![\\d:.])(\\d{1,2}(?::\\d{2})?)\\s*(?:baje|bje|बजे)?\\s+(?:se|से)\\s+(?:pehle|pahle|पहले)\\s+(?:[^\\s.,!?;।]+\\s+){0,3}?(?:mat|nahi|na|मत|नहीं|न)(?![\\p{L}\\p{M}])(?:\\s+(?:aana|aao|aaiye|bhejna|bhejo|आना|आओ|आइए|भेजना|भेजो))?',
  '(?<![\\d:.])(\\d{1,2}(?::\\d{2})?)\\s*(?:baje|bje|बजे)?\\s+(?:tak|तक)\\s+(?:[^\\s.,!?;।]+\\s+){0,4}?(?:nahi|नहीं)(?![\\p{L}\\p{M}])(?!\\s+(?:aa|mil|pahu|आ|मिल|पहु))',
  '(?<![\\d:.])(\\d{1,2}(?::\\d{2})?)\\s*(?:மணி\\S*|mani\\w*)?\\s*(?:ku\\s+|kku\\s+)?(?:முன்னாடி|முன்னால|முன்பு|முன்|mun+(?:adi|ala|aala))\\s+(?:\\S+\\s+){0,2}?(?:வராதீ\\S*|வர\\s*வேண்டாம்|வேண்டாம்|யாரும்\\s*இல்ல\\S*|இருக்க\\s*மாட்ட\\S*|va+ra+dh?\\w*|venam|vendam|illa\\w*)',
  '(?<![\\d:.])(\\d{1,2}(?::\\d{2})?)\\s*(?:மணி|mani)?\\s*(?:வரை\\S*|varai\\w*)\\s+(?:\\S+\\s+){0,3}?(?:இல்ல\\S*|இருக்க\\s*மாட்ட\\S*|illa\\w*|iruk+a\\s*maat\\w*)',
].map((s) => new RegExp(s, 'gu'));

/** `base`: the day already agreed, for "one day later" with no other day in the message. */
export function parseWhen(raw: string, now: number, base: string | null = null): When {
  let t = norm(raw);
  // "Not before 10" fits no slot: the courier may come at 9. So only for the afternoon and the evening.
  for (const re of NOT_BEFORE)
    t = t.replace(re, (all: string, h: string) => (hourToSlot(parseInt(h), h.match(/[ap]m/)?.[0], false) === 'morning' ? all : ` after ${h} `));
  t = t
    // "5 ke baad", "6 se pehle": without "baje", and not "2 din ke baad"
    .replace(/(?<![\d:.,/-])([1-9]|1[0-2])\s+(?:ke?|के)\s+(?:baa?d|बाद)(?![\p{L}\p{M}])/gu, 'after $1')
    .replace(/(?<![\d:.,/-])([1-9]|1[0-2])\s+(?:se|से)\s+(?:pehle|pahle|पहले)(?![\p{L}\p{M}])/gu, 'before $1')
    .replace(GREETING, (m) => ' '.repeat(m.length))
    .replace(/\bnot before\b/g, 'after     ');
  for (const [slip, word] of SPELLING) t = t.replace(slip, word);
  t = t.replace(/(?<![a-z])[a-z]{3,}[vw]a*r(?![a-z])/gu, weekdayBySound);
  t = t
    .replace(HALF_PAST, '')
    .replace(WORD_HOURS, (_m, a: string, to: string, b: string) => (HOUR_OF[a] ?? a) + to + (HOUR_OF[b] ?? b))
    .replace(WORD_HOUR, (w: string) => HOUR_OF[w]!)
    .replace(/(?<![\d:.])(\d{1,2})\.([0-5]\d)(?=\s*(?:க்கு|மணி|ku\b|kku\b|ke baad|के बाद|se pehle|से पहले|tak\b|तक))/gu, '$1:$2')
    .replace(/\bno (?:problem|issue|issues|worries)\b/g, (m) => ' '.repeat(m.length))
    // "25 ke baad", "after 28": no hour
    .replace(/(?<![\d:.,/-])(1[3-9]|2\d|3[01])(?=\s+(?:ke|के)\s+(?:baad|बाद)(?![\p{L}\p{M}]))/gu, '$1 tarikh')
    .replace(
      /\bafter (?:the )?(2[4-9]|3[01])(?![\d:.,/-]|\s*(?:st|nd|rd|th|days?|din|hours?|hrs?|weeks?|mins?|min\w*|dec|jan)\b)/gu,
      'after $1 tarikh',
    );
  for (const re of SO_FAR) t = t.replace(re, (m) => ' '.repeat(m.length));
  t = t.replace(PART_TODAY, (m, at: number) => (happened(t, at) ? ' '.repeat(m.length) : m));
  const found: Mention[] = [];
  const taken = (s: number, e: number) => found.some((m) => s < m.end && e > m.start);
  const add = (kind: Mention['kind'], value: string | null, m: RegExpMatchArray) => {
    const start = m.index!,
      end = start + m[0].length;
    if (value && !taken(start, end)) found.push({ kind, value, start, end });
  };
  for (const m of t.matchAll(AWAY_FOR)) add('date', 'far', m);
  for (const m of t.matchAll(FAR)) add('date', 'far', m);
  for (const m of t.matchAll(NEXT_DAY)) add('date', '+1', m); // counted below, once every other day is known
  for (const m of t.matchAll(DAY_BEFORE)) add('date', '-1', m);
  for (const m of t.matchAll(PREV_DAY)) add('date', '-1', m);
  for (const [re, mo, d] of HOLIDAYS)
    for (const m of t.matchAll(re)) {
      const about =
        /\b(?<!\bday\s)(?:after|before)\s+$/.test(t.slice(0, m.index)) ||
        /^\s*(?:ke baad|se pehle|के बाद|से पहले|க்கு (?:பிறகு|அப்புறம்|முன்))/u.test(t.slice(m.index! + m[0].length));
      if (!about) add('date', resolveDayOfMonth(d, mo, now), m);
    }
  for (const [re, o] of DAY_WORDS)
    for (const m of t.matchAll(re)) {
      add('date', isoDay(now, o), m);
      if (m[0] === 'tonight') found.push({ kind: 'slot', value: 'evening', start: m.index!, end: m.index! + m[0].length });
    }
  for (const m of t.matchAll(THIS_PART)) add('date', isoDay(now), m);
  for (const m of t.matchAll(NOW_DELIVER)) add('date', isoDay(now), m);
  for (const m of t.matchAll(AFTER_THAT)) add('slot', hourToSlot(Number(m[1] ?? m[3]), m[2], false), m);
  for (const m of t.matchAll(TIME)) {
    const before = Boolean(m[7]) || m[1] === 'before' || m[1] === 'by' || m[1] === 'till';
    let mer: string | undefined = m[5]!;
    if (!/^[ap]/.test(mer)) mer = isMorningHour(t, m.index, m.index + m[0].length) ? 'am' : undefined;
    add('slot', hourToSlot(Number(m[2]), mer, before), m);
  }
  for (const m of t.matchAll(HOURS)) {
    const a = Number(m[1]),
      b = Number(m[2]),
      gap = (b - a + 12) % 12;
    if (a >= 1 && a <= 12 && b >= 1 && b <= 12 && gap >= 1 && gap <= 4)
      add('slot', hourToSlot(a, isMorningHour(t, m.index, m.index + m[0].length) ? 'am' : undefined, false), m);
  }
  for (const m of t.matchAll(CLOCK)) add('slot', hourToSlot(Number(m[1]), undefined, /\b(?:before|by|till)\s+$/.test(t.slice(0, m.index))), m);
  for (const [re, d] of WEEKDAYS)
    for (const m of t.matchAll(re)) add('date', resolveWeekday(d, now, t.slice(0, m.index), t.slice(m.index! + m[0].length)), m);
  for (const m of t.matchAll(WEEKEND)) add('date', resolveWeekday(6, now, t.slice(0, m.index)), m);
  for (const m of t.matchAll(D_MON)) add('date', resolveDayOfMonth(Number(m[1]), MONTHS[m[2]!.slice(0, 3)] ?? MONTHS[m[2]!] ?? null, now), m);
  for (const m of t.matchAll(MON_D)) add('date', resolveDayOfMonth(Number(m[2]), MONTHS[m[1]!.slice(0, 3)] ?? MONTHS[m[1]!] ?? null, now), m);
  for (const m of t.matchAll(D_ONLY)) add('date', resolveDayOfMonth(Number(m[1]), null, now), m);
  for (const m of t.matchAll(DMY)) if (Number(m[2]) >= 1 && Number(m[2]) <= 12) add('date', resolveDayOfMonth(Number(m[1]), Number(m[2]), now), m);
  for (const m of t.matchAll(REL)) {
    const n = Number(m[1]) || NUM[m[1]!] || 0;
    if (n) add('date', n > 3 ? 'far' : isoDay(now, n), m);
  }
  for (const [re, s] of SLOT_WORDS)
    for (const m of t.matchAll(re)) {
      // "before noon" is the morning, "dopahar se pehle" too.
      const early =
        /(?:before|by|till|until)\s+(?:the\s+)?$/.test(t.slice(0, m.index)) ||
        /^\s*(?:se pehle|से पहले|க்கு முன்)/u.test(t.slice(m.index! + m[0].length));
      add('slot', early && s !== 'morning' ? (s === 'evening' ? 'afternoon' : 'morning') : s, m);
    }
  for (const m of t.matchAll(BETWEEN)) add('slot', hourToSlot(Number(m[1]), m[3], false), m);
  for (const m of t.matchAll(BARE_TIME)) add('slot', hourToSlot(Number(m[2]), undefined, m[1] === 'before' || m[1] === 'by'), m);
  if (base)
    for (const m of t.matchAll(/(?<![\d:.,/-])\d{1,2}(?![\d:.,/-]|\s*[ap]m)/gu)) {
      const other = resolveDayOfMonth(Number(m[0]), null, now);
      if (Number(m[0]) === Number(base.slice(8)))
        add('date', base, m); // "yes book 24 evening", when the 24th is the day agreed
      else if (other && other <= isoDay(now, 3) && CORRECTED_DAY.test(t) && new RegExp(`(?<!\\d)${Number(base.slice(8))}(?!\\d)`).test(t))
        add('date', other, m); // "not 24, 23"
    }
  found.sort((a, b) => a.start - b.start);
  // "monday next week" is one day, not a day and "next week".
  for (const m of found)
    if (
      m.value === 'far' &&
      NEXT_WEEK.test(t.slice(m.start, m.end)) &&
      found.some((x) => /^\d/.test(x.value) && (NEXT_WEEK_BEFORE.test(t.slice(0, x.start)) || NEXT_WEEK_AFTER.test(t.slice(x.end))))
    )
      m.dropped = true;
  // "going out for lunch after that" is not when they want the parcel, if they have said when.
  for (const m of found)
    if (
      m.kind === 'slot' &&
      /^lunch/.test(t.slice(m.start, m.end)) &&
      /\bfor\s+(?:\S+\s+){0,2}$/.test(t.slice(0, m.start)) &&
      found.some((x) => x.kind === 'slot' && x !== m)
    )
      m.dropped = true;

  /** Nothing but "in the" or "ko" between a day and a time of day. */
  const joined = (a: Mention | undefined, b: Mention | undefined) =>
    a?.kind === 'date' && b?.kind === 'slot' && /^\s*(?:ko|को|in the|at|அன்னைக்கு)?\s*$/u.test(t.slice(a.end, b.start));
  // Drop mentions that are negated or in the past: "kal nahi, parso", "kal ghar pe nahi tha, aaj aana".
  const blank: [number, number][] = [];
  const isBreak = /[.!?,;\n।]|\b(?:but|so|lekin|par|isliye|aur|please)\b|लेकिन|इसलिए|ஆனால்/u;
  for (let i = 0; i < found.length; i++) {
    const m = found[i]!;
    if (m.withDay) continue; // "not tomorrow evening" is dealt with
    const nextStart = found[i + 1]?.start ?? t.length;
    let after = t.slice(m.end, nextStart);
    const cut = after.search(isBreak);
    if (cut >= 0) after = after.slice(0, cut);
    const prevEnd = found[i - 1]?.end ?? 0;
    let before = t.slice(prevEnd, m.start);
    const parts = before.split(isBreak);
    before = parts[parts.length - 1]!;
    const neg = after.match(NEG_AFTER) ?? (m.kind === 'slot' ? after.match(PLANS_AFTER) : null);
    const negB = before.match(NEG_BEFORE) ?? before.match(NEG_VERB) ?? (m.kind === 'slot' ? before.match(NO_SLOT) : null);
    if (neg) {
      m.dropped = true;
      m.refused = !WAS.test(neg[0]);
      blank.push([m.start, m.end + neg.index! + neg[0].length]);
      // "kal subah nahi": the day goes too, unless another time of day for it follows.
      const prev = found[i - 1];
      if (!prev?.dropped && joined(prev, m) && found[i + 1]?.kind !== 'slot') {
        prev!.dropped = true;
        prev!.refused = m.refused;
        m.withDay = true;
      }
    } else if (negB) {
      m.dropped = true;
      m.refused = !AWAY.test(negB[0]) || AWAY_THEN.test(negB[0]);
      blank.push([m.start - (before.length - negB.index!), m.end]);
      // "busy tomorrow evening": the time goes with the day, but the day stays if another time for it follows.
      const next = found[i + 1];
      if (joined(m, next)) {
        next!.dropped = next!.withDay = true;
        next!.refused = m.refused;
        if (found[i + 2]?.kind === 'slot') m.dropped = m.refused = false;
      }
    }
  }
  for (const [i, m] of found.entries())
    if (m.kind === 'date' && /^[+-]1$/.test(m.value)) {
      const back = m.value === '-1',
        near = t.slice(Math.max(0, m.start - 14), m.end + 16),
        named = t.slice(m.start, m.end);
      const next = back && /\bday\s+(?:before|prior to)\s+(?:the\s+)?$/.test(named) ? found[i + 1] : undefined;
      if (next?.kind === 'date' && next.start === m.end && /^\d{4}-/.test(next.value)) {
        m.value = new Date(Date.parse(next.value) - 86400_000).toISOString().slice(0, 10);
        next.dropped = true;
        continue;
      }
      const prev = found
          .slice(0, i)
          .filter((x) => x.kind === 'date' && x.value !== 'far')
          .at(-1),
        from = prev?.value ?? base;
      if (
        back &&
        prev &&
        /^\d{4}-/.test(prev.value) &&
        /^\s*(?:se|से|ke|के|ku|kku|க்கு|வுக்கு|ஸுக்கு)\s*$/u.test(t.slice(prev.end, m.start)) &&
        !NOTICE.test(near)
      ) {
        m.value = new Date(Date.parse(prev.value) - 86400_000).toISOString().slice(0, 10);
        prev.dropped = true;
        continue;
      }
      if (back && (!from || NOTICE.test(near) || (prev && !prev.dropped && !/that|us|उस|அத/u.test(named)))) m.dropped = true;
      m.value = from ? new Date(Date.parse(from) + (back ? -86400_000 : 86400_000)).toISOString().slice(0, 10) : isoDay(now, 1);
    }
  // "After Monday" starts on Tuesday, "after tomorrow" the day after it, and nobody delivers on a Sunday. "Not before Monday" keeps its spaces, so it stays Monday.
  for (const [i, m] of found.entries())
    if (m.kind === 'date' && !m.dropped && /^\d{4}-/.test(m.value) && !joined(m, found[i + 1])) {
      if (
        !/(?<![\p{L}])after (?:the )?$/u.test(t.slice(0, m.start)) &&
        !/^(?:க்கு|ku|kku|யோட|oda)?\s*(?:(?:ke|के)\s+(?:baad|बाद)|அப்புறம்|பிறகு|apram|piragu|piraku)(?![\p{L}\p{M}])/u.test(t.slice(m.end))
      )
        continue;
      const next = (d: string) => new Date(Date.parse(d) + 86400_000).toISOString().slice(0, 10);
      m.value = next(m.value);
      if (new Date(Date.parse(m.value)).getUTCDay() === 0) m.value = next(m.value);
    }
  const clauseOf = (m: Mention) => t.slice(0, m.start).split(isBreak).at(-1)! + ' ' + t.slice(m.end).split(isBreak)[0];
  const spoken = found.filter((m) => m.kind === 'slot' && !m.dropped);
  for (const m of spoken) if (OTHER_HOUR.test(clauseOf(m)) && spoken.some((x) => !x.dropped && !OTHER_HOUR.test(clauseOf(x)))) m.dropped = true;
  const live = found.filter((m) => !m.dropped);
  const either = /\b(?:or|ya)\b|(?<![\p{L}\p{M}])या(?![\p{L}\p{M}])|அல்லது/u.test(t);
  const pick = (k: Mention['kind']) => {
    const c = live.filter((m) => m.kind === k);
    // "afternoon or... no wait, evening": what comes after the correction counts.
    const fixed = c.length > 1 && CORRECTED.test(t.slice(c[0]!.end, c.at(-1)!.start));
    return (either && !fixed ? c[0] : c[c.length - 1])?.value ?? null;
  };
  const date = pick('date'),
    slot = pick('slot') as Slot | null;
  // "not tomorrow evening, thursday" says nothing against the evening.
  const refused = (k: Mention['kind']) =>
    found.filter((m) => m.kind === k && m.refused && !(m.withDay && date) && /^\d{4}-|^[a-z]+$/.test(m.value) && m.value !== 'far').at(-1)?.value ??
    null;
  const chars = [...found.map((m) => [m.start, m.end] as [number, number]), ...blank];
  const arr = t.split('');
  for (const [s, e] of chars) for (let i = s; i < e; i++) arr[i] = ' ';
  t = arr.join('').replace(/\s+/g, ' ').trim();
  return {
    date: date === 'far' ? null : date,
    far: date === 'far',
    slot,
    flexible: FLEX.test(norm(raw)) && !(ALL_DAY.test(norm(raw)) && WAS_THERE.test(norm(raw))),
    not: { date: date ? null : refused('date'), slot: slot ? null : (refused('slot') as Slot | null) },
    rest: t,
  };
}

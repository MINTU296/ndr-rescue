/**
 * One spelling per word. Hindi and Tamil in Latin letters have no fixed spelling ("venam", "venaam" and "vendaam" are
 * one word), and in their own scripts people leave dots and letters out ("नही चाहिये"). The words that decide something
 * are rewritten here to the form the rules know, so that the word lists do not have to hold every variant.
 *
 * norm() calls this for every message and for every entry in the word lists. Addresses are read from the original text.
 * Each replacement has to be a form that no other line changes again.
 */
type Fix = [RegExp, string | ((...m: string[]) => string)];
const L = '(?<![\\p{L}\\p{M}\\p{N}])',
  R = '(?![\\p{L}\\p{M}\\p{N}])';
const word = (s: string) => new RegExp(`${L}(?:${s})${R}`, 'gu');
const CLAUSE_END = '(?=\\s*(?:$|[.,!?;]))';

// ---------- Numbers that name a date: "pachees tarikh", "पच्चीस को", "இருபத்தஞ்சாம் தேதி" ----------
const HI_LATIN: [number, string][] = [
  [13, 'tera+h'],
  [14, 'chaud[ae]h'],
  [15, 'pandh?ra+h?'],
  [16, 'sola+h'],
  [17, 'satra+h'],
  [18, 'at?tha+ra+h'],
  [19, 'unn?(?:i|ee)s'],
  [20, 'b(?:i|ee)s'],
  [21, 'ikk?(?:i|ee)s'],
  [22, 'ba+y?(?:i|ee)s'],
  [23, 'te+h?y?(?:i|ee)s|ta+y?ees'],
  [24, 'ch(?:au|o|ou)b+(?:i|ee)s'],
  [25, 'pac+h+(?:i|ee)s|pach+ch(?:i|ee)s'],
  [26, 'ch+ab+(?:i|ee)s'],
  [27, 'satt?a+y?(?:i|ee)s'],
  [28, 'at+h?a+y?(?:i|ee)s'],
  [29, 'una?tt?(?:i|ee)s'],
  [30, 't(?:i|ee)s'],
  [31, 'ika?tt?(?:i|ee)s'],
];
const UNITS = ['one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine'],
  UNITH = ['first', 'second', 'third', 'fourth', 'fifth', 'sixth', 'seventh', 'eighth', 'ninth'];
const ORDINALS: [number, string][] = [
  ...UNITH.map((u, i): [number, string] => [21 + i, `twenty[\\s-]*${u}`]),
  [31, 'thirty[\\s-]*first'],
  ...[
    'tenth',
    'eleventh',
    'twelfth',
    'thirteenth',
    'fourteenth',
    'fifteenth',
    'sixteenth',
    'seventeenth',
    'eighteenth',
    'nineteenth',
    'twentieth',
  ].map((u, i): [number, string] => [10 + i, u]),
  [30, 'thirtieth'],
];
const CARDINALS: [number, string][] = [
  ...UNITS.map((u, i): [number, string] => [21 + i, `twenty[\\s-]*${u}`]),
  [31, 'thirty[\\s-]*one'],
  ...['ten', 'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen', 'seventeen', 'eighteen', 'nineteen', 'twenty'].map(
    (u, i): [number, string] => [10 + i, u],
  ),
  [30, 'thirty'],
];
const HI_SCRIPT: [number, string][] = [
  [1, 'एक|पहली'],
  [2, 'दो|दूसरी'],
  [3, 'तीन'],
  [4, 'चार'],
  [5, 'पांच|पाच'],
  [6, 'छह|छः|छे|छ'],
  [7, 'सात'],
  [8, 'आठ'],
  [9, 'नौ'],
  [10, 'दस'],
  [11, 'ग्यारह|ग्यारा'],
  [12, 'बारह|बारा'],
  [13, 'तेरह'],
  [14, 'चौदह'],
  [15, 'पंद्रह|पन्द्रह|पंदरह|पन्दरह|पंद्रा'],
  [16, 'सोलह'],
  [17, 'सत्रह|सतरह'],
  [18, 'अठ्?ठ?ारह|अट्ठारह'],
  [19, 'उन्नीस'],
  [20, 'बीस'],
  [21, 'इक्कीस|इक्किस'],
  [22, 'बाईस|बाइस'],
  [23, 'तेईस|तेइस'],
  [24, 'चौबीस|चौबिस|चोबीस'],
  [25, 'पच्चीस|पच्चिस|पचीस'],
  [26, 'छब्बीस|छब्बिस'],
  [27, 'सत्ताईस|सत्ताइस|सताईस'],
  [28, 'अट्ठाईस|अट्ठाइस|अठाईस|अठ्ठाईस'],
  [29, 'उनतीस|उन्तीस|उनत्तीस'],
  [30, 'तीस'],
  [31, 'इकतीस|इकत्तीस'],
];
const HI_MONTH = '(?:दिसंबर|दिसम्बर|डिसेंबर|जनवरी|फरवरी)';
const numbered = (list: [number, string][], after: string): Fix[] =>
  list.map(([n, s]) => [new RegExp(`${L}(?:${s})(?=${after})`, 'gu'), String(n)] as Fix);
/** Units after "twenty" and "thirty", also joined to it: இருபத்து ஐந்து, இருபத்தஞ்சு. */
const TA_UNIT: [number, string, string][] = [
  [1, '(?:ஒ|ொ)(?:ன்று|ண்ணு|ன்றா|ண்ணா)|(?:ஓ|ோ)ரா', 'onn?(?:u|a+)|o+r(?:u|a+)'],
  [2, '(?:இ|ி)?(?:ரண்|ரெண்)ட(?:ு|ா)', '(?:rend|irand)(?:u|a+)'],
  [3, 'மூ(?:ன்று|ணு|ன்றா|ணா)', 'm(?:oo|u)n+(?:r|dr)?(?:u|a+)'],
  [4, 'நா(?:லு|லா|ன்கு|ன்கா)', 'na+(?:l|nk|ng)(?:u|a+)'],
  [5, '(?:ஐ|ை)ந்த(?:ு|ா)|அ?ஞ்ச(?:ு|ா)', '(?:a+nj|ai?nth?)(?:u|a+)'],
  [6, '(?:ஆ|ா)ற(?:ு|ா)', 'a+r(?:u|a+)'],
  [7, '(?:ஏ|ே)ழ(?:ு|ா)', 'e+(?:zh|l)(?:u|a+)'],
  [8, '(?:எ|ெ)ட்ட(?:ு|ா)', 'et+(?:u|a+)'],
  [9, '(?:ஒ|ொ)(?:ன்ப|ம்ப)த(?:ு|ா)', 'o[nm]b+[au]th?(?:u|a+)'],
];
const TA_DATE = '\\s*(?:ஆ?ம்)?\\s*(?=(?:ந்)?தேதி|டிசம்பர்|ஜனவரி)',
  TA_DATE_LATIN = '(?:a*m)?\\s+(?=th?e+[td]h?i|dec|jan)';
const TA_DATES: Fix[] = [
  ...TA_UNIT.flatMap(([n, ta, latin]): Fix[] => [
    [new RegExp(`${L}இருபத்?(?:தி|து|த)?\\s*(?:${ta})${TA_DATE}`, 'gu'), `${20 + n} `],
    [new RegExp(`${L}iru[pb]ath?(?:th?)?[iu]?\\s*(?:${latin})${TA_DATE_LATIN}`, 'gu'), `${20 + n} `],
  ]),
  [new RegExp(`${L}இருபத(?:ு|ா)${TA_DATE}`, 'gu'), '20 '],
  [new RegExp(`${L}முப்பத(?:ு|ா)${TA_DATE}`, 'gu'), '30 '],
  [new RegExp(`${L}முப்பத்(?:தி|து|த)?\\s*(?:${TA_UNIT[0]![1]})${TA_DATE}`, 'gu'), '31 '],
];

// ---------- Hindi and English in Latin letters ----------
const LATIN: Fix[] = [
  [word('na+h+[iy]+n?|nah?ee+n?|nh+[iy]+n?|neh+[iy]+n?|naih+i?|nahn'), 'nahi'],
  // "na bhejo" is "don't send", but "haan na, bhejo" is "yes, do"
  [new RegExp(`(?<!${L}h(?:aa?n?|n)\\s+)${L}na\\s+(?=bhej(?:o|na|iye|iyega|en|ein)${R})`, 'gu'), 'mat '],
  // "nai chahiye" is "nahi chahiye", but "nai address" is a new one
  [new RegExp(`${L}n(?:ai|i|ay)\\s+(?=(?:cha+h|cha+[iy]|len[aie]|lun|leng|mang|karn|karu|hon|hog|mil|bhej|bej|th[ai]${R}))`, 'gu'), 'nahi '],
  [new RegExp(`(?<=[\\p{L}]\\s)nai${CLAUSE_END}`, 'gu'), 'nahi'],
  [word('cha+h[ae]*[iy]+[aeiy]*|cha+[iy]{2,}[aeiy]*|cha+iy?e+|cha+ey[ae]+|chah?ie+'), 'chahiye'],
  [new RegExp(`${L}bh?e+j+(?=(?:o|na|ne|ni|do|iye|iyo|en?|ein|di?jiye|dena|wa\\p{L}*|t[aei]|un?ga|rah[aei])?${R})`, 'gu'), 'bhej'],
  [word('cancle|canc[aiu]l|cancell|cancl|cans[aei]l|kancel|cencel|kensal|canel'), 'cancel'],
  [word('cancle?d|canc[ai]ll?ed|cans[ae]l+ed|canceld'), 'cancelled'],
  [word('retrun|retun|reture|returm|retern|ritan|ritarn|ritr?un|riturn|reutrn|retrn|rturn|ritern|returen|returrn|retorn'), 'return'],
  [word('(?!vapes)[wv]+a+p[aei]+s+'), 'wapas'],
  [new RegExp(`${L}ra+d+h?\\s+(?=ka?r|ho${R}|ki)`, 'gu'), 'cancel '],
  [new RegExp(`${L}ka?r\\s*d(o|ijiye|ejiye|eejiye|ena|en|ein|unga|ungi)${R}`, 'gu'), 'kar d$1'],
  [new RegExp(`${L}kr(o|na|ni|ne|ke|t[aei]|unga|ungi|enge|iye)${R}`, 'gu'), 'kar$1'],
  [new RegExp(`${L}le\\s*ja+(o|iye|na|en)${R}`, 'gu'), 'le ja$1'],
  [word('t+h*[ie]+k+|thk'), 'theek'],
  [word('hn\\s*ji|ha+n+\\s*ji+|ha+n+ji+'), 'haan ji'],
  [word('je+'), 'ji'],
  [word('ok(?:ie|i|ey|eh|ies|aynga|nga)'), 'ok'],
  [word('confrim|confarm|conferm|conform|kanfarm|cn?fr?m|confrm|confim|confirn|konfirm'), 'confirm'],
  [word('kl'), 'kal'],
  [word('tomm|tmrrw|tommrw|tomrw|tmmrw'), 'tomorrow'],
  [word('sha+mko'), 'shaam ko'],
  [word('sa+n?jhe?|sa+nj(?=\\s+(?:ko|me|mein|tak|ke))'), 'shaam'],
  [word('bhor(?=\\s+(?:me|mein|mai|ko|ke))'), 'subah'],
  [word('s(?:h)?ani+char'), 'shaniwar'],
  [
    word(
      'so+mba+r|som(?=\\s+(?:ko|tak)(?!\\s+(?:de|do|bol|bata|call|phone)))|pi+r(?=\\s+ko(?!\\s+(?:de|do|bol|bata|call|phone)))|peer(?=\\s+ko(?!\\s+(?:de|do|bol|bata|call|phone)))',
    ),
    'somwar',
  ],
  [word('shuk+a?r(?=\\s+(?:ko|tak|ke))'), 'shukrawar'],
  [word('pa+hle|phle|phele|pahele|pehele|pehale|pahale|pehly|pahly'), 'pehle'],
  [word('fo+ne?|phon|phn'), 'phone'],
  [new RegExp(`${L}ane\\s+(?=(?:se|ke)${R})`, 'gu'), 'aane '],
  [new RegExp(`${L}sandh?ya\\s+(?=ko${R}(?!\\s+(?:de|do|bol|bata|call|phone))|me(?:in)?${R}|ke?${R}|tak${R}|kaa?l)`, 'gu'), 'shaam '],
  [word('(?=\\p{L}*h)d[ou]+p+[aeh]{1,4}r+i?|dofar'), 'dopahar'],
  [word('sub(?:h?e|ha?|eh|aha|hah)|suab'), 'subah'],
  [word('mo?r+n+i?n+g+|mrng|morng|moring|mornin'), 'morning'],
  [new RegExp(`${L}(?:m[ea]+s+[ae]+g+e?|mes+ej|mese?g|mssg|msag|masej|massej)(s?)${R}`, 'gu'), 'message$1'],
  [word('na[kqg]+a?d+|rokd[ae]|rokad[ae]?|rokk?am+'), 'cash'],
  [word('jumm?e?\\s*ra+t|jum+era+t|be+fe'), 'guruwar'],
  [new RegExp(`${L}(?:jum+(?:a|e|ey|ah|eh)|shuka?r)(?=\\s+(?:ko|ke|tak|ka|wale)${R})`, 'gu'), 'shukrawar'],
  // "twenty fourth", "twenty four ko". Not "tenth floor"
  ...ORDINALS.map(([n, s]): Fix => [
    new RegExp(`${L}(?:${s})${R}(?!\\s+(?:floor|street|cross|main|block|lane|road|phase|stage|avenue|time|attempt|order|minute|hour))`, 'gu'),
    `${n}th`,
  ]),
  ...CARDINALS.map(([n, s]): Fix => [new RegExp(`${L}${s}(?=\\s+(?:ko|ta+r[ie]+[kq]h?|date|th|dec|december|jan|january)${R})`, 'gu'), String(n)]),
  [new RegExp(`${L}(mon|tues|wednes|thurs|fri|satur)\\s+day${R}`, 'gu'), '$1day'],
  // "paanch ke baad" is a time, "ek ke baad ek" is not
  ...(
    [
      ['1', 'ek'],
      ['2', 'do'],
      ['3', 'teen'],
      ['4', 'cha+r'],
      ['5', 'pa+n?ch'],
      ['6', 'ch+[ea]h?'],
      ['7', 'sa+t'],
      ['8', 'a+t?th'],
      ['9', 'nau'],
      ['10', 'da?us|das'],
      ['11', 'gya+ra+h?'],
      ['12', 'ba+ra+h?'],
    ] as const
  ).map(([n, s]): Fix => [new RegExp(`${L}(?:${s})(?=\\s+k(?:e)?\\s+ba+d${R}(?!\\s+(?:ek|do|teen)${R}))`, 'gu'), n]),
  ...numbered(HI_LATIN, `\\s*(?:ta+r[ie]+[kq]h?|dec\\p{L}*|jan\\p{L}*|ko)${R}`),
];

// ---------- Tamil in Latin letters ----------
const TA_LATIN: Fix[] = [
  // Not "veena", which is a name
  [word('(?:ve+n+[ae]+m+a?|vaen+a+m+)(?:n?ga|unga|ngo|e)?|(?:vena+nge?|venna+)'), 'venam'],
  [new RegExp(`${L}vena+${CLAUSE_END}`, 'gu'), 'venam'], // elsewhere "vena" is "if you like"
  [word('(?:ve+|vae)n[dt]h?a+m+(?:n?ga|unga|ngo|e)?|(?:ve+|vae)ndh?a+(?:nga)?'), 'vendam'],
  [word('(?:ve+|vae)n+(?:[dt]h?)?[uo]+m+(?:n?ga|unga|ngo)?'), 'venum'],
  [word('thev+a+[iy]*(?:ye)?\\s*(?:il+a\\p{L}*|ille\\p{L}*)'), 'thevai illa'],
  [word('il+(?:a+|ai+|ay|e+|ainga|ange)'), 'illa'],
  [word('i+n+[aeiy]+k+[aeiuy]+|indh?ru|indh?raik+u'), 'innaiku'], // "enniku" is "which day"
  [word('na+l+[aeiuy]+k+[aeiuy]+|na+laya'), 'naalaiku'],
  [word('na+l+a+n+[aeiy]+k+[aeiuy]+'), 'naalanaikku'],
  [word('sa+[iy]+[aeiu]*(?:n|m)?[gkdt]h?[aeiu]*(?:l|r)a+m+(?:a|ku|la)?'), 'saayangalam'],
  [word('po[zl]h?uthu?\\s+sa+(?:nj|y)\\w*'), 'saayangalam'],
  [word('ra+th?[aei]*ri(?:k+u)?|nightu'), 'night'],
  [word('ma+l+(?:ai|e)(?:y?i?la(?:ye|iye|iya)?|k+u)|malai\\s+la'), 'maalaila'],
  [word('ka+l+(?:ai|e|a)(?:y?i?l(?:a|e|ai)(?:ye|iye|iya)?|k+u|yil|yila)|ka+(?:langa+)?th+a+la(?:ye)?'), 'kaalaila'],
  [word('ma+[td]h?[iy]*y[aeiou]{0,2}(?:n[aeiou]{0,2})?m+(?:a|ku)?|ma+[td]h?iya+(?:th|t)\\p{L}*'), 'mathiyam'],
  [word('aa+man|ama+nga|a+ma+n?ga'), 'aamanga'],
  [word('ser+i+(?:nga|da|ma)?|saringa'), 'seri'],
  [word('sol+u?r(?:e+|a|ae|ea)n(?:nga)?'), 'solren'],
  [word('a+p+[aou]?r[aou]*m+a?'), 'apram'],
  [word('k[uo]d[uo]k+[aiu]*r+[ae]+n|k[uo]d[uo]p+[ae]+n|th?a+r+[ae]+n|tharuv[ae]+n|k[uo]d[uo]th[ui]d[uaei]*r[ae]+n'), 'tharen'],
  [word('kaas+(?:u|a+(?:ve+)?|a+gave)'), 'kaasu'],
  [word('pan+am(?:a+(?:ve+)?|a+gave)'), 'panam'],
  [word('ni[rd]+u?t+h*u+(?:nga|ngo|ngal)?'), 'niruthunga'],
  [new RegExp(`${L}ra+(?:th+|d+h?|tth)u\\s+(?=pann|sei|se[iy])`, 'gu'), 'cancel '],
  [new RegExp(`(?<=\\p{L})\\s*k+[ie]+[zhly]+[ae]+m+(?:ai|a|ei|e|i)?${R}`, 'gu'), ' kizhamai'],
  [word('v[iy]+[aeiy]*[zhl]+a+(?:n|k+(?=\\s))?(?=\\s+kizhamai)|v[iy]+[aeiy]*[zhl]+a+n'), 'viyazhan'],
  [word('(?:s|ch)e+vv+a+[iy]*'), 'sevvai'],
  [new RegExp(`(?<=\\d)\\s*(?:a+m|th)?\\s*th?e+[td]h?i(?:ku|kku|la)?${R}`, 'gu'), ' tarikh'],
];

// ---------- Hindi script (norm() has already made ँ into ं and dropped the dot below) ----------
const DEV: Fix[] = [
  [/नह[ीि](?!ं)|नहिं/gu, 'नहीं'],
  [/चाह[िी](?:ये|ऐ|ए)|चाइ(?:ए|ये)|चहि(?:ए|ये)/gu, 'चाहिए'],
  [/ि(?:ये|यें)(?![\p{L}\p{M}])/gu, 'िए'],
  [new RegExp(`(?<!${L}हां\\s+)${L}(?:न|ना)\\s+(?=भेज(?:ो|ना|िए|ें)${R})`, 'gu'), 'मत '],
  [new RegExp(`(?<=${L}मत\\s+)भेज(?:िए|िएगा|ें)${R}`, 'gu'), 'भेजो'],
  [new RegExp(`(?<=${L}मत\\s+)ला(?:ना|इए|इएगा|एं)${R}`, 'gu'), 'लाओ'],
  [/इये(?![\p{L}\p{M}])/gu, 'इए'],
  [/क[ैे](?:ं|न्|न)स[िेै]?ल/gu, 'कैंसिल'],
  [/र[िी]ट(?:र्न|रन|न)(?![\p{L}\p{M}])/gu, 'रिटर्न'],
  [/वाप[िी]स/gu, 'वापस'],
  [word('(?:साम|श्याम)(?=\\s+(?:को(?!\\s+(?:दे|दो|बोल|बता|कॉल|फोन))|तक|में|के))|सांय|सां[झज]|शामको'), 'शाम'],
  [word('भोर(?=\\s+(?:में|को|के))'), 'सुबह'],
  [word('शनीचर|सनीचर|शनिचर|सनिचर'), 'शनिवार'],
  [word('सोमबार|(?:सोम|पीर)(?=\\s+(?:को|तक)(?!\\s+(?:दे|दो|बोल|बता|कॉल|फोन)))'), 'सोमवार'],
  [word('जुम+[ाे]ह?(?=\\s+(?:को|के|तक))|जुम्म[ाे]ह?(?=\\s+(?:को|के|तक))'), 'शुक्रवार'],
  [new RegExp(`${L}संध्या(?=\\s*(?:को(?!\\s+(?:दे|दो|बोल|बता|कॉल|फोन))|तक|में|के|काल|$))`, 'gu'), 'शाम'],
  [word('द[ोु][पफ][ेा]?ह?[ेाै]?र'), 'दोपहर'],
  [word('स[ुू][बभ][ाे]?ह|सुभे|प्रातः?(?:\\s?काल)?|तड[़]?के|सबेर[ेा]'), 'सुबह'],
  [word('परस[ोौे]+ं?'), 'परसों'],
  [word('हाॅं|हॉं|हाॅ|हाँ'), 'हां'],
  [new RegExp(`(?<!हा\\s*)${L}हा${R}(?!\\s*हा)`, 'gu'), 'हां'],
  [word('ठिक|ठीख|ठिख|ढीक'), 'ठीक'],
  [word('बिलकुल|बिल्कूल|बिलकूल'), 'बिल्कुल'],
  [/क(?:न्|ं|न|ॉन्)फर?्?र?म/gu, 'कन्फर्म'],
  [word('नगद|रोकड़ा|रोकड'), 'नकद'],
  [/जरुरत/gu, 'जरूरत'],
  [word('बुद्धवार|बुद्ध(?=\\s+को)'), 'बुधवार'],
  [word('बीफे|बिफे|जुम्?मे\\s*रात'), 'गुरुवार'],
  [word('म[ैे]?स[ेै]?ज'), 'मैसेज'],
  [word('ओक|ओक्के|ओकेय'), 'ओके'],
  ...HI_SCRIPT.filter(([n]) => n <= 12).map(([n, s]): Fix => [
    new RegExp(`${L}(?:${s})(?=\\s+के\\s+बाद${R}(?!\\s+(?:एक|दो|तीन)${R}))`, 'gu'),
    String(n),
  ]),
  ...numbered(HI_SCRIPT, `\\s*(?:तारीख|तारिख|${HI_MONTH})`),
  ...numbered(
    HI_SCRIPT.filter(([n]) => n > 12),
    `\\s+को${R}`,
  ),
];

// ---------- Tamil script ----------
const TAM: Fix[] = [
  [word('வேண்டா(?:ங்க|ங்கோ|மே|மா)?|வேணா(?:ங்க|ங்கோ|மே)'), 'வேண்டாம்'],
  [new RegExp(`${L}வேணா${CLAUSE_END}`, 'gu'), 'வேண்டாம்'], // elsewhere "வேணா" is "if you like"
  [/க[ோ]ன்[சஸ][ிெே]?ல்/gu, 'கேன்சல்'],
  [/ர[ிீ](?:ட்ட|ட)(?:ர்)?ன்/gu, 'ரிட்டர்ன்'],
  [/இ[னண]்[னண](?:ை|ி)க்க(?:ு|ி|ே|ூ)?/gu, 'இன்னைக்கு'],
  [/நாளைக்க(?:ி|ே)/gu, 'நாளைக்கு'],
  [/நாள(?:ன்ன|ான்ன|ான|ாண்ண|ண்ண)(?:ை|ி)க்க(?:ு|ி|ே)/gu, 'நாளன்னைக்கு'],
  [/செவ்வா(?:ய்)?\s*(?:க்)?\s*கிழமை/gu, 'செவ்வாய்க்கிழமை'],
  [/சாய்ந்தி?ரம்?|பொழுது\s*சா(?:ஞ்ச|ய்ஞ்ச|யு|ய)\S*|அந்தி(?=\s*(?:நேர|சாய|வேளை|ல))\S*(?:\s*நேர\S*)?/gu, 'சாயந்திரம்'],
  [/(?:விடி(?:ய|ஞ்ச)\S*|அதி)\s*கா(?:லை\S*|லம\S*)/gu, 'காலைல'],
  [/(?:காலங்)?காத்தால(?:யே)?/gu, 'காலைல'],
  [/மத்(?:தி)?யான[ம்]*/gu, 'மதியம்'],
  [/மதியத்து(?!க்கு)\S*/gu, 'மதியம்'],
  [/பதினோரு/gu, 'பதினொரு'],
  [/பத்தரை(?=\s*மணி)/gu, '10:30'],
  [/பதினொ(?:ன்ற|ண்ண)ரை(?=\s*மணி)/gu, '11:30'],
  [/ரெண்டரை(?=\s*மணி)/gu, '2:30'],
  [/மூணரை(?=\s*மணி)/gu, '3:30'],
  [/நாலரை(?=\s*மணி)/gu, '4:30'],
  [/அஞ்சரை(?=\s*மணி)/gu, '5:30'],
  [/ஆறரை(?=\s*மணி)/gu, '6:30'],
  [/கன்(?:ஃ?பா?ர்ம்|ஃ?பர்ம்)/gu, 'கன்பார்ம்'],
];

const run = (t: string, fixes: Fix[]) => fixes.reduce((x, [re, to]) => x.replace(re, to as string), t);
/** Expects lower case without the dot below, as norm() makes it. */
export function oneSpelling(t: string): string {
  if (/[\u0B80-\u0BFF]|iru[pb]/.test(t)) t = run(t, TA_DATES);
  if (/[a-z]/.test(t)) t = run(run(t, LATIN), TA_LATIN);
  if (/[\u0900-\u097F]/.test(t)) t = run(t, DEV);
  return /[\u0B80-\u0BFF]/.test(t) ? run(t, TAM) : t;
}

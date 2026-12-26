import type { Ndr } from '../tms/client.ts';
import { looksLikeAddress, mentionsPlace } from './address.ts';
import { COMMON, isKnown, known } from './common.ts';
import { AREA_KIND, AREAS, PEOPLE } from './names.ts';
import { understandRules } from './rules.ts';
import { clean } from './text.ts';

/**
 * Takes personal details out of a message before the AI model reads it: numbers (also spelled out), emails and
 * links, names, addresses and places, in the four languages. It hides too much rather than too little: the
 * model only has to see what the customer wants. Our own rules read the full text, on our server.
 */

const B = '(?<![\\p{L}\\p{M}\\p{N}])',
  E = '(?![\\p{L}\\p{M}\\p{N}])'; // word edges that also work for Devanagari and Tamil
const re = (s: string, flags = 'giu') => new RegExp(s, flags);
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Names and states ----------
/** "i am ..." and "मैं ..." are followed by these far more often than by a name. */
const STATE = /(?:ing|ed|ly|able|ful|less|ous|ant|ent|ick|ry|sed)$/;

// ---------- Numbers ----------
const DIGIT =
  'zero|oh|one|two|three|four|five|six|seven|eight|nine|double|triple|shunya|sunya|ek|do|teen|tin|chaar|char|paanch|panch|paach|chhe|chhah|chhai|chah|che|cheh|saat|sat|aath|aat|nau|no|onbadhu|onbathu|ombadhu|poojyam|poojiyam|pujyam|onnu|rendu|moonu|naalu|anju|aaru|ezhu|ettu|ombathu|ombodhu|शून्य|ज़ीरो|जीरो|एक|दो|तीन|चार|पांच|पाँच|छह|छः|छे|छ|सात|आठ|नौ|वन|टू|थ्री|फोर|फाइव|सिक्स|सेवन|एट|नाइन|डबल|பூஜ்யம்|பூஜ்ஜியம்|ஜீரோ|சைபர்|ஒன்று|ஒண்ணு|ஒன்னு|இரண்டு|ரெண்டு|மூன்று|மூணு|நான்கு|நாலு|ஐந்து|அஞ்சு|ஆறு|ஏழு|எட்டு|ஒன்பது|ஒம்பது|டபுள்';
/** "ninety eight, seventy six" and "atthanve chhihattar": phone numbers are often said in pairs. The Hindi ones are known by their endings, because everybody spells them differently. */
const PAIR =
  '(?:twenty|thirty|fou?rty|fifty|sixty|seventy|eighty|ninety)(?:[\\s-]+(?:one|two|three|four|five|six|seven|eight|nine))?|ten|eleven|twelve|(?:thir|four|fif|six|seven|eigh|nine)teen|hundred' +
  '|das|gyarah|barah|terah|chaudah|pandrah|solah|satrah|atharah|unnis|bees|bis|tees|tis|chalis|pachas|saath|sattar|assi|nabbe|nabbey|[a-z]{1,7}(?:anve|aanve|anbe|attis|ttis|atis|ntis|intis|aalis|alis|avan|awan|uvan|uwan|rpan|chpan|ppan|aasi|asi|hattar|hatar|sath|ees|eis|bis|aais|ais)' +
  '|दस|ग्यारह|बारह|तेरह|चौदह|पंद्रह|पन्द्रह|सोलह|सत्रह|अठारह|उन्नीस|बीस|तीस|चालीस|पचास|साठ|सत्तर|अस्सी|नब्बे|[\\u0900-\\u097F]{1,6}(?:ानवे|ानबे|त्तीस|तीस|ालीस|लिस|वन|पन|ासी|हत्तर|सठ|ईस|ीस)' +
  '|(?:பத்து|பதின|பன்னி|பதினை|இருபத|முப்பத|நாற்பத|ஐம்பத|அறுபத|எழுபத|எண்பத|தொண்ணூ)[\\u0B80-\\u0BFF]*';
const SPELLED = re(`${B}(?:${DIGIT}|\\d{1,2})(?:[\\s,.-]+(?:${DIGIT}|\\d{1,2})){3,}${E}`),
  IN_PAIRS = re(
    `${B}(?=(?:[^\\s,.-]+[\\s,.-]+){0,5}?(?:${PAIR})${E})(?:${PAIR}|${DIGIT}|\\d{1,4})(?:[\\s,.-]+(?:and\\s+)?(?:${PAIR}|${DIGIT}|\\d{1,4})){2,}${E}`,
  );
/** "pincode chaar so gyarah zero sola": also hundreds, which are ordinary words elsewhere. */
const SPELLED_PIN = re(
  `${B}(pin\\s*code|pin|पिन\\s*कोड|பின்\\s*கோடு)\\s+(?:(?:is|hai|है|no|number)\\s+)*(?:(?:${PAIR}|${DIGIT}|so|sau|sou|sola|सौ|\\d{1,3})[\\s,.-]*){2,}${E}`,
);
/** "98two04one1223": digits and number words in one piece. */
const GLUED = /(?<![\p{L}\d])(?=\d*[a-z])(?:\d|zero|one|two|three|four|five|six|seven|eight|nine){4,}(?![\p{L}\d])/giu;
const DIGITS = /(?<![\p{L}\d])\+?\(?\d(?:[\s().,/_-]{0,3}\d){3,}/gu;
/** Digits that say when, not who or where: 23/12/2026, 10-12, 10.30-11.30. */
const WHEN = /^(?:\d{1,2}[/.-]\d{1,2}(?:[/.-](?:20)?\d\d)?|\d{1,2}(?:[.]\d\d)?\s*-\s*\d{1,2}(?:[.]\d\d)?|\d{4}-\d\d-\d\d)$/;

// ---------- Names ----------
const L = "[\\p{L}\\p{M}'’]",
  W = `(${L}{2,})(?:\\s+(${L}{2,}))?`,
  BEFORE = `(?:(${L}{2,})\\s+)?(${L}{2,})`; // the words after a cue, and the words before one
const NAMED: RegExp[] = [
  // group 1 (and 2) is the name. Everyday words are left alone
  re(`${B}na+me?(?:'s| is| hai| h)?\\s*[:=-]?\\s+${W}`),
  re(`${B}(?:नाम|பெயர்|பேர்|பெயரு|peru|peyar)\\s*[:=-]?\\s*(?:है\\s+)?${W}`),
  re(`${B}(?:i am|i'm|im|this is|its|it's|myself|here is)\\s+${W}`),
  re(`${B}${BEFORE}\\s+(?:here|speaking|this side|will|shall|has gone|is (?:at|in|out|not|away|my|his|her))${E}`),
  re(`${B}(?:main|mai|mein|maine|मैं|मै|नाम|naan|nan|நான்)\\s+${W}\\s+(?:bol|baat|pesu|pesr|बोल|बात|பேசு|பேசற)`),
  re(`${B}${BEFORE}\\s+(?:bol raha|bol rahi|bol rha|bol rhi|बोल रहा|बोल रही|பேசுறேன்|பேசுகிறேன்|pesuren|pesaren)`),
  re(`${B}(?:mr|mrs|ms|miss|dr|prof|shri|sri|smt|shrimati|श्री|श्रीमती|डॉ|डॉक्टर|திரு|திருமதி)\\.?\\s+${W}`),
  re(`${B}${BEFORE}\\s+(?:ji|jee|जी|sahab|saheb|साहब|garu|avargal)${E}`),
  re(
    `${B}(?:(?:brother|sister|mother|father|son|daughter)[ -]in[ -]law|room ?mates?|flat ?mates?|colleague|cousin|boss|servant|helper|mom|mother|father|dad|bhai|behen|biwi|wife|husband|son|daughter|brother|sister|friend|neighbou?r|padosi|dost|guard|watchman|maid|driver|owner|manager|tenant|landlord|cook|nurse|(?:courier|delivery)\\s+(?:boy|guy|man|person|wala|agent)|beta|beti|papa|uncle|aunty|भाई|बहन|पत्नी|पति|बेटे|बेटा|बेटी|पड़ोसी|दोस्त|गार्ड|चौकीदार|चाचा|मामा|அண்ணன்|தம்பி|அக்கா|தங்கச்சி|வாட்ச்மேன்|நண்பர்)\\s+${W}`,
  ),
  re(
    `${B}${BEFORE}\\s+(?:ko (?:de|bol|call|phone|bata)|ke (?:paas|yahan|ghar)|ka (?:parcel|order|phone|number|ghar)|को (?:दे|बोल|बता|कॉल|फोन)|के (?:पास|यहां|यहाँ|घर)|का (?:पार्सल|ऑर्डर|आर्डर|फोन|नंबर|घर)|கிட்ட (?:குடு|கொடு|சொல்)|kitta (?:kudu|kodu|sollu))`,
  ),
  re(
    `${B}${BEFORE}\\s+(?:madam|maam|mam|mem|sir|akka|anna|annan|amma|appa|aunty|aunti|uncle|bhabhi|didi|bhaiya|bhaiyya|bhai|chacha|chachi|मैडम|सर|दीदी|भाभी|अंकल|आंटी|भैया|மேடம்|சார்|அக்கா|அண்ணன்|அண்ணா|அம்மா|ஆண்ட்டி|அங்கிள்)${E}`,
  ),
  re(
    `${B}${BEFORE}\\s+(?:said|says|told|took|lives|stays|knows|collected|received|picked|signed|ne (?:kaha|bola|liya|bataya|mana|le)|bola tha|boli thi|ने (?:कहा|बोला|लिया|बताया))${E}`,
  ),
  re(`${B}${BEFORE}\\s+(?:ne|ने)${E}`), // Hindi marks who did something
  re(`${B}(?:owned|run|managed|collected|received|signed|sent|ordered|kept)\\s+by\\s+${W}`),
  re(`${B}(?:main|mai|mein|mei|मैं|मै|हम)\\s+${W}\\s+(?:hun|hu|hoon|hoo|हूं|हूँ|हु|हैं)${E}`),
  re(
    `${B}${BEFORE}\\s+(?:medical|kirana|general|stores?|shop|clinic|hospital|hotel|bakery|dairy|tailors?|sweets|traders|enterprises|pharmacy|stationery|salon|restaurant|dhaba|मेडिकल|किराना|स्टोर|दुकान|क्लिनिक|हॉस्पिटल|होटल|ஸ்டோர்|கடை\\S*|மெடிக்கல்|ஹோட்டல்)${E}`,
  ),
  re(`${B}(?:[sdwc]/o|son of|wife of|daughter of|care of|receiver|contact person)\\s*[:.-]?\\s*${W}`),
  re(
    `${B}${BEFORE}\\s+(?:le lega|le legi|le lenge|lega|legi|ghar (?:par|pe) (?:hai|h|hain|rahega|rahegi|hoga|hogi)|ke na+m (?:se|par|pe|ka)|ka hai|ले लेगा|ले लेगी|ले लेंगे|लेगा|लेगी|घर (?:पर|पे) (?:है|हैं|रहेगा|रहेगी|होगा|होगी)|के नाम|का है|வாங்கிப்\\S*|வாங்குவா\\S*|வீட்டுல இருப்\\S*)`,
  ),
  re(`${B}(?:மனைவி|கணவர்|மகன்|மகள்|மருமகள்|மாமியார்)\\s+${W}`),
  re(`${B}(?!என்னிட|உங்களிட|அவரிட|அவங்களிட|அவர்களிட|எங்களிட|யாரிட|எங்ககிட்ட|உங்ககிட்ட|என்கிட்ட|அவங்ககிட்ட|யார்கிட்ட)(${L}{2,}(?:ிடம்|கிட்ட))\\s+(?:கொடு|குடு)`),
  re(`${B}(?:give|hand|leave|deliver|call|ask|tell|contact)\\s+(?:it |this |that |the parcel |parcel )?(?:to |with |for )?${W}`),
];
// ---------- Places ----------
/** Villages have no house numbers: "gaon Rampur post Bishanpur jila Siwan". */
const RURAL =
  '(?:gaon|gaav|gaanv|gram|village|vill|post|thana|tehsil|tahsil|taluka?|mandal|dist|distt|district|jill?a|zill?a|ward|moh?all?a|tola|गांव|गाँव|ग्राम|पोस्ट|थाना|जिला|ज़िला|तहसील|मंडल|वार्ड|मोहल्ला|टोला)';
const TA_RURAL = '(?:மாவட்டம்|கிராமம்|தாலுகா|வட்டம்|ஊர்)';
const HERE = '(?:rehta|rehti|rehte|rahta|rahti|rahte|shift|hoon|hun|hu|hain|rukh?a|रहता|रहती|रहते|शिफ्ट|हूं|हूँ|हैं|रुका|रुकी)';
const PLACED: RegExp[] = [
  re(`${B}${RURAL}\\.?\\s*[:-]?\\s+(?:ka naam\\s+|का नाम\\s+|is\\s+)?(${L}{2,})(?:\\s+(?!${RURAL}${E})(${L}{2,}))?`),
  re(`${B}${BEFORE}\\s+(?:${RURAL}|${TA_RURAL})${E}`),
  re(`${B}${BEFORE}\\s+(?:office|branch|station|market|chowk|circle|junction|area|ऑफिस|स्टेशन|मार्केट|चौक|ஸ்டேஷன்|மார்க்கெட்)${E}`),
  re(`${B}(${L}{3,}க்கு)\\s+(?:மாறி|ஷிப்ட்|வந்துட்|குடி)`),
  re(
    `${B}(?:stay|stays|live|lives|living|staying|shifted|moved|reside|residing|place|house|home|office|hostel|room|now)\\s+(?:now |currently |here )?(?:in|at|to|near|from)\\s+${W}`,
  ),
  re(`${B}(?:from|at|in)\\s+${W}`),
  re(`${B}${BEFORE}\\s+(?:me|mein|main|mai|में|मे)\\s+(?:(?:hi|bhi|abhi|ही|भी|अभी)\\s+)?${HERE}`),
  re(`${B}${BEFORE}\\s+(?:shift|move|शिफ्ट)\\s+(?:ho|kar|हो|कर)`),
  re(`${B}(?:(${L}{2,})\\s+)?(${L}{3,}(?:ல|லே|ல்|la|le))\\s+(?:இருக்க|இருக்கேன்|இருக்கிறேன்|வசிக்|irukk?en|irukk?om)`),
];
/** Names and areas that nothing around them gives away: "priya sharma", "thanks, vikas", "velachery". */
const listed = (t: string) =>
  t
    .replace(re(`${B}(${L}{3,})\\s+(?:${AREA_KIND})${E}`), (m: string, a: string) => (isKnown(a) ? m : '[PLACE]'))
    .replace(re(`${B}${L}{3,}${E}`), (w: string) => {
      const x = w.toLowerCase().replace(/['’]s$/, '');
      return PEOPLE.has(x) && !COMMON.has(x) ? '[NAME]' : AREAS.has(x) ? '[PLACE]' : w;
    })
    .replace(/\[NAME\](?:\s+\[NAME\])+/g, '[NAME]');
const TAG = /^(?:EMAIL|LINK|NUMBER|REDACTED|ADDRESS|NAME|PLACE)$/;
/** Replaces the words a rule caught, but leaves everyday words where they are. */
const hide = (t: string, rules: RegExp[], tag: string) => {
  for (const r of rules)
    t = t.replace(r, (m: string, a: string | undefined, second: string | number | undefined) => {
      let out = m;
      const b = typeof second === 'string' ? second : undefined; // a rule with one group passes the position here
      const drop = (w: string | undefined) => {
        if (w && !TAG.test(w) && !isKnown(w) && !(/^[a-z]+$/.test(w) && STATE.test(w)))
          out = out.replace(new RegExp(`${B}${escape(w)}${E}`, 'u'), tag);
        return Boolean(w && out.includes(tag));
      };
      if (a && !isKnown(a)) {
        drop(a);
        drop(b);
      } else if (r.source.includes(')?(')) drop(b); // "my name is wrong" is not a name; for "Sharma ji" the name is the last word
      return out;
    });
  return t.replace(new RegExp(`${escape(tag)}(?:\\s+${escape(tag)})+`, 'g'), tag);
};
/** "Kavita will take it", "from Whitefield": a capital letter on a word that is not an everyday one. */
const capitals = (t: string) =>
  t
    .replace(/(?<![\p{L}[])\p{Lu}\p{Ll}+(?:\s+\p{Lu}\p{Ll}+)*(?![\p{L}\]]|['’]\p{L})/gu, (m) =>
      m
        .split(/\s+/)
        .map((w) => (known(w) ? w : '[NAME]'))
        .join(' '),
    )
    .replace(/\[NAME\](?:\s+\[NAME\])+/g, '[NAME]');

/** How a name sounds, roughly, so "Asha Verma" is also found as "आशा वर्मा" or "ஆஷா வர்மா". */
const HI: Record<string, string> = {
  क: 'k',
  ख: 'k',
  ग: 'k',
  घ: 'k',
  च: 's',
  छ: 's',
  ज: 's',
  झ: 's',
  ट: 't',
  ठ: 't',
  ड: 't',
  ढ: 't',
  ण: 'n',
  त: 't',
  थ: 't',
  द: 't',
  ध: 't',
  न: 'n',
  प: 'p',
  फ: 'p',
  ब: 'p',
  भ: 'p',
  म: 'm',
  य: 'y',
  र: 'r',
  ल: 'l',
  व: 'v',
  श: 's',
  ष: 's',
  स: 's',
  ह: 'h',
  ळ: 'l',
  ङ: 'n',
  ञ: 'n',
  'ं': 'n',
  'ँ': 'n',
  க: 'k',
  ங: 'n',
  ச: 's',
  ஞ: 'n',
  ட: 't',
  ண: 'n',
  த: 't',
  ந: 'n',
  ப: 'p',
  ம: 'm',
  ய: 'y',
  ர: 'r',
  ல: 'l',
  வ: 'v',
  ழ: 'l',
  ள: 'l',
  ற: 'r',
  ன: 'n',
  ஜ: 's',
  ஷ: 's',
  ஸ: 's',
  ஹ: 'h',
};
const squeeze = (s: string) => s.replace(/(.)\1+/g, '$1');
const sound = (w: string) =>
  /^[a-z]+$/i.test(w)
    ? squeeze(
        w
          .toLowerCase()
          .replace(/ph/g, 'p')
          .replace(/x/g, 'ks')
          .replace(/([kgcjtdpbs])h/g, '$1')
          .replace(/w/g, 'v')
          .replace(/[gqc](?=[ei])/g, (c) => (c === 'c' ? 's' : 'k'))
          .replace(/c$/, 'k')
          .replace(/[gq]/g, 'k')
          .replace(/[cjz]/g, 's')
          .replace(/d/g, 't')
          .replace(/[bf]/g, 'p')
          .replace(/m(?=[pb])/g, 'n')
          .replace(/[aeiou]/g, ''),
      )
    : squeeze(
        [...w.normalize('NFD').replace(/\u093C/g, '')]
          .map((c) => HI[c] ?? '')
          .join('')
          .replace(/m(?=p)/g, 'n'),
      );
const vowelFirst = (w: string) => /^[aeiou\u0905-\u0914\u0B85-\u0B94]/i.test(w);
const ownNames = (t: string, names: string[]) => {
  const keys = names
    .filter((n) => /^[a-z]{3,}$/i.test(n))
    .map((n) => (vowelFirst(n) ? '^' : '') + sound(n))
    .filter((k) => k.length > 1);
  return keys.length
    ? t.replace(/[\u0900-\u097F]+|[\u0B80-\u0BFF]+/g, (w) => (!isKnown(w) && keys.includes((vowelFirst(w) ? '^' : '') + sound(w)) ? '[NAME]' : w))
    : t;
};

/** "ward no 5, Rampur, tehsil Hajipur": the clauses in between are part of it. */
const VILLAGE = re(
  `${B}(?:ward|வார்டு|वार्ड)\\s*(?:no|number|नंबर|नं)?\\.?\\s*\\d+|${B}(?:tehsil|tahsil|taluka?|jill?a|zill?a|dist|distt|district|thana|तहसील|जिला|ज़िला|थाना)\\s+(?!hai${E}|है${E}|me${E}|में${E})${L}{3,}`,
  'iu',
);
const NEAR =
  /\b(?:near|opposite|opp|behind|beside|next to|ke pa+s|ke sa+mne|ke (?:pe+|pi+)ch+h?e|se (?:left|right|aage))\b|(?:के (?:पास|सामने|पीछे)|से (?:आगे|बाएं|दाएं))|அருகில்|எதிரில்|பின்னால்/iu;
const LABEL = /(?:land\s*mark|address|\bpata|nishani|लैंडमार्क|निशानी|पता|லேண்ட்மார்க்|அடையாளம்|முகவரி)\s*$/iu; // "landmark: City Mall"

export function maskForLlm(raw: string, ndr?: Ndr | null): string {
  const shouting = !/\p{Ll}/u.test(raw);
  let t = clean(raw)
    .replace(/\s*[[({]\s*at\s*[\])}]\s*/gi, '@')
    .replace(/\s*[[({]\s*dot\s*[\])}]\s*/gi, '.') // "asha(at)gmail(dot)com"
    .replace(/(?<![\w@])[a-z][a-z0-9.]*_[a-z0-9_.]+/gi, '[LINK]') // an account name
    .replace(/(?<![\p{L}\d])\d{1,4}[A-Z](?![\p{L}\d])/gu, '[NUMBER]') // "in 3B"
    .replace(/[\w.+-]+@[\w-]+(?:\.[\w-]+)*/g, '[EMAIL]')
    .replace(
      /\b\w+(?:\s+(?:dot|underscore)\s+\w+)*\s+(?:at(?: the rate)?|@)\s+(?:gmail|g mail|yahoo|hotmail|outlook|rediff\w*|icloud|ybl|ok\w*bank|paytm)(?:\s+dot\s+\w+)*/gi,
      '[EMAIL]',
    )
    .replace(/(?:https?:\/\/|www\.)\S+|\b[\w-]+(?:\.[\w-]+)+\/\S*|\b[\w-]+\.(?:com|org|net|co\.in|gl|link|app)\b/gi, '[LINK]');
  const own = ndr ? [ndr.address.line1, ndr.address.landmark ?? '', ndr.awb, ...ndr.customer.name.split(/\s+/)].filter((s) => s.length > 2) : [];
  for (const s of own) t = t.replace(new RegExp(escape(s), 'giu'), '[REDACTED]');
  if (ndr) t = ownNames(t, ndr.customer.name.split(/\s+/));
  if (!/\p{Ll}/u.test(t.replace(/\[\w+\]/g, ''))) t = t.replace(/\[\w+\]|\p{Lu}+/gu, (m) => (m[0] === '[' ? m : m.toLowerCase())); // ALL CAPITALS
  // Once one clause looks like an address, everything between the first and last address-like clause goes too.
  const segs = t.split(/([,;:\n]|[.!?।]\s)/);
  const strong = segs.map(
    (x, i) =>
      (segs[i - 1] === ':' && LABEL.test(segs[i - 2]!)) ||
      looksLikeAddress(x) ||
      mentionsPlace(x) ||
      NEAR.test(x) ||
      (segs.length > 1 && VILLAGE.test(x)) ||
      /(?<!\d[\s-]?)\d{3}\s?\d{3}(?![\s-]?\d)/.test(x),
  );
  if (strong.some(Boolean)) {
    const hit = segs.map((x, i) => strong[i] || /\d/.test(x));
    const from = hit.indexOf(true);
    let to = hit.lastIndexOf(true);
    // "House 45, Banjara Hills": a short clause right after it that says nothing else is part of the address.
    const meansNothing = (x: string) => {
      const n = understandRules(x, Date.now());
      return x.trim().split(/\s+/).length <= 4 && !n.flags.size && !n.yes && !n.no && !n.date && !n.slot;
    };
    while (segs[to + 1]?.trim() === ',' && segs[to + 2] && meansNothing(segs[to + 2]!)) to += 2;
    t = [...segs.slice(0, from), ' [ADDRESS] ', ...segs.slice(to + 1)].join('');
  }
  t = t
    .replace(GLUED, '[NUMBER]')
    .replace(SPELLED_PIN, '$1 [NUMBER]')
    .replace(IN_PAIRS, '[NUMBER]')
    .replace(DIGITS, (m) => (WHEN.test(m.trim()) ? m : '[NUMBER]'))
    .replace(SPELLED, '[NUMBER]');
  t = listed(capitals(hide(hide(t, NAMED, '[NAME]'), PLACED, '[PLACE]')));
  // In capitals nothing tells a name from other words. Three in a row that nobody knows are an address.
  if (shouting)
    t = t.replace(/[a-z]{3,}(?:\s+[a-z]{3,}){2,}/g, (m) => {
      const w = m.split(/\s+/),
        odd = w.map((x) => !known(x));
      return odd.some((x, i) => x && odd[i + 1] && odd[i + 2]) ? w.map((x, i) => (odd[i] ? '[PLACE]' : x)).join(' ') : m;
    });
  return t
    .replace(/\d{4,}/g, (m) => (/^20[23]\d$/.test(m) ? m : '[NUMBER]'))
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

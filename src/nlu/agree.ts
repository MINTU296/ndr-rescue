import { norm } from './text.ts';

// "Is this correct? Reply YES, or tell me what to change." Many customers answer with something else that means yes: "I will be home", "bhej do",
// "koi dikkat nahi", "வாங்கிக்கிறேன்". On their own such words would mean little, so this list is used for that question only, and only when nothing else is in the message.

const en = [
  'absolutely|of course|certainly|definitely|surely|for sure|indeed|why not|deal|carry on|go on|continue|noted|got it|understood',
  '(?:no|not an?|not any)\\s+(?:issues?|problems?|worries|objections?|doubts?)(?:\\s+(?:with (?:that|this|it)|for me|at all|from my side))?',
  "(?:i|we|he|she|they|(?:my|the)\\s+\\p{L}+|someone|somebody)(?:\\s?['’]ll|\\s+will|\\s+shall)\\s+(?:(?:also|surely|definitely|certainly)\\s+)?be\\s+(?:there|here|home|at home|at the house|available|free|around|in|present|waiting|ready)(?:\\s+(?:then|only|at that time|that time|that day|by then|to (?:receive|collect|accept|take) (?:it|this|the (?:parcel|order|package))|for (?:it|the (?:parcel|order|delivery))|with (?:the )?(?:cash|money)))*",
  "(?:i|we)(?:\\s?['’]ll|\\s+will|\\s+shall)\\s+(?:(?:also|surely|definitely|certainly)\\s+)?(?:wait|manage|adjust|(?:take|receive|accept|collect|keep) (?:it|this|the (?:parcel|order|package)))(?:\\s+(?:then|for (?:it|you|him|the \\p{L}+)|that day|at that time|that time|at home))*",
  '(?:(?:i|we)\\s+(?:am|are)\\s+)?waiting(?:\\s+(?:for (?:it|you|him|the \\p{L}+)|at home|then))*',
  'see you(?:\\s+(?:then|there|soon))?',
  '(?:i\\s+|we\\s+)?(?:agree|agreed|accept|accepted|approve|approved)',
  '(?:(?:it|this|that|time|timing|day)\\s+)?(?:suits|works for|works with)(?:\\s+(?:me|us|my \\p{L}+))?|suitable(?:\\s+for me)?',
  'cool|super|superb|nice|awesome|excellent|lovely|wonderful|fantastic|amazing|brilliant',
  "(?:that'?s|that is|this is|it'?s|it is)\\s+(?:exactly\\s+)?(?:what|how|the one)\\s+(?:i|we)\\s+(?:said|told|want|wanted|meant|need|asked(?: for)?)|(?:just\\s+)?(?:as|like)\\s+(?:i|we)\\s+(?:said|told|mentioned|wanted)(?:\\s+you)?|same\\s+(?:as (?:i said|before|above|told)|thing|only)|same",
  '(?:(?:book|schedule|arrange|finali[sz]e|confirm|do|send|bring|deliver|dispatch|process|submit|save)(?:\\s+(?:it|this|that|(?:the|my)\\s+(?:order|parcel|package|delivery|slot)))?)(?:\\s+(?:then|accordingly|on that day|that day|at that time))*',
  'all set|all good|good to go|(?:looks|seems|sounds)\\s+(?:good|fine|right|correct|perfect|ok|okay|great)',
  'ys|yas|yah|yess+|yea+h?|yep|yup|ok+(?:ay|ey)?',
];
const latinHindi = [
  'bhej(?:\\s*(?:do|dena|de|dijiye|dijiyega|dijie)|o|iye|iyega|na)|(?:aa|a)\\s?(?:jao|jana|jaana|jaiye|jaiyega|jaye)|aao|aaiye|aana|(?:le(?:ke|kar)?\\s+aa(?:o|na|iye|iyega|jao|jana))|lao|la\\s+(?:do|dena|dijiye)|de\\s+(?:do|dena|jana|jao|dijiye)|(?:kar|kr)\\s*(?:do|dena|dijiye|dijiyega|lo|lena)|karo|book\\s+(?:kar|kr)\\s*(?:do|dena|dijiye|lo)|book\\s+karo',
  'badh?iy?a+|mast|jhakaa?s|zabardast|shandaar|ac+h+a+|achcha+|achchha+|same|wahi|vahi|yahi|final|fix|set|pakka|durust|uchit|manzoor|manjoor|manjur|kabool|kabul|qubool|bilkul|zaroor|jaroor|jarur',
  '(?:(?:main|mai|mein|me|hum|ham|mummy|mammi|papa|mata ?ji|wife|bhai|bhaiya|beta|biwi|patni|koi na koi|koi|sab|ghar ?wale)\\s+)?(?:(?:to|toh)\\s+)?(?:ghar\\s*(?:pe|par|me|mein|mei|pr)|gharpe|wahan|wahin|vahin|yahin|yahan|available|free|ready|taiya?r)\\s+(?:(?:pe|par|hi|he|to|toh|bhi)\\s+)*(?:rahu?n?g[ai]|rahoo?n?g[ai]|rahenge|rahega|rahegi|hou?ng[ai]|hu?ng[ai]|honge|hoga|hogi|milu?ng[ai]|milenge|milega|milegi|mil jau?ng[ai])',
  '(?:(?:main|mai|mein|me|hum|ham)\\s+)?(?:wait|inte?z?j?aa?r|intzaa?r|intjaa?r)\\s+(?:kar(?:u?n?g[ai]|oo?ng[ai]|enge|ta hu|ti hu|te hai|te hain| raha hu| rahi hu| lu?ng[ai])|kr\\p{L}*|rahega|rahegaa|hai)',
  '(?:(?:main|mai|mein|me|hum|ham|mummy|papa|wife|bhai|koi)\\s+)?(?:le|rakh|(?:accept|receive|collect|pick)\\s+(?:kar|kr))\\s+(?:l(?:u|oo|o)n?g[ai]|lenge|lega|legi)',
  '(?:(?:koi|kuch)\\s+)?(?:dikkat|dikat|problem|issue|tension|baat|pareshani|pareshaani|takleef|takli+f|aitraa?z|etraaz)\\s+(?:nahi|nahin|nhi)(?:\\s+(?:hai|h))?',
  'jaisa\\s+(?:bola|kaha|bataya|likha|aapne (?:bola|kaha|likha))(?:\\s+(?:hai|h|tha))?(?:\\s+(?:waisa|vaisa|wesa)(?:\\s+hi)?)?|jo\\s+(?:bola|kaha|likha)(?:\\s+(?:hai|tha))?(?:\\s+(?:wahi|vahi|sahi))?',
  'rakh\\s+(?:do|dena|lo|dijiye)',
];
const hindi = [
  'भेज(?:\\s*(?:दो|देना|दे|दें|दीजिए|दीजिये|दीजिएगा)|ो|िए|िये|ना)|आ\\s?(?:जाओ|जाना|जाइए|जाइये|जाइएगा|जाए)|आओ|आइए|आना|ले(?:कर|के)?\\s+आ(?:ओ|ना|इए|जाओ|जाना)|लाओ|ला\\s+(?:दो|देना|दीजिए)|दे\\s+(?:दो|देना|जाना|जाओ|दीजिए)|(?:बुक\\s+)?कर\\s*(?:दो|देना|दीजिए|दीजिये|दें|लो|लीजिए)|(?:बुक\\s+)?करो',
  'डन|बढिया|परफेक्ट|मंजूर|कबूल|स्वीकार|फाइनल|फिक्स|सेम|अच्छा|सुपर|मस्त|वही|यही|पक्का|बिल्कुल|बिलकुल|जरूर|अवश्य|दुरुस्त|उचित',
  '(?:(?:मैं|हम|मम्मी|पापा|माताजी|पत्नी|वाइफ|भाई|बेटा|कोई न कोई|कोई|सब)\\s+)?(?:(?:तो)\\s+)?(?:घर\\s+(?:पर|पे|में)|वहां|वहीं|यहीं|यहां|उपलब्ध|फ्री|तैयार|अवेलेबल)\\s+(?:(?:पर|ही|तो|भी)\\s+)*(?:रहू(?:ं)?ग[ाी]|रहुंग[ाी]|रहेंग[ेी]|रहेग[ाी]|होंगे|होगा|होगी|होऊंग[ाी]|मिलू(?:ं)?ग[ाी]|मिलुंग[ाी]|मिलेंगे|मिलेग[ाी])',
  '(?:(?:मैं|हम)\\s+)?(?:इंतजार|इन्तजार|वेट)\\s+(?:करू(?:ं)?ग[ाी]|करुंग[ाी]|करेंग[ेी]|कर\\s+(?:लू(?:ं)?ग[ाी]|रहा हूं|रही हूं)|रहेगा|है)',
  '(?:(?:मैं|हम|मम्मी|पापा|भाई|कोई)\\s+)?(?:ले|रख|(?:एक्सेप्ट|रिसीव|स्वीकार)\\s+कर)\\s+(?:लू(?:ं)?ग[ाी]|लुंग[ाी]|लेंग[ेी]|लेग[ाी])',
  '(?:(?:कोई|कुछ)\\s+)?(?:दिक्कत|परेशानी|समस्या|प्रॉब्लम|बात|तकलीफ|आपत्ति|ऐतराज|एतराज|टेंशन)\\s+नहीं(?:\\s+है)?',
  'जैसा\\s+(?:बोला|कहा|बताया|लिखा|आपने (?:बोला|कहा|लिखा))(?:\\s+(?:है|था))?(?:\\s+वैसा(?:\\s+ही)?)?|जो\\s+(?:बोला|कहा|लिखा)(?:\\s+(?:है|था))?(?:\\s+वही)?',
];
const tamil = [
  '(?:திரும்ப\\s+|மறுபடியும்\\s+)?(?:அனுப்பு(?:ங்க|ங்கள்|ங்களேன்)|அனுப்பிடுங்க|அனுப்பி\\s*(?:விடுங்க|வைங்க|வையுங்க)|வாங்க|வாருங்கள்|வந்துடுங்க|வந்துருங்க|வரலாம்|வர\\s*சொல்லுங்க|(?:கொண்டு|எடுத்துட்டு|எடுத்து)\\s*(?:வாங்க|வந்துடுங்க|வாருங்கள்)|கொண்டாங்க|குடுங்க|கொடுங்க|குடுத்துடுங்க|கொடுத்துடுங்க)',
  'கண்டிப்பா(?:க)?|நிச்சயமா(?:க)?|டன்|சூப்பர்|நல்லது|நல்லா\\s*இருக்கு|பர்ஃபெக்ட்|பர்பெக்ட்|அருமை|ஃபைனல்|பைனல்|ம்+|ம்ம்+|ஆமா(?:ம்|ங்க|ம்ங்க)?|அதே(?:\\s*தான்)?|அதேதான்|அது\\s*(?:தான்|போதும்)|அதுவே\\s*(?:போதும்|சரி)',
  '(?:(?:நான்|நாங்க|நாங்கள்|அம்மா|அப்பா|அண்ணன்|அக்கா|மனைவி|வைஃப்|யாராவது|யாராச்சும்|எல்லாரும்)\\s+)?(?:(?:வீட்ல|வீட்டுல|வீட்டில்|வீட்லயே|வீட்டுலயே|அங்க|அங்கயே|இங்க|இங்கேயே|ஃப்ரீயா|ஃப்ரீ|பிரீயா)\\s+)?(?:தான்\\s+)?(?:இருப்பேன்|இருப்போம்|இருப்பாங்க|இருப்பார்|இருப்பாரு|இருப்பா|இருக்கேன்\\s+அப்போ)',
  'வெயிட்\\s*(?:பண்ற(?:ேன்|ோம்)|பண்ணுற(?:ேன்|ோம்)|பண்ணுவேன்)|காத்திருக்க(?:ேன்|ிறேன்|ோம்)|காத்திருப்ப(?:ேன்|ோம்)|காத்துட்டு\\s*இருப்பேன்',
  '(?:(?:நான்|நாங்க|அம்மா|அப்பா)\\s+)?(?:வாங்கி|எடுத்து|வெச்சு|வச்சு|பெற்று)(?:க்|கொள்)[\\p{L}\\p{M}]*(?:றேன்|றோம்|வேன்|வோம்|வாங்க)|வாங்கிடுற(?:ேன்|ோம்)|வாங்குவேன்',
  '(?:(?:ஒரு|எந்த|ஒண்ணும்|ஒன்னும்|ஒன்றும்|எதுவும்)\\s+)?(?:பிரச்சனை|பிரச்சினை|பிரச்ன|ப்ராப்ளம்|பிராப்ளம்)(?:யும்|மும்|ும்)?\\s*(?:இல்ல|இல்லை|இல்லீங்க|இல்லங்க)',
  '(?:புக்\\s*|கன்ஃபார்ம்\\s*|கன்பார்ம்\\s*)?(?:பண்ணுங்க|பண்ணுங்கள்|பண்ணிடுங்க|பண்ணிருங்க|போடுங்க|போட்டுடுங்க|செய்யுங்க|செய்யுங்கள்)',
];
const latinTamil = [
  '(?:thirumba\\s+|marubadiyum\\s+)?(?:anup+(?:u|i|idu|iru)nga(?:l)?|va+nga|vandh?u?du?nga|vanthudunga|varalaa?m|kondu\\s*va+nga|eduth?u?tt?u?\\s*va+nga|kudunga|kuduth?udunga)',
  'kandip+a+|nichayama+|super|nalladh?u|nallathu|nalla\\s*iru(?:k+u|ku)|semma|mass|a+ma+(?:m|nga|ga)?|adhe+(?:\\s*(?:dha+n|tha+n|than))?|athe+(?:\\s*(?:dha+n|tha+n|than))?|adhu\\s*(?:dha+n|tha+n|podhum|pothum)',
  '(?:(?:na+n?|naan|na+nga|amma|appa|anna|akka|wife|yaaravadhu)\\s+)?(?:(?:veetl?a|veetula|vitla|veettula|veetlaye|anga|angaye|inga|ingaye|free(?:\\s*(?:ya|a|ah))?)\\s+)?(?:(?:dha+n|tha+n|than)\\s+)?(?:irup+en|irup+om|irup+a+nga|irup+a+ru?)',
  'wait\\s*(?:pan(?:n|d)?r(?:en|om)|pannur(?:en|om)|pannuven)|ka+th?irup+(?:en|om)|ka+th?iruk+(?:en|iren)',
  '(?:(?:na+n?|naan|na+nga|amma|appa)\\s+)?(?:va+ngi?|eduth?u|edhuthu|vech?h?u|vach?h?u)(?:k{0,2}[iua]?r[aeo][nm]|kuven|i?duren|uren|uven)',
  '(?:(?:oru|endha|entha|onnum|onum|edhuvum)\\s+)?(?:problem|prachn?an?a+i?|prachanai|pirach\\p{L}+|issue)(?:um|yum|\\s+um)?\\s+(?:illa|illai|ila|ilai)(?:nga)?',
  '(?:book\\s*|confirm\\s*)?(?:pannu?nga(?:l)?|pannidunga|pannirunga|podunga|pot+udunga|seiyunga)',
];
/** Words that may stand next to an agreement without changing it. */
const FILL =
  "yes|yeah|ya|yup|y|k+|right|correct|fine|good|great|perfect|done|confirmed?|sure|exactly|sir|madam|mada?m|ma'?a?m|mam|bro|brother|boss|dear|friend|please|pls|plz|kindly|thanks?|thank you|thankyou|thx|ty|tq|then|only|so|also|surely|the|it|its|it's|that|that's|thats|this|is|are|for me|with me|hi|hello|and|now i|sahi|theek|thee?k|thik|tik|hai|h|he|hain|haa*n?|ji+|jee|haa*nji|hanji|to|toh|na|phir|fir|bas|bhai+(?:ya)?|bhaiyya|bhaisaab|yaar|dost|dhany\\p{L}+|shukriya|aap|usi din|us din|us time|tab|हां|हाँ|जी|ठीक|सही|है|हैं|ओके|ओ के|यस|तो|फिर|बस|ना|भाई|भैया|सर|मैडम|साहब|प्लीज|कृपया|धन्यवाद|शुक्रिया|थैंक्यू|आप|उस दिन|तब|சரி|சரிங்க|சரிதான்|சரியா|ஓகே|ஓக்கே|கரெக்ட்|கரெக்டா|இருக்கு|தான்|ங்க|அண்ணா|அக்கா|தம்பி|சார்|சர்|மேடம்|மேடம்|ப்ளீஸ்|நன்றி|அப்போ|அப்ப|அன்னைக்கு|எல்லாம்|sari|seri|saringa|seringa|sari ?nga|ok ?nga|nga|dha+n|tha+n|than|anna|akka|thambi|nanba|da|di|pa|ma|nandri|appo|appa ?nga|ella+m|irukku|iruku|ah|sar";
const all = [...en, ...latinHindi, ...hindi, ...tamil, ...latinTamil];
const whole = (alternatives: string) => new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])(?:${alternatives})(?![\\p{L}\\p{M}\\p{N}])`, 'giu');
const AGREE = whole(all.join('|')),
  FILLERS = whole(FILL);

/** "Correct it", "sahi kar do", "सही कर दो": put it right. No yes, although "correct" and "sahi" are in it. */
const PUT_RIGHT =
  /\b(?:correct|rectify)\s+(?:it|this|that|(?:the|my|only (?:the|my)?)\s*\p{L}+(?:\s+(?:number|code|no|name))?)(?=\s*(?:$|[.,!;]|\b(?:please|pls|plz|sir|first|asap|now|and|then|to)\b))|\b(?:please|pls|plz|kindly|to)\s+correct\b|\b(?:sahi|thee?k|thik)\s+(?:kar\p{L}*|kr\p{L}*)\b|(?<![\p{L}\p{M}])(?:सही|ठीक)\s+(?:कर|करो|करें|करना|करके|करवा\S*|कीजिए)(?![\p{L}\p{M}])/iu;
export const putRight = (t: string) => PUT_RIGHT.test(t);
/** "If I am home then ok", "agar ghar pe raha to theek hai": they do not know yet. */
const IF_HOME =
  /\bif\s+(?:i|we|he|she|they|some ?one|some ?body|any ?one|any ?body)\s*(?:['’]m|['’]re|['’]s|am|are|is|will be|be|get|reach)\s+(?:be\s+)?(?:at\s+)?(?:home|there|available|free|around|in|back)\b|\b(?:agar|ager|yadi)\s+(?:(?:main|mai|mein|hum|koi|ghar|me|pe|par|us|din|time|tab)\s+)*(?:free|available|mila|mile|milu|raha|rahi|rahe|hua|hui|hue)\b|(?<![\p{L}\p{M}])(?:अगर|यदि)\s+(?:(?:मैं|हम|कोई|घर|में|पर|पे|उस|दिन|समय|टाइम)\s+)*(?:फ्री|अवेलेबल|मिला|मिले|रहा|रही|रहे|हुआ|हुई|हुए)(?![\p{L}\p{M}])|(?:வீட்ல|வீட்டுல|வீட்டில்)\s+(?:நான்\s+)?இருந்தா|\b(?:veetla|vitla|veetula)\s+(?:na+n\s+)?iru(?:n|nn)(?:dh?|th?)a/iu;
export const onlyIfHome = (t: string) => IF_HOME.test(t);

/** Does the whole message agree with the summary, in whatever words? A question mark, a "but" or any word we do not expect here means no. */
export function agrees(raw: string): boolean {
  const t = norm(raw);
  if (t.length > 160 || /\?/.test(raw) || putRight(t)) return false;
  const left = t.replace(AGREE, ' ✓ ');
  return left.includes('✓') && !/[\p{L}\p{N}]/u.test(left.replace(FILLERS, ' '));
}

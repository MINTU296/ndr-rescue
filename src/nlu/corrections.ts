import { hasWhen, isSpeech, kindOf, namesPlace, onlyFine, sentencesOf } from './address.ts';
import { isKnown } from './common.ts';
import { clean, norm } from './text.ts';

/**
 * "Linking Road nahi, SV Road likhna tha", "it is SV Road, I typed Linking Road by mistake", "landmark Axis Bank illa, HDFC Bank podunga".
 * We know every name in the address, so the one they reject can be found whatever the grammar around it. The one other name in the sentence takes
 * its place. As soon as something is left over that fits neither, this gives up and the message is read like any other.
 */
type Token = { text: string; key: string; at: number; end: number; clause: number };
type Address = { line1: string; landmark: string | null | undefined };
type Fixed = Address & { rest: string };

const tokens = (s: string): Token[] => {
  const out: Token[] = [];
  let clause = 0,
    end = 0;
  for (const m of s.matchAll(/[\p{L}\p{M}\p{N}]+(?:['’.&/-][\p{L}\p{M}\p{N}]+)*/gu)) {
    if (/[,;()]/.test(s.slice(end, m.index)) || /^(?:but|however|lekin|magar|लेकिन|मगर|ஆனா|ஆனால்)$/iu.test(m[0])) clause++;
    end = m.index + m[0].length;
    out.push({ text: m[0], key: norm(m[0]), at: m.index, end, clause });
  }
  return out;
};
const one = (...lists: string[]) => new RegExp(`^(?:${lists.join('|')})$`, 'iu');

/** What people say around the two names. Whole words only: "karo" is talk, "Karve" is a street. */
const TALK = one(
  "no|not|sorry|oops|wait|actually|it|its|it['’]s|is|was|should|be|must|the|a|an|my|our|instead|of|rather|than|but|and|i|we|i['’]ve|have|had|wrote|written|writing|typed|type|typing|put|gave|given|said|mentioned|entered|by|mistake|mistakenly|wrongly|wrong|incorrect|correct|right|change|replace|update|make|to|with|as|for|please|pls|plz|typo|error|spelling|spelt|name|called|named|except|everything|all|else|rest|other|only|just|yes|yeah|ok|okay|in|on|at|that|this|there|use|write|kindly|remove|delete|add|now|from|you|your|bro|sir|madam|really|hey|oh|so|fine|here|read|reads|say|says|told|small|little|correction|corrections|place|swap|switch|swapped|got|thing|part|bit|otherwise|same|any|anymore|more|about|meant|mean|means|made|make|did|was|got|been|has|will|would|can|could|me|let|us|also|good|great|perfect|alright|note|kindly|confused|mixed|up|old|earlier|before|again|missing|there['’]s|here['’]s|apolog(?:ies|y|i[sz]e)|pardon|excuse|hello|helo|hii*|ah+|aah+|ohh+|ooh|umm*|uhh*|hmm*|btw|thanks|thank|thankyou|thx|tysm|ma['’]?a+m|dear|look|listen|guess|think|believe|noticed|reali[sz]ed|checked|check|noted|bad|confusion|trouble|inconvenience|needful|nearly|almost|quite|clear|clearly|whoops|nope|fix|sure|new|appreciate|share|shared|sharing|sending|sent",
  'nahi|nahin|nhi|nai|na|hai|hain|h|tha|thi|the|hoga|hona|chahiye|likh|likha|likhi|likhna|likho|likhiye|likhein|likhen|likhdo|likhwa|do|de|diya|di|dijiye|dijiyega|dena|kar|karo|karna|karke|karein|karen|kariye|kardo|kr|kro|krna|krdo|kiya|kijiye|kijiyega|galti|galat|se|ho|gayi|gaya|gai|gya|gyi|ka|ki|ke|ko|naam|nam|sahi|asli|arre|are|haan|ha|han|bas|par|pe|lekin|magar|main|maine|mene|mera|mere|meri|hamara|hamare|humne|jagah|badle|bajay|bajaye|hata|hatao|hatake|hatakar|hatado|hataiye|hatana|badal|badalkar|badalke|badaldo|badalna|badlo|badaliye|daal|daalo|daaliye|daalna|dal|dalo|dalna|daldo|rakho|rakhna|rakh|rakhiye|wala|wali|wale|matlab|yaani|yani|balki|toh|hi|bhi|ye|yeh|wo|woh|aayega|aana|bhai|bhaiya|yaar|ji|theek|thik|sirf|wahan|yahan|pehle|abhi|ab|pata|address|shayad|asal|me|mein|aur|ek|chhoti|choti|chota|si|sa|bol|bola|boli|bolna|bata|bataya|batayi|batai|batana|kaha|keh|asal|asli|asliyat|correction|correct|change|changes|update|edit|replace|mistake|by|sudhar|sudhaar|sudharo|sudhaaro|sudhariye|zara|jara|thoda|baaki|baki|bakki|sab|sabhi|kuch|kuchh|wahi|vahi|isko|usko|ise|use|iski|uski|iska|uska|jod|jodo|jodna|jodiye|add|likhwana|likhwao|karwa|karwao|krwa|dikh|raha|rahi|gaye|gye|bhool|bhul|dhyan|note|samjho|please|pls|plz|missing|only|alag|naya|purana|un|in|us|is|jo|ac+h+a|arey|aree|arrey|oh+o+|suno|suniye|suniyega|dekho|dekhiye|dekhiyega|dekh|dekhna|ruko|rukiye|rukna|maa?f|maa?fi|darasal|dhan?ya?[vw]aa?d|shukriya|shukria|namaste|namaskar|namaskaram|haa?nji|didi|uncle|aunty|boss|naa|samjhe|samajh|samjhi|jaldi|lena|lo|lijiye|lijiyega|chee?z|gadbad|gadbadi|dobara|phir|fir|nayi|naye|purani|purane|chho+ta|wajah|hamesha|sach',
  'नहीं|न|ना|है|हैं|था|थी|थे|होगा|होना|चाहिए|लिख|लिखा|लिखी|लिखना|लिखो|लिखिए|लिखें|दो|दे|दिया|दी|दीजिए|दीजिएगा|देना|कर|करो|करना|करके|करें|किया|कीजिए|कीजिएगा|गलती|गलत|से|हो|गई|गया|गयी|का|की|के|को|नाम|सही|असली|सॉरी|अरे|हां|जी|बस|पर|पे|लेकिन|मगर|मैं|मैंने|मेरा|मेरे|मेरी|हमारा|हमारे|हमने|जगह|बदले|बजाय|हटा|हटाओ|हटाकर|हटाके|हटाइए|बदल|बदलो|बदलकर|बदलना|डाल|डालो|डालना|डालिए|रखो|रखिए|रखना|वाला|वाली|वाले|मतलब|यानी|बल्कि|तो|ही|भी|ये|यह|वो|वह|टाइप|टाइपिंग|मिस्टेक|स्पेलिंग|माफ|माफी|कृपया|प्लीज|भाई|सिर्फ|ठीक|वहां|यहां|अब|अभी|पहले|पता|एड्रेस|में|और|एक|छोटी|छोटा|सी|सा|बोल|बोला|बोली|बोलना|बता|बताया|बताई|बताना|कहा|कह|असल|करेक्शन|चेंज|अपडेट|रिप्लेस|सुधार|सुधारो|सुधारिए|जरा|थोडा|बाकी|सब|सभी|कुछ|वही|इसको|उसको|इसे|उसे|इसकी|उसकी|इसका|उसका|जोड|जोडो|जोडना|जोडिए|लिखवा|करवा|रहा|रही|गए|भूल|नोट|इस|उस|जो|केवल|अच्छा|ओह|ओहो|सुनो|सुनिए|सुनिएगा|देखो|देखिए|देखिएगा|देख|रुको|रुकिए|क्षमा|दरअसल|धन्यवाद|शुक्रिया|हैलो|हेलो|नमस्ते|नमस्कार|यार|भैया|सर|मैडम|दीदी|अंकल|आंटी|समझे|समझ|जल्दी|लो|लेना|लीजिए|लीजिएगा|चीज|गडबड|गडबडी|दोबारा|फिर|नया|नयी|नई|पुराना|पुरानी|थैंक्स|थैंक्यू|ओके|ओक|चेक',
  'illa|illai|ille|illinga|illeenga|vena?a?m|venda?a?m|dhaan|dhan|than|thaan|thappa+|thappu|tappa|pannit?ten|pannunga|pannidunga|pannikonga|panniko|ezhudhit?ten|eludhit?ten|ezhuthit?ten|ezhudhunga|eludhunga|ezhuthunga|potten|pottut?ten|podunga|podu|maathunga|maathidunga|maatthunga|maathi|sollit?ten|sonnen|badhila+|badhil|bathila+|pathila+|per|peru|peyar|aama+|aam|aana+l?|adhu|idhu|athu|ithu|en|ennoda|enga|nu|nnu|endru|mattum|seri|sari|ku|kku|iruk+anum|varanum|iruk+u|ayyo|anna|naan|vandhu|vanthu|oru|illen?ga|illanga|illinga|dhaanga|thaanga|dhanga|ellam|ellaam|ma(?:th|tth|t)adhu|ma(?:th|tth|t)athu|mathadhellam|adha|atha|idha|itha|adhaye|adhukku|idhukku|athukku|correct|correcta|sariya|sariyana|sariyaana|konjam|serthukonga|serthukkonga|serthidunga|serunga|sethukonga|pottukonga|potukonga|potuten|pot+uten|podanum|sollit+en|sollidunga|thappaa|thavara|thavaru|aiy+o|ay+ay+o|aiyaiyo|ayya|manni(?:kavum|chidunga|chukonga|yunga)|paa?runga|paa?thukonga|kelunga|vanakkam|nan[dt]?ri|romba|nga|ngha|anne|meedhi|midhi|meethi|purin(?:judha|jutha|jucha)|chinna|sinna|aayiduchu|ayiduchu|aagiduchu|aachu|ok|va|ya|inga|anga|marandhut+en|irundhadhu|irukat+um|missing|only|instead|mistake|wrong|not',
  'இல்ல|இல்லை|இல்லங்க|இல்லீங்க|வேண்டாம்|வேணாம்|தான்|தப்ப[\\p{L}\\p{M}]*|தவற[\\p{L}\\p{M}]*|டைப்|சாரி|மன்னி[\\p{L}\\p{M}]*|ஐயோ|ஆமா|ஆம்|ஆனா|ஆனால்|சரி|சரியான|அது|இது|என்|என்னோட|எங்க|னு|ன்னு|என்று|ஆகும்|மட்டும்|வந்து|பேர்|பேரு|பெயர்|நான்|நாங்க|ஒரு|கு|க்கு|எழுதி[\\p{L}\\p{M}]*|எழுது[\\p{L}\\p{M}]*|பண்ணி[\\p{L}\\p{M}]*|பண்ணு[\\p{L}\\p{M}]*|போட்ட[\\p{L}\\p{M}]*|போடு[\\p{L}\\p{M}]*|மாத்து[\\p{L}\\p{M}]*|மாத்தி[\\p{L}\\p{M}]*|மாத்தணும்|மாற்று[\\p{L}\\p{M}]*|பதிலா|பதிலாக|பதில்|சொல்லி[\\p{L}\\p{M}]*|சொன்ன[\\p{L}\\p{M}]*|இருக்கு|இருக்கணும்|வரணும்|தாங்க|தானுங்க|தானே|எல்லாம்|எல்லாமே|மத்த|மத்தது|மத்ததெல்லாம்|மற்ற|மற்றது|மற்றவை|அத|அதை|இத|இதை|அதுக்கு|இதுக்கு|சரியா|கொஞ்சம்|சேர்[\\p{L}\\p{M}]*|குடுத்த[\\p{L}\\p{M}]*|கொடுத்த[\\p{L}\\p{M}]*|மறந்து[\\p{L}\\p{M}]*|இருந்தது|இருக்கட்டும்|தெரியாம|கரெக்ட்|கரெக்டா|மிஸ்டேக்|மிஸ்ஸிங்|அய்யோ|ஐயையோ|அய்யய்யோ|பாருங்க|பாத்துக்கோங்க|பார்த்துக்கோங்க|கேளுங்க|வணக்கம்|நன்றி|ரொம்ப|சார்|அண்ணா|அண்ணே|அக்கா|தம்பி|மேடம்|ஹலோ|ப்ளீஸ்|பிளீஸ்|தேங்க்ஸ்|மீதி|புரிஞ்சுதா|புரிஞ்சுச்சா|சின்ன|ஆயிடுச்சு|ஆகிடுச்சு|ஆச்சு|ஓகே|வா|இங்க|அங்க|பழைய|புது|புதிய',
);
const NEAR = one(
  'near|nearby|next|opposite|opp|behind|beside|close|front|paas|pass|pas|saamne|samne|peeche|piche|pichhe|bagal|nazdeek|najdeek|side|pakkathula|pakkathil|pakkam|arugil|edhirla|ethirla|edhiril|ethiril|pinnadi|munnadi|kitta',
  'पास|सामने|पीछे|बगल|नजदीक|साइड|பக்கத்துல|பக்கத்தில்|பக்கத்தில|பக்கம்|அருகில்|அருகே|எதிரில்|எதிர்ல|எதிரே|பின்னாடி|முன்னாடி|கிட்ட',
);
/** Talk, and also the first word of many places: "Old Airport Road", "Little Flower School", "Naya Nagar" … */
const OPENS = one(
    'old|new|little|small|good|great|perfect|rest|all|more|read|right|naya|nayi|naye|purana|purani|purane|ch+o+ti|ch+o+ta|dal|chinna|sinna',
    'नया|नयी|नई|पुराना|पुरानी|छोटी|छोटा|डाल|சின்ன|பழைய|புது|புதிய',
  ),
  /** … or only before a kind of place: "Main Road", "Anna Nagar". */
  OPENS_KIND = one('main|anna|do|us|hi|me|lal|ek|par|on|in', 'एक|दो|पर|அண்ணா'),
  /** People: "Sir JJ Road", "Madam Cama Road", "Bhai Veer Singh Marg". */
  OPENS_PERSON = one('sir|madam|bhai|didi|our', 'सर|मैडम|भाई|दीदी'),
  /** Kinds of places that kindOf() does not list. A name that ends in one is complete: "Nehru Place" is no "Nehru Place Road". */
  ENDS = one(
    'place|avenue|ave|mount|mandi|bazaa?r|ward|market|chowk|chauk|circle|naka|gaon|village|town|city|park|gardens?|plaza|estate|camp|block|wing|gate|lines?|junction|signal|corner|square|main|stage|pada|nagri|compound|quarters?|chaukdi|highway|expressway|bypass|flyover|bridge|pul|statue|arch|mill|mills|talao|tekdi|hill|hills|beach|ghat|darwaza|katra|kunj|khand|vihar|puri|pur|pura|bawdi|baugh|bagan|para|sarani|pally|salai|medu|pettai|pet|palayam|kuppam|paakkam|pakkam',
    'प्लेस|एवेन्यू|मंडी|बाजार|बाज़ार|वार्ड|मार्केट|चौक|सर्कल|नाका|गांव|पार्क|प्लाजा|कैंप|ब्लॉक|विंग|गेट|कॉर्नर|मेन|पाडा|हाईवे|पुल|घाट|दरवाजा|खंड|पुरी|पुर',
    'பிளேஸ்|அவென்யூ|பஜார்|மார்க்கெட்|சர்க்கிள்|கார்டன்|பார்க்|பிளாக்|கேட்|மெயின்|ஜங்ஷன்|சிக்னல்|மேடு|பேட்டை|பாளையம்|குப்பம்|சிலை',
  );
const isKind = (t: Token) => Boolean(kindOf(t.text)) || namesPlace(t.text) || ENDS.test(t.key);
/** "Building ka naam", "street is": says which part, and names none. */
const LABEL = one(
  'building|buildings|bldg|society|apartment|apartments|flats|street|road|sadak|sarak|rasta|gali|galli|lane|area|colony|locality|landmark|landmarks|nishani|pehchan|flat|house|door|plot|shop|room|makan|makaan|ghar|city|number|num|nambar|theru|veedu|veetu|veettu|vittu|kadhavu|kathavu|unit|adaiyalam',
  'बिल्डिंग|सोसायटी|सोसाइटी|अपार्टमेंट|सड़क|सडक|रोड|गली|इलाका|एरिया|कॉलोनी|लैंडमार्क|निशानी|पहचान|घर|मकान|फ्लैट|प्लॉट|नंबर|பில்டிங்|அபார்ட்மெண்ட்|தெரு|ரோடு|ஏரியா|காலனி|லேண்ட்மார்க்|அடையாளம்|வீடு|வீட்டு|பிளாட்|ஃபிளாட்|ப்ளாட்|கதவு|நம்பர்|எண்|முகவரி|அட்ரஸ்',
);
const ALWAYS_LABEL = one(
    'landmark|landmarks|nishani|pehchan|area|locality|adaiyalam|लैंडमार्क|निशानी|पहचान|इलाका|एरिया|லேண்ட்மார்க்|அடையாளம்|ஏரியா|முகவரி|அட்ரஸ்',
  ),
  NAMED = one('ka|ki|ke|name|naam|nam|is|was|hai|should|must|as|per|peru|peyar|called|का|की|के|नाम|है|பேர்|பேரு|பெயர்'),
  LANDMARK = one('landmark|landmarks|nishani|pehchan|adaiyalam|लैंडमार्क|निशानी|पहचान|லேண்ட்மார்க்|அடையாளம்');
/** One of these inside the new name, and it is a sentence. */
const NO_NAME = one(
  "nahi|nahin|nhi|not|no|is|was|hai|hain|hu|hun|hoon|am|are|tha|thi|illa|illai|ve?nda?a?m|vena?a?m|galat|wrong|likh\\p{L}*|i|i['’]m|im|we|he|she|they|you|mujhe|mujhko|hum|aap|koi|kuch|courier|delivery|boy|parcel|order|come|coming|go|going|turn|enter|via|route|aao|aana|aaiye|aaye|jao|jana|bhejo|bhejna|bhej|deliver|me|mein|se|from|km|kms|metres?|meters?|mtrs?|away|minutes?|mins?|repairs?|traffic|jam|construction|blocked|khudai|parcels?|packets?",
  'नहीं|मत|है|हैं|हूं|था|थी|गलत|मुझे|हम|आप|कोई|कुछ|में|से|आना|आओ|आइए|भेजना|भेजो|भेज|कूरियर|डिलीवरी|पार्सल|ऑर्डर|இல்ல|இல்லை|வேண்டாம்|வேணாம்|தப்பு|கூரியர்|டெலிவரி|பார்சல்|ஆர்டர்|நான்|நாங்க|நீங்க|naan|naanga|neenga',
);
/** "My office" is where they are. "Post Office" is a landmark. */
const OFFICE = one('office|offices|ऑफिस|ऑफ़िस|ஆபீஸ்|ஆபிஸ்');
const notAName = (ts: Token[]) => ts.some((t, x) => NO_NAME.test(t.key) || (OFFICE.test(t.key) && (!x || TALK.test(ts[x - 1]!.key))));
/** What stands right before the name they reject … */
const BEFORE =
  /(?:(?:^|[\s,])(?:not|instead of|in place of|rather than|sorry about|na k[ie]|galti se|galat|thappa+|mistakenly|wrongly)|(?:^|[\s,])(?:change|replace|correct|update|remove|delete)|(?:^|[\s,])(?:wrote|typed|put|gave|entered|said|mentioned|written)|(?<![\p{L}\p{M}])(?:न कि|गलती से|गलत|தப்ப[\p{L}\p{M}]*|தவற[\p{L}\p{M}]*))\s+(?:(?:the|a|in|at|on|near|as|my|it|is|to|be|from|opposite|behind|beside|next to|landmark|street|road|building|area|name|naam)\s+){0,3}$/u;
/** … and right after it. */
const AFTER =
    /^[\s,]*(?:(?:hai|h|ke|ki|ko|ka|paas|pass|pas|sa+mne|pe+che|wala|wali|ku|nu|near|side|pakkathula|के|की|को|का|पास|सामने|है|वाला|क्कु|க்கு|னு|ன்னு|பக்கத்துல|பக்கத்தில்)\s+){0,3}(?:nahi+n?|nhi|nai|illa|illai|ille|ill[ae]nga|illinga|vena?a?m|venda?a?m|jagah|badle|bajaye?|badhila*|bathila*|pathila*|galat|galti|thapp\p{L}*|tapp\p{L}*|thavar\p{L}*|hata(?:o|ke|kar|do|iye)?|badal(?:o|kar|ke|do)?|badlo|(?:is|was) (?:not|wrong|incorrect|(?:a |my )?(?:mistake|typo|error)|by mistake)|isn'?t|wrong|by mistake|should (?:be|read|say)|likh di(?:ya)?|likha (?:tha|gaya)|नहीं|जगह|बदले|बजाय|गलत|गलती|हटा[\p{L}\p{M}]*|बदल[\p{L}\p{M}]*|लिख दिया|लिखा था|இல்ல|இல்லை|இல்ல[ீை]?ங்க|வேண்டாம்|வேணாம்|பதில[\p{L}\p{M}]*|பதில்|தப்ப[\p{L}\p{M}]*|தவற[\p{L}\p{M}]*|மாத்தி[\p{L}\p{M}]*)(?![\p{L}\p{M}])/u,
  /** "Linking Road -> SV Road", "Linking Road? No, SV Road" */
  ARROW = /^\s*(?:-+>|=+>|→|➡️?|>)|^[\s,;?]*(?:no|nope|nahi+n?|नहीं|illa|இல்ல|இல்லை)(?=\s*[,;])/u,
  /** "Axis Bank has shut down", "band ho gaya", "மூடிட்டாங்க": only a landmark. "Station Road is closed" is about the way. */
  GONE =
    /^[\s,]*(?:(?:is|has|have|was|got|ab|abhi|now|to|toh|अब|तो|இப்போ|ippo)\s+){0,3}(?:(?:been|permanently)\s+)?(?:shut|closed|moved|shifted|gone|demolished|relocated|far|too far|band|shift|hat gay\w*|toot gay\w*|tod di\w*|door|dur|बंद|शिफ्ट|हट|टूट|दूर|மூடி[\p{L}\p{M}]*|இடிச்ச[\p{L}\p{M}]*|தூரம்|mood[iu]\w*|idich\w*|dhooram|thooram)(?![\p{L}\p{M}])(?:\s+(?:down|away|now|elsewhere|ho|hai|h|gaya|gayi|gya|kar|diya|tha|chuka|chuki|hogaya|हो|है|गया|गई|कर|दिया|चुका|चुकी|था|ஆயிடுச்சு|aayiduchu|aachu|iruku|irukku|இருக்கு)(?![\p{L}\p{M}]))*/u;
/** "Linking Road ko SV Road kar do", "Linking Road mattum SV Road nu maathunga", "change Linking Road to SV Road": only with the word that asks for it. */
const INTO = /^[\s,]*(?:ko|को|mattum|மட்டும்|ku|க்கு)\s/u,
  MAKE =
    /(?:kar ?(?:do|dijiye|dena|lo)|karo|badal\p{L}*|ma+t?thun?ga|ma+t?thidunga|कर (?:दो|दीजिए|देना|लो)|करो|बदल[\p{L}\p{M}]*|மாத்து[\p{L}\p{M}]*|மாத்தி[\p{L}\p{M}]*|மாற்று[\p{L}\p{M}]*)[\s.!]*(?:[;,].*)?$/u,
  TURN =
    /(?:^|[\s,;])(?:change|replace|correct|update|swap|switch|exchange|badal(?:o|iye| do| dijiye| dena)?|बदल(?:ो|िए| दो| दीजिए)?)\s+(?:the\s+)?$/u,
  TURNED = /^\s*(?:to|with|by|as|for|se|से)\s/u,
  /** "I wrote Linking Road" says nothing on its own. */
  WROTE = /(?:wrote|typed|put|gave|entered|said|told|mentioned|written)\s+(?:the\s+|as\s+|it\s+|you\s+)*$/u,
  WROTE_IT =
    /^[\s,]*(?:(?:nu|னு|ன்னு)\s+)?(?:(?:likh|bata|bol|daal|dal|type|लिख|बता|बोल|डाल|टाइप)[\p{L}\p{M}]*\s+(?:kar\s+)?(?:di\p{L}*|ga[iy]\p{L}*|gay\p{L}*|tha|thi|दि[\p{L}\p{M}]*|दी|ग[\p{L}\p{M}]*|था|थी)|(?:sollit|sonn|pottut|pot+ut|ezhudhit)\p{L}*|(?:சொல்லி|சொன்ன|போட்டு|எழுதி)[\p{L}\p{M}]*)(?![\p{L}\p{M}])/u,
  SLIP =
    /(?<![\p{L}\p{M}])(?:mistake\w*|wrong\w*|typo|error|instead|not|sorry|oops|but|actually|galti|galat|asal|asli|lekin|magar|thapp\w*|thavar\w*|गलती|गलत|असल|लेकिन|मगर|सॉरी|தப்ப[\p{L}\p{M}]*|தவற[\p{L}\p{M}]*|ஆனா|ஆனால்)(?![\p{L}\p{M}])/u;

/** How many of the words after it belong to "that one is wrong". -1 when nothing says so. */
const rejected = (before: string, after: string, landmark: boolean): number => {
  const gone = landmark && GONE.exec(after);
  if (gone) return tokens(gone[0]).length;
  if (TURN.test(before)) return TURNED.test(after) ? 0 : -1;
  if (WROTE.test(before) || WROTE_IT.test(after)) return SLIP.test(before + ' ' + after) ? 0 : -1;
  return BEFORE.test(before) || AFTER.test(after) || ARROW.test(after) || (INTO.test(after) && MAKE.test(after)) ? 0 : -1;
};

/** "Building Rose Villa": the name says itself what it is, so the word before it is only a label. */
const ownKind = (ts: Token[]) => ts.length > 1 && Boolean(kindOf(ts.map((t) => t.text).join(' ')));
/** Is the word at `a` the first word of a place, and not talk before it? "Old Airport Road", but not "old one was Airport Road". */
const opensName = (ts: Token[], a: number, b: number): boolean => {
  const [t, next, third] = [ts[a]!, ts[a + 1], a + 2 < b ? ts[a + 2] : undefined];
  if (!next || a + 1 >= b) return false;
  if (OPENS_KIND.test(t.key)) return isKind(next) && (!third || !LABEL.test(next.key)); // "Main Road", but not "main road SV Road hai"
  if (OPENS_PERSON.test(t.key)) return Boolean(third) && /^\p{Lu}/u.test(t.text) && !TALK.test(next.key) && !LABEL.test(next.key);
  if (!OPENS.test(t.key) || TALK.test(next.key)) return false;
  if (LABEL.test(next.key)) return !third; // "Old Street", but not "new street SV Road"
  return !(/^\p{Ll}/u.test(t.text) && /^\p{Lu}/u.test(next.text)); // "new SV Road" is talk, "New Link Road" and "new link road" are names
};
/** "Nehru Place", "3rd Main": talk elsewhere, and here the end of the name. */
const closesName = (ts: Token[], a: number, b: number): boolean => {
  const [t, last] = [ts[b - 1]!, b - 2 >= a ? ts[b - 2]! : undefined];
  if (!last) return false;
  if (/^(?:main|मेन)$/u.test(t.key)) return /^\d+(?:st|nd|rd|th)$/.test(last.key);
  return /^(?:place|प्लेस|பிளேஸ்)$/u.test(t.key) && !TALK.test(last.key) && !LABEL.test(last.key) && !isKind(last);
};
/** Takes the talk off both ends: "it should be SV Road please" is "SV Road". */
const strip = (ts: Token[], near: boolean): Token[] => {
  let a = 0,
    b = ts.length;
  const is = (re: RegExp, t: Token) => re.test(t.key) || re.test(t.text.toLowerCase()),
    letter = (i: number) =>
      /^[a-z]$/i.test(ts[i]!.text) && i + 1 < b && /^(?:wing|block|tower|building|sector|type|phase|gate)$/.test(ts[i + 1]!.key), // "A wing"
    talk = (i: number) => !letter(i) && (is(TALK, ts[i]!) || (near && is(NEAR, ts[i]!)));
  for (;;) {
    if (a < b && talk(b - 1) && !closesName(ts, a, b)) b--;
    else if (a < b && talk(a) && !opensName(ts, a, b)) a++;
    else if (a < b && is(LABEL, ts[a]!) && (b - a === 1 || is(ALWAYS_LABEL, ts[a]!) || is(NAMED, ts[a + 1]!) || ownKind(ts.slice(a + 1, b)))) a++;
    else if (b - a > 2 && is(LABEL, ts[b - 1]!) && is(NAMED, ts[b - 2]!))
      b--; // "Rose Villa hai building ka naam"
    else return ts.slice(a, b);
  }
};

/** "14", "B-12", "27/4". Not "2nd", and not a pincode. */
const isNumber = (t: Token) => /^(?:\p{L}{1,2}[-/]?)?\d{1,5}(?:[-/]\d{1,5}|[-/]?\p{L}(?![\p{L}\p{M}]))*$/u.test(t.key);
const isOrdinal = (t: Token) => /^\d+(?:st|nd|rd|th)$/.test(t.key), // the "2nd" in "2nd Main Road"
  isLetter = (t: Token) => /^[\p{L}]$/u.test(t.key),
  codeOf = (t: Token) => (isNumber(t) ? 'number' : isOrdinal(t) ? 'ordinal' : isLetter(t) ? 'letter' : null),
  /** What carries a number or a letter besides the kinds of places: "3rd Floor", "Pocket B". */
  CARRIES = one(
    'floor|flr|manzil|manjil|mala|maala|maadi|pocket|unit|no|number|block|wing|gate|ward|stage|khand|नंबर|मंजिल|मंज़िल|माला|पॉकेट|ब्लॉक|विंग|வார்டு|மாடி|பிளாக்|விங்|நம்பர்',
  ),
  carries = (t: Token) => CARRIES.test(t.key) || LABEL.test(t.key) || isKind(t),
  /** "Block C", "C Block", "3rd Floor", "Gali No 5": a kind of place and its number or letter, and nothing else. */
  isCoded = (ts: Token[]) => ts.length > 1 && ts.length < 4 && ts.filter(codeOf).length === 1 && ts.every((t) => codeOf(t) || carries(t));
/** "8-2-41" is [8, 2, 41]. "14 not 41" changes only the last of them, "8-2-14 not 41" all. */
const partsOf = (no: string) => no.split(/[-/]/),
  newNumber = (old: string, wrong: string, now: string) =>
    norm(old) === wrong || partsOf(now).length > 1 ? now : old.replace(/[^-/]+/g, (x) => (norm(x) === wrong ? now : x));
/** "15 ko", "10 baje": a day or an hour, no house. */
const DAY_OR_HOUR =
  /^\s*(?:ko(?!\s+(?:change|badal|hata|replace))|tarikh|baje|bje|am|pm|o'?\s?clock|dec\p{L}*|jan\p{L}*|mani\p{L}*|thethi|को(?!\s+(?:बदल|हटा))|बजे|तारीख|दिसंबर|जनवरी|மணி|தேதி|டிசம்பர்)(?![\p{L}\p{M}])/u;
const MONEY =
  /₹|(?<![\p{L}\p{M}])(?:rs|rupees?|rupa?y\p{L}*|amount|price|bill|cash|cod|paise|paisa|daam|रुप[\p{L}\p{M}]*|कीमत|दाम|पैसे|कैश|ரூபாய்|விலை|பணம்|காசு)(?![\p{L}\p{M}])/u;
const HOUSE_WORD =
  /(?<![\p{L}\p{M}])(?:flat|house|door|plot|shop|room|makaa?n|ghar|number|num|nambar|h\.? ?no|address|veet+u|veedu|kadhavu|फ्लैट|मकान|घर|प्लॉट|नंबर|पता|பிளாட்|வீட்டு|வீடு|கதவு|நம்பர்|எண்)(?![\p{L}\p{M}])/u;

const isTalk = (t: Token) => TALK.test(t.key) || TALK.test(t.text.toLowerCase()) || LABEL.test(t.key);
/** Nothing in it that could be a name. */
const isPlain = (ts: Token[]) => ts.every((t) => isTalk(t) || NEAR.test(t.key) || (isKnown(t.key) && !namesPlace(t.text) && !kindOf(t.text)));
const textOf = (s: string, ts: Token[]) => s.slice(ts[0]!.at, ts.at(-1)!.end);
const isNew = (s: string, ts: Token[]) => {
  const t = textOf(s, ts);
  if (ts.length > 6 || t.length > 45 || notAName(ts) || NEAR.test(ts[0]!.key) || NEAR.test(ts.at(-1)!.key)) return false;
  if (/\d{6}/.test(t) || hasWhen(t) || isSpeech(t)) return false;
  return (
    Boolean(kindOf(t)) ||
    namesPlace(t) ||
    (ts.length > 1 && ENDS.test(ts.at(-1)!.key)) ||
    isCoded(ts) ||
    ts.some((x) => /^\p{L}/u.test(x.key) && (/^[A-Z]{2,4}$/.test(x.text) || (x.key.length > 1 && !isKnown(x.key))))
  );
};
const NOT_FINE =
  /(?<![\p{L}\p{M}])(?:not|wrong|incorrect|nahi+n?|nhi|galat|illa|illai|thapp\p{L}*|नहीं|गलत|இல்ல|இல்லை|தப்ப[\p{L}\p{M}]*)(?![\p{L}\p{M}])/u;
/** What the message says besides the correction. "House 14 is right" says nothing new. */
const others = (s: string, said: Token[], used: Set<number>, was: Address) => {
  const ours = new Set(tokens(`${was.line1} ${was.landmark ?? ''}`).map((t) => t.key));
  return [...new Set(said.map((t) => t.clause))]
    .filter((c) => !used.has(c))
    .map((c) => said.filter((t) => t.clause === c))
    .filter(
      (ts) => !ts.every(isTalk) && !onlyFine(textOf(s, ts)) && (NOT_FINE.test(norm(textOf(s, ts))) || !ts.every((t) => isTalk(t) || ours.has(t.key))),
    )
    .map((ts) => textOf(s, ts).replace(/^(?:aur|and|also|plus|और|மேலும்)\s+/iu, ''))
    .join(', ');
};

function swapName(s: string, was: Address, numbers: boolean): Fixed | null {
  const said = tokens(s);
  if (said.length < 2) return null;
  const opens = (all: Token[], x: number) => x + 1 < all.length && (OPENS.test(all[x]!.key) || OPENS_KIND.test(all[x]!.key)) && isKind(all[x + 1]!),
    isName = (t: Token, where: 'line1' | 'landmark') =>
      t.key.length > 1 &&
      !/^\p{N}/u.test(t.key) &&
      !LABEL.test(t.key) &&
      !TALK.test(t.key) &&
      !NEAR.test(t.key) &&
      (where === 'landmark' || !(kindOf(t.key) || CARRIES.test(t.key)));
  // 1. The longest name of ours that they reject.
  let old: { where: 'line1' | 'landmark'; i: number; j: number; n: number; eaten: number } | null = null;
  for (const where of ['line1', 'landmark'] as const) {
    const ours = tokens(was[where] ?? '');
    for (let i = 0; i < said.length; i++)
      for (let j = 0; j < ours.length; j++) {
        let n = 0;
        while (i + n < said.length && j + n < ours.length && said[i + n]!.key === ours[j + n]!.key && said[i + n]!.clause === said[i]!.clause) n++;
        const pair = said.slice(i, i + 2); // "C block" for "Block C"
        if (
          n < 2 &&
          isCoded(pair) &&
          said[i]!.key === ours[j + 1]?.key &&
          said[i + 1]!.key === ours[j]!.key &&
          !/[,;]/.test(was[where]!.slice(ours[j]!.end, ours[j + 1]!.at))
        )
          n = 2;
        if (!n && numbers && where === 'line1' && isNumber(said[i]!) && partsOf(ours[j]!.key).slice(1).includes(said[i]!.key)) n = 1; // "8-2-14, not 41" for "8-2-41"
        if (!n || n <= (old?.n ?? 0)) continue;
        if (
          !said
            .slice(i, i + n)
            .some(
              (t, x, all) =>
                isName(t, where) || (n > 1 && (isOrdinal(t) || opens(all, x))) || (numbers && where === 'line1' && isNumber(t)) || isCoded(all),
            )
        )
          continue;
        const eaten = rejected(
          norm(s.slice(0, said[i]!.at) + '|').slice(0, -1),
          norm('|' + s.slice(said[i + n - 1]!.end)).slice(1),
          where === 'landmark',
        );
        if (eaten >= 0) old = { where, i, j, n, eaten };
      }
  }
  if (!old) return null;
  const { where, i, j, n, eaten } = old,
    span = said.slice(i, i + n),
    ours = tokens(was[where]!),
    k = said[i]!.clause;
  const coded = where === 'line1' && isCoded(span);
  if (coded || !span.some((t, x) => isName(t, where) || isOrdinal(t) || opens(span, x))) {
    // "Flat number 9 ko change karke 19 kar do", "block C nahi, block D": the one other number or letter, and nothing else but talk around the two.
    const [no, twice] = span.filter(codeOf);
    if (!no || twice) return null;
    const kind = codeOf(no),
      at = ours.slice(j, j + n).find((t) => t.key === no.key) ?? ours[j]!,
      spot = ours.indexOf(at),
      beside = new Set(
        [ours[spot - 1], ours[spot + 1], ...span].filter((t) => t && t !== no && (span.includes(t) || t.clause === at.clause)).map((t) => t!.key),
      ), // "sector" in "sector 14 nahi, sector 15"
      rest = said.filter((t, x) => (x < i || x >= i + n) && t.key !== no.key),
      isNow = (t: Token, x: number) =>
        codeOf(t) === kind &&
        (kind !== 'letter' ||
          beside.has(rest[x - 1]?.key ?? '') ||
          beside.has(rest[x + 1]?.key ?? '') ||
          (/^\p{Lu}$/u.test(t.text) && t.text !== 'I')),
      now = rest.filter(isNow);
    if (now.length && now.every((t) => t.key === now[0]!.key)) {
      if ([no, ...now].some((t) => DAY_OR_HOUR.test(norm('|' + s.slice(t.end)).slice(1)))) return null;
      const used = new Set([k, ...now.map((t) => t.clause)]);
      if (rest.every((t) => !used.has(t.clause) || isTalk(t) || now.includes(t) || beside.has(t.key)))
        return {
          line1: was.line1.slice(0, at.at) + newNumber(at.text, no.key, now[0]!.text) + was.line1.slice(at.end),
          landmark: was.landmark,
          rest: others(s, said, used, was),
        };
    }
    if (!coded) return null;
  }
  const near = where === 'landmark',
    clause = (c: number) => said.filter((t, x) => t.clause === c && (x < i || x >= i + n + eaten));
  // 2. The one other name.
  let before = strip(
      clause(k).filter((t) => t.at < said[i]!.at),
      near,
    ),
    after = strip(
      clause(k).filter((t) => t.at >= span.at(-1)!.end),
      near,
    );
  if (before.length && !isNew(s, before) && isPlain(before)) before = [];
  if (after.length && !isNew(s, after) && isPlain(after)) after = [];
  if (before.length && after.length) return null;
  let now = before.length ? before : after,
    from = k;
  if (now.length) {
    if (!isNew(s, now)) return null;
  } else {
    const last = said.at(-1)!.clause;
    for (const step of [1, -1]) {
      let c = k + step;
      const at = () => (c >= 0 && c <= last ? strip(clause(c), near) : []);
      while (c >= 0 && c <= last && (!at().length || (isPlain(at()) && !isNew(s, at())))) c += step;
      const next = at();
      if (!next.length || !isNew(s, next)) continue;
      now = next;
      from = c;
      break;
    }
    if (!now.length) return null;
  }
  // 3. It takes the place of the old one. Everything else they said is read afterwards.
  const rest = others(s, said, new Set([k, from]), was),
    name = textOf(s, now);
  let a = j,
    b = j + n;
  if (where === 'landmark') {
    // "Not Axis, HDFC" for "Axis Bank": the bank stays. Otherwise the new place is all there is to say.
    const tail = ours.slice(b);
    const landmark =
      tail.length && tail.every((t) => namesPlace(t.text)) && !namesPlace(name) ? `${name} ${tail.map((t) => t.text).join(' ')}` : name;
    return { line1: was.line1, landmark, rest };
  }
  while (b - a > 1 && !/\d/.test(name) && (isNumber(ours[a]!) || (LABEL.test(ours[a]!.key) && !isKind(ours[a]!)))) a++; // "14 Station Road nahi, Temple Road": 14 stays
  for (let x = 0; a > 0 && ours[a - 1]!.clause === ours[a]!.clause && ours[a - 1]!.key === now[x]?.key;) a--; // "Khar East" for "Khar West"
  while (b < ours.length && ours[b]!.clause === ours[b - 1]!.clause && ours[b]!.key === now.at(-1)!.key) b++; // "Saraswathi Street" for "Lakshmi Street"
  if (kindOf(name) && !kindOf(ours[b - 1]!.text) && ours[b]?.clause === ours[b - 1]!.clause && kindOf(ours[b]!.text)) b++; // "4th Cross Street" for the "2nd Main" in "2nd Main Road"
  // "SV" for "Linking Road" is "SV Road". "The building is Pearl Haven" is no road.
  const kind = kindOf(ours[b - 1]!.text),
    label = said.filter((t) => t.clause === from && t.at < now[0]!.at && LABEL.test(t.key)).map((t) => kindOf(t.text)),
    word =
      kind &&
      kind !== 'building' &&
      !kindOf(name) &&
      !now.some((t) => ENDS.test(t.key)) &&
      !isOrdinal(now[0]!) &&
      label.every((x) => !x || x === kind)
        ? ` ${ours[b - 1]!.text}`
        : '';
  return { line1: was.line1.slice(0, ours[a]!.at) + name + word + was.line1.slice(ours[b - 1]!.end), landmark: was.landmark, rest };
}

const NONE = one(
  "no|not|none|nothing|any|anything|isn['’]?t|don['’]?t|nahi|nahin|nhi|nai|koi|kuch|kuchh|illa|illai|illinga|illenga|edh?uvum|eth?uvum|onn?um|kidaiya\\p{L}*|नहीं|कोई|कुछ|இல்ல|இல்லை|இல்லங்க|எதுவும்|எதுவுமே|ஒண்ணும்|ஒன்றும்|ஒண்ணுமே|கிடையாது",
);
/** "Only the landmark is missing, put Deepak Talkies": the one name beside that word. "Near" and "ke paas" are read with the address. */
function addLandmark(s: string, was: Address): Fixed | null {
  const said = tokens(s);
  if (!said.some((t) => LANDMARK.test(t.key)) || said.some((t) => NEAR.test(t.key))) return null;
  const names = [...new Set(said.map((t) => t.clause))]
    .map(
      (c) =>
        [
          c,
          strip(
            said.filter((t) => t.clause === c),
            true,
          ),
        ] as const,
    )
    .filter(([, ts]) => ts.length && (isNew(s, ts) || !isPlain(ts)));
  if (names.length !== 1 || !isNew(s, names[0]![1])) return null;
  if (said.some((t) => t.clause === names[0]![0] && NONE.test(t.key))) return null; // "no landmark here", "City Mall is not the landmark"
  const landmark = textOf(s, names[0]![1]);
  if (norm(landmark) === norm(was.landmark ?? '')) return null;
  return { line1: was.line1, landmark, rest: others(s, said, new Set([names[0]![0]]), was) };
}

/** "Come from SV Road", "SV Road se aana": the way to the house. */
const ROUTE =
  /(?<![\p{L}\p{M}])(?:se|से)\s+(?:(?:hi|ही|hokar|होकर)\s+)?(?:aa|ja|ghus|mud|आ|जा|घुस|मुड)[\p{L}\p{M}]*|\b(?:via|through|from|come|coming|enter|turn)\b|வழியா|(?:இருந்து|பக்கமா)\s*வா|\b(?:vazhiya\w*|irundhu\s+va\w*)/u;
/** The names in a piece that was taken for part of the address. Null for "Linking Road is fine" and "come from SV Road": those are talk. */
export function onlyNames(piece: string, was: Address): string | null {
  const s = clean(piece),
    said = tokens(s),
    ours = new Set(tokens(`${was.line1} ${was.landmark ?? ''}`).map((t) => t.key));
  const names: string[] = [];
  for (const c of new Set(said.map((t) => t.clause))) {
    const all = said.filter((t) => t.clause === c),
      ts = strip(all, false);
    if (!ts.length || isPlain(ts.filter((t) => !ours.has(t.key)))) continue;
    if (ROUTE.test(norm(textOf(s, all))) || notAName(ts) || isSpeech(textOf(s, ts))) return null;
    names.push(textOf(s, ts));
  }
  return names.join(', ') || null;
}
/** "Linking Road ke paas" says nothing about a house on Linking Road. */
export const isInside = (piece: string, line1: string) => {
  const ours = new Set(tokens(line1).map((t) => t.key));
  return tokens(piece).every((t) => ours.has(t.key));
};
/** "9 nahi, 2 parcel hai" starts with a number, and is no address. */
export const isTalkedAbout = (piece: string) => notAName(tokens(clean(piece)));
/** A change to the address, but only if what it puts in is a name or a number. "Flat 9, closed for repair Road" is refused. */
export function checked(before: string, after: string | null): string | null {
  if (!after) return null;
  const old = tokens(before),
    now = tokens(after);
  let a = 0,
    b = 0;
  while (a < now.length && a < old.length && now[a]!.key === old[a]!.key) a++;
  while (b < now.length - a && b < old.length - a && now.at(-1 - b)!.key === old.at(-1 - b)!.key) b++;
  const put = now.slice(a, now.length - b);
  if (!put.length) return after;
  if (notAName(put) || put.some((t) => NEAR.test(t.key)) || ROUTE.test(norm(textOf(after, put)))) return null;
  return put.some(isNumber) || !isPlain(put) ? after : null;
}

/** Said before and after a correction. As single words some of these are names: "Second Street". */
const ASIDE =
  /(?<![\p{L}\p{M}])(?:(?:(?:wait|just|one|a|1)\s+)+(?:sec|seconds?|mins?|minutes?|moment)|hold on|hang on|by the way|do the needful|to be (?:clear|precise|exact|sure)|one (?:more )?(?:thing|correction)|ek (?:min|minute|sec|second|baat|chiz|cheez|cheej)|maa?fi chaht[aie] (?:hu|hoon|hun|hain|hai)|oru (?:nimi[a-z]+|vishayam|second)|एक (?:मिनट|सेकंड|सेकेंड|बात|चीज़?)|माफी चाहत[ाेी] (?:हूं|हूँ|हैं|हू)|ஒரு (?:நிமிஷம்|நிமிடம்|விஷயம்|செகண்ட்))(?![\p{L}\p{M}])/giu;

/** The address with every name they put right, and what else the message says. Null when they put none right. `about`: we are talking about the address. */
export function correctNames(text: string, was: Address, about = true): Fixed | null {
  if (text.length > 400) return null; // a correction is short, and every word here is compared with every word of the address
  const parts = sentencesOf(clean(text).replace(ASIDE, ' , ')),
    whole = parts.join(' ; '),
    numbers = (about || HOUSE_WORD.test(norm(whole))) && !MONEY.test(norm(whole));
  let now: Address | null = null;
  const rest: string[] = [];
  for (let s of parts) {
    for (let x = 0; x < 3 && s; x++) {
      const next = swapName(s, now ?? was, numbers);
      if (!next) break;
      now = next;
      s = next.rest;
    }
    if (s && !tokens(s).every(isTalk)) rest.push(s);
  }
  // "It is SV Road. Linking Road is wrong": one name in each sentence.
  if (!now) return (parts.length > 1 ? swapName(whole, was, numbers) : null) ?? addLandmark(whole, was);
  return { line1: now.line1, landmark: now.landmark, rest: rest.join(' ') };
}

import type { Ndr } from '../tms/client.ts';
import { looksLikeAddress, mentionsPlace } from './address.ts';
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
const words = (s: string) => new Set(s.trim().split(/\s+/));
const escape = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

// ---------- Everyday words: never a name or a place ----------
const COMMON = words(`
a about above accept actually address after afternoon again agent ahead alone all already alright also always am amount an and angry another any anybody anymore anyone anything anytime app are area around arrange arre as ask asked asking at atm away
baby back bad bank be because bed been before behind being below beside best better between bill block blocked bloody blue body book booked booking bot both bought boy brand bring broken brother building bus business busy but buy by bye
call called caller calling calls came can cancel cancelled cannot cant card care cash cashback change changed cheap cheaper check cheque child children city class clear close closed club cod code college colony come comes coming company complain complaint confirm confirmed contact continue cool corner correct could courier cousin cricket customer cut
dad daily damaged date daughter day days dead dear december delay delayed deliver delivered delivering delivery dellivery desk did didnt different discount do doctor does doesnt dog doing done dont door double down driver drop due during duty
each early earlier easy eat eight either eleven else emergency empty end ended english enough etc even evening ever every everyone everything exact exam except exchange expensive extra
family far fast father festival few fever final finally find fine first five fix fixed flat floor for forget forgot forward found four fraud free friday friend from front full function
gate gave get gets getting give given giving go god goes going gone good goods got grand great green ground guard guy guys
had half hand happen happened happy hard has hasnt hate have havent having he hear hell hello help her here hers hey hi high him his hold holiday home hope hospital hotel hour hours house how however hrs human hungry hurry husband
i id if ignore ill im important in incorrect india indian inform inside instead into invalid is isnt issue it item items its itself
january job join joke just
keep kept key kid kids kind kindly knock know
land landmark lane language last late later laxative least leave leaving left less let lets letter lift like line link list little live living local location lock locked long look looking lost lot love low lunch
machine mad made mail main make man manager many mall market marriage matter maybe me mean meet meeting message messages metro mid middle might mind mine minute minutes missed missing mistake mobile mom monday money month more morning most mother move moved much mum must my myself
name near nearby need needed neighbor neighbour neighbours network never new next nice night nine no nobody none noon nor not note nothing notice now number numbers
of off office often oh ok okay old on once one online only open opened opposite option options or order ordered orders other others otherwise our out outside over own
paid pack package packed parcel parents park parking part party pass past pathetic pay paying payment payments people perfect person personal phone photo pick picked pin pincode place plan please pls plz point police poor possible post power prefer prepaid price problem product proof proper properly provide public put
quality question quick quickly quiet
rain rate reach reached read ready real really reason receive received reception red refund refuse refused regards remind reminder remove repeat reply request reschedule rest return returned ride right ring road robot room round rubbish rude run
sad safe said salary sale same saturday saw say saying says scam school second security see seen sell seller send sending sent september serious service seven shall she shift shifted shop short should show shut sick side sign silent since sir sister sit six size sleep sleeping slot slow small so society some somebody someone something sometime son soon sorry speak speaking spoke staff stairs stand start station stay staying still stop store street stupid such sun sunday supermarket support sure swiggy switch switched system
take taken taking talk talking team tell temple ten terrible text than thank thanks that thats the their them then there these they thing things think third this those though three through thursday thursdays till time timing times tired to today together told tomorrow tonight too took top total tower town track train transfer travel travelling traveling trip true trust try trying tuesday turn two type
under understand unit unless until unsubscribe up update upset upstairs us use used useless usual
very via village visit voice
wait waited waiting wake want wanted wanting wants warehouse was wasnt waste watchman water way we wednesday week weekend weekly weeks welcome well went were what whatever when whenever where which while white who whole whom whose why wife will wish with within without woman wont word work working works worry worst would wrong
yeah year yep yes yesterday yet you young your yours yourself yup zero
amazon flipkart myntra nykaa meesho wakefit boat gpay google phonepe paytm bhim upi whatsapp facebook instagram telegram sms otp emi hdfc icici swiggy zomato diwali holi pongal christmas eid xmas ugadi onam dussehra navratri
mummy mumma didi nanaji dadaji behenji papaji hmm hmmm uh um umm haha lol omg oops wow gosh wife's mon tue tues wed weds thu thur thurs fri sat jan feb mar apr jun jul aug sep sept oct nov dec msg msgs budhwar budhvar mangalwar ravivar itwar guruvaar score
ne kr kro krdo krna krne krke krunga krungi hn pls plzz thx ty bro sis sirji madam mam maam
aa aaj aaja aajao aake aakar aaya aaye aayega aayegi aayi aana aap aapka aapki aapko aapke aapne aata aate aati aage aakhri aaram aas aath ab abe abhi accha acha achha achhe adha agar agla agle agli aisa aise aisi akela akele alag andar andha ankal apna apnaa apne apni arrey aunty auntie aur aurat
baad baahar bahar baat baatein bachche bacche baccha bada bade badal badle badiya bahut bohot band bana banao bandh bas bata batao batana batado bataiye beech behen bhen bekaar bekar beta beti bhai bhaiya bhaisaab bhaad bhabhi bhagwan bharosa bhej bheja bhejo bhejna bhejdo bhejiye bhejte bhi bhool bhul bhukh bilkul bimar bina biwi bol bola bolo bolna boliye bolke bol bukhar bura buri
chaahiye chahiye chaiye chahta chahti chal chalo chalega chalegi chala chale chaar char chacha chachi cheez cheh chhe chhod chhodo chhota chor chup chuka chuki chuke
dada dadi dard darr dekh dekha dekho dekhna dekhte dena dene deta dete deti dedo dega degi denge de di diya diye do dobara dono dopahar dost dukaan dukan dunga dungi dusra dusre doosra doosre doosri din dino der dheere dhyan dimaag dil
ek ekdum
faltu fikar fir phir fursat
gaadi gaali galat gali galti gaon gaya gayi gaye gayab ghanta ghante ghar gharwale ghatiya guard guruvar guruwar gussa
ha haan haanji haath hafta hafte hai hain hame hamara hamare hamari hamein har hi hindi ho hoga hogi hona hone hoon hota hote hoti hu hua hui hue hum humara humare humein hun
idhar inka inko intezaar isko iska iske iski isliye ispe itna itne itni ismein
jaa jaana jana jao jaldi jab jaisa jaise jagah jahan jawab jayega jayegi jane jata jati jate jee ji jhooth jhoot jo jise jisko jitna
ka kaam kaafi kab kabhi kaha kahan kahaan kahi kahin kahna kaise kaisa kaisi kaise kal kam kam kamine kamina kar karo karna karne karni karke karta karti karte karunga karungi karoge karenge kariye karao karwa karwao kaun kaunsa ke keh kehna kharab khareed khareeda khatam khud khush khol khula ki kisi kisko kiska kisne kitna kitne kitni kiya kiye ko koi kone kripya kuch kutta kutte kya kyu kyun kyunki
la lagta lagti laga lagi lage lao laao le lekar lekin lena lene lenge legi lega lelo leta leti liya liye likh likha likho log logo lunga lungi ladka ladki
maa maaf maal madad maine main mai maang magar makan maloom man mana mangal mangalvar mangaya mangwaya manga mangta mandir masla mat matlab mausi me mein mera mere meri mera milega milegi mila mili milna mil mile mna mota mubarak mujhe mujhko mushkil
na naa nai nahi nahin nhi nahee namaste namaskar nana nani naukar naya nayi naye neeche nikal nikamme nikla nishani no nau
paagal pagal paanch paani paas pados padosi paisa paise paisey pakka palat papa par parso parson pata pati patni patni pe pehle pehla pehli peeche pichle phone poora pura puri poori pyaar
raat raha rahe rahi rahega rahegi rahi rakh rakho rakhna rakhi raho rehta rehti rehte rahta rahti rehna roz rok roko rukna ruko ruk ruka
saal saala saale saamne saat saath sab sabhi sabse sach sadak safar sahab saheb saahab sahi sakta sakti sakte samajh samaj samay samne saman saamaan sasur saas se shaadi shadi shaam sham shanivar shaniwar shayad shukrawar shukravar shukriya shuru sirf so somvar somwar subah suno sun suna sunday sath
tab tabhi tabiyat taiyar tak takleef tarikh tarah teen teesra teesre theek thik thk thoda thodi thode tha the thi tu tum tumhara tumhare tumhari tumko tujhe tera tere teri to toh turant
udhar un unhe unka unke unki unko uncle upar us use uska uske uski usko usne utha uthao uthaya uthana
vaapas vapas vapis wapas wapis waapas wapsi wahi wahan waha wahin wala wale wali waqt warna wo woh vo voh vahan
ya yaar yah yahan yaha yahi yahin ye yeh zaroor zaroorat zarurat zyada zara jara jyada
aama aamam aana aanalum acha adhu adhuku adutha akka amma anna annan anupa anupu anupunga anuppu anuppunga appa apparam appuram appo aprom avan avanga avar aval
cash da di dei edhu edhukku en enaku enakku enga engal enna ennaku ennoda epdi eppadi eppo eppothum
illa illai illama inga ingae inaiku innaiku inniku indha intha ippo irukken irukku irukom iruku irunga irundha irunthen
kaalai kaasu kaila kidaikala kittta kitta kodunga kondu konjam kudunga kuduthu kovil koopidunga maalai mathiyam madhiyam mattum maathunga mudiyathu mudiyadhu mudiyala mudinja
naalai naalaiku nalaiku nalaikku naan nan namma neenga nee neram nethu netru nalla number onnu oru oor oorla onna
paavam paisa pakkam pakkathula pakkathu pannunga panna pannavum pannavendam pannave panni pesu pesunga podhum pona ponga poiten poitu poranthu panam
romba rendu saami saapadu sari seri seekiram sollu sollunga sonnen sonna
thaan than thambi thangachi tharen thirumba thappu thevai thevaiilla theriyala theriyathu thookam
vaanga vaangala vanga vandha vandhu vandhanga varala varanga varuvanga varen veetla veetula veedu velai velila veliya vendam venam venum vendum veyil yaaru yaar yen yenna
`);
/** "i am ..." and "मैं ..." are followed by these far more often than by a name. */
const STATE = /(?:ing|ed|ly|able|ful|less|ous|ant|ent|ick|ry|sed)$/;
const known = (w: string) => {
  const x = w.toLowerCase().replace(/[’']/g, '');
  if (COMMON.has(x) || x.length < 2 || (x.endsWith('s') && COMMON.has(x.slice(0, -1)))) return true;
  if (x.length < 5) return false;
  if (x.length > 6 && x.endsWith('ly')) return true;
  for (const c of COMMON) if (Math.abs(c.length - x.length) <= 1 && c.length > 5 && x.length > 5 && c[0] === x[0] && oneOff(c, x)) return true; // a typo: "Tommorow"
  return false;
};
const oneOff = (a: string, b: string) => {
  let i = 0;
  while (i < a.length && a[i] === b[i]) i++;
  let j = 0;
  while (j < Math.min(a.length, b.length) - i && a.at(-1 - j) === b.at(-1 - j)) j++;
  return Math.max(a.length, b.length) - i - j <= 1;
};
const HI_COMMON =
  words(`साहब साहेब क्रिकेट मौसम मैच चाय खाना पानी डॉक्टर हां हाँ हा नहीं नही ना न जी सर मैडम भाई भैया बहन दीदी अंकल आंटी चाचा चाची मामा मामी मौसी पापा मम्मी माँ मां माता पिता पति पत्नी बेटा बेटे बेटी दोस्त पड़ोसी पड़ोसियों गार्ड चौकीदार वॉचमैन सिक्योरिटी
  मैं मै मुझे मेरा मेरी मेरे मेरेको हम हमें हमारा हमारे हमारी आप आपका आपके आपकी आपको तुम तुम्हारा वो वह ये यह इस उस इसे उसे इसको उसको उनको इनको किसी किसको कोई कुछ सब सभी कौन क्या क्यों कब कहां कहाँ कैसे कितने कितना
  घर ऑफिस ऑफ़िस दफ्तर दफ़्तर गांव गाँव शहर बाहर अंदर यहां यहाँ वहां वहाँ बीच अस्पताल हॉस्पिटल मीटिंग ट्रेन बस गाड़ी दुकान काम स्कूल कॉलेज क्लास बाद पहले बाजार बाज़ार रास्ते सफर सफ़र छुट्टी नींद फोन फ़ोन कॉल मैसेज नंबर नम्बर पता नाम पिनकोड पिन पार्सल ऑर्डर आर्डर सामान डिलीवरी डिलिवरी कूरियर कुरियर पैसा पैसे कैश नकद ऑनलाइन लिंक यूपीआई
  अब अभी आज कल परसों सुबह दोपहर शाम रात दिन समय टाइम वक्त सोमवार मंगलवार बुधवार गुरुवार शुक्रवार शनिवार रविवार हफ्ते महीने और या तो ही भी पर में से को का की के ने है हैं हूं हूँ था थी थे हो होगा रहा रही रहे गया गई गए कर करो करना करके दो दे देना दीजिए ले लेना आना आओ आया आए आएगा जाना जा जाओ बोल बोलो बता बताओ भेज भेजो भेजना रख रखो मत बिल्कुल ठीक सही गलत ग़लत अच्छा बहुत थोड़ा ज्यादा सिर्फ केवल फिर दोबारा वापस कैंसिल रद्द बंद खुद नया नई नये पुराना दूसरा दूसरे दूसरी अलग अगले अपना अपने अपनी एक दो तीन चार पांच बीमार व्यस्त तैयार परेशान लिए साथ पास सामने पीछे ऊपर नीचे तक इसलिए लेकिन मगर क्योंकि अगर वाला वाले वाली कस्टमर ग्राहक`);
const TA_COMMON = words(
  `வீட்டுக்கு வீட்டுக்குள்ள ஆபீஸுக்கு ஊருக்கு குடுத்து குடுத்தா கொடுத்து கொடுத்தா கொடுத்தால் குடுத்துட்டு கொடுத்துட்டு காசு பணத்தை பார்சலை வேணும்னு வேணும்ன்னு சொன்னா சொன்னாங்க சொல்றா சொல்றாங்க வேண்டாம்னு நான் நாங்க நாங்கள் நீங்க நீங்கள் என் எனக்கு எங்க எங்கள் உங்க உங்கள் அவர் அவங்க அவன் அவள் இது அது இந்த அந்த யார் யாரு யாரோ என்ன ஏன் எப்போ எப்ப எப்படி எங்கே வீட்டு வீட்டுல வீட்டில் வீடு வீட்ல ஆபீஸ் ஆபீஸ்ல ஆபிஸ்ல அலுவலகத்தில் வேலை வேலைல வேலையில ஊர்ல ஊரில் வெளியூர்ல வெளியூரில் வெளில வெளியில வெளியே பக்கத்து மருத்துவமனையில் ஹாஸ்பிட்டல்ல மீட்டிங்ல மீட்டிங்கில் பஸ்ல ட்ரெயின்ல கடைல கடையில ஸ்கூல்ல காலேஜ்ல அம்மா அப்பா அண்ணா அண்ணன் அக்கா தம்பி தங்கச்சி மனைவி கணவர் மகன் மகள் வாட்ச்மேன் செக்யூரிட்டி நண்பர் ஒரு இப்போ இப்ப இப்போது அப்போ இன்னைக்கு இன்று நாளைக்கு நாளை நாளன்னைக்கு காலை காலைல மதியம் மாலை மாலைல சாயங்காலம் இரவு நேரம் நாள் பார்சல் ஆர்டர் டெலிவரி கூரியர் பணம் காசு கேஷ் ஆன்லைன் லிங்க் போன் நம்பர் முகவரி அட்ரஸ் பின்கோடு வேணும் வேண்டும் வேண்டாம் வேணாம் இல்ல இல்லை ஆமா ஆமாம் சரி தான் மட்டும் ரொம்ப கொஞ்சம் மறுபடியும் திரும்ப பேசு பேசுங்க சொல்லுங்க வாங்க வரும் வந்து இருக்கேன் இருக்கு இருந்தேன் தவறு தப்பு தப்பான புது புதிய பழைய வேற வேறு அங்க இங்க அதே உடனே தூங்கிட்டு பிசியா பிஸியா பிஸி தயவுசெய்து நன்றி தானே அவசரமா`,
);
const isKnown = (w: string) => (/[\u0900-\u097F]/.test(w) ? HI_COMMON.has(w) : /[\u0B80-\u0BFF]/.test(w) ? TA_COMMON.has(w) : known(w));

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
    `${B}(?=(?:\\S+[\\s,.-]+){0,5}?(?:${PAIR})${E})(?:${PAIR}|${DIGIT}|\\d{1,4})(?:[\\s,.-]+(?:and\\s+)?(?:${PAIR}|${DIGIT}|\\d{1,4})){2,}${E}`,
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
    `${B}(?:bhai|behen|biwi|wife|husband|son|daughter|brother|sister|friend|neighbou?r|padosi|dost|guard|watchman|maid|driver|owner|manager|tenant|landlord|cook|nurse|(?:courier|delivery)\\s+(?:boy|guy|man|person|wala|agent)|beta|beti|papa|uncle|aunty|भाई|बहन|पत्नी|पति|बेटे|बेटा|बेटी|पड़ोसी|दोस्त|गार्ड|चौकीदार|चाचा|मामा|அண்ணன்|தம்பி|அக்கா|தங்கச்சி|வாட்ச்மேன்|நண்பர்)\\s+${W}`,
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
  t = capitals(hide(hide(t, NAMED, '[NAME]'), PLACED, '[PLACE]'));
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

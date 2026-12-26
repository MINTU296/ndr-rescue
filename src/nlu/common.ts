/**
 * Everyday words in the four languages. None of them is a name or a place, so the masking leaves them, and a line
 * made of nothing else is no address.
 */
const words = (s: string) => new Set(s.trim().split(/\s+/));

export const COMMON = words(`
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
land landmark lane language last late later law laxative least leave leaving left less let lets letter lift like line link list little live living local location lock locked long look looking lost lot love low lunch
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
export const known = (w: string) => {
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
  words(`साहब साहेब क्रिकेट मौसम मैच चाय खाना पानी डॉक्टर हां हाँ हा नहीं नही ना न जी सर मैडम भाई भैया बहन दीदी अंकल आंटी चाचा चाची मामा मामी मौसी पापा मम्मी माँ मां माता पिता पति पत्नी बेटा बेटे बेटी दोस्त पड़ोसी पड़ोसियों गार्ड चौकीदार वॉचमैन सिक्योरिटी लड़का लड़के लड़की बच्चा बच्चे बच्चों आदमी बंदा बंदे लोग लोगों झूठ झूठा
  मैं मै मुझे मेरा मेरी मेरे मेरेको हम हमें हमारा हमारे हमारी आप आपका आपके आपकी आपको तुम तुम्हारा वो वह ये यह इस उस इसे उसे इसको उसको उनको इनको किसी किसको कोई कुछ सब सभी कौन क्या क्यों कब कहां कहाँ कैसे कितने कितना
  घर ऑफिस ऑफ़िस दफ्तर दफ़्तर गांव गाँव शहर बाहर अंदर यहां यहाँ वहां वहाँ बीच अस्पताल हॉस्पिटल मीटिंग ट्रेन बस गाड़ी दुकान काम स्कूल कॉलेज क्लास बाद पहले बाजार बाज़ार रास्ते सफर सफ़र छुट्टी नींद फोन फ़ोन कॉल मैसेज नंबर नम्बर पता नाम पिनकोड पिन पार्सल ऑर्डर आर्डर सामान डिलीवरी डिलिवरी कूरियर कुरियर पैसा पैसे कैश नकद ऑनलाइन लिंक यूपीआई
  अब अभी आज कल परसों सुबह दोपहर शाम रात दिन समय टाइम वक्त सोमवार मंगलवार बुधवार गुरुवार शुक्रवार शनिवार रविवार हफ्ते महीने और या तो ही भी पर में से को का की के ने है हैं हूं हूँ था थी थे हो होगा रहा रही रहे गया गई गए कर करो करना करके दो दे देना दीजिए ले लेना आना आओ आया आए आएगा जाना जा जाओ बोल बोलो बता बताओ भेज भेजो भेजना रख रखो मत बिल्कुल ठीक सही गलत ग़लत अच्छा बहुत थोड़ा ज्यादा सिर्फ केवल फिर दोबारा वापस कैंसिल रद्द बंद खुद नया नई नये पुराना दूसरा दूसरे दूसरी अलग अगले अपना अपने अपनी एक दो तीन चार पांच बीमार व्यस्त तैयार परेशान लिए साथ पास सामने पीछे ऊपर नीचे तक इसलिए लेकिन मगर क्योंकि अगर वाला वाले वाली कस्टमर ग्राहक`);
const TA_COMMON = words(
  `வீட்டுக்கு வீட்டுக்குள்ள ஆபீஸுக்கு ஊருக்கு குடுத்து குடுத்தா கொடுத்து கொடுத்தா கொடுத்தால் குடுத்துட்டு கொடுத்துட்டு காசு பணத்தை பார்சலை வேணும்னு வேணும்ன்னு சொன்னா சொன்னாங்க சொல்றா சொல்றாங்க வேண்டாம்னு நான் நாங்க நாங்கள் நீங்க நீங்கள் என் எனக்கு எங்க எங்கள் உங்க உங்கள் அவர் அவங்க அவன் அவள் இது அது இந்த அந்த யார் யாரு யாரோ என்ன ஏன் எப்போ எப்ப எப்படி எங்கே வீட்டு வீட்டுல வீட்டில் வீடு வீட்ல ஆபீஸ் ஆபீஸ்ல ஆபிஸ்ல அலுவலகத்தில் வேலை வேலைல வேலையில ஊர்ல ஊரில் வெளியூர்ல வெளியூரில் வெளில வெளியில வெளியே பக்கத்து மருத்துவமனையில் ஹாஸ்பிட்டல்ல மீட்டிங்ல மீட்டிங்கில் பஸ்ல ட்ரெயின்ல கடைல கடையில ஸ்கூல்ல காலேஜ்ல அம்மா அப்பா அண்ணா அண்ணன் அக்கா தம்பி தங்கச்சி மனைவி கணவர் மகன் மகள் வாட்ச்மேன் செக்யூரிட்டி நண்பர் ஒரு இப்போ இப்ப இப்போது அப்போ இன்னைக்கு இன்று நாளைக்கு நாளை நாளன்னைக்கு காலை காலைல மதியம் மாலை மாலைல சாயங்காலம் இரவு நேரம் நாள் பார்சல் ஆர்டர் டெலிவரி கூரியர் பணம் காசு கேஷ் ஆன்லைன் லிங்க் போன் நம்பர் முகவரி அட்ரஸ் பின்கோடு வேணும் வேண்டும் வேண்டாம் வேணாம் இல்ல இல்லை ஆமா ஆமாம் சரி தான் மட்டும் ரொம்ப கொஞ்சம் மறுபடியும் திரும்ப பேசு பேசுங்க சொல்லுங்க வாங்க வரும் வந்து இருக்கேன் இருக்கு இருந்தேன் தவறு தப்பு தப்பான புது புதிய பழைய வேற வேறு அங்க இங்க அதே உடனே தூங்கிட்டு பிசியா பிஸியா பிஸி தயவுசெய்து நன்றி தானே அவசரமா`,
);
export const isKnown = (w: string) => (/[\u0900-\u097F]/.test(w) ? HI_COMMON.has(w) : /[\u0B80-\u0BFF]/.test(w) ? TA_COMMON.has(w) : known(w));

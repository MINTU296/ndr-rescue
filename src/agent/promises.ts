import { clean } from '../nlu/text.ts';

/**
 * Stops a person at the desk from promising money. The client's rule: "Our support team once promised '10% off if you
 * accept' and we had to honour it." The agent itself writes only fixed sentences; this is for what people type.
 *
 * 'promise': it names a promise that is not refused in the same breath, or another amount than the one due. Not sent.
 * 'unclear': it is about money and we cannot place it. There are endless ways to promise money and only a few harmless
 *   things to say about it (the amount due, how to pay, "no", "ask the seller"), so we list the harmless ones. Whoever
 *   writes anything else is asked to confirm it, and the timeline keeps their name.
 */
const PROMISE = new RegExp(
  [
    'dis ?-?counts?\\b|diskount|\\bd[ia]?sc?o?u?nts?\\b|\\brefu?nd\\b(?<!refund)|\\brfnd\\b|\\brefudn\\b',
    '\\b(?:rebate|concession|gift ?card)s?\\b|\\b(?:store|wallet|goodwill|shop) credits?\\b',
    '(?<!(?:your|about|about the|regarding|for|for a|the) )refund(?!\\s+(?:request|status|query|policy|team|page|ke (?:liye|ba+re me\\w*) (?:aap )?(?:brand|seller|company|dukaan) (?:se|ko) (?:baat|sampark|contact|call|pu?oo?chh?\\w*)(?: ka?r\\w*| ki\\w+)?\\s*$))|(?:give|get|process|arrange|do|issue|initiate|start)\\w*\\s+(?:you\\s+)?(?:(?:your|a|the|full)\\s+)*refund|(?:your|the) refund (?:will|is|has|shall)',
    'cash ?-?back',
    'compensat\\w*',
    'vouchers?(?!\\s+(?:office|shop|counter))',
    'coupons?',
    'money back',
    'complimentary',
    'waiv(?:e|ed|ing)\\b',
    '\\bfree (?:delivery|shipping|gift|of cost|of charge|service|replacement|me\\b|mein\\b)|\\bfor free\\b|\\b(?:delivery|shipping) (?:is |will be )?free\\b|\\bmuft\\b(?!\\s+(?:ki|ka)\\s+(?:sala+h|sujha+v|tip|baat))',
    '\\d+\\s*(?:%|percent|per cent|rs\\.?|rupees?|rupaye?|रुपये|ரூபாய்)?\\s*(?:off|less|kam|कम)\\b',
    '\\b(?:give|giving|offer|get|denge|dunga)\\b.{0,14}\\d+\\s*(?:%|percent)',
    '\\d+\\s*(?:%|percent)\\s*(?:de|milega|denge|छूट|दे|தள்ளுபடி|தரு|தரோ)',
    '\\b(?:reduce|knock|cut|lower|deduct)\\b.{0,24}(?:₹|\\brs\\b|rupee|price|bill|amount|\\d|charge)',
    '\\bpay (?:only|just)\\s*(?:₹|rs\\.?)?\\s*\\d+\\b.{0,14}\\binstead\\b',
    '\\bchh?oo?t\\b|\\bchh?ut\\b',
    '(?:paisa|paise|paisey) (?:wapas|vapas|wapis)',
    '\\bkam (?:dene|kar|ho|karke)',
    'छूट',
    'रिफ़?ंड',
    'डिस्काउंट',
    'कैश ?बैक',
    'मुफ़?्त(?!\\s+(?:की|का)\\s+(?:\\S+\\s+)?(?:सलाह|सुझाव|बात|टिप))',
    'नि(?:ः|:)?शुल्क',
    'फ़?्?री (?:में|डिलीवरी)',
    'पैस[ाे] वापस',
    '(?<![\\p{L}\\p{M}])कम (?:देने|कर|होंगे)',
    // Money that comes back, in any order: "return your money", "paisa lauta denge", "பணம் திருப்பித் தருவோம்".
    '\\b(?:return|refund|give|send|transfer|credit|reimburse|get|receive)\\w*\\b.{0,20}\\b(?:money|amount|payment|cash)\\b.{0,12}\\bback\\b|\\b(?:return|reimburse)\\w*\\s+(?:(?:your|the|full|all|ur)\\s+)*(?:money|amount|payment|cash)\\b(?!\\s+(?:slip|receipt|note))|\\b(?:money|amount|payment)\\s+(?:(?:will|shall|can|be|is|gets?)\\s+)+(?:returned|refunded|credited|reversed|sent back|given back)\\b|\\breimburse\\w*',
    '(?:pais[ae]|paisey|rupay\\w*|rupaye|raqam|payment|amount)\\s+(?:\\S+\\s+){0,3}?(?:wapas|vapas|wapis|vapis|lauta\\w*|louta\\w*|return|refund|credit)\\b',
    '(?:पैस[ाे]|रुपये|रुपए|रकम|राशि|भुगतान)\\s+(?:\\S+\\s+){0,3}?(?:वापस|वापिस|लौटा|रिटर्न)',
    '(?:பணம|பணத்த|தொகை|காச|காசு)\\S*\\s+(?:\\S+\\s+){0,2}?(?:திருப்பி|திரும்ப|திரும்பி|ரிட்டர்ன்)',
    '\\b(?:panam|panatha|panathai|kaasu|kasu)\\s+(?:\\S+\\s+){0,2}?(?:thirup|thirumb|return)\\w*',
    // Something for nothing.
    '\\b(?:delivery|shipping|charges?)\\b.{0,18}\\b(?:free|muft)\\b(?!\\s+(?:time|slot|tomorrow|today))',
    '\\b(?:no|zero|without(?: any)?|not any)\\s+(?:extra\\s+|additional\\s+|delivery\\s+|shipping\\s+|cod\\s+)*(?:charges?|cost|fees?)\\b|\\bon (?:us|the house)\\b|\\bbear (?:the|all|your)\\b.{0,20}\\b(?:cost|charge|fee|expense)s?',
    '\\bcharges?\\s+(?:bilkul\\s+)?(?:nah?i|nhi)\\s+(?:lag|hoga|hai|dena|lenge)\\w*',
    '(?:चार्ज|शुल्क|पैसा|पैसे)\\s+(?:बिल्कुल\\s+)?नहीं\\s+(?:लग|होगा|है|देना|लेंगे)\\S*',
    '(?:கட்டணம|சார்ஜ|கட்டணமே)\\S*\\s*(?:இல்லை|இல்ல|கிடையாது)|கட்டணமில்ல\\S*',
    '\\bgifts?\\b(?!\\s+(?:shop|store|gallery|centre|center|house|corner)\\b)',
    '(?:गिफ्ट|उपहार)(?!\\s+(?:शॉप|दुकान|स्टोर|सेंटर|गैलरी|हाउस|कॉर्नर))|பரிசு|கிஃப்ட்(?!\\s*(?:கடை|ஷாப்|ஸ்டோர்|சென்டர்|கேலரி))',
    // Nothing to pay. "No need to pay online" is about how, not how much.
    '\\b(?:need not|needn.?t|not need to|not have to|no need to|don.?t (?:need|have) to|(?<!\\b(?:cannot|can.?t|not|never|won.?t)\\b[^,;]{0,40})without) (?:pay|paying)\\b(?!\\s+(?:\\w+\\s+)?(?:online|now|today|advance|before|by|through|via|the courier extra))',
    '(?<!\\b(?:phone|mobile|battery)\\b.{0,14})\\bnot (?:be )?charged?\\b(?!\\s+(?:up|yet|twice))',
    '\\b(?:one|item|order|parcel|product|piece|agla|pehla|wala|1st|next)\\s+(?:(?:is|will be|bilkul|ekdum)\\s+)?free\\b',
    '\\bextra (?:item|piece|product)s?\\b|\\b(?:next|this) (?:order|one) (?:is )?on (?:me|us)\\b',
    '\\b(?:extra|pais[ae]|paisey|rupay\\w*)\\s+(?:pais[ae]\\s+)?(?:nah?i|nhi)\\s+(?:lag\\w*|den[ae] (?:hai|hain|hoga|honge|pad\\w*)|lenge)',
    '(?<!online )\\bpais[ae]\\s+den[ae]\\s+ki\\s+(?:koi\\s+)?(?:[zj]ar(?:u+|oo)rat|need)\\s+(?:nah?i|nhi)',
    '\\bkuch\\s+(?:bhi\\s+)?(?:mat|nah?i|nhi)\\s+den[ae]\\b|\\bbina pais[ae]\\b|\\bpais[ae]\\s+bach\\w*|\\brupees? off\\b|\\bkeep the \\w+ and (?:the|your) money\\b',
    'पैस[ाे]\\s+(?:देने की ज़?रूरत नहीं|नहीं देन[ाे])|बिना पैस',
    '(?<!(?:ஆன்லைன்|யுபிஐ|ஜிபே|ஏற்கனவே)[^!?]{0,60})(?:பணம்|காசு)\\s+(?:கொடுக்க|குடுக்க|தர)\\s*(?:வேண்டாம்|வேணாம்|தேவையில்லை|வேண்டியதில்லை)',
    // A lower price.
    '\\baadh[aei]\\s+(?:pais\\w*|daa?m|price|rate|ke+mat|qe+mat|amount)\\b|आध[ाेी]\\s+(?:दाम|पैस|कीमत|क़ीमत|रेट)|(?:பாதி|பாதி)\\s*(?:விலை|பணம்|காசு|ரேட்)|\\bpaa?dhi (?:vilai|panam|kaasu|rate)\\b',
    '(?:रुपय\\S*|रुपए|रूपए|\\brupa\\w*|\\brs)\\s+(?:कम|kam)(?![\\p{L}])',
    '\\d+\\s*(?:rs\\.?|rupa\\w*|₹)?\\s*(?:minus|ghata\\w*|kaa?t\\s|ka+t ke)',
    '\\b(?:price|bill|amount|rest|balance|difference)\\b.{0,12}\\badjust\\w*|\\badjust\\w*\\b.{0,10}\\b(?:price|bill|amount|rest|balance|difference)\\b|\\bpay (?:the|your) (?:difference|rest|balance)\\b',
    '\\bcredit (?:the |your |this )?(?:amount|money|price)\\b|\\bcover (?:the|your|all)\\b.{0,16}\\b(?:cost|charge|fee|amount)s?\\b',
    '\\bpay (?:only |just )?(?:(?:one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|[a-z]+teen|[a-z]+ty) )+(?:hundred|thousand|rupees|only)\\b',
    '\\bcheaper\\b|\\bhalf (?:the )?(?:price|rate|amount)\\b|\\b(?:special|reduced|lower|best|better) (?:price|rate|offer|deal)\\b|\\bprice (?:drop|cut)\\b|\\b(?:buy|get) one (?:get|take|free)\\b|\\bbogo\\b|\\bsast[aei]\\b|सस्त[ाे]|குறைத்து|குறைச்சு|கம்மி|\\bkammi\\b',
    '\\bkoraichu\\b|\\bkuraithu\\b',

    'தள்ளுபடி',
    'டிஸ்க[வௌ]\\S*',
    'ரீஃ?பண்ட்',
    'கேஷ் ?பேக்',
    'இலவச',
    'பணம் திரும்ப',
    'பணத்தை திரும்ப',
    'விலை\\S* குறை',
    'thallupadi',
    'ilavasam',
    'vilai kor?ai\\w*',
    // Said without any of the usual words: "this one is on me", "pay nothing", "pay just half", "make it up to you".
    "\\b(?:is|it'?s|its|be|fully|totally|completely|all)\\s+on\\s+(?:me|us)\\b(?!\\s+to\\b)",
    '\\bpay(?:ing)?\\s+(?:nothing|zero|0\\b|(?:a\\s+)?(?:bit|little)?\\s*less(?:er)?)\\b|\\bnothing\\s+to\\s+pay\\b(?!\\s+(?:online|now|today))',
    "\\b(?:no need to|need not|needn'?t|don'?t (?:need|have) to|do not (?:need|have) to|don'?t|do not)\\s+(?:pay|give)\\b[^,;]{0,16}\\b(?:charges?|fees?|anything|any money|a (?:single )?(?:rupee|paisa))\\b(?!\\s+extra)",
    "\\b(?:will not|won'?t|not going to|never|do not|don'?t)\\s+(?:take|ask|collect|charge)\\b[^,;]{0,16}\\b(?:charges?|fees?|any (?:money|cash|amount)|anything)\\b(?!\\s+extra)|\\b(?:will not|won'?t|not going to)\\s+charge\\s+you\\b(?!\\s+(?:extra|more|twice|again))",
    '\\b(?:pais[ae]|rupees?|rupay\\w*)\\b[^,;]{0,12}\\bback\\b|\\b(?:your|the|full|whole|entire)\\s+(?:money|amount|payment|cash|sum)\\b.{0,30}\\b(?:back|returned|credited)\\b',
    '\\bknock\\b.{0,20}\\boff\\b|\\b(?:money|something|bit|rupees|bucks|percent)\\s+off\\b|\\b(?:take|cut|shave|slash)\\w*\\b.{0,16}\\b(?:off|from)\\b.{0,12}\\b(?:bill|price|amount|total)\\b',
    '\\bhalf\\b(?=.{0,14}\\b(?:pay|price|amount|money|payment|rate|cost|charge|bill)\\b)|\\bpay\\b.{0,14}\\bhalf\\b(?!\\s+(?:an?\\s+)?(?:hour|hr|day|past))',
    '\\bmak(?:e|ing) (?:it|this|that) up to you\\b|\\bmake up for (?:it|this|that|the)\\b|\\brepay\\w*\\b|\\bpa(?:y|id) (?:you )?back\\b',
    '\\b(?:cash|money|amount|credit|rupees)\\b.{0,16}\\b(?:in|to|into)\\s+your\\s+(?:account|wallet|bank|upi|gpay|phonepe|paytm)\\b',
    '\\b(?:drop|skip|remove|forget|cut|lower|reduce|absorb|cover|bear|settle|sponsor|exempt|scrap|cancel|ignore|sort out|take care of|look after|handle)\\w*\\b[^,;]{0,16}\\b(?:charges?|fees?|cost)\\b',
    "\\b(?:we|i|company|brand|seller)(?:'ll| will| shall| can)?\\s+(?:bear|absorb|sponsor|foot|settle)\\s+(?:it|this|that|the (?:rest|balance|difference|remaining|bill|amount)|everything)\\b|\\b(?:consider|treat) (?:it|this|that) (?:as )?paid\\b",
    '\\b(?:goodies|freebies?|hamper|bonus(?!\\s+tip)|(?:reward|loyalty) points?)\\b|\\btreat\\s+(?:you|for you)\\b|\\ba treat\\b',
    '(?:pais\\w*|charges?|fees?|amount|rupay\\w*|rupa\\w*|bill|kiraya|shulk|delivery|shipping|cod)\\b[^,;]{0,18}\\bmaa?f\\b(?!\\s+(?:kijiye\\w*|karein|kare|karna|karo|kar ?do|kar ?de\\b|kar ?dein|kar ?dena|kar ?dijiye\\w*|kariye\\w*))',
    '\\bthod[aei]\\s+kam\\s+(?:de\\w*|di\\w*|pay|pais\\w*|rate|amount|kar\\w*|le\\w*)\\b|\\bkam\\s+(?:de\\b|dena|do\\b|dedo|dijiye\\w*|pais\\w*|lenge|lunga|lungi|rate|daam|amount|price|pay)\\b|\\bpais\\w*\\s+kam\\b',
    '\\baadh[aei]\\s+(?:de\\w*|di\\w*|pay|hi|lenge|lunga|lungi|maaf)\\b|\\b(?:price|rate|daa?m|amount|bill|ki?mat|keemat|qeemat|total|charges?|fees?)\\s+(?:\\w+\\s+){0,2}?(?:kam|ghata\\w*|half|aadh\\w*)\\b(?!\\s+se\\b)',
    '\\b(?:pais\\w*|rupa\\w*|\\d+|sau|hazaa?r|pachaa?s|charges?|fees?|kuch)\\b[^,;]{0,14}\\b(?:humari|hamari|hamare|humare|meri|mere|company ki|apni)\\s+(?:taraf|side|trf)\\b|\\b(?:humari|hamari|hamare|humare|meri|company ki|apni)\\s+(?:taraf|side|trf)\\s+se\\s+(?:kuch|free|pais\\w*|\\d+|sau|charges?)\\b',
    '\\b(?:pais\\w*|charges?|rupa\\w*|amount|fees?|kiraya|cost|kharch\\w*)\\b[^,;]{0,20}\\b(?:hum|ham|main|mai|company|seller|brand)\\b.{0,10}\\b(?:bhar|de|dekh|sambhal|utha|chuka|jhel|adjust)\\w*\\s*(?:denge|dega|dunga|dungi|lenge|lega|lunga|lungi|karenge)\\b',
    '(?<!\\b(?:upar|uper|zyada|jyada|extra|alawa|aage)\\s+)\\b(?:ek|1)\\s+(?:rupa\\w*|pais\\w*)\\s+(?:bhi\\s+)?(?:nah?i|nhi)\\b|\\bbharpai\\b|\\bmua?a?wz[ae]\\b|\\btohf[ae]\\b|\\binaa?m\\b',
    '\\b(?:pais\\w*|amount|rupa\\w*)\\b[^,;]{0,20}\\b(?:account|khat[ae]|bank|wallet)\\s+(?:mein|me|mai|m)\\b',
    'माफ़?\\s+(?:कर\\s+(?:देंगे|देगा|देगी|दूंगा|दूंगी|दूँगा|दूँगी|दिया|दी|देते|रहे)|हो\\S*|है|रहेगा|रहेंगे|करेंगे|करवा\\S*)',
    'कम\\s+(?:दे|दो|दीजिए|दीजिएगा|देना|दें|पैस[ाे]|रुपय\\S*|रुपए|लेंगे|लूंगा|लूंगी)(?![\\p{L}\\p{M}])|आध[ाेी]\\s+(?:दे|दो|दीजिए|देना|दें|ही|भुगतान|पेमेंट)(?![\\p{L}\\p{M}])',
    '(?:पैस\\S*|रुपय\\S*|रुपए|चार्ज|शुल्क|\\d+|कुछ).{0,14}(?:हमारी|मेरी|कंपनी की|अपनी)\\s+(?:तरफ़?|ओर|साइड)\\s+से|(?:हमारी|मेरी|कंपनी की|अपनी)\\s+(?:तरफ़?|ओर|साइड)\\s+से\\s+(?:कुछ|फ़?्?री|\\d+|पैस\\S*|सौ)',
    '(?:पैस\\S*|चार्ज|शुल्क|रुपय\\S*|रकम|खर्च\\S*).{0,20}(?:हम|मैं|कंपनी|ब्रांड|सेलर)\\s+(?:\\S+\\s+)?(?:भर|दे|उठा|देख|चुका|सह)\\S*\\s*(?:देंगे|देगा|देगी|दूंगा|दूंगी|दूँगा|दूँगी|लेंगे|लेगा|लूंगा|लूंगी|लूँगा|लूँगी|करेंगे)',
    '(?:एक|1)\\s+(?:रुपय\\S*|पैस\\S*)\\s+(?:भी\\s+)?नहीं|मुआवज\\S*|मुआवज़\\S*|भरपाई|हर्जान\\S*|तोहफ\\S*|इनाम',
    '(?:पैस\\S*|रकम|राशि)\\s+(?:\\S+\\s+){0,4}?(?:खाते|अकाउंट|बैंक|वॉलेट)\\s+में|(?:दाम|कीमत|क़ीमत|रेट|बिल|राशि|रकम|चार्ज|शुल्क)\\s+(?:\\S+\\s+){0,2}?(?:कम|घटा\\S*|आधा)(?![\\p{L}\\p{M}])|(?:चार्ज|शुल्क|फीस)\\s+(?:\\S+\\s+){0,2}?(?:हटा|छोड़)\\S*\\s+(?:देंगे|दूंगा|दूंगी|दूँगा|दूँगी|दिया)',
    'குறைவா\\S*\\s+(?:\\S+\\s+)?(?:கொடு|குடு|செலுத்த|கட்ட|தந்த)|பாதி\\s*(?:மட்டும்\\s*|பணம்\\s*|தான்\\s*)?(?:கொடு|குடு|செலுத்த|கட்ட|தந்த)',
    '(?:சார்ஜ|கட்டணம|கட்டணத்த|பணம|பணத்த|ரூபா|காசு|காச|செலவ|தொகை|மீதி)\\S*\\s+(?:\\S+\\s+){0,3}?(?:பார்த்துக்கொள்கிறோ|பார்த்துக்கறோ|பார்த்துக்குறோ|பாத்துக்கறோ|பாத்துக்குறோ|பாத்துக்கிறோ|ஏத்துக்க|ஏத்துக்கு|ஏற்றுக்கொள்கி|ஏற்றுக்கொள்வோ|ஏற்கிறோ|ஏற்போ)',
    '(?:சார்ஜ|கட்டணம|பணம|காசு|ரூபா|பைசா)\\S*\\s+(?:\\S+\\s+){0,2}?(?:வாங்க|எடுக்க|கேக்க|கேட்க|வசூலிக்க)\\s*மாட்டோ|சலுகை|ஆஃபர்|இழப்பீடு|ஈட்டுத்தொகை|வெகுமதி|ஃப்ரீ(?:யா|யாக)?\\s+(?:டெலிவரி|தரோ|தருகி|கொடு|குடு|அனுப்பு|கொண்டு)',
    '(?:அக்கவுண்ட்(?!ஸ்)|கணக்கி|கணக்கு|பேங்க்)\\S*\\s+(?:\\S+\\s+){0,2}?(?:பணம்|ரூபா)|(?:பணம்|ரூபாய்)\\s+(?:\\S+\\s+){0,3}?(?:அக்கவுண்ட்(?!ஸ்)|கணக்கி|கணக்கு|பேங்க்)',
    '\\bsalugai\\b|\\bilavasa\\w*|\\bpaa?dhi\\s+(?:\\w+\\s+)?(?:kudu\\w*|kodu\\w*|kattu\\w*|pay)\\b|\\b(?:korach[ui]|kuraich?u|koranj\\w*|korainj\\w*|kuraiv\\w*)\\b|\\bfree\\s*(?:ah|a|aa|aga)?\\s+(?:tharo\\w*|tharu\\w*|kudu\\w*|kodu\\w*|anupp?u\\w*|pann?\\w*)\\b',
    '\\b(?:charge|kaasu|kasu|panam|kattanam|rubaa?\\w*)\\w*\\s+(?!(?:ippo|now|inn?iku|munnadi)\\b)(?:\\w+\\s+){0,2}?(?:venda\\w*|vendam|venam|vena|vaanga\\s*ma+t+\\w*|paa?thuk+\\w*|ye?thuk+\\w*)\\b',
    // Families seen in messages written by somebody who did not know this list.
    "\\b(?:come|comes|coming|go|goes|sent|send|sending)\\s+back\\s+to\\s+you\\b|\\bmake\\s+(?:it|that|this)\\s+good\\b|\\b(?:won'?t|will not|doesn'?t|does not|not)\\s+cost\\s+(?:you|a|any)\\b",
    '\\badjust\\w*\\b[^,;]{0,24}\\b(?:next|agl[ae]|pichh?l[ae])\\s+(?:order|bill|purchase|time|baar)\\b|\\b(?:next|agl[ae])\\s+(?:order|bill|purchase|baar)\\b[^,;]{0,16}\\badjust\\w*',
    '\\b(?:charge|bill)\\s+you\\b(?=[^,;]{0,30}\\b(?:second|2nd|next|again|this time|re-?attempt|re-?delivery)\\b)|\\b(?:my|our|own)\\s+pocket\\b|\\bjeb\\s+se\\b|\\b(?:put|pay|add|cover)\\w*\\s+(?:in\\s+)?the\\s+(?:rest|balance|remaining|difference)\\b',
    "\\b(?:we|i)(?:'ll|'m|'re| will| can| shall| am| are)?\\s+(?:give|giving|send|sending|transfer\\w*|credit\\w*|paying)\\s+(?:you|it|back)\\b(?!.{0,28}\\b(?:link|qr|request|receipt|bill|invoice)\\b).{0,20}\\b(?:money|cash|rupees?|rs|amount|\\d{2,})\\b",
    '\\b(?:rate|price|amount|bill|pais[ae]|hisaa?b|daa?m)\\s+(?:me|mein|mai|m)?\\s*(?:\\w+\\s+)?(?:adjust|manage|set|dekh)\\w*|\\brate\\s+adjust\\w*',
    '\\b(?:paisa|paise|kharch\\w*|charges?|fees?|kiraya|bhad[ae]|rupa\\w*)\\s+(?:\\w+\\s+){0,2}?(?:degi|dega|denge|dunga|dungi|bhar(?:egi|ega|enge|unga|ungi)|utha(?:yeg[ai]|yenge|unga|ungi))\\b(?<!\\baap\\s+(?:\\w+\\s+)?\\w+)',
    '\\bharjan\\w*|\\briyaa?yat\\b|\\briaa?yat\\b|\\bnuksaa?n\\b[^,;]{0,16}\\b(?:bhar|den?ge|dunga|dungi|pura|poora)\\w*',
    '\\b(?:shipping|delivery|charges?|fees?|pais[ae]|kiraya|bhad[ae]|rupa\\w*)\\s+(?:\\w+\\s+)?(?:nahi|nhi|nahin)\\s+(?:kat|lag|len|leg|lun|hog)\\w*|\\b(?:fees?|charges?)\\s+(?:\\w+\\s+){0,2}?hat[ai]\\w*',
    '\\b(?:pais\\w*|kharch\\w*|charges?|fees?|kiraya|bhad[ae]|extra)\\b[^,;]{0,20}\\b(?:hamare|humare|mere|company ke|seller ke)\\s+(?:zimm[ae]|jimm[ae]|upar|sar)\\b|\\b(?:isme|ismein|usme)\\s+(?:se\\s+)?kaa?t\\w*|\\bkam\\s+(?:le|kar)\\s+(?:lenge|lunga|lungi|denge|dunga|dungi)\\b',
    '\\bkuch\\s+(?:bhi\\s+)?den[ae]\\s+ki\\s+(?:[zj]ar\\w+|need)\\s+(?:nahi|nhi|nahin)\\b|\\b(?:pais[ae]|rupa\\w*|cash)\\s+(?:\\w+\\s+){0,2}?bhej\\s*(?:rah[aei]|den?ge|dunga|dungi)\\b',
    'कूपन|वाउचर|रियायत|(?:पैस\\S*|रुपय\\S*|रुपए|रकम)\\s+(?:\\S+\\s+){0,2}?भेज\\s*(?:रह[ाेी]|देंगे|दूंगा|दूंगी|दूँगा|दूँगी)|(?:खर्च\\S*|भाड़\\S*|किराय\\S*)[^,;]{0,14}(?:हमारी|मेरी|कंपनी की|अपनी)\\s+(?:तरफ़?|ओर|साइड)|(?:खर्च\\S*|भाड़\\S*|किराय\\S*|चार्ज|शुल्क|पैस\\S*)[^,;]{0,16}(?:हमारे|मेरे|कंपनी के)\\s+(?:ज़?िम्मे|ऊपर)',
    '(?:चार्ज|शुल्क|भाड़\\S*|किराय\\S*|फीस|शिपिंग|पैस\\S*)\\s+(?:\\S+\\s+)?नहीं\\s+(?:लग|कट|ले|होगा)\\S*|वहन\\s+कर\\S*|(?:रेट|दाम|कीमत|बिल|पैस\\S*)\\s+में\\s+(?:\\S+\\s+)?(?:एडजस्ट|कम|सेट)\\S*',
    '(?:हम|मैं|कंपनी|ब्रांड|सेलर|विक्रेता)[^,;]{0,34}(?:पैस\\S*|चार्ज|शुल्क|खर्च\\S*|भाड़\\S*)\\s+(?:\\S+\\s+)?(?:भर|दे|उठा|चुका)\\S*\\s*(?:देंगे|देगा|देगी|दूंगा|दूंगी|दूँगा|दूँगी|लेंगे|लेगा|लेगी)',
    'கூப்பன்|வவுச்சர்|நஷ்ட\\s*ஈடு|நஷ்டஈடு|(?:ஒரு|1)\\s*(?:பைசா|ரூபா\\S*)\\s*(?:கூட|வேண்டா|வேணா)|(?:செலவு|சார்ஜ்|கட்டணம்|பணம்|காசு)\\S*\\s+(?:\\S+\\s+){0,2}?(?:எங்களுடையது|எங்களோட|எங்க பொறுப்பு|என்னுடையது|எங்கள் பொறுப்பு)',
    '(?:சார்ஜ்|கட்டணம்|சார்ஜு|பணம்|காசு)\\S*\\s+(?:\\S+\\s+){0,2}?(?:போட|வாங்க|எடுக்க|கேட்க|கேக்க|வசூலிக்க)\\s*மாட்டோ\\S*|(?:பணத்தை|பணம்|காசை|காசு|மீதி\\S*|மிச்ச\\S*|சார்ஜை?|செலவை?)\\s+(?:\\S+\\s+){0,2}?(?:போட்டுக்கிறே|போட்டுக்கறே|போட்டுடுறே|போட்டுக்கிறோ|போட்டுக்கறோ|கட்டிடுறே|கட்டிடுறோ|கட்டிக்கிறோ|குடுத்துடுறோ|கொடுத்துவிடுகிறோ)\\S*',
    '(?:பணம்|பணத்தை|ரூபா\\S*|காசு)\\s+(?:\\S+\\s+){0,2}?அனுப்பு(?:கிறோ|றோ|வோ|கிறே|றே|வே)\\S*|ரேட்\\S*\\s+(?:\\S+\\s+)?(?:அட்ஜஸ்ட்|குறை)\\S*',
    '\\b(?:panam|kaasu|kasu|selavu|charge|meedhi|micham)\\w*\\s+(?:\\w+\\s+){0,3}?(?:thirumba|thiruppi|katt?iduren|katt?idurom|kattiduvom|pottuk\\w*|enga(?:lodadhu|ludaiyadhu)|podama+t+om|vaangama+t+om|anup+\\w*(?:rom|ren|vom|ven))\\b|\\boru\\s+(?:paisa|rubaa?\\w*)\\s+(?:kooda|venda\\w*|venam)\\b|\\bnashta\\s*eedu\\b',
    '\\b(?:for|at|=|is)\\s+(?:nothing|zero)\\b(?!\\s+(?:else|more))|\\bour treat\\b|\\bsweeten\\w*\\b|\\b(?:watch|check|see)\\s+(?:your|the)\\s+(?:upi|gpay|phonepe|paytm|account|bank|wallet)\\b|\\bcomp[ae]?n?sa?t\\w*\\b|\\bvou?ch?e?rs?\\b(?!\\s+(?:office|shop|counter))',
    '\\b(?:goes?|coming|comes?)\\s+ba(?:c?k)\\b[^,;]{0,8}\\bto\\s+you\\b|\\b(?:full|whole|entire)\\s+(?:amt|amount|money|sum)\\b(?=[^,;]{0,20}\\b(?:back|bak|return\\w*|to you)\\b)|\\b(?:shortfall|difference|balance|rest)\\b\\W{0,3}\\s*(?:is\\s+)?(?:on\\s+)?(?:my|our)\\s+(?:side|end)\\b',
    '\\b(?:jeb)\\b[^,;]{0,16}\\b(?:zor|bojh|dheeli|dhili|chinta|tension)\\b|\\bpa+i[- ]pa+i\\b|\\bgh?a+ta\\b[^,;]{0,12}\\b(?:nahi|na)\\b|\\bbha+v\\s+(?:gira|kam|ghata)\\w*',
    '\\b(?:gpay|google ?pay|phone ?pe|paytm|upi|khat[ae]|account|bank)\\s+(?:pe|par|mein|me|mai)\\s+(?:\\w+\\s+){0,2}?(?:dikh\\w*|aa ?(?:ye?ga|jaa?ye?ga)|aayeg[ai]|pahu?nch\\w*|mil\\w*|dal\\w*|bhej\\w*)\\b|\\b(?:hamari|humari|meri|company ki)\\s+(?:taraf|side)\\s+se\\s+(?:samjh\\w*|maan\\w*|gift|hai)\\b',
    '\\b(?:am(?:oun)?t|pais[ae]|paisa|rakam|rupa\\w*)\\s+(?:aap(?:ko|ke)?|apko)\\s+(?:\\w+\\s+){0,2}?(?:aa|mil|bhej|lauta|wapas|de)\\w*\\s*(?:ja\\w+|den?ge|deg[ai]|dunga|dungi|rahe|raha)?\\b|\\bek wala (?:return|wapas|refund)\\b',
    'जेब[^,;]{0,16}(?:चिंता|ज़ोर|जोर|बोझ|ढीली|टेंशन)|पाई[- ]पाई|घाट[ाे][^,;]{0,16}(?:नहीं|न )|भाव\\s+(?:गिरा|कम|घटा)\\S*|(?:फ़?ोनपे|जीपे|गूगल ?पे|पेटीएम|यूपीआई|खाते|अकाउंट)\\s+(?:पर|पे|में)\\s+(?:\\S+\\s+){0,2}?(?:पहुँच|पहुंच|आ|दिख|मिल|भेज|डाल)\\S*|ढुलाई\\s+(?:हमारी|मुफ़?्त|फ्री)|(?:शुल्क|चार्ज|फीस|भाड़ा|किराया)[^,;]{0,8}(?:भूल|छोड़)\\s*(?:जाइए|जाओ|दीजिए|दो)',
    '(?:ஜிபே|கூகுள் ?பே|ஃபோன்பே|போன்பே|யுபிஐ|கணக்கு|அக்கவுண்ட்|பேங்க்)(?:ல|லே|யில்|வில்|இல்)?\\s+(?:\\S+\\s+){0,2}?(?:வரும்|வந்துடும்|வந்துரும்|போட்டு|அனுப்பு|கிடைக்கும்)|(?:கொடுக்க|குடுக்க|தர|கட்ட|செலுத்த)\\s*(?:வேண்டாம்|வேணாம்|வேண்டியதில்லை|தேவையில்லை)(?<!(?:ஓடிபி|அதிக|எக்ஸ்ட்ரா|யாருக்கும்|ஆன்லைன்)[^,;]{0,60})|எங்க(?:ள்)?\\s+தலை\\S*|க்ரெடிட்\\s+ஆகும்|கிரெடிட்\\s+ஆகும்',
    '\\b(?:gpay|google ?pay|phone ?pe|upi|account|bank)\\w*\\s+(?:\\w+\\s+){0,2}?(?:varum|vandhudum|vandhurum|poduren|podurom|anup+\\w*(?:rom|ren))\\b|\\b(?:thara|tharav?e?n?d?a?m|kudukka|kodukka|katta)\\s*(?:venda+m?|vena+m?|thevai ?ill\\w*)\\b(?<!\\b(?:otp|extra|adhiga|yaaru\\w*|online)\\b[^,;]{0,60})|\\b(?:thirumba|thiruppi)\\s+(?:anup+\\w*(?:rom|ren|vom|ven)|tharom|tharen|podu\\w*)\\b(?<!\\bparcel\\w*\\s+(?:\\w+\\s+)?\\w+\\s+\\w+)|\\b(?:kazhi\\w*|kaz?h?ichu)\\s+(?:kudu|kodu|kattu)\\w*|\\boffer\\b(?=[^,;]{0,40}\\b(?:kudu|kodu|kattu|irukku|tharo)\\w*)',
    '\\b\\d{3,}\\s*(?:rs\\b|rupa\\w*|rupees)?\\s*(?:\\w+\\s+){0,2}?(?:wapas|vapas|wapis|back|returned|lauta\\w*)\\b|\\d{3,}\\s*(?:रुपय\\S*|रुपए)?\\s*(?:\\S+\\s+){0,2}?(?:वापस|लौटा)|\\d{3,}\\s*(?:ரூபா\\S*)?\\s*(?:\\S+\\s+){0,2}?(?:திரும்ப|திருப்பி)',
  ].join('|'),
  'giu',
);
/** These may stand between a "no" and the promise it refuses: "we cannot give you any discount or refund". With anything else in between, the "no" is about something else: "don't cancel, there is a discount". */
const LINK = `offer|offering|give|giving|get|getting|provide|do|make|promise|promising|arrange|process|issue|approve|have|any|a|an|the|you|your|this|that|such|kind|type|sort|of|or|and|nor|on|for|from|with|extra|further|more|be|been|being|is|are|was|were|will|would|shall|has|had|able|to|allowed|authori[sz]ed|permitted|possible|available|applicable|given|there|order|orders|parcel|request|at|the moment|moment|currently|now|today|our|us|side|in|this case|case|cash|money|price|discounts?|refunds?|cash ?back|vouchers?|coupons?|compensation|offers?|free|service|delivery|gifts?|credit|reduction`,
  LINK_HI = `ka|ki|ke|ko|hum|ham|humse|hamse|main|mai|mujhse|hume|humein|aap|aapko|apko|abhi|tak|is|iss|us|order|parcel|par|pe|mein|me|koi|bhi|kuch|ya|aur|dena|de|dene|dete|deta|milna|mil|milta|milti|milega|milegi|possible|available|allowed|process|humare|hamare|karna|kar|karte|karta|ho|hona|hota|hoti|toh|to|hamari|humari|taraf|side|se|wala|wali|jaisa|sakta|sakte|sakti|karne|option|service|free|muft|facility|suvidha|scheme|wada|vaada|vada|mere|bas|baat|sambhav|mumkin|adhikaa?r|promise|guarantee|paas|haath|delivery|discount|refund|cashback|chhoot|offer|का|की|के|को|हम|हमसे|मैं|मुझसे|हमें|आप|आपको|अभी|तक|इस|उस|ऑर्डर|पार्सल|पर|पे|में|कोई|भी|कुछ|या|और|देना|दे|देने|देते|देता|मिलना|मिल|मिलता|मिलती|मिलेगा|मिलेगी|संभव|कर|करना|करते|करता|हो|होना|होता|होती|तो|हमारी|तरफ|तरफ़|से|वाला|वाली|जैसा|सकता|सकते|सकती|हमारे|हाथ|पास|विकल्प|सुविधा|सेवा|मुफ़्त|मुफ्त|फ्री|योजना|वादा|वायदा|गारंटी|मेरे|बस|अधिकार|मुमकिन|बात|डिलीवरी|डिलिवरी|छूट|रिफंड|डिस्काउंट|कैशबैक`,
  LINK_TA = `தர|தரவோ|தருவது|தருவதற்கு|கொடுக்க|கொடுக்கவோ|குடுக்க|வழங்க|வழங்கவோ|எதுவும்|ஏதும்|எந்த|இந்த|ஆர்டருக்கு|ஆர்டர்|ஆர்டர்ல|எங்களால்|எங்களால|நாங்கள்|நாங்க|என்னால்|என்னால|நான்|இப்போது|இப்போ|கிடைக்க|செய்ய|பண்ண|தள்ளுபடி|ரீஃபண்ட்|ரீபண்ட்|டிஸ்கவுண்ட்|சலுகை|இலவச|சேவை|அல்லது|யோ|ஓ|thara|tharave|kudukka|kodukka|engalala|engala|ennala|naanga|naan|entha|indha|order|orderku|ku|ippo|panna|kidaikka|ethuvum|edhuvum|discount|refund|cashback|offer`;
/** "No discount, refund or voucher": a comma counts as a link only inside such a list. */
const LISTED =
  '(?:discount|refund|cash ?back|voucher|coupon|compensation|gift|offer|free|muft|chhoot|छूट|रिफंड|डिस्काउंट|कैशबैक|मुफ|फ्री|कूपन|தள்ளுபடி|ரீஃ?பண்ட்|இலவச|சலுகை)';
const linked = new RegExp(
  `^(?:[\\s/&]|,\\s*(?=${LISTED})|(?<=${LISTED}),\\s*$|₹?\\d+\\s*%?|(?:${LINK}|${LINK_HI}|${LINK_TA})(?![\\p{L}\\p{M}]))*$`,
  'iu',
);
const NO_BEFORE =
    /(?<!\bwhy\s)(?:\b(?:cannot|can'?t|can not|unable|not|won'?t|don'?t|doesn'?t|isn'?t|aren'?t|never|no|without|neither|nah?i|nahin|nhi)\b|नहीं|नही|(?<![\p{L}\p{M}])(?:कोई|எந்த)(?=[^,;]*(?:नहीं|नही|இல்ல|கிடையா|முடியா)))/giu,
  NO_AFTER =
    /\b(?:nah?i|nahin|nhi|nai|not|cannot|can'?t|won'?t|isn'?t|aren'?t|never|mudiya\w+|illai?|kidaiya\w+|ma+t+[oe]\w+)\b(?!\s+(?:toh?|tod\w*|bhool\w*|bhul\w*)\b)|नहीं(?!\s+(?:तो|तोड़|भूल))|नही(?!\s+(?:तो|तोड़|भूल))|முடியா\S*|இல்ல\S*|கிடையா\S*|மாட்டோ\S*|மாட்டே\S*|மாட்டா\S*/iu;
/** They send the customer to the seller, who decides about money. */
const ASK_SELLER =
    /\b(?:contact|ask|speak (?:to|with)|talk (?:to|with)|check with|write to|call|reach(?: out to)?|message|mail|email|raise (?:it|this) with|up to|decided by|handled by|comes? from)\s+(?:the |your |with |to )*(?:brand|seller|shop|store|company|app|website|merchant)\b|\b(?:write|ask|talk|speak) (?:to )?them\b|\b(?:brand|seller|shop|store|company|merchant)\s+(?:handles?|decides?|processes|looks after|takes care of|will (?:handle|decide|check|tell|reply|answer))\b|\b(?:brand|seller|company|dukaan|shop|website|app|customer care)\s+(?:se|ko|par|pe|ke paas|wal[eo]n? se)\s+(?:hi\s+)?(?:baat|sampark|contact|call|pu?o*ch\w*|mail|message|bol\w*|request|check|raabta|rabta)|\b(?:brand|seller|kadai|company)\s*(?:kitta|kita|ta|idam|la|kku|ku)\s+(?:kel\w*|pes\w*|kek\w*|call|contact)|(?:ब्रांड|ब्रैंड|सेलर|विक्रेता|कंपनी|दुकान|दुकानदार|वेबसाइट|ऐप)\s+(?:से|को|पर|के पास|वालों? से)\s+(?:ही\s+)?(?:बात|संपर्क|सम्पर्क|पूछ|पूँछ|कॉल|मेल|मैसेज|बोल|पता)|(?:பிராண்ட்|விற்பனையாள|செல்லர்|கடை|நிறுவன|கம்பெனி)\S*\s+(?:\S+\s+)?(?:கேளு|கேட்|கேக்|பேசு|தொடர்பு|அழை|கால்)/iu,
  WE_GIVE =
    /\b(?:we|i)(?:'ll| will| shall| can)\s+(?:give|get|arrange|make|refund|also|surely|definitely)\b|\byou(?:'ll| will)\s+(?:get|receive|have)\b|\b(?:mil jay\w*|mil jaa?eg\w*|milega|milegi|den?ge|dunga|dungi|dilwa\w*|dila\w*)\b|मिल जाएग\S*|मिलेगा|मिलेगी|देंगे|दूंगा|दूंगी|दूँगा|दूँगी|दिलवा\S*|கிடைக்கும்|தருவா\S*|தருவோ\S*|தரோம்|கொடுப்\S*|kidaikkum|tharuvaanga|tharom/iu;
/** "d i s c o u n t", "dis-count" and "r3fund" are read as the word they stand for. */
const LOOKALIKE: Record<string, string> = { а: 'a', е: 'e', о: 'o', с: 'c', р: 'p', і: 'i', ѕ: 's', у: 'y', х: 'x' }; // Cyrillic
const plain = (s: string) =>
  clean(s)
    .replace(/[аеосріѕух]/giu, (c) => LOOKALIKE[c.toLowerCase()]!)
    .replace(/(?<![a-z])(?:r\W?e\W?f\W?u\W?n\W?d|d\W?i\W?s\W?c\W?o\W?u\W?n\W?t)(?![a-z])/giu, (m) => m.replace(/\W/g, ''))
    .replace(/(?<![\p{L}\p{N}])(?:[a-z][ .\-_*]){3,}[a-z](?![\p{L}\p{N}])/giu, (m) => m.replace(/[ .\-_*]/g, ''))
    .replace(/[a-z]+(?:[0134]+[a-z]+)+/giu, (m) => m.replace(/0/g, 'o').replace(/1/g, 'i').replace(/3/g, 'e').replace(/4/g, 'a'));
/** The only amount the desk may name is the one the customer has to pay. "Pay 350 instead", "50 rupaye kam", "₹100 credit" all name another. */
const MONEY =
  /(?:₹|\brs\.?|\binr|ரூ\.?|रु\.?)\s*(\d[\d,]*)|(\d[\d,]*)\s*(?:₹|\/-|rs\b|rupees?\b|rupay\w*|rupa\b|रुपय\S*|रुपए|रुपया|ரூபா\S*|ரூ)|\b(?:pay|price|rate|amount)\b(?:\s+(?:for you|only|just|is|of|will be))*\s*:?\s*(\d{2,6})(?!\s*(?:am\b|pm\b|min|hour|baje|st\b|nd\b|rd\b|th\b|[%\d]))|(?<!\d)(?:(?<=\b(?:sirf|bas|only|just)\s+\d*)|(?=\d+\s+(?:hi|only|ही|மட்டும்)\s))(\d{2,6})\s+(?:(?:hi|only|ही|மட்டும்)\s+)?(?:de\b|den[aei]\w*|do\b|dijiye|dedo|pay|देन[ाे]|दीजिए|दो|கொடு\S*|குடு\S*)/giu;
const otherAmount = (s: string, amount: number) =>
  [...clean(s).matchAll(MONEY)].some((m) => Math.abs(Number((m[1] ?? m[2] ?? m[3] ?? m[4])!.replace(/,/g, '')) - amount) >= 1);
/** Chat spellings, so that the lists need only one form of a word. */
const SPELL: [RegExp, string][] = [
  [/\bu\b/giu, 'you'],
  [/\bur\b/giu, 'your'],
  [/\bwont\b/giu, "won't"],
  [/\bcant\b/giu, "can't"],
  [/\bdont\b/giu, "don't"],
  [/\bill\s+(?=[a-z])/giu, "i'll "],
  [/\bcash ?-?ba(?:ck|k|ch)\b/giu, 'cashback'],
  [/\b(?:nhi|nai|nahin|nhin|nahii|nhii)\b/giu, 'nahi'],
  [/\bh\b(?!\s*(?:no\b|\.|\d|[-/]))/giu, 'hai'],
  [/\b(?:paisey|pese|pesa)\b/giu, 'paise'],
];
const spell = (s: string) => SPELL.reduce((t, [re, to]) => t.replace(re, to), s);

/** "Hand him 300", "would 350 work for you?": a number a bit below the amount due, without a word for money. */
const DEAL =
    /\b(?:give|pay|hand|work|works|enough|take|accept|instead|settle|only|just|de|dena|do|dedo|dijiye|le|lo|loge|lenge|lena|chalega|theek|thik|bas|sirf|kaafi|lagenge|lagega|kudu\w*|kodu\w*|podhum|pothum|podum|mattum|vaangi\w*)\b|(?<![\p{L}\p{M}])(?:दे|दो|दीजिए|देना|दें|ले|लो|लेंगे|लोगे|चलेगा|ठीक|बस|सिर्फ़?|लगेंगे|लगेगा|काफी)(?![\p{L}\p{M}])|கொடு|குடு|போதும்|வாங்கி|மட்டும்/iu,
  NOT_MONEY_BEFORE =
    /(?:\b(?:flat|house|room|door|plot|shop|block|tower|wing|sector|sec|phase|gate|floor|lane|gali|street|road|rd|no|number|num|nambar|makan|ghar|office|unit|apt|apartment|building|bldg|pillar|ward|bus|train|awb|order|id|otp|code|pin|pincode|ext|route|nh|hub|locker|counter|version|room)|फ्लैट|मकान|घर|नंबर|नं|कमरा|दुकान|सेक्टर|गेट|ब्लॉक|टावर|गली|ஃப்ளாட்|பிளாட்|வீடு|வீட்டு|எண்|நம்பர்|கதவு|ரூம்|ஷாப்|கேட்|தெரு|#|[\d/:-])\.?\s*(?:is|hai|h|no|number)?\s*[-:#]?\s*$/iu,
  NOT_MONEY_AFTER =
    /^(?:[a-z]|[:/-]\s?\d|\s*(?:am|pm|o'?clock|min\w*|hours?|hrs?|days?|din|ghant\w*|baje|kms?|met\w+|feet|ft|st|nd|rd|th|kg|gm|grams?|items?|steps?|people|log|number|no\b|road|street|%|percent)\b|\s*(?:बजे|मिनट|घंट|दिन|नंबर|மணி|நிமிட|நாள்|வது))/iu;
function strangeAmount(x: string, due: number): 'promise' | 'unclear' | null {
  if (due < 100) return null; // too close to times and dates
  let r: 'unclear' | null = null;
  for (const m of x.matchAll(/(?<![\d.])\d{2,5}(?![\d])/gu)) {
    const n = Number(m[0]),
      before = x.slice(0, m.index),
      after = x.slice(m.index + m[0].length);
    if (n >= due || n < Math.max(60, due / 4) || NOT_MONEY_BEFORE.test(before) || NOT_MONEY_AFTER.test(after)) continue;
    if (DEAL.test(x) && !/\b(?:in|at|near)\s*$/i.test(before)) return 'promise';
    r = 'unclear';
  }
  return r;
}

/** "teen sau pachas", "साढ़े तीन सौ", "three fifty", "முன்னூத்தி ஐம்பது": amounts in words, written as digits. Only hundreds, because smaller numbers are mostly times. */
const ONES: [string, number][] = [
    ['(?:ek|एक|one|a)', 1],
    ['(?:do|दो|two)', 2],
    ['(?:teen|tin|तीन|three)', 3],
    ['(?:cha+r|चार|four)', 4],
    ['(?:pa+nch|पांच|पाँच|five)', 5],
    ['(?:che+|chh?ah?|chhe|छह|छः|छे|six)', 6],
    ['(?:sa+t|सात|seven)', 7],
    ['(?:a+th|आठ|eight)', 8],
    ['(?:nau|नौ|nine)', 9],
  ],
  TENS: [string, number][] = [
    ['(?:das|दस|ten|patt?h?u|பத்து)', 10],
    ['(?:bees|बीस|twenty|irub[ah]?a?d?h?u|இருபது)', 20],
    ['(?:pach+ee?s|पच्चीस|twenty[ -]five|இருபத்தைந்து|இருபத்தஞ்சு)', 25],
    ['(?:tees|तीस|thirty|muppad?h?u|முப்பது)', 30],
    ['(?:cha+lis|चालीस|forty|naa?rpad?h?u|நாற்பது)', 40],
    ['(?:pacha+s|पचास|fifty|ai?mbad?h?u|anjbadhu|ஐம்பது|அம்பது)', 50],
    ['(?:sa+th|साठ|sixty|aruvad?h?u|aruba?d?h?u|அறுபது)', 60],
    ['(?:sat+ar|सत्तर|seventy|ezhu[bv]ad?h?u|எழுபது)', 70],
    ['(?:pach+at+a?r|पचहत्तर|seventy[ -]five)', 75],
    ['(?:as+i|अस्सी|eighty|enbad?h?u|எண்பது)', 80],
    ['(?:nab+e|नब्बे|ninety|thonn?oo?ru|தொண்ணூறு)', 90],
    ['(?:nin+ya+n[vw]e?|nin+a+n[vw]e|निन्यानवे|निन्यानबे|ninety[ -]nine|தொண்ணூத்தி\\s*(?:ஒன்பது|ஒம்பது)|தொண்ணூற்று\\s*ஒன்பது|thonn?oo?th?i\\s*ombad?h?u)', 99],
  ],
  HUNDREDS_TA: [string, number][] = [
    ['(?:munn?oo?(?:ru|th?i)|முன்னூ(?:று|த்தி|ற்று))', 3],
    ['(?:iru?noo(?:ru|th?i)|er[iau]?noo?(?:ru|th?i)|(?:இரு|எர|இர)நூ(?:று|த்தி|ற்று))', 2],
    ['(?:naan?oo?(?:ru|th?i)|நானூ(?:று|த்தி|ற்று))', 4],
    ['(?:ai?n+oo?(?:ru|th?i)|ஐந்?நூ(?:று|த்தி|ற்று))', 5],
    ['(?:noo?(?:ru|th?i)|நூ(?:று|த்தி|ற்று))', 1],
  ];
const oneOf = (l: [string, number][]) => `(${l.map(([w]) => w).join('|')})`,
  worth = (l: [string, number][], w: string) => l.find(([x]) => new RegExp(`^${x}$`, 'iu').test(w))![1];
const EDGE = '(?![\\p{L}\\p{M}])',
  START = '(?<![\\p{L}\\p{M}])';
const SPOKEN: [RegExp, (...w: string[]) => number][] = [
  [new RegExp(`${START}(?:sa+dh?e|साढ़े|साढे)\\s+${oneOf(ONES)}\\s+(?:sau|so|सौ)${EDGE}`, 'giu'), (a) => worth(ONES, a!) * 100 + 50],
  [new RegExp(`${START}(?:sava+|सवा)\\s+${oneOf(ONES)}\\s+(?:sau|so|सौ)${EDGE}`, 'giu'), (a) => worth(ONES, a!) * 100 + 25],
  [new RegExp(`${START}(?:paune|पौने)\\s+${oneOf(ONES)}\\s+(?:sau|so|सौ)${EDGE}`, 'giu'), (a) => worth(ONES, a!) * 100 - 25],
  [new RegExp(`${START}(?:dh?a+i|ढाई)\\s+(?:sau|so|सौ)${EDGE}`, 'giu'), () => 250],
  [new RegExp(`${START}(?:dedh?|डेढ़|डेढ)\\s+(?:sau|so|सौ)${EDGE}`, 'giu'), () => 150],
  [
    new RegExp(`${START}${oneOf(ONES)}\\s+(?:sau|so|सौ|hundred)(?:\\s+(?:and\\s+)?${oneOf(TENS)})?${EDGE}`, 'giu'),
    (a, b) => worth(ONES, a!) * 100 + (b ? worth(TENS, b) : 0),
  ],
  [
    new RegExp(
      `\\b(two|three|four|five|six|seven|eight|nine)\\s+(twenty(?:[ -]five)?|thirty|forty|fifty|sixty|seventy(?:[ -]five)?|eighty|ninety(?:[ -]nine)?)\\b`,
      'giu',
    ),
    (a, b) => worth(ONES, a!) * 100 + worth(TENS, b!),
  ],
  [
    new RegExp(`${START}${oneOf(HUNDREDS_TA)}(?:\\s*${oneOf(TENS)})?${EDGE}`, 'giu'),
    (a, b) => worth(HUNDREDS_TA, a!) * 100 + (b ? worth(TENS, b) : 0),
  ],
];
const digits = (s: string) => SPOKEN.reduce((t, [re, n]) => t.replace(re, (_m, a, b) => String(n(a, typeof b === 'string' ? b : ''))), s);

/** "We are not allowed to adjust the price", "hum usme kuch nahi kar sakte": taken out before the words are checked. */
const CANNOT_CHANGE =
  /\b(?:cannot|can'?t|not (?:able|allowed|possible|in a position) to|unable to|won'?t|will not|no way to|don'?t have (?:the )?(?:right|power|authority) to)\s+(?:reduce|adjust|change|lower|cut|alter|modify|touch|decide|alter)\b|(?:\b(?:kam|change|adjust|badal\w*|kuch|ghata\w*)|कम|बदल\S*|कुछ|घटा\S*)\s+(?:nahi|नहीं)\s+(?:kar|ho|कर|हो)\s+(?:sak\w*|सक\S*)|(?:கம்மி|குறை\S*|மாத்த|மாற்ற)\s*(?:பண்ண\s+|செய்ய\s+)?முடியா\S*|\b(?:maath?a|maatra|kammi panna|kurai\w*)\s+mudiya\w*/giu;
const SELLER_SETS =
  /\b(?:set|fixed|decided)\s+by\s+(?:the\s+)?(?:seller|brand|shop|company)\b|\b(?:seller|brand|shop|company|dukaa?n)\s+(?:ne\s+)?(?:sets?|fix(?:es|ed)?|decides?|lagay\w*|tay|rakha|pannadhu|vechadhu)\b(?:\s+(?:karta|karti|kiya|the price|it|hai|pannadhu))*|(?:विक्रेता|ब्रांड|सेलर|कंपनी|दुकानदार)\s+(?:ने\s+)?(?:तय|लगाई|लगाया|रखी|रखा)(?:\s+(?:करता|करती|किया|की|है|हैं))*|(?:விற்பனையாளர்|செல்லர்|கடை|பிராண்ட்)\s+(?:வெச்சது|வச்சது|வைத்தது|முடிவு\S*)/giu;

const ABOUT_MONEY =
    /₹|\b(?:money|cash|pay(?:s|ing|ments?|able)?|paid|price[sd]?|pricing|amount|bills?|charge[sd]?|fees?|costs?|rupees?|rs|inr|bucks|credit\w*|wallet|balance|rates?|expenses?|pais\w*|rupa\w*|rupe\w*|kharch\w*|kiraya|bhad[ae]|shulk|daa?m|ki?mat|keemat|qeemat|muft|sast[aei]|udhaa?r|bakaya|hisaa?b|nuksaa?n|amt|upi|gpay|google ?pay|phone ?pe|paytm|bhim|zero|loss(?:es)?|shortfall|offers?|deals?|rewards?|deduct\w*|jeb|gh?a+ta|pa+i pa+i|bha+v|vou?ch?e?r\w*|comp[ae]?n?sa?t\w*|panam\w*|panatha\w*|kaasu\w*|kasu\w*|rubaa?i?\w*|selavu\w*|vilai\w*|kattanam\w*)\b|पैस|रुपय|रुपए|रूपए|रूपये|खर्च|किराय|भाड़|चार्ज|शुल्क|फीस|(?<![\p{L}\p{M}])दाम|कीमत|क़ीमत|(?<![\p{L}\p{M}])रेट|(?<![\p{L}\p{M}])बिल(?![\p{L}\p{M}])|राशि|रकम|भुगतान|पेमेंट|नकद|(?<![\p{L}\p{M}])कैश|सस्त|हिसाब|नुकसान|बकाया|(?<![\p{L}\p{M}])जेब|घाट[ाे]|पाई[- ]पाई|(?<![\p{L}\p{M}])भाव|ढुलाई|ऑफ़?र|यूपीआई|फ़?ोनपे|जीपे|गूगल ?पे|पेटीएम|பணம|பணத்|(?<![\p{L}\p{M}])காசு|(?<![\p{L}\p{M}])காச|ரூபா|சார்ஜ|கட்டண|விலை|செலவு|செலவ|தொகை|(?<![\p{L}\p{M}])ரேட்|பைசா|பேமெ|நஷ்ட|ஆஃபர்|ஜிபே|கூகுள் ?பே|ஃபோன்பே|போன்பே|யுபிஐ|எக்ஸ்ட்ரா|கிரெடிட்/iu,
  PHONE = /\b(?:phone|mobile|battery|charger|charging)\b|फ़?ोन|मोबाइल|बैटरी|போன|மொபைல்|பேட்டரி/iu,
  CHARGE = /\bcharge[sd]?\b|चार्ज|சார்ஜ\S*/giu;
const list = (s: string) => s.trim().split(/\s+/);
/** What a harmless sentence about the amount due and the ways to pay is made of. */
const PLAIN = new Set(
  list(`a an the this that these those it its it's i i'm we we're you you're your our my me us him her he she they them their there here is are was were be been am isn't aren't
 wasn't will would can could may might should shall must do does did done have has had not no yes yeah or and but if when whenever while then so as also too only just exact exactly full
 whole total same please pls kindly keep keeping kept ready amount due pay paying paid payable payment payments money cash card cards upi gpay google phonepe paytm bhim netbanking online
 offline link links qr code scan app apps bank transaction receipt bill invoice slip change coins coin note notes loose rs inr rupees rupee to for from of on at in by via using with
 without before after until till during between within courier rider delivery deliver delivered boy person partner driver agent executive man guy parcel package order orders item items box
 door doorstep gate home house office address hand hands over give gives given take takes taking collect collects collected bring carry accept accepts accepted need needs needed want
 wants like prefer choose use used make made complete completed open click tap press check checked checking confirm confirmed see show shows shown tell send sends sent sending share
 shared sharing resend receive received got get gets come comes came coming reach reached go goes went going tomorrow today tonight yesterday now later soon once again already yet still
 first morning afternoon evening noon monday tuesday wednesday thursday friday saturday sunday day date time slot any anytime anyone someone else mode method option options way ways both
 either which what how where who why much many one two fine ok okay alright good great sure welcome thanks thank sorry sir madam ma'am maam ji hi hello dear wrong right correct pending
 failed success successful through working works problem issue error status update updated details proof screenshot number phone mobile message sms call called whatsapp expired valid
 active minute minutes min mins hour hours hr hrs am pm as shown written printed mentioned label cod prepaid instead jagah badle price fixed set charge charges fee fees cost
 hai hain ho hoga hogi honge tha the thi hu hoon ka ke ki ko se me mein main mai par pe tak aur ya bhi hi toh agar jab tab kab kya kaise kaun kitna kitne kitni kyun kyu kahan aap aapka
 aapke aapki aapko aapne apko apka apna apne apni hum humein hamein humko mera mere meri mujhe wala wale wali bhai bhaiya ladka saman darwaza darwaze ghar paas kal aaj parso subah dopahar shaam sham
 raat baje din kripya kripa dena dene deni de dedo dijiye dijiyega dijie dein diya diye di dete deta lena lene leni le lo lijiye lijiyega lega legi leta lete liya rakhna rakhiye rakhiyega
 rakhein rakhe rakh rakho taiyar taiyaar tayyar khule khulla khula chutta chutte chhutta chhutte pura poora nakad naqad karna karne karo kar kariye kariyega karein kare kijiye kijiyega karke
 sakte sakta sakti raha rahe rahi gaya gaye gayi gya hua hui hue nahi na mat abhi baad pehle phir fir bhejna bhej bheja bheji bhejo bhejiye bhejte mila mile mil milna aaya aaye aayi aata
 aate aayega aayegi aana jata jaate jayega jayegi chalega chalegi ye yeh yahi wo woh wahi us usko unko unhe unse usse is isko inko iska ek dono koi tarika theek thik sahi galat haan han
 accha achha shukriya dhanyavaad bata batao bataiye batana dikha dikhana dikhaiye dikhao bol bolna boliye msg rupaye rupay rupaya paise paisa hota hoti hote lagta lagte lagenge bas sirf
 itna utna itne yahan wahan saath sath likha likhe chuka chuke chuki fix rate
 neenga unga ungal ungalukku naanga enga naan en avar avanga indha andha oru mattum dhaan than sari nandri vanakkam kudunga kudukanum kudukkanum kodunga kodukkanum venum vendum ah aa
 vechikonga vechukonga vachukonga vachikonga vechurunga sillarai sariyana motha panam kaasu kasu rubai rubaa rubaai pannunga panna pannanum panniten pannita kattunga kattanum anupi anuppi
 anupiruken anuppiruken veedu veetu vaasal naalaiku naalaikku innaiku inniku kaalai kaala maalai madhiyam mani neram appo eppo ippo dayavu senju illa illai iruku irukku irundha vandha varum
 varuvar varuvaar vaanga vaangikonga munnadi apram apparam moolama sollunga evlo evalavu enna epdi yaar kaila kitta varaikkum aachu aagala mudinja podhu
 है हैं हो होगा होगी होंगे था थे थी हूं हूँ का के की को से में मे मैं पर पे तक और या भी ही तो अगर जब तब कब क्या कैसे कौन कितना कितने कितनी क्यों कहां कहाँ आप आपका आपके आपकी आपको आपने अपना अपने
 अपनी हम हमें मेरा मेरे मेरी मुझे राइडर कूरियर कुरियर वाला वाले वाली भाई लड़का डिलीवरी डिलिवरी पार्सल ऑर्डर सामान दरवाजा दरवाज़ा दरवाजे दरवाज़े घर गेट पास कल आज परसों सुबह दोपहर शाम रात बजे समय टाइम
 दिन कृपया प्लीज जी सर मैडम देना देने देनी दे दो दीजिए दीजिएगा दें दिया दिए दी देते देता देती लेना लेने ले लो लीजिए लेगा लेगी लेता लेते लिया रखना रखिए रखिएगा रखें रखे रख रखो तैयार खुले खुला छुट्टा
 छुट्टे चेंज सही पूरा पूरी पूरे कुल राशि नकद कैश ऑनलाइन यूपीआई लिंक क्यूआर स्कैन ऐप पेमेंट भुगतान करना करने करो कर करिए करें कीजिए कीजिएगा करके सकते सकता सकती रहा रहे रही गया गए गई हुआ हुई हुए नहीं न ना
 मत अभी बाद पहले फिर भेजना भेज भेजा भेजी भेजो भेजिए मिला मिले मिल मिलना आया आए आई आता आते आएगा आएगी आना जाता जाते जाएगा जाएगी चलेगा चलेगी ये यह यही वो वह वही उस उसको उनको उन्हें उनसे इस इसको इसका एक
 दोनों कोई तरीका ठीक गलत हां हाँ ओके अच्छा शुक्रिया धन्यवाद चेक कन्फर्म बता बताओ बताइए बताएं बताएँ दिखा दिखाइए बोल बोलिए फोन नंबर मैसेज कॉल रुपये रुपए रुपया रूपये रूपए पैसे पैसा होता होती होते लगेंगे लगेगा बस
 सिर्फ़ सिर्फ केवल इतना यहां यहाँ वहां वहाँ साथ लिखा स्थिति अपडेट चुका चुके चुकी देय जगह बजाय बदले आपका चार्ज शुल्क पर्ची स्क्रीनशॉट फोटो जाँच जांच जाँचेगा जाँचेंगे जांचेगा दिख दिखता दिखती बिल्कुल ओटीपी पिन माँगे मांगे माँग मांग ज़्यादा ज्यादा अधिक कटे कटा कट दो बार बैंक लेखा विभाग देखें देखिए देख नाम सवाल अंदर पैकेट किसी
 pending show showing deducted debited twice double screenshot photo otp pin cvv ask asks asking never such calls caller callers fraud scam beware careful safe share account accounts team check invoice packet inside breakup same last also already directly thru through did didn't end side applies apply running notes breakdown total our any
 dikh dikha dikhta dikhti rha rhi kat kata kate gaye screenshot bhejiye forward karta karti karte otp maange maangta mat fraud sakta andar packet wahi se dekh dekho dekhein dekhna app me help section chillar poori puri usme lagaya laga kisi koi cash upi salah
 innum kaatudhu kaattudhu oru vaati thadava paarunga paathu sollaadheenga kudukaadheenga kudukkaadheenga ketta kettaa yaaraachum yaaravadhu note na ku kidaikaadhu kidaikkaadhu mudinja sariyaana rendum ok dhaan um la katiteenga kattiteenga`),
);
const PLAIN_TA =
  list(`நீங்க நீங்கள் உங்க உங்கள் நாங்க நாங்கள் எங்க எங்கள் நான் என் அவர் அவங்க இவர் இந்த அந்த ஒரு மட்டும் தான் சரி நன்றி வணக்கம் சார் மேடம் ஐயா கொடு குடு வேண்டும் வேணும் வேண்டிய ரெடி தயார் வெச்சு
 வச்சு வைத்து வைங்க வைக்க சில்லறை மொத்த தொகை பணம் பணத்த ரூபா காசு கேஷ் ரொக்க ஆன்லைன் யுபிஐ லிங்க் க்யூஆர் ஸ்கேன் ஆப் பேமெ செலுத்து செலுத்த கட்டு கட்ட அனுப்பி ரைடர் கூரியர் டெலிவரி பார்சல் ஆர்டர் வீடு வீட்டு
 வாசல் கேட் நாளை இன்னை இன்னி இன்று காலை மாலை மதிய சாயங்கால மணி நேர அப்போ எப்போ இப்போ போது தயவு செய்து செய்ய பண்ணு பண்ண பண்ணி இல்லை இல்ல இருக்கு இருந்த இருங்க வந்த வரும் வருவ வாங்க வாங்கு வாங்கி முன்னாடி
 முன்பு பிறகு அப்புறம் மூலம் மூலமா வழியா போன் நம்பர் மெசேஜ் கால் செக் உறுதி சொல்லு எவ்வளவு என்ன எப்படி யார் கையில கிட்ட வரை உடன் ஆச்சு ஆகல ஆயிடுச்சு முடிந்த முடிஞ்ச சார்ஜ கட்டண இன்னும் வரல காட்டு ஒருமுறை ஒருதடவை பாரு யாராவது யாராச்சும் ஓடிபி அதிக கேட்டா கேட்டால் குடுக்காதீங்க கொடுக்காதீ சொல்லாதீ நோட்டு இருக்காது முழு கட்டணு ஸ்கிரீன்ஷாட் டீம் பார்ப்பா`);
/** Fine after a "no": "don't pay more than ₹399", "we can't take less". */
const WITH_NO = new Set(
  list(
    `more less than extra anything any lower other different kam zyada jyada kuch kisi kisiko anyone nobody अधिक ज्यादा ज़्यादा कम कुछ किसी எதுவும் யாருக்கும் கம்மி kammi korachu yaarukkum fixed hoga hogi होगा होगी जा सकता குறைக்க குறைய`,
  ),
);
const linkWord = new RegExp(`^(?:${LINK}|${LINK_HI}|${LINK_TA})$`, 'iu');
/** Only words from the list above, so there is no room for a promise. */
function plainWords(x: string, refusing: boolean): boolean {
  const no = refusing || new RegExp(NO_BEFORE.source, 'iu').test(x) || NO_AFTER.test(x);
  return (x.toLowerCase().match(/[\p{L}\p{M}\p{N}']+/gu) ?? []).every(
    (w) =>
      /\d/.test(w) ||
      PLAIN.has(w) ||
      (/[\u0B80-\u0BFF]/.test(w) && PLAIN_TA.some((t) => w.startsWith(t))) ||
      (no && (WITH_NO.has(w) || NO_AFTER.test(w))) ||
      (refusing && (linkWord.test(w) || new RegExp(PROMISE.source, 'iu').test(w))),
  );
}

/** "Delivery charge? We will not take it." is one promise in two sentences. */
const TWO_PARTS =
  /\b(?:charges?|fees?)\b\s*[?.!,-]+\s*(?:we|i)\s+(?:will not|won'?t|do not|don'?t|shall not)\s+(?:take|charge|ask|collect)\b|(?:\b(?:charges?|fees?)\b|चार्ज|शुल्क|फीस|சார்ஜ்|கட்டணம்)\s*[?.!,-]+\s*(?:(?:that|it|wo|woh|usko|use|वो|वह|उसे|उसको|அத)\s+)?(?:forget|bhool|bhul|chhod\w*|chod\w*|भूल|छोड़|மறந்து|விடுங்க)/iu;
function refused(x: string, m: RegExpMatchArray): boolean {
  const before = x.slice(0, m.index),
    after = x.slice(m.index! + m[0].length).replace(/^[\p{L}\p{M}]+/u, ''), // the rest of the word
    later = after.match(NO_AFTER);
  return (
    [...before.matchAll(NO_BEFORE)].some((no) => linked.test(before.slice(no.index + no[0].length))) ||
    Boolean(later && linked.test(after.slice(0, later.index)))
  );
}
/** `due`: the amount the customer has to pay, the only one that may be named. */
/** "Lower Parel", "Discount Mart", "Gift City": names of places. "Lower Price" and "Free Delivery" are not. */
const PLACE =
  /\bLower\s+(?!(?:Price|Rate|Amount|Bill|Charge|Fee|Cost|COD|Total|Offer)s?\b)(?=\p{Lu}\p{Ll}+)|\b(?:Discount|Refund|Coupon|Cashback|Bonus|Gift|Free|Offer|Sale|Waiver)\s+(?=(?:\p{Lu}\p{Ll}+\s+){0,2}(?:Road|Street|Colony|Lane|Nagar|Chowk|Store|Mart|Bazaar|Bazar|Market|Mall|City|Towers?|Apartments?|Building|House|Bakery|Shop|Centre|Center|School|Church)\b)/gu;
export function moneyTalk(raw: string, due?: number): 'promise' | 'unclear' | 'ok' {
  const s = digits(spell(plain(raw.replace(PLACE, ''))));
  if ((due !== undefined && otherAmount(s, due)) || TWO_PARTS.test(s)) return 'promise';
  let unclear = false;
  for (const x of s.split(/[!?।\n;]|\.(?!\d)/)) {
    if (ASK_SELLER.test(x) && !WE_GIVE.test(x)) continue;
    const found = [...x.matchAll(PROMISE)];
    if (found.some((m) => !refused(x, m))) return 'promise';
    const amount = due === undefined ? null : strangeAmount(x, due);
    if (amount === 'promise') return amount;
    unclear ||= amount === 'unclear';
    for (const part of x.split(/,(?!\d)/)) {
      const t = (PHONE.test(part) ? part.replace(CHARGE, ' ') : part)
        .replace(/https?:\S+/giu, ' ')
        .replace(CANNOT_CHANGE, ' no ')
        .replace(SELLER_SETS, ' '); // a phone on charge costs nothing
      unclear ||= ABOUT_MONEY.test(t) && !plainWords(t, found.length > 0);
    }
  }
  return unclear ? 'unclear' : 'ok';
}
export const soundsLikePromise = (s: string, due?: number) => moneyTalk(s, due) === 'promise';

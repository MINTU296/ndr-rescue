const api = '/api/chat/' + location.pathname.split('/').pop(),
  $ = (id) => document.getElementById(id);
const T = {
  en: {
    who: 'Automated delivery assistant',
    person: 'You are chatting with our team',
    ph: 'Type a message',
    send: 'Send',
    sending: 'Sending',
    typing: 'Typing…',
    booked: (w) => `Booked: ${w}`,
    back: 'Being returned',
    pay: (a) => `To pay: ₹${a}`,
    stop: 'Stop these messages',
    sure: 'Stop all messages from us? We will not be able to help you with this delivery here.',
    closed: 'You will not get any more messages from us.',
    off: 'No connection. Trying again.',
    fail: 'Not sent. Check your connection and try again.',
  },
  hinglish: {
    who: 'Automated delivery assistant',
    person: 'Aap humari team se baat kar rahe hain',
    ph: 'Message likhein',
    send: 'Bhejein',
    sending: 'Bhej rahe hain',
    typing: 'Likh rahe hain…',
    booked: (w) => `Booked: ${w}`,
    back: 'Return ho raha hai',
    pay: (a) => `Dena hai: ₹${a}`,
    stop: 'Message band karein',
    sure: 'Kya humare saare message band kar dein? Phir hum yahan is delivery mein madad nahi kar payenge.',
    closed: 'Ab aapko humari taraf se koi message nahi aayega.',
    off: 'Connection nahi hai. Dobara koshish kar rahe hain.',
    fail: 'Message nahi gaya. Connection check karke dobara bhejein.',
  },
  hi: {
    who: 'ऑटोमेटेड डिलीवरी असिस्टेंट',
    person: 'आप हमारी टीम से बात कर रहे हैं',
    ph: 'संदेश लिखें',
    send: 'भेजें',
    sending: 'भेज रहे हैं',
    typing: 'लिख रहे हैं…',
    booked: (w) => `बुक: ${w}`,
    back: 'वापस भेजा जा रहा है',
    pay: (a) => `देय राशि: ₹${a}`,
    stop: 'संदेश बंद करें',
    sure: 'क्या हमारे सभी संदेश बंद कर दें? फिर हम यहाँ इस डिलीवरी में मदद नहीं कर पाएँगे।',
    closed: 'अब आपको हमारी ओर से कोई संदेश नहीं आएगा।',
    off: 'कनेक्शन नहीं है। दोबारा कोशिश कर रहे हैं।',
    fail: 'संदेश नहीं गया। कनेक्शन जाँचकर दोबारा भेजें।',
  },
  ta: {
    who: 'தானியங்கி டெலிவரி உதவியாளர்',
    person: 'நீங்கள் எங்கள் குழுவுடன் பேசுகிறீர்கள்',
    ph: 'செய்தியை எழுதுங்கள்',
    send: 'அனுப்பு',
    sending: 'அனுப்புகிறது',
    typing: 'எழுதுகிறது…',
    booked: (w) => `பதிவு: ${w}`,
    back: 'திருப்பி அனுப்பப்படுகிறது',
    pay: (a) => `செலுத்த வேண்டியது: ₹${a}`,
    stop: 'செய்திகளை நிறுத்து',
    sure: 'எங்கள் எல்லா செய்திகளையும் நிறுத்தவா? பிறகு இந்த டெலிவரிக்கு இங்கே உதவ முடியாது.',
    closed: 'இனி எங்களிடமிருந்து செய்திகள் வராது.',
    off: 'இணைப்பு இல்லை. மீண்டும் முயற்சிக்கிறது.',
    fail: 'செய்தி செல்லவில்லை. இணைப்பை சரிபார்த்து மீண்டும் அனுப்புங்கள்.',
  },
};
let t = T.en,
  last = '',
  busy = false;
const say = (text, bad) => {
  $('note').textContent = text;
  $('note').className = bad ? 'bad' : '';
};
/** Payment links must be tappable. Only https links, and always as text we built ourselves. */
const linked = (s) =>
  s
    .split(/(https:\/\/[^\s]+)/)
    .map((x, i) =>
      i % 2 ? Object.assign(document.createElement('a'), { href: x, textContent: x, target: '_blank', rel: 'noopener noreferrer' }) : x,
    );
const bubble = (m) => {
  const d = document.createElement('div');
  d.className = 'msg' + (m.from === 'me' ? ' me' : '') + (m.sending ? ' sending' : '');
  d.append(...(m.from === 'me' ? [m.text] : linked(m.text)));
  const w = document.createElement('time');
  w.textContent = m.sending ? t.sending : new Date(m.at).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
  d.append(w);
  return d;
};
async function load() {
  let r, b;
  try {
    r = await fetch(api);
    b = await r.json();
  } catch {
    if (!busy) say(t.off, true);
    return;
  }
  if (!r.ok) {
    if (r.status === 404) {
      $('form').hidden = $('stop').hidden = true;
      $('chips').replaceChildren();
    }
    say(b.error, true);
    return;
  }
  if (busy) return; // the answer being waited for redraws everything
  t = T[b.lang] ?? T.en;
  document.documentElement.lang = b.lang === 'hinglish' ? 'hi-Latn' : b.lang;
  if ($('note').textContent === T.en.off || $('note').textContent === t.off || b.closed) say(b.closed ? t.closed : '');
  $('brand').textContent = `${b.brand} delivery`;
  $('who').textContent = b.person ? t.person : t.who;
  document.title = `${b.brand} delivery`;
  $('order').hidden = false;
  $('item').textContent = b.order.item;
  $('state').textContent = b.order.returning
    ? t.back
    : b.order.booked
      ? t.booked(b.order.booked)
      : t.pay(Number(b.order.amount).toLocaleString('en-IN'));
  $('text').placeholder = t.ph;
  $('form').querySelector('button').textContent = t.send;
  $('stop').textContent = t.stop;
  $('stop').hidden = $('form').hidden = b.closed;
  const sig = JSON.stringify([b.messages.at(-1)?.id, b.chips, b.lang]);
  if (sig === last) return;
  last = sig;
  $('log').replaceChildren(...b.messages.map(bubble));
  $('chips').replaceChildren(
    ...b.chips.map((c) => {
      const x = document.createElement('button');
      x.type = 'button';
      x.textContent = c;
      x.onclick = () => send(c);
      return x;
    }),
  );
  const m = $('log').lastElementChild;
  if (m) $('log').scrollTop = m.offsetTop - $('log').offsetTop - 12; // the start of the newest message, or the bottom if it fits
}
async function send(text, typed) {
  if (!text || busy) return;
  busy = true;
  $('chips').replaceChildren();
  $('log').append(bubble({ from: 'me', text, sending: true }));
  $('log').scrollTop = 1e9;
  say(t.typing);
  let err = '';
  try {
    const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) });
    if (!r.ok) err = (await r.json()).error;
  } catch {
    err = t.fail;
  }
  busy = false;
  last = '';
  say('');
  await load();
  if (err) {
    say(err, true);
    if (typed && !$('text').value) $('text').value = text;
  }
}
$('form').addEventListener('submit', (e) => {
  e.preventDefault();
  if (busy) return;
  const text = $('text').value.trim();
  if (!text) return;
  $('text').value = '';
  send(text, true);
  $('text').focus();
});
$('text').addEventListener('keydown', (e) => {
  if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
    e.preventDefault();
    $('form').requestSubmit();
  }
});
$('stop').onclick = () => {
  if (confirm(t.sure)) send('STOP');
};
load();
setInterval(() => {
  if (!document.hidden) load();
}, 3000);
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) load();
});

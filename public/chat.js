const api = '/api/chat/' + location.pathname.split('/').pop();
const $ = (id) => document.getElementById(id);
let last = -1, busy = false;
const bubble = (m) => {
  const d = document.createElement('div'); d.className = 'msg' + (m.from === 'me' ? ' me' : '') + (m.sending ? ' sending' : ''); d.textContent = m.text;
  const t = document.createElement('time'); t.textContent = m.sending ? 'Sending' : new Date(m.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }); d.append(t); return d;
};
async function load() {
  const r = await fetch(api).catch(() => null);
  if (!r) return void ($('note').textContent = 'No connection. Trying again.');
  const b = await r.json();
  if (!r.ok) { $('note').textContent = b.error; $('form').hidden = true; return; }
  if (!busy) $('note').textContent = b.closed ? 'You have opted out. We will not message you again.' : '';
  $('brand').textContent = b.brand + ' delivery';
  const id = b.messages.at(-1)?.id ?? 0;
  if (id !== last && !busy) { last = id; $('log').replaceChildren(...b.messages.map(bubble)); $('log').scrollTop = 1e9; }
}
$('form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const text = $('text').value.trim(); if (!text || busy) return;
  busy = true; $('text').value = ''; $('log').append(bubble({ from: 'me', text, sending: true })); $('log').scrollTop = 1e9; $('note').textContent = 'typing…';
  let err = '';
  try { const r = await fetch(api, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ text }) }); if (!r.ok) err = (await r.json()).error; } catch { err = 'Not sent. Check your connection and try again.'; }
  busy = false; last = -1; await load(); if (err) { $('note').textContent = err; $('text').value = text; } $('text').focus();
});
$('text').addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); $('form').requestSubmit(); } });
load(); setInterval(load, 3000);

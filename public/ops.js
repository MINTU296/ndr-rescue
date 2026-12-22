const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter((k) => k !== null && k !== undefined)); return e; };
const REASON = { CUSTOMER_NOT_REACHABLE: 'Not reachable', ADDRESS_ISSUE: 'Address issue', FUTURE_DELIVERY_REQUESTED: 'Asked for later', COD_NOT_READY: 'Cash not ready', CUSTOMER_REFUSED: 'Refused' };
const STATUS = { needs_ops: 'Needs a person', human: 'Taken over', active: 'Agent chatting', waiting_tms: 'Waiting for TMS', resolved: 'Resolved', closed: 'Closed politely', opted_out: 'Opted out' };
const LANG = { en: 'English', hi: 'Hindi', hinglish: 'Hinglish', ta: 'Tamil' }, ACTION = { reattempt: 'Book re-attempt', address: 'Correct address', prepaid: 'Switch to prepaid', rto: 'Confirm return' };
const WRITE = { reattempt: 're-attempt', address: 'address', 'payment-mode': 'prepaid switch', rto: 'return', 'opt-out': 'opt-out' };
let cur = null, tab = 'chats', listSig = '', convSig = '', tms = null;
const time = (t) => new Date(t).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
let toastT; const toast = (s) => { $('toast').textContent = s; $('toast').classList.add('on'); clearTimeout(toastT); toastT = setTimeout(() => $('toast').classList.remove('on'), 4000); };
async function api(path, method = 'GET', body) {
  const r = await fetch('/api/ops' + path, { method, headers: body ? { 'content-type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && path !== '/login') { $('app').hidden = true; $('login').hidden = false; }
  if (!r.ok) throw new Error(j.error || 'Something went wrong.');
  return j;
}
const act = async (btn, fn) => { btn.disabled = true; try { await fn(); } catch (e) { toast(e.message); } btn.disabled = false; };

const EVENTS = {
  ndr_received: (d) => `Delivery failed, attempt ${d.attempt_no}: ${d.remark}`, conversation_started: (d) => `Agent started the chat in ${LANG[d.language]}`, customer_message: () => 'Customer wrote',
  understood: (d) => { const x = [...d.flags.map((f) => f.replaceAll('_', ' ')), d.date, d.slot, d.yes && 'yes', d.no && 'no', d.address && 'address'].filter(Boolean); return `Understood: ${x.join(', ') || 'unclear'}${d.by === 'llm' ? ' (LLM)' : ''}`; },
  pincode_checked: (d) => `Pincode ${d.pincode}: ${d.serviceable ? 'we deliver there' : d.valid ? 'not serviceable' : 'not valid'}`, customer_confirmed: () => 'Customer confirmed',
  tms_write_started: (d) => `Writing ${WRITE[d.action]} to the TMS`, tms_write_retry: (d) => `TMS did not answer (${d.why}), sent again with the same key`, tms_write_done: (d) => `TMS saved the ${WRITE[d.action]}${d.date ? `: ${d.date} ${d.slot}` : ''}${d.note ? ` (${d.note})` : ''}`,
  tms_write_queued: (d) => `TMS is down, ${WRITE[d.action]} will be retried`, tms_write_rejected: (d) => `TMS rejected the ${WRITE[d.action]}: ${d.code}`, tms_write_skipped: (d) => `Not written: TMS already says ${d.tms_status}`,
  reminder_sent: () => 'Reminder sent', handed_to_ops: (d) => `Handed to the desk: ${d.why}`, resolved: (d) => `Resolved: ${WRITE[d.outcome] || d.outcome}`, closed_politely: () => 'Closed politely', opted_out: () => 'Customer opted out', not_contacted: (d) => `Not contacted: ${d.why}`,
  taken_over: () => 'A person took over', released_to_agent: () => 'Given back to the agent', ops_message: () => 'Desk wrote', ops_action: (d) => `Desk action: ${WRITE[d.action]}`,
};

async function loadMetrics() {
  const m = await api('/metrics');
  const min = m.median_minutes, items = [['Contacted', m.contacted], ['Replied', m.replied], ['Resolved', m.resolved], ['Rescued', m.rescued_pct === null ? '–' : `${m.rescued} (${m.rescued_pct.toFixed(0)}%)`], ['Returns confirmed', m.rto], ['Median time to resolve', min === null ? '–' : min < 60 ? `${Math.max(1, Math.round(min))} min` : `${(min / 60).toFixed(1)} h`],
    ['Needs a person', m.with_desk], ['Cost per rescue', m.cost_per_rescue_inr === null ? '–' : `₹${m.cost_per_rescue_inr.toFixed(2)}`], ['Not contacted yet', m.waiting]];
  $('metrics').replaceChildren(...items.map(([k, v]) => el('div', {}, el('dt', { textContent: k }), el('dd', { textContent: v }))));
  $('sync').textContent = !m.pilot.on ? 'No TMS key set, live feed is off' : m.pilot.error ? `TMS sync failing: ${m.pilot.error}` : m.pilot.last_sync ? `TMS synced ${time(m.pilot.last_sync)}` : 'Syncing with the TMS…';
  $('waiting-note').textContent = m.pilot.auto ? 'The agent works through these on its own, newest failures first.' : 'Automatic outreach is off. Start chats one by one here.';
  const s = $('f-brand'); if (s.options.length - 1 !== m.brands.length) { const v = s.value; s.replaceChildren(el('option', { value: '', textContent: 'All brands' }), ...m.brands.map((b) => el('option', { value: b, textContent: b }))); s.value = v; }
}
async function loadList() {
  const p = new URLSearchParams({ q: $('q').value }); for (const k of ['status', 'reason', 'brand', 'lang', 'channel']) p.set(k, $('f-' + k).value);
  const rows = await api('/conversations?' + p), sig = JSON.stringify(rows) + cur; if (sig === listSig) return; listSig = sig;
  $('list').replaceChildren(...(rows.length ? rows.map((c) => {
    const b = el('button', {}, el('div', { className: 'row' }, el('b', { textContent: c.customer_name }), el('span', { className: 'tag ' + c.status, textContent: STATUS[c.status] })), el('div', { className: 'snip', textContent: (c.last_role === 'customer' ? '' : 'Us: ') + (c.last_text ?? '') }),
      el('div', { className: 'meta', textContent: `${c.brand}, ${REASON[c.reason] ?? c.reason}, ${time(c.updated_at)}${c.channel === 'eval' ? ', test' : ''}` }));
    b.setAttribute('aria-current', c.id === cur); b.onclick = () => { cur = c.id; convSig = ''; tms = null; listSig = ''; loadConv(); loadList(); }; return el('li', {}, b);
  }) : [el('li', {}, el('p', { className: 'empty', textContent: 'No conversations match these filters.' }))]));
}
async function loadConv() {
  if (!cur) return;
  const c = await api('/conversations/' + cur), sig = JSON.stringify(c) + JSON.stringify(tms); if (sig === convSig) return; convSig = sig;
  const draft = $('reply')?.value ?? '', focus = document.activeElement?.id === 'reply', human = c.status === 'human', out = c.status === 'opted_out';
  const take = el('button', { className: human ? '' : 'primary', textContent: human ? 'Give back to agent' : 'Take over', hidden: out }); take.onclick = () => act(take, async () => { await api(`/conversations/${cur}/${human ? 'release' : 'takeover'}`, 'POST', {}); refresh(); });
  const log = el('div', { className: 'log' }, ...c.messages.map((m) => el('div', { className: 'msg ' + m.role }, m.text, el('small', { textContent: `${{ customer: 'Customer', agent: 'Agent', ops: 'Desk' }[m.role]}, ${time(m.at)}` }))));
  const kids = [el('div', { className: 'bar' }, el('div', { className: 'grow' }, el('b', { textContent: c.customer.name }), el('div', { className: 'meta', textContent: `${c.awb}, ${LANG[c.lang]}` })), el('span', { className: 'tag ' + c.status, textContent: STATUS[c.status] }), take)];
  if (c.needs_ops) kids.push(el('p', { className: 'why', textContent: `Why it is here: ${c.needs_ops}` }));
  kids.push(log);
  if (human) {
    const t = el('textarea', { id: 'reply', rows: 2, value: draft, placeholder: 'Write to the customer' }), b = el('button', { className: 'primary', textContent: 'Send' });
    t.setAttribute('aria-label', 'Write to the customer');
    b.onclick = () => act(b, async () => { await api(`/conversations/${cur}/message`, 'POST', { text: t.value }); t.value = ''; await loadConv(); }); kids.push(el('div', { className: 'compose' }, t, b));
  }
  $('conv').replaceChildren(...kids); log.scrollTop = 1e9; if (focus) $('reply')?.focus();

  const a = c.address, days = [0, 1, 2, 3].map((o) => new Date(Date.now() + 5.5 * 36e5 + o * 864e5).toISOString().slice(0, 10)).filter((d) => new Date(d).getUTCDay() !== 0);
  const date = el('select', {}, ...days.map((d) => el('option', { value: d, textContent: d }))), slot = el('select', {}, ...['morning', 'afternoon', 'evening'].map((s) => el('option', { value: s, textContent: s }))); date.setAttribute('aria-label', 'Day'); slot.setAttribute('aria-label', 'Time');
  const go = async (b) => { const r = await api(`/conversations/${cur}/action`, 'POST', b); toast({ done: 'Saved in the TMS.', queued: 'The TMS is down. It will be retried.', conflict: 'Not saved: the TMS already has something else for this shipment.' }[r.result] ?? `Not saved: ${r.result}`); refresh(); };
  const book = el('button', { textContent: 'Book re-attempt' }); book.onclick = () => act(book, () => go({ action: 'reattempt', date: date.value, slot: slot.value }));
  const rto = el('button', { textContent: 'Confirm return' }); rto.onclick = () => { if (confirm('Return this order to the seller?')) act(rto, () => go({ action: 'rto' })); };
  const chk = el('button', { textContent: 'Check TMS now' }); chk.onclick = () => act(chk, async () => { tms = await api(`/conversations/${cur}/tms`); convSig = ''; await loadConv(); });
  $('side').replaceChildren(...[el('h2', { textContent: `${c.brand}: ${REASON[c.reason] ?? c.reason}` }), el('p', { textContent: c.items.map((i) => i.name).join(', ') + `, ₹${c.amount}` }), el('p', { className: 'meta', textContent: `Phone ${c.customer.phone}` }), el('p', { className: 'meta', textContent: `Address at first attempt: ${a.line1}, ${a.city} ${a.pincode}` }),
    c.channel === 'web' ? el('p', {}, el('a', { href: c.chat_url, target: '_blank', rel: 'noopener', textContent: 'Open the customer’s chat' })) : null,
    ...(out ? [] : [el('h3', { textContent: 'Do it yourself' }), el('div', { className: 'act' }, date, slot, book, rto)]),
    el('h3', { textContent: 'TMS' }), tms ? el('p', { textContent: `${tms.status}${tms.next_attempt ? `, ${tms.next_attempt.date} ${tms.next_attempt.slot}` : ''}, ${tms.payment_mode}. Address: ${tms.address.line1}, ${tms.address.pincode}` }) : null, chk,
    el('h3', { textContent: 'Timeline' }), el('ol', { className: 'tl' }, ...c.timeline.toReversed().map((e) => el('li', {}, (EVENTS[e.type] ?? (() => e.type))(e.detail), el('div', { className: 'meta', textContent: time(e.at) }))))].filter(Boolean));
}
async function loadWaiting() {
  const rows = await api('/waiting?q=' + encodeURIComponent($('wq').value));
  $('waiting-rows').replaceChildren(...rows.map((r) => { const b = el('button', { textContent: 'Start chat' }); b.onclick = () => act(b, async () => { const c = await api('/contact/' + r.awb, 'POST', {}); cur = c.id; show('chats'); }); return el('tr', {}, ...[r.awb, r.customer_name, r.brand, REASON[r.reason] ?? r.reason, time(r.attempted_at)].map((t) => el('td', { textContent: t })), el('td', {}, b)); }));
}
async function loadBrands() {
  const all = await api('/brands');
  $('brand-rows').replaceChildren(...Object.entries(all).map(([name, b]) => {
    const tone = el('select', {}, ...['formal', 'friendly'].map((t) => el('option', { value: t, textContent: t, selected: t === b.tone }))); tone.setAttribute('aria-label', `Tone for ${name}`);
    const boxes = (o, on) => Object.entries(o).map(([v, t]) => el('label', {}, el('input', { type: 'checkbox', value: v, checked: on.includes(v) }), t));
    const l = el('td', {}, ...boxes(LANG, b.languages)), a = el('td', {}, ...boxes(ACTION, b.actions)), s = el('button', { textContent: 'Save' }), vals = (n) => [...n.querySelectorAll('input:checked')].map((x) => x.value);
    s.onclick = () => act(s, async () => { await api('/brands/' + encodeURIComponent(name), 'PUT', { tone: tone.value, languages: vals(l), actions: vals(a) }); toast(`Saved ${name}.`); });
    return el('tr', {}, el('td', { textContent: name }), el('td', {}, tone), l, a, el('td', {}, s));
  }));
}
function show(t) { tab = t; for (const id of ['chats', 'waiting', 'brands']) $(id).hidden = id !== t; document.querySelectorAll('nav button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.tab === t)); listSig = convSig = ''; refresh(); if (t === 'brands') loadBrands().catch((e) => toast(e.message)); if (t === 'waiting') loadWaiting().catch((e) => toast(e.message)); }
async function refresh() { try { await loadMetrics(); if (tab === 'chats') { await loadList(); await loadConv(); } } catch (e) { if (!$('app').hidden) toast(e.message); } }
document.querySelectorAll('nav button').forEach((b) => (b.onclick = () => show(b.dataset.tab)));
for (const id of ['f-status', 'f-reason', 'f-brand', 'f-lang', 'f-channel']) $(id).onchange = () => loadList();
$('q').oninput = () => loadList(); $('wq').oninput = () => loadWaiting();
$('login').onsubmit = async (e) => { e.preventDefault(); try { await api('/login', 'POST', { password: $('pw').value }); $('pw').value = ''; boot(); } catch (x) { $('login-err').textContent = x.message; } };
async function boot() { try { await loadMetrics(); $('login').hidden = true; $('app').hidden = false; refresh(); } catch { $('login').hidden = false; } }
boot(); setInterval(() => { if (!$('app').hidden && !document.hidden) refresh(); }, 3000);

import { createHmac, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { fileURLToPath } from 'node:url';
import { BrandSchema, brandConfig, saveBrand } from '../brands.ts';
import { config } from '../config.ts';
import { all, get, loadNdr, run, saveTenant, upsertShipment } from '../db.ts';
import { handleCustomer, loadConv, messagesOf, opsMessage, opsWrite, release, startConversation, takeOver } from '../agent/engine.ts';
import { soundsLikePromise } from '../agent/templates.ts';
import { clientFor, withLock } from '../agent/writeback.ts';
import { log } from '../log.ts';
import { contact, onWebhook, pilot, webhookSecret } from '../orchestrator.ts';
import { TmsClient, TmsError } from '../tms/client.ts';
import { metrics } from './metrics.ts';

const pub = fileURLToPath(new URL('../../public/', import.meta.url));
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const eq = (a: string, b: string) => { const x = createHmac('sha256', 'cmp').update(a).digest(), y = createHmac('sha256', 'cmp').update(b).digest(); return timingSafeEqual(x, y); };
const maskPhone = (p: string) => p.replace(/\d(?=\d{4})/g, '•');

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', 1);
  app.use(express.json({ limit: '32kb' }));
  app.use((_q, r, next) => {
    r.set({ 'x-content-type-options': 'nosniff', 'x-frame-options': 'DENY', 'referrer-policy': 'no-referrer', 'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:" });
    next();
  });
  app.get('/healthz', (_q, r) => { get('SELECT 1 AS ok'); r.json({ ok: true, eval_hooks: config.evalHooks, llm: config.llmEnabled }); });

  // ---------- Automated test hooks (EVAL_HOOKS=1) ----------
  if (config.evalHooks) {
    app.post('/api/eval/conversations', async (q, r) => {
      const awb = str(q.body?.awb).trim(), key = str(q.body?.tms_api_key).trim();
      if (!awb || !key) return void r.status(400).json({ error: 'awb and tms_api_key are required' });
      const tms = new TmsClient(key);
      const conv = await withLock(`start:${tms.keyHash}:${awb}`, async () => {
        const ndr = await tms.getNdr(awb);
        if (!ndr) return null;
        saveTenant(tms.keyHash, key);
        upsertShipment(tms.keyHash, ndr);
        run(`UPDATE shipments SET outreach='contacted' WHERE tenant=? AND awb=?`, tms.keyHash, awb);
        // A repeated start (client retry) returns the untouched conversation instead of greeting twice.
        const open = get(`SELECT id FROM conversations WHERE tenant=? AND awb=? AND status='active' AND last_customer_at IS NULL ORDER BY created_at DESC LIMIT 1`, tms.keyHash, awb);
        if (open) return loadConv(open.id);
        return startConversation(tms.keyHash, ndr, 'eval', await tms.getShipment(awb));
      });
      if (!conv) return void r.status(404).json({ error: 'no NDR for this awb' });
      r.json({ conversation_id: conv.id, messages: messagesOf(conv.id).filter((m) => m.role === 'agent').map((m) => ({ text: m.text })) });
    });
    app.post('/api/eval/conversations/:id/messages', async (q, r) => {
      const c = loadConv(q.params.id);
      if (!c || c.channel !== 'eval') return void r.status(404).json({ error: 'no such conversation' });
      const text = str(q.body?.text);
      if (!text.trim()) return void r.status(400).json({ error: 'text is required' });
      r.json({ messages: (await handleCustomer(c.id, text)).map((t) => ({ text: t })) });
    });
  }

  // ---------- Customer chat ----------
  const chatHits = new Map<string, number[]>();
  const byToken = (q: Request, r: Response) => {
    const c = get('SELECT id FROM conversations WHERE token = ?', str(q.params.token));
    if (!c) { r.status(404).json({ error: 'This chat link is not valid.' }); return null; }
    return loadConv(c.id)!;
  };
  app.get('/c/:token', (_q, r) => r.sendFile('chat.html', { root: pub }));
  app.get('/api/chat/:token', (q, r) => {
    const c = byToken(q, r);
    if (c) r.json({ brand: c.brand, closed: c.status === 'opted_out', messages: messagesOf(c.id).map((m) => ({ id: m.id, from: m.role === 'customer' ? 'me' : 'them', text: m.text, at: m.at })) });
  });
  app.post('/api/chat/:token', async (q, r) => {
    const c = byToken(q, r);
    if (!c) return;
    const now = Date.now(), h = (chatHits.get(c.id) ?? []).filter((t) => now - t < 60_000);
    if (h.length >= 20) return void r.status(429).json({ error: 'Too many messages. Please wait a minute.' });
    chatHits.set(c.id, [...h, now]);
    const text = str(q.body?.text).trim();
    if (!text) return void r.status(400).json({ error: 'Write a message first.' });
    await handleCustomer(c.id, text);
    r.json({ ok: true });
  });

  // ---------- TMS webhook ----------
  app.post('/webhooks/tms/:secret', (q, r) => {
    if (!eq(str(q.params.secret), webhookSecret())) return void r.status(404).end();
    const b = q.body ?? {};
    const awb = str(b.awb) || str(b.data?.awb) || str(b.ndr?.awb) || null;
    r.status(202).end();
    void onWebhook(awb).catch((e) => log.warn('webhook_failed', { why: e.message }));
  });

  // ---------- Ops console ----------
  const session = () => createHmac('sha256', config.appSecret).update(`ops:${config.opsPassword}:${new Date().toISOString().slice(0, 10)}`).digest('hex');
  let fails: number[] = [];
  app.get('/', (_q, r) => r.redirect('/ops'));
  app.get('/ops', (_q, r) => r.sendFile('ops.html', { root: pub }));
  app.use('/static', express.static(pub, { index: false }));
  app.post('/api/ops/login', (q, r) => {
    fails = fails.filter((t) => Date.now() - t < 60_000);
    if (fails.length >= 10) return void r.status(429).json({ error: 'Too many attempts. Wait a minute.' });
    if (!eq(str(q.body?.password), config.opsPassword)) { fails.push(Date.now()); return void r.status(401).json({ error: 'Wrong password.' }); }
    r.cookie('ops', session(), { httpOnly: true, sameSite: 'strict', secure: q.secure, maxAge: 24 * 3600_000 }).json({ ok: true });
  });
  const ops = express.Router();
  ops.use((q, r, next) => {
    const m = /(?:^|;\s*)ops=([a-f0-9]+)/.exec(q.headers.cookie ?? '');
    if (!m || !eq(m[1]!, session())) return void r.status(401).json({ error: 'Please sign in.' });
    next();
  });
  ops.get('/metrics', (_q, r) => r.json({ ...metrics(), pilot: { on: Boolean(pilot.tenant), auto: config.autoOutreach, last_sync: pilot.lastSync, error: pilot.lastError }, brands: all('SELECT DISTINCT brand FROM shipments ORDER BY brand').map((b) => b.brand) }));
  ops.get('/conversations', (q, r) => {
    const w: string[] = [], p: unknown[] = [];
    for (const k of ['status', 'reason', 'brand', 'lang', 'channel'] as const) { const v = str(q.query[k]); if (v) { w.push(`c.${k} = ?`); p.push(v); } }
    const s = str(q.query.q).trim();
    if (s) { w.push('(c.awb LIKE ? OR s.customer_name LIKE ?)'); p.push(`%${s}%`, `%${s}%`); }
    r.json(all(`SELECT c.id, c.awb, c.brand, c.reason, c.status, c.lang, c.channel, c.outcome, c.needs_ops, c.updated_at, c.contacted_at, c.resolved_at, s.customer_name,
      (SELECT text FROM messages m WHERE m.conv = c.id ORDER BY m.id DESC LIMIT 1) AS last_text, (SELECT role FROM messages m WHERE m.conv = c.id ORDER BY m.id DESC LIMIT 1) AS last_role
      FROM conversations c JOIN shipments s ON s.tenant = c.tenant AND s.awb = c.awb ${w.length ? 'WHERE ' + w.join(' AND ') : ''}
      ORDER BY c.status = 'needs_ops' DESC, c.updated_at DESC LIMIT 200`, ...p));
  });
  ops.get('/waiting', (q, r) => {
    const s = `%${str(q.query.q).trim()}%`;
    r.json(all(`SELECT awb, brand, reason, customer_name, attempted_at FROM shipments WHERE tenant=? AND outreach='pending' AND (awb LIKE ? OR customer_name LIKE ?) ORDER BY attempted_at DESC LIMIT 50`, pilot.tenant, s, s));
  });
  ops.post('/contact/:awb', async (q, r) => {
    const c = await contact(pilot.tenant, str(q.params.awb));
    if (!c) return void r.status(409).json({ error: 'Not contacted: opted out, already booked, or already in a chat.' });
    r.json({ id: c.id });
  });
  const conv = (q: Request, r: Response) => { const c = loadConv(str(q.params.id)); if (!c) r.status(404).json({ error: 'Not found' }); return c; };
  ops.get('/conversations/:id', (q, r) => {
    const c = conv(q, r); if (!c) return;
    const n = loadNdr(c.tenant, c.awb)!;
    r.json({
      id: c.id, awb: c.awb, brand: c.brand, reason: c.reason, status: c.status, lang: c.lang, outcome: c.outcome, needs_ops: c.needs_ops, channel: c.channel, booked: c.st.booked, chat_url: `/c/${c.token}`,
      customer: { name: n.customer.name, phone: maskPhone(n.customer.phone) }, address: n.address, amount: n.cod_amount, items: n.items, remark: n.courier_remark, attempt_no: n.attempt_no,
      messages: messagesOf(c.id), timeline: all('SELECT at, type, detail FROM events WHERE tenant=? AND awb=? ORDER BY id', c.tenant, c.awb).map((e) => ({ ...e, detail: JSON.parse(e.detail) })),
    });
  });
  ops.get('/conversations/:id/tms', async (q, r) => { const c = conv(q, r); if (c) r.json(await clientFor(c.tenant).getShipment(c.awb)); });
  ops.post('/conversations/:id/takeover', async (q, r) => { const c = conv(q, r); if (!c) return; await takeOver(c.id); r.json({ ok: true }); });
  ops.post('/conversations/:id/release', async (q, r) => { const c = conv(q, r); if (!c) return; await release(c.id); r.json({ ok: true }); });
  ops.post('/conversations/:id/message', async (q, r) => {
    const c = conv(q, r); if (!c) return;
    const text = str(q.body?.text).trim().slice(0, 2000);
    if (!text) return void r.status(400).json({ error: 'Write a message first.' });
    if (soundsLikePromise(text)) return void r.status(422).json({ error: 'Not sent. We cannot promise refunds, discounts or free delivery.' });
    await opsMessage(c.id, text); r.json({ ok: true });
  });
  ops.post('/conversations/:id/action', async (q, r) => {
    const c = conv(q, r); if (!c) return;
    const { action, date, slot } = q.body ?? {};
    if (action === 'reattempt' && /^\d{4}-\d\d-\d\d$/.test(str(date)) && ['morning', 'afternoon', 'evening'].includes(slot)) return void r.json({ result: await opsWrite(c.id, 'reattempt', { date, slot, note: 'Booked by the NDR desk.' }) });
    if (action === 'rto') return void r.json({ result: await opsWrite(c.id, 'rto', { reason: 'Confirmed by the NDR desk' }) });
    r.status(400).json({ error: 'Pick a valid date and time.' });
  });
  ops.get('/brands', (_q, r) => r.json(Object.fromEntries(all('SELECT DISTINCT brand FROM shipments ORDER BY brand').map((b) => [b.brand, brandConfig(b.brand)]))));
  ops.put('/brands/:name', (q, r) => {
    const v = BrandSchema.safeParse(q.body);
    if (!v.success) return void r.status(400).json({ error: 'Keep at least one language.' });
    saveBrand(str(q.params.name), v.data); r.json({ ok: true });
  });
  app.use('/api/ops', ops);

  app.use('/api', (_q, r) => { r.status(404).json({ error: 'Not found' }); });
  app.use((e: any, q: Request, r: Response, _n: NextFunction) => {
    if (r.headersSent) return;
    if (e?.type === 'entity.parse.failed') return void r.status(400).json({ error: 'invalid JSON' });
    log.error('request_failed', { path: q.path.replace(/\/c\/.*/, '/c/…'), why: e?.message });
    if (e instanceof TmsError) return void r.status(e.status === 401 ? 401 : 503).json({ error: e.status === 401 ? 'the TMS rejected this key' : 'the TMS is not responding, try again' });
    r.status(e?.message === 'Take over the conversation first' || e?.message === 'Customer opted out' ? 409 : 500).json({ error: e?.message === 'Take over the conversation first' || e?.message === 'Customer opted out' ? e.message : 'Something went wrong.' });
  });
  return app;
}

import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import express, { type NextFunction, type Request, type Response } from 'express';
import { fileURLToPath } from 'node:url';
import { BrandSchema, brandConfig, saveBrand } from '../brands.ts';
import { config } from '../config.ts';
import { addEvent, all, get, loadNdr, paused, phoneHash, run, saveTenant, setting, upsertShipment } from '../db.ts';
import { chips } from '../agent/chips.ts';
import {
  addressOf,
  checkTms,
  clock,
  closeChat,
  type Conv,
  DeskError,
  fit,
  handleCustomer,
  loadConv,
  markChecked,
  messagesOf,
  mustHave,
  opsMessage,
  opsOptOut,
  opsWrite,
  release,
  saysStop,
  startConversation,
  stopWrites,
  takeOver,
} from '../agent/engine.ts';
import { moneyTalk } from '../agent/promises.ts';
import { day, days, say, when } from '../agent/templates.ts';
import { clientFor, waiting, within, withLock } from '../agent/writeback.ts';
import { log } from '../log.ts';
import { checkDate, isoDay, openDays } from '../nlu/when.ts';
import { contact, isQuiet, onWebhook, outreachOn, pilot, setOutreach, setPaused, webhookSecret } from '../orchestrator.ts';
import { TmsClient, TmsError, type Ndr, type Slot } from '../tms/client.ts';
import { callInfo, callsOff, endCall, onTurn, startCall } from '../voice/calls.ts';
import { hold } from '../voice/script.ts';
import { fromTwilio } from '../voice/twilio.ts';
import { metrics, report, type Scope } from './metrics.ts';

const pub = fileURLToPath(new URL('../../public/', import.meta.url));
const str = (v: unknown) => (typeof v === 'string' ? v : '');
const eq = (a: string, b: string) => {
  const x = createHmac('sha256', 'cmp').update(a).digest(),
    y = createHmac('sha256', 'cmp').update(b).digest();
  return timingSafeEqual(x, y);
};
const maskPhone = (p: string) => p.replace(/\d(?=\d{4})/g, '•');
/** Whoever has one of these addresses can read the chat or call the webhook, so the logs do not get it. */
const SECRET_PATHS = /^(\/c|\/api\/chat|\/webhooks\/tms|\/webhooks\/voice)\/.*/;
/** A person at the desk waits for the TMS no longer than a customer does. */
const soon = <T>(p: Promise<T>) =>
  within(config.replyCapSec * 1000, p).catch((e) => {
    throw e instanceof TmsError || e instanceof DeskError ? e : new TmsError(0, 'SLOW', 'took too long', true);
  });

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  app.set('trust proxy', config.trustProxy);
  app.use(express.json({ limit: '32kb' }));
  app.use((_q, r, next) => {
    r.set({
      'x-content-type-options': 'nosniff',
      'x-frame-options': 'DENY',
      'referrer-policy': 'no-referrer',
      'content-security-policy': "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:",
    });
    next();
  });
  app.get('/healthz', (_q, r) => {
    get('SELECT 1 AS ok');
    r.json({ ok: true, eval_hooks: config.evalHooks, llm: config.llmEnabled });
  });

  // ---------- Automated test hooks (EVAL_HOOKS=1) ----------
  if (config.evalHooks) {
    /** The last message each test customer has been given. What came in between two calls (a late "your delivery is booked") goes with the next answer. */
    const shown = new Map<string, number>();
    app.post('/api/eval/conversations', async (q, r) => {
      const awb = str(q.body?.awb).trim(),
        key = str(q.body?.tms_api_key).trim();
      if (!awb || !key) return void r.status(400).json({ error: 'awb and tms_api_key are required' });
      const tms = new TmsClient(key);
      const conv = await withLock(`start:${tms.keyHash}:${awb}`, async () => {
        const ndr = await tms.getNdr(awb);
        if (!ndr) return null;
        saveTenant(tms.keyHash, key);
        upsertShipment(tms.keyHash, ndr);
        run(`UPDATE shipments SET outreach='contacted' WHERE tenant=? AND awb=?`, tms.keyHash, awb);
        // A repeated start (client retry) returns the untouched conversation instead of greeting twice.
        const open = get(
          `SELECT id FROM conversations WHERE tenant=? AND awb=? AND status='active' AND last_customer_at IS NULL ORDER BY created_at DESC LIMIT 1`,
          tms.keyHash,
          awb,
        );
        if (open) return loadConv(open.id);
        return startConversation(tms.keyHash, ndr, 'eval', await tms.getShipment(awb));
      });
      if (!conv) return void r.status(404).json({ error: 'no NDR for this awb' });
      const messages = messagesOf(conv.id);
      shown.set(conv.id, messages.at(-1)?.id ?? 0);
      r.json({ conversation_id: conv.id, messages: messages.filter((m) => m.role === 'agent').map((m) => ({ text: m.text })) });
    });
    app.post('/api/eval/conversations/:id/messages', async (q, r) => {
      const c = loadConv(q.params.id);
      if (!c || c.channel !== 'eval') return void r.status(404).json({ error: 'no such conversation' });
      const text = str(q.body?.text);
      if (!text.trim()) return void r.status(400).json({ error: 'text is required' });
      const replies = await handleCustomer(c.id, text),
        messages = messagesOf(c.id),
        from = shown.get(c.id);
      shown.set(c.id, messages.at(-1)!.id);
      r.json({
        messages: (from === undefined ? replies : messages.filter((m) => m.id > from && m.role !== 'customer').map((m) => m.text)).map((t) => ({
          text: t,
        })),
      });
    });
  }

  // ---------- Customer chat ----------
  const chatHits = new Map<string, number[]>();
  const byToken = (q: Request, r: Response) => {
    const c = get('SELECT id FROM conversations WHERE token = ?', str(q.params.token));
    if (!c) {
      r.status(404).json({ error: 'This chat link is not valid.' });
      return null;
    }
    const conv = loadConv(c.id)!;
    if (conv.outcome !== 'superseded' && conv.outcome !== 'failed_again') return conv;
    // The parcel failed again and has a new chat. The customer's old link keeps working and opens that one.
    const next = get(
      `SELECT id FROM conversations WHERE tenant=? AND awb=? AND channel='web' ORDER BY created_at DESC, rowid DESC LIMIT 1`,
      conv.tenant,
      conv.awb,
    );
    return loadConv(next!.id)!;
  };
  app.get('/c/:token', (_q, r) => r.sendFile('chat.html', { root: pub }));
  app.get('/api/chat/:token', (q, r) => {
    const c = byToken(q, r);
    if (!c) return;
    const n = loadNdr(c.tenant, c.awb)!,
      b = c.st.booked;
    r.json({
      brand: c.brand,
      closed: c.status === 'opted_out',
      lang: c.lang,
      chips: chips(c, clock.now()),
      person: c.status === 'human',
      order: {
        item: n.items.map((i) => i.name).join(', '),
        amount: n.cod_amount,
        booked: b ? when(c.lang, b.date, b.slot) : null,
        returning: c.st.rtoDone,
      },
      messages: messagesOf(c.id).map((m) => ({ id: m.id, from: m.role === 'customer' ? 'me' : 'them', text: m.text, at: m.at })),
    });
  });
  app.post('/api/chat/:token', async (q, r) => {
    const c = byToken(q, r);
    if (!c) return;
    const now = Date.now(),
      h = (chatHits.get(c.id) ?? []).filter((t) => now - t < 60_000);
    if (h.length >= 20 && (c.status === 'opted_out' || !saysStop(str(q.body?.text))))
      return void r.status(429).json({ error: 'Too many messages. Please wait a minute.' });
    if (chatHits.size > 5000) for (const [k, t] of chatHits) if (now - t.at(-1)! > 60_000) chatHits.delete(k);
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

  // ---------- Phone calls: Twilio asks what to say next ----------
  const calls = express.Router();
  calls.use(express.urlencoded({ extended: false, limit: '32kb' }), (q, r, next) => {
    if (callsOff()) return void r.status(404).end();
    if (!fromTwilio(config.publicUrl + q.originalUrl, q.body ?? {}, str(q.headers['x-twilio-signature']))) {
      log.warn('call_request_refused', { why: 'the signature does not match PUBLIC_URL and TWILIO_AUTH_TOKEN' });
      return void r.status(403).end();
    }
    next();
  });
  calls.post('/:id/status', async (q, r) => {
    await endCall(str(q.params.id), str(q.body?.CallStatus), Number(str(q.body?.CallDuration)) || 0);
    r.status(204).end();
  });
  calls.post('/:id/:turn', async (q, r) => {
    const id = str(q.params.id),
      turn = Number(str(q.params.turn));
    if (!Number.isInteger(turn) || turn < 0) return void r.status(404).end();
    const work = onTurn(id, turn, str(q.body?.Digits), str(q.body?.CallSid));
    work.catch((e) => log.error('call_step_failed', { why: e.message }));
    // Twilio drops the call when we are slow, so after 4 seconds it is asked to come back for the answer.
    let xml: string | null;
    try {
      xml = await within(4000, work);
    } catch {
      xml = hold(config.publicUrl + q.originalUrl);
    }
    if (xml === null) return void r.status(404).end();
    r.type('text/xml').send(xml);
  });
  app.use('/webhooks/voice', calls);

  // ---------- Ops console ----------
  // The cookie holds a random token and the database its hash. Signing out deletes the row, and a new OPS_PASSWORD ends every session.
  const secret = (s: string) => createHmac('sha256', config.appSecret).update(s).digest('hex'),
    DAY = 24 * 3600_000;
  const tokenOf = (q: Request) => /(?:^|;\s*)ops=([a-f0-9]{64})(?:;|$)/.exec(q.headers.cookie ?? '')?.[1] ?? '';
  const sessionOf = (q: Request) =>
    get<{ name: string }>(
      'SELECT name FROM sessions WHERE id = ? AND password = ? AND expires_at > ?',
      secret(`session:${tokenOf(q)}`),
      secret(`ops:${config.opsPassword}`),
      Date.now(),
    );
  const fails = new Map<string, number[]>(); // per address, so one attacker cannot lock the desk out
  app.get('/', (_q, r) => r.redirect('/ops'));
  app.get('/ops', (_q, r) => r.sendFile('ops.html', { root: pub }));
  app.use('/static', express.static(pub, { index: false }));
  app.post('/api/ops/login', (q, r) => {
    const now = Date.now(),
      ip = q.ip ?? '';
    for (const [k, t] of fails) if (now - t.at(-1)! > 60_000) fails.delete(k);
    const mine = (fails.get(ip) ?? []).filter((t) => now - t < 60_000);
    if (mine.length >= 10) return void r.status(429).json({ error: 'Too many attempts. Wait a minute.' });
    if (!eq(str(q.body?.password), config.opsPassword)) {
      fails.set(ip, [...mine, now]);
      return void r.status(401).json({ error: 'Wrong password.' });
    }
    const token = randomBytes(32).toString('hex'),
      name = str(q.body?.name)
        .replace(/[^\p{L}\p{M}\p{N} .'-]/gu, '')
        .trim()
        .slice(0, 30);
    run('DELETE FROM sessions WHERE expires_at < ?', now);
    run('INSERT INTO sessions VALUES (?,?,?,?)', secret(`session:${token}`), name, secret(`ops:${config.opsPassword}`), now + DAY);
    r.cookie('ops', token, { httpOnly: true, sameSite: 'strict', secure: q.secure, maxAge: DAY }).json({ ok: true });
  });
  app.post('/api/ops/logout', (q, r) => {
    run('DELETE FROM sessions WHERE id = ?', secret(`session:${tokenOf(q)}`));
    r.clearCookie('ops').json({ ok: true });
  });
  const ops = express.Router();
  ops.use((q, r, next) => {
    const s = sessionOf(q);
    if (!s) return void r.status(401).json({ error: 'Please sign in.' });
    r.locals.who = s.name;
    next();
  });
  const scope = (q: Request): Scope => {
    const n = Number(str(q.query.days)),
      midnight = Date.parse(isoDay(clock.now()) + 'T00:00:00+05:30');
    return { since: Number.isInteger(n) && n > 0 && n <= 365 ? midnight - (n - 1) * 86400_000 : undefined, brand: str(q.query.brand) || undefined };
  };
  const who = (r: Response) => r.locals.who as string;
  ops.get('/metrics', (_q, r) =>
    r.json({
      // The newest customer who waits for this person, or for anybody: the page rings when it changes.
      ping:
        get(
          `SELECT c.id, s.customer_name AS name, ${SINCE} AS since ${FROM} WHERE c.channel = 'web' AND since IS NOT NULL AND (c.status = 'needs_ops' OR (c.status = 'human' AND COALESCE(c.desk, ?1) = ?1)) ORDER BY since DESC LIMIT 1`,
          who(r),
        ) ?? null,
      me: who(r),
      ...metrics({}, pilot.tenant),
      quiet: isQuiet(clock.now()),
      quiet_hours: [config.quietStart, config.quietEnd],
      phone: { on: !callsOff(), auto: config.autoCalls, test: config.callTestNumber.slice(-4) },
      pilot: {
        on: Boolean(pilot.tenant),
        auto: outreachOn(),
        paused: setting('paused') || null, // who paused the agent
        last_sync: pilot.lastSync,
        error: pilot.lastError,
        total: pilot.total,
        seen: get('SELECT COUNT(*) AS n FROM shipments WHERE tenant = ?', pilot.tenant)!.n,
      },
      brands: all('SELECT DISTINCT brand FROM shipments ORDER BY brand').map((b) => b.brand),
    }),
  );
  ops.get('/report', (q, r) => r.json(report(scope(q), pilot.tenant)));
  ops.post('/outreach', (q, r) => {
    if (typeof q.body?.on !== 'boolean') return void r.status(400).json({ error: 'Say on or off.' });
    if (q.body.on && !pilot.tenant) return void r.status(409).json({ error: 'Set TMS_API_KEY first. Without it there is nobody to contact.' });
    setOutreach(q.body.on);
    r.json({ ok: true });
  });

  /** Stop now: the agent answers nobody, writes nothing and calls nobody until it is turned on again. */
  ops.post('/pause', (q, r) => {
    if (typeof q.body?.on !== 'boolean') return void r.status(400).json({ error: 'Say on or off.' });
    setPaused(q.body.on, who(r));
    r.json({ ok: true });
  });

  // The work queue. "desk" is what a person must handle, longest wait first. "check" is what the agent has booked and nobody has looked at.
  const VIEWS: Record<string, string> = {
    desk: "c.status IN ('needs_ops','human')",
    agent: "c.status IN ('active','waiting_tms')",
    check: "c.outcome IN ('reattempt','rto') AND c.status IN ('resolved','opted_out') AND c.checked_at IS NULL",
    done: "c.status IN ('resolved','closed','opted_out')",
  };
  /** A customer who calls the desk gives a phone number, or its last digits. */
  const byPhone = (s: string) => (/^[\d\s()+-]{10,}$/.test(s) && s.replace(/\D/g, '').length >= 10 ? phoneHash(s) : '');
  const lastDigits = (s: string) => (/^[\d\s-]{4,}$/.test(s) && s.replace(/\D/g, '').length < 10 ? '%' + s.replace(/\D/g, '') : '');
  const PHONE_END = "json_extract(s.ndr, '$.customer.phone') LIKE ?";
  const search = (q: Request, me: string): [string, unknown[]] => {
    const w = ['1=1'],
      p: unknown[] = [];
    for (const k of ['reason', 'brand', 'lang', 'channel'] as const) {
      const v = str(q.query[k]);
      if (v) {
        w.push(`c.${k} = ?`);
        p.push(v);
      }
    }
    if (q.query.mine) {
      w.push("c.status = 'human' AND c.desk = ?");
      p.push(me);
    }
    const s = str(q.query.q)
      .trim()
      .replace(/[\\%_]/g, '\\$&');
    if (s) {
      w.push(`(c.awb LIKE ? ESCAPE '\\' OR s.customer_name LIKE ? ESCAPE '\\' OR s.phone_hash = ? OR ${PHONE_END})`);
      p.push(`%${s}%`, `%${s}%`, byPhone(s), lastDigits(s));
    }
    return [w.join(' AND '), p];
  };
  const FROM = 'FROM conversations c JOIN shipments s ON s.tenant = c.tenant AND s.awb = c.awb';
  // Since when the customer has been waiting for a person. A reply from the desk stops the clock (NULL), and the customer's next message starts it again.
  const HANDED =
    "COALESCE((SELECT MAX(e.at) FROM events e WHERE e.tenant = c.tenant AND e.awb = c.awb AND e.conv = c.id AND e.type = 'handed_to_ops'), 0)";
  const REPLIED = "(SELECT MAX(m.id) FROM messages m WHERE m.conv = c.id AND m.role = 'ops')";
  const OTHER_CITY = "EXISTS (SELECT 1 FROM events e WHERE e.tenant = c.tenant AND e.awb = c.awb AND e.conv = c.id AND e.type = 'other_city')";
  const BOOKED = "json_extract(c.state, '$.booked.date')";
  /** Longest wait first for the desk. To check: a new city first, because the parcel is in the old one, then the next delivery day. */
  const ORDER: Record<string, string> = { desk: 'since IS NULL, since', check: `other_city DESC, ${BOOKED} IS NULL, ${BOOKED}` };
  const SINCE = `CASE WHEN (SELECT at FROM messages m WHERE m.id = ${REPLIED}) >= ${HANDED} THEN (SELECT MIN(m.at) FROM messages m WHERE m.conv = c.id AND m.role = 'customer' AND m.id > ${REPLIED}) ELSE COALESCE(NULLIF(${HANDED}, 0), c.updated_at) END`;
  ops.get('/conversations', (q, r) => {
    const [W, p] = search(q, who(r)),
      v = str(q.query.view),
      view = VIEWS[v] ?? '1=1';
    const counts = get(
      `SELECT COUNT(*) AS every, ${Object.entries(VIEWS)
        .map(([k, x]) => `COALESCE(SUM(${x}),0) AS "${k}"`)
        .join(', ')} ${FROM} WHERE ${W}`,
      ...p,
    );
    const limit = Math.min(2000, Math.max(1, Math.trunc(Number(str(q.query.limit))) || 200)); // the page asks for more when somebody scrolls that far
    r.json({
      counts,
      rows: all(
        `SELECT c.id, c.desk, c.awb, c.brand, c.reason, c.status, c.lang, c.channel, c.outcome, c.needs_ops, c.updated_at, s.customer_name, ${SINCE} AS since,${v === 'check' ? ` ${BOOKED} AS booked_date, json_extract(c.state, '$.booked.slot') AS booked_slot, ${OTHER_CITY} AS other_city,` : ''}
      (SELECT text FROM messages m WHERE m.conv = c.id AND m.role = 'customer' AND m.at >= ${SINCE} ORDER BY m.id DESC LIMIT 1) AS new_text,
      (SELECT text FROM messages m WHERE m.conv = c.id ORDER BY m.id DESC LIMIT 1) AS last_text, (SELECT role FROM messages m WHERE m.conv = c.id ORDER BY m.id DESC LIMIT 1) AS last_role
      ${FROM} WHERE ${W} AND ${view} ORDER BY ${ORDER[v] ?? 'c.updated_at DESC'}, c.rowid LIMIT ${limit}`,
        ...p,
      ),
    });
  });
  /** For brands and finance. No phone numbers or addresses. A leading quote stops a spreadsheet from running a cell as a formula. */
  ops.get('/export.csv', (q, r) => {
    const [W, p] = search(q, who(r)),
      cell = (v: unknown) => {
        const t = String(v ?? '');
        return '"' + (/^[=+\-@\t\r]/.test(t) ? "'" + t : t).replaceAll('"', '""') + '"';
      };
    const at = (t: number | null) => (t ? new Date(t + 5.5 * 3600_000).toISOString().slice(0, 16).replace('T', ' ') : '');
    const rows = all(
      `SELECT c.awb, c.brand, c.reason, c.lang, c.status, c.outcome, c.needs_ops, c.contacted_at, c.resolved_at, c.state, c.cost_inr, json_extract(s.ndr, '$.cod_amount') AS amount ${FROM} WHERE ${W} AND ${VIEWS[str(q.query.view)] ?? '1=1'} ORDER BY c.created_at DESC`,
      ...p,
    );
    const out = rows.map((x) => {
      const b = JSON.parse(x.state).booked;
      return [
        x.awb,
        x.brand,
        x.reason,
        x.lang,
        x.status,
        x.outcome,
        b?.date,
        b?.slot,
        x.amount,
        at(x.contacted_at),
        at(x.resolved_at),
        x.needs_ops,
        x.cost_inr.toFixed(2),
      ]
        .map(cell)
        .join(',');
    });
    r.type('text/csv')
      .attachment(`ndr-chats-${isoDay(clock.now())}.csv`)
      .send(
        '\ufeff' +
          [
            'AWB,Brand,Reason,Language,Status,Outcome,Booked date,Booked slot,Order value INR,Contacted (IST),Resolved (IST),Waiting for desk because,AI cost INR',
            ...out,
          ].join('\r\n'),
      );
  });
  ops.get('/waiting', (q, r) => {
    // "skipped": already booked, returned or opted out in the TMS when it was their turn, so the agent never wrote to them.
    const skipped = str(q.query.state) === 'skipped',
      w = ['tenant = ?', skipped ? "outreach IN ('skipped','suppressed')" : "outreach = 'pending'"],
      p: unknown[] = [pilot.tenant];
    for (const k of ['reason', 'brand'] as const) {
      const v = str(q.query[k]);
      if (v) {
        w.push(`${k} = ?`);
        p.push(v);
      }
    }
    const s = str(q.query.q)
        .trim()
        .replace(/[\\%_]/g, '\\$&'),
      W = () => w.join(' AND ');
    if (s) {
      w.push(`(awb LIKE ? ESCAPE '\\' OR customer_name LIKE ? ESCAPE '\\' OR phone_hash = ? OR ${PHONE_END.replace('s.ndr', 'ndr')})`);
      p.push(`%${s}%`, `%${s}%`, byPhone(s), lastDigits(s));
    }
    const from = Math.max(0, Math.trunc(Number(str(q.query.offset))) || 0);
    r.json({
      total: get(`SELECT COUNT(*) AS n FROM shipments WHERE ${W()}`, ...p)!.n,
      rows: all(
        `SELECT awb, brand, reason, customer_name, attempted_at, json_extract(ndr, '$.attempt_no') AS attempt_no, json_extract(ndr, '$.courier_remark') AS remark, json_extract(ndr, '$.cod_amount') AS amount, json_extract(ndr, '$.address.city') AS city${skipped ? ", (SELECT json_extract(e.detail, '$.why') FROM events e WHERE e.tenant = shipments.tenant AND e.awb = shipments.awb AND e.type = 'not_contacted' ORDER BY e.id DESC LIMIT 1) AS why" : ''} FROM shipments WHERE ${W()} ORDER BY attempted_at DESC LIMIT 50 OFFSET ?`,
        ...p,
        from,
      ),
    });
  });
  ops.post('/contact/:awb', async (q, r) => {
    if (paused()) return void r.status(409).json({ error: 'The agent is paused. Turn it on first.' });
    if (isQuiet(clock.now()) && q.body?.force !== true)
      return void r
        .status(409)
        .json({ code: 'QUIET', error: `It is between ${config.quietStart}:00 and ${config.quietEnd}:00, when we do not message customers.` });
    const c = await contact(pilot.tenant, str(q.params.awb), 'customer');
    if (!c) return void r.status(409).json({ error: 'Not contacted: opted out, already booked, or already in a chat.' });
    r.json({ id: c.id });
  });
  const conv = (q: Request, r: Response) => {
    const c = loadConv(str(q.params.id));
    if (!c) r.status(404).json({ error: 'Not found' });
    return c;
  };
  /** Every day and time the TMS would accept right now. */
  const openSlots = () =>
    openDays(clock.now()).map((d) => ({
      date: d,
      label: day('en', d),
      slots: (['morning', 'afternoon', 'evening'] as Slot[]).filter((s) => !checkDate(d, s, clock.now())),
    }));
  /** Ready answers for the desk, in the customer's language. */
  const canned = (c: Conv) =>
    (
      [
        ['Apologise', say(c.lang, 'sorry')],
        ['Ask day and time', say(c.lang, 'ask_when', { days: days(c.lang, openDays(clock.now())) })],
        ['Ask for the address', say(c.lang, 'ask_address')],
        ...(brandConfig(c.brand).actions.includes('prepaid') ? [['Online or cash?', say(c.lang, 'ask_payment')]] : []),
        ['Deliver or return?', say(c.lang, fit(c.brand, 'want_or_return'))],
        ['No discounts', say(c.lang, fit(c.brand, 'no_promise'))],
        ['Thank you', say(c.lang, 'bye')],
      ] as [string, string][]
    ).map(([label, text]) => ({ label, text }));
  const eventsOf = (tenant: string, awb: string) =>
    all('SELECT at, type, detail FROM events WHERE tenant=? AND awb=? ORDER BY id', tenant, awb).map((e) => ({ ...e, detail: JSON.parse(e.detail) }));
  ops.get('/conversations/:id', (q, r) => {
    const c = conv(q, r);
    if (!c) return;
    const n: Ndr = loadNdr(c.tenant, c.awb)!,
      d = c.st.draft;
    r.json({
      id: c.id,
      awb: c.awb,
      brand: c.brand,
      reason: c.reason,
      status: c.status,
      lang: c.lang,
      outcome: c.outcome,
      needs_ops: c.needs_ops,
      desk: c.desk,
      channel: c.channel,
      chat_url: `/c/${c.token}`,
      booked: c.st.booked,
      returning: c.st.rtoDone,
      address_done: c.st.addressDone,
      prepaid_done: c.st.prepaidDone,
      to_check: Boolean(get(`SELECT 1 AS x FROM conversations c WHERE c.id = ? AND ${VIEWS.check}`, c.id)),
      waiting: waiting(c.tenant, c.awb).map((w) => ({
        action: w.action,
        date: w.body.date,
        slot: w.body.slot,
        line1: w.body.line1,
        pincode: w.body.pincode,
      })),
      draft: {
        date: d.date,
        slot: d.slot,
        line1: d.line1,
        landmark: d.landmark,
        pincode: d.pincode,
        prepaid: d.prepaid,
        rto: d.rto,
        call_first: d.callFirst,
      },
      customer: { name: n.customer.name, phone: maskPhone(n.customer.phone) },
      address: addressOf(c, n), // not the failure report's, which keeps the old one
      amount: n.cod_amount,
      items: n.items,
      remark: n.courier_remark,
      attempt_no: n.attempt_no,
      attempted_at: n.attempted_at,
      open_slots: openSlots(),
      canned: canned(c),
      call: callInfo(c),
      messages: messagesOf(c.id),
      timeline: eventsOf(c.tenant, c.awb),
    });
  });
  /** Everything known about one parcel, chat or not: what we did, and what the TMS wrote down itself. */
  ops.get('/shipments/:awb/history', async (q, r) => {
    const awb = str(q.params.awb),
      tenant = str(q.query.chat) ? (loadConv(str(q.query.chat))?.tenant ?? '') : pilot.tenant,
      n = loadNdr(tenant, awb);
    if (!n) return void r.status(404).json({ error: 'Not found' });
    const s = await soon(clientFor(tenant).getShipment(awb));
    r.json({ awb, name: n.customer.name, status: s.status, next_attempt: s.next_attempt, tms: s.timeline ?? [], ours: eventsOf(tenant, awb) });
  });
  /** The desk needs the number to call. Each look is written to the timeline. */
  ops.post('/conversations/:id/phone', (q, r) => {
    const c = conv(q, r);
    if (!c) return;
    if (c.status === 'opted_out') return void r.status(409).json({ error: 'Customer opted out' });
    addEvent(c.tenant, c.awb, c.id, 'phone_shown', who(r) ? { who: who(r) } : {}, clock.now());
    r.json({ phone: loadNdr(c.tenant, c.awb)!.customer.phone });
  });
  ops.post('/conversations/:id/call', async (q, r) => {
    const c = conv(q, r);
    if (!c) return;
    mustHave(c, who(r));
    if (!config.callTestNumber && isQuiet(clock.now()))
      return void r.status(409).json({ error: `It is between ${config.quietStart}:00 and ${config.quietEnd}:00, when we do not call customers.` });
    await startCall(c.id, 'desk');
    r.json({ ok: true });
  });
  ops.get('/conversations/:id/tms', async (q, r) => {
    const c = conv(q, r);
    if (c) r.json(await soon(checkTms(c.id)));
  });
  ops.post('/conversations/:id/takeover', async (q, r) => {
    const c = conv(q, r);
    if (!c) return;
    await takeOver(c.id, who(r), q.body?.force === true);
    r.json({ ok: true });
  });
  ops.post('/conversations/:id/release', async (q, r) => {
    const c = conv(q, r);
    if (!c) return;
    await release(c.id, who(r));
    r.json({ ok: true });
  });
  ops.post('/conversations/:id/message', async (q, r) => {
    const c = conv(q, r);
    if (!c) return;
    const text = str(q.body?.text).trim().slice(0, 2000);
    if (!text) return void r.status(400).json({ error: 'Write a message first.' });
    const due = Number(loadNdr(c.tenant, c.awb)!.cod_amount) || 0;
    const ready = canned(c).some((x) => x.text === text),
      money = ready ? 'ok' : moneyTalk(text, due);
    if (money === 'promise')
      return void r
        .status(422)
        .json({ error: `Not sent. We cannot promise refunds, discounts or free delivery.${due ? ` The only amount you can name is ₹${due}.` : ''}` });
    if (money === 'unclear' && q.body?.sure !== true)
      return void r.status(409).json({
        code: 'MONEY',
        error:
          'This is about money. We may not promise a refund, a discount, free delivery or anything else, not even as a hint. Your name stays with this message.',
      });
    await opsMessage(c.id, text, who(r), money === 'unclear');
    r.json({ ok: true });
  });
  for (const [path, step] of Object.entries({ close: closeChat, stop: stopWrites, checked: markChecked }))
    ops.post(`/conversations/:id/${path}`, async (q, r) => {
      const c = conv(q, r);
      if (!c) return;
      await step(c.id, who(r));
      r.json({ ok: true });
    });
  ops.post('/conversations/:id/action', async (q, r) => {
    const c = conv(q, r);
    if (!c) return;
    const b = q.body ?? {},
      bad = (error: string) => void r.status(400).json({ error });
    switch (b.action) {
      case 'reattempt': {
        const date = str(b.date),
          slot = str(b.slot) as Slot;
        if (!openSlots().some((d) => d.date === date && d.slots.includes(slot))) return bad('Pick a day and time that is still open.');
        const over = b.over && str(b.over.date) && str(b.over.slot) ? { date: str(b.over.date), slot: str(b.over.slot) } : undefined; // the booking in the TMS that the desk was shown and agreed to replace
        return void r.json(await opsWrite(c.id, 'reattempt', { date, slot, note: 'Booked by the NDR desk.' }, who(r), over));
      }
      case 'address': {
        const [line1, landmark, city, pincode] = [b.line1, b.landmark, b.city, b.pincode].map((x) => str(x).trim().slice(0, 200)) as [
          string,
          string,
          string,
          string,
        ];
        if (line1.length < 5 || !city) return bad('Enter the house number and street, and the city.');
        const pin = await soon(clientFor(c.tenant).checkPincode(pincode));
        if (!pin.serviceable) return bad(pin.valid ? `We do not deliver to ${pincode}.` : 'Enter a valid 6-digit pincode.');
        return void r.json(await opsWrite(c.id, 'address', { line1, landmark, city, pincode }, who(r)));
      }
      case 'prepaid':
        return void r.json(await opsWrite(c.id, 'payment-mode', { mode: 'prepaid' }, who(r)));
      case 'rto':
        return void r.json(await opsWrite(c.id, 'rto', { reason: 'Confirmed by the NDR desk' }, who(r)));
      case 'opt-out':
        await opsOptOut(c.id, 'desk', config.replyCapSec * 1000, who(r));
        return void r.json({ result: 'done' });
      default:
        return bad('Unknown action.');
    }
  });
  ops.get('/brands', (_q, r) =>
    r.json(Object.fromEntries(all('SELECT DISTINCT brand FROM shipments ORDER BY brand').map((b) => [b.brand, brandConfig(b.brand)]))),
  );
  ops.put('/brands/:name', (q, r) => {
    const v = BrandSchema.safeParse(q.body);
    if (!v.success) return void r.status(400).json({ error: 'Keep at least one language.' });
    saveBrand(str(q.params.name), v.data);
    r.json({ ok: true });
  });
  app.use('/api/ops', ops);

  app.use('/api', (_q, r) => {
    r.status(404).json({ error: 'Not found' });
  });
  app.use((e: any, q: Request, r: Response, _n: NextFunction) => {
    if (r.headersSent) return;
    if (e?.type === 'entity.parse.failed') return void r.status(400).json({ error: 'invalid JSON' });
    if (e?.type === 'entity.too.large') return void r.status(413).json({ error: 'That message is too long.' });
    log.error('request_failed', { path: q.path.replace(SECRET_PATHS, '$1/…'), why: e?.message });
    if (e instanceof TmsError)
      return void r
        .status(e.status === 401 ? 401 : 503)
        .json({ error: e.status === 401 ? 'the TMS rejected this key' : 'the TMS is not responding, try again' });
    const known = e instanceof DeskError;
    r.status(known ? 409 : 500).json({ error: known ? e.message : 'Something went wrong.' });
  });
  return app;
}

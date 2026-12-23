import { createHash } from 'node:crypto';
import { addEvent, all, get, loadNdr, loadTenantKey, run, tx } from '../db.ts';
import { log } from '../log.ts';
import { TmsClient, TmsError, type Shipment } from '../tms/client.ts';
import type { Priority } from '../tms/limiter.ts';

export type Action = 'reattempt' | 'address' | 'payment-mode' | 'rto' | 'opt-out';
type Outcome =
  | { kind: 'done'; shipment: Shipment | null }
  | { kind: 'conflict'; shipment: Shipment }        // the TMS already says something else; do not overwrite
  | { kind: 'rejected'; code: string }
  | { kind: 'opted_out' };
/** `id` is the row in `writes`. Whoever acts on the result marks that row as told, see markTold(). */
export type WriteResult = (Outcome & { id: number }) | { kind: 'queued' }; // queued: outcome unknown, the outbox will settle it

const RETRY_LATER_MS = 30_000;
const GIVE_UP_AFTER_MS = 6 * 3600_000;
const SAME_ADDRESS_MS = 10 * 60_000;
const OUTBOX_PARALLEL = 6;
const clients = new Map<string, TmsClient>();
export function clientFor(tenant: string): TmsClient {
  let c = clients.get(tenant);
  if (!c) {
    const key = loadTenantKey(tenant);
    if (!key) throw new Error('TMS key for this conversation is no longer available');
    clients.set(tenant, (c = new TmsClient(key)));
  }
  return c;
}

// One write at a time per shipment, whoever asks (agent, ops desk, outbox).
const locks = new Map<string, Promise<unknown>>();
export async function withLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = locks.get(key) ?? Promise.resolve();
  const next = prev.catch(() => {}).then(fn);
  locks.set(key, next);
  try { return await next; } finally { if (locks.get(key) === next) locks.delete(key); }
}

const canonical = (o: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))));
const summary = (action: Action, body: any) =>
  action === 'reattempt' ? { date: body.date, slot: body.slot } : action === 'address' ? { pincode: body.pincode } : body;

/** Rejects if `p` takes longer than `ms`. The work itself carries on. */
export async function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try { return await Promise.race([p, new Promise<never>((_, no) => { timer = setTimeout(() => no(new Error('took too long')), ms); })]); } finally { clearTimeout(timer); }
}

/**
 * The only path that writes to the TMS.
 * 1. The intent is saved with its idempotency key before anything is sent, so a crash or a lost
 *    response is always retried with the same key and the TMS de-duplicates it.
 * 2. The key contains a revision (how many of these writes already finished). Without it, changing
 *    evening -> morning -> evening would replay the first "evening" and leave the TMS on morning.
 * 3. Bookings and returns read the shipment first, so we never book over the human desk.
 * 4. If the TMS needs longer than `waitMs` the caller gets 'queued'. The write carries on, and the
 *    conversation hears the result from untold().
 */
export async function executeWrite(tenant: string, awb: string, conv: string | null, action: Action, body: Record<string, unknown>, waitMs = 600_000): Promise<WriteResult> {
  const work = withLock(`w:${tenant}:${awb}`, () => perform(tenant, awb, conv, action, canonical(body)));
  work.catch((e) => log.error('write_failed', { awb, action, why: (e as Error).message }));
  const late = Symbol(); let timer: NodeJS.Timeout | undefined;
  const r = await Promise.race([work, new Promise<typeof late>((y) => { timer = setTimeout(() => y(late), waitMs); })]);
  clearTimeout(timer);
  return r === late ? { kind: 'queued' } : (r as WriteResult);
}

async function perform(tenant: string, awb: string, conv: string | null, action: Action, json: string): Promise<WriteResult> {
  // Finished, but we died before the conversation heard about it: this is that same decision being replayed.
  const missed = conv && get(`SELECT id FROM writes WHERE conv=? AND action=? AND body=? AND told=0 AND status!='pending' ORDER BY id DESC LIMIT 1`, conv, action, json);
  if (missed) return untoldResult(missed.id)!;
  // A repeat of something already saved. Never for bookings and returns: the desk may have changed them since, so those always ask the TMS.
  if (action !== 'reattempt' && action !== 'rto') {
    const last = get('SELECT id, body, result, done_at FROM writes WHERE tenant=? AND awb=? AND action=? AND status=? ORDER BY id DESC LIMIT 1', tenant, awb, action, 'done');
    if (last?.body === json && (action !== 'address' || Date.now() - last.done_at < SAME_ADDRESS_MS)) return { kind: 'done', shipment: last.result ? JSON.parse(last.result).shipment : null, id: last.id };
  }
  // Settle anything whose outcome is unknown before sending something different.
  for (const p of all('SELECT * FROM writes WHERE tenant=? AND awb=? AND status=? ORDER BY id', tenant, awb, 'pending')) {
    // It failed moments ago: leave it to the outbox rather than make the customer wait again.
    const r: WriteResult = p.next_try_at > Date.now() ? { kind: 'queued' } : await send(p);
    if (p.action === action && p.body === json) return r;
    if (r.kind === 'queued') { if (action !== 'opt-out') { enqueue(tenant, awb, conv, action, json); return r; } }
    else if (r.kind === 'opted_out') return r;
  }
  return send(insertWrite(tenant, awb, conv, action, json));
}

function insertWrite(tenant: string, awb: string, conv: string | null, action: Action, json: string) {
  return tx(() => {
    const ndrId = loadNdr(tenant, awb)?.ndr_id ?? awb;
    const rev = get(`SELECT COUNT(*) AS n FROM writes WHERE tenant=? AND awb=? AND action=? AND status IN ('done','rejected')`, tenant, awb, action)!.n;
    const key = `ndr-${ndrId}-${action}-${rev}-${createHash('sha256').update(json).digest('hex').slice(0, 12)}`;
    run('INSERT INTO writes (conv, tenant, awb, action, body, idem_key, status, created_at, told) VALUES (?,?,?,?,?,?,?,?,?) ON CONFLICT(idem_key) DO NOTHING',
      conv, tenant, awb, action, json, key, 'pending', Date.now(), conv ? 0 : 1);
    addEvent(tenant, awb, conv, 'tms_write_started', { action, ...summary(action, JSON.parse(json)) });
    return get('SELECT * FROM writes WHERE idem_key = ?', key)!;
  });
}
/** Saves a write that has to wait behind another one on the same shipment. The outbox sends them in order. */
export function enqueue(tenant: string, awb: string, conv: string | null, action: Action, body: string | Record<string, unknown>) {
  insertWrite(tenant, awb, conv, action, typeof body === 'string' ? body : canonical(body));
}

const finish = (w: any, status: 'done' | 'rejected', o: Outcome, error: string | null = null): WriteResult => {
  run('UPDATE writes SET status=?, error=?, done_at=?, result=? WHERE id=?', status, error, Date.now(), JSON.stringify(o), w.id);
  return { ...o, id: w.id };
};

async function send(w: any, priority: Priority = 'write'): Promise<WriteResult> {
  const { tenant, awb, conv, action } = w;
  const body = JSON.parse(w.body);
  try {
    const tms = clientFor(tenant);
    if (action === 'reattempt' || action === 'rto') {
      const s = await tms.getShipment(awb, priority);
      if (s.opted_out) return finish(w, 'rejected', { kind: 'opted_out' }, 'OPTED_OUT');
      const cur = s.next_attempt;
      if ((action === 'reattempt' && cur?.date === body.date && cur?.slot === body.slot && s.status === 'REATTEMPT_SCHEDULED') || (action === 'rto' && /RTO/.test(s.status))) {
        addEvent(tenant, awb, conv, 'tms_write_done', { action, ...summary(action, body), note: 'already in the TMS, not sent again' });
        return finish(w, 'done', { kind: 'done', shipment: s });
      }
      const ours = get(`SELECT body FROM writes WHERE tenant=? AND awb=? AND action='reattempt' AND status='done' ORDER BY id DESC LIMIT 1`, tenant, awb);
      const o = ours ? JSON.parse(ours.body) : null;
      const bookedElsewhere = cur && !(o && o.date === cur.date && o.slot === cur.slot);
      if (bookedElsewhere || /RTO|RETURN|DELIVERED|CANCEL/.test(s.status)) {
        addEvent(tenant, awb, conv, 'tms_write_skipped', { action, tms_status: s.status, next_attempt: cur });
        return finish(w, 'rejected', { kind: 'conflict', shipment: s }, 'CONFLICT');
      }
    }
    const shipment = await tms.write(awb, action, body, w.idem_key, (attempt, why) =>
      addEvent(tenant, awb, conv, 'tms_write_retry', { action, attempt, why }), priority);
    addEvent(tenant, awb, conv, 'tms_write_done', { action, ...summary(action, body), tms_status: shipment.status });
    return finish(w, 'done', { kind: 'done', shipment });
  } catch (e) {
    const err = e as TmsError;
    if (err instanceof TmsError && !err.retryable) {
      addEvent(tenant, awb, conv, 'tms_write_rejected', { action, code: err.code });
      return finish(w, 'rejected', err.code === 'OPTED_OUT' ? { kind: 'opted_out' } : { kind: 'rejected', code: err.code }, err.code);
    }
    run('UPDATE writes SET error=?, next_try_at=? WHERE id=?', String(err.message).slice(0, 200), Date.now() + RETRY_LATER_MS, w.id);
    addEvent(tenant, awb, conv, 'tms_write_queued', { action, why: err instanceof TmsError ? err.code : 'ERROR' });
    log.error('tms_write_queued', { awb, action, why: err.message });
    return { kind: 'queued' };
  }
}

/** Outbox: retries writes whose outcome is unknown. In order per shipment, a few shipments at a time. */
export async function settlePending(now = Date.now()): Promise<void> {
  const byShipment = new Map<string, any[]>();
  for (const w of all('SELECT * FROM writes WHERE status=? ORDER BY id', 'pending')) {
    const k = `w:${w.tenant}:${w.awb}`;
    if (!locks.has(k)) byShipment.set(k, [...(byShipment.get(k) ?? []), w]); // locked: someone is sending it right now
  }
  const jobs = [...byShipment];
  await Promise.all(Array.from({ length: OUTBOX_PARALLEL }, async () => {
    for (let j; (j = jobs.shift()); ) {
      const [k, rows] = j;
      for (const w of rows) {
        const more = await withLock(k, async () => {
          const fresh = get('SELECT * FROM writes WHERE id=?', w.id)!;
          if (fresh.status !== 'pending') return true;
          if (fresh.next_try_at > now) return false;
          if (now - fresh.created_at > GIVE_UP_AFTER_MS) { finish(fresh, 'rejected', { kind: 'rejected', code: 'GAVE_UP' }, 'GAVE_UP'); return true; }
          return (await send(fresh, 'customer')).kind !== 'queued';
        });
        if (!more) break;
      }
    }
  }));
}

export type Settled = { id: number; conv: string; action: Action; body: any };
/** Finished writes whose conversation has not been updated yet, because of a slow TMS or a crash in between. */
export const untold = (): Settled[] =>
  all(`SELECT id, conv, action, body FROM writes WHERE told = 0 AND status != 'pending' AND conv IS NOT NULL ORDER BY id`).map((w) => ({ id: w.id, conv: w.conv, action: w.action, body: JSON.parse(w.body) }));
/** The result if the conversation still needs to hear it. Call it while holding the conversation's lock. */
export function untoldResult(id: number): WriteResult | null {
  const w = get('SELECT told, result, error FROM writes WHERE id=?', id);
  if (!w || w.told) return null;
  return { ...(w.result ? JSON.parse(w.result) : { kind: 'rejected', code: w.error ?? 'UNKNOWN' }), id };
}
/** Call it in the same transaction that saves the conversation. */
export const markTold = (id: number) => run('UPDATE writes SET told = 1 WHERE id = ?', id);

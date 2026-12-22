import { createHash } from 'node:crypto';
import { addEvent, all, get, loadNdr, loadTenantKey, run } from '../db.ts';
import { log } from '../log.ts';
import { TmsClient, TmsError, type Shipment } from '../tms/client.ts';

export type Action = 'reattempt' | 'address' | 'payment-mode' | 'rto' | 'opt-out';
export type WriteResult =
  | { kind: 'done'; shipment: Shipment | null }
  | { kind: 'queued' }                              // outcome unknown, the outbox will settle it
  | { kind: 'conflict'; shipment: Shipment }        // the TMS already says something else; do not overwrite
  | { kind: 'rejected'; code: string }
  | { kind: 'opted_out' };

const RETRY_LATER_MS = 30_000;
const GIVE_UP_AFTER_MS = 6 * 3600_000;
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

/**
 * The only path that writes to the TMS.
 * 1. The intent is saved with its idempotency key before anything is sent, so a crash or a lost
 *    response is always retried with the same key and the TMS de-duplicates it.
 * 2. The key contains a revision (how many of these writes already succeeded). Without it, changing
 *    evening -> morning -> evening would replay the first "evening" and leave the TMS on morning.
 * 3. Bookings and returns read the shipment first, so we never book over the human desk.
 */
export function executeWrite(tenant: string, awb: string, conv: string | null, action: Action, body: Record<string, unknown>): Promise<WriteResult> {
  return withLock(`w:${tenant}:${awb}`, async () => {
    const json = canonical(body);
    const lastDone = get('SELECT body FROM writes WHERE tenant=? AND awb=? AND action=? AND status=? ORDER BY id DESC LIMIT 1', tenant, awb, action, 'done');
    const laterBooking = action === 'reattempt' && get(
      `SELECT 1 AS x FROM writes WHERE tenant=? AND awb=? AND action='rto' AND status='done'`, tenant, awb);
    if (lastDone?.body === json && !laterBooking) return { kind: 'done', shipment: null };

    // Settle anything whose outcome is unknown before sending something different.
    for (const p of all('SELECT * FROM writes WHERE tenant=? AND awb=? AND status=? ORDER BY id', tenant, awb, 'pending')) {
      // It failed moments ago: leave it to the outbox rather than make the customer wait again.
      const r: WriteResult = p.next_try_at > Date.now() ? { kind: 'queued' } : await send(p);
      if (p.action === action && p.body === json) return r;
      if (r.kind === 'queued') { if (action !== 'opt-out') return enqueueOnly(tenant, awb, conv, action, json); }
      else if (r.kind === 'opted_out') return r;
    }
    const row = insertWrite(tenant, awb, conv, action, json);
    return send(row);
  });
}

function insertWrite(tenant: string, awb: string, conv: string | null, action: Action, json: string) {
  const ndrId = loadNdr(tenant, awb)?.ndr_id ?? awb;
  const rev = get(`SELECT COUNT(*) AS n FROM writes WHERE tenant=? AND awb=? AND action=? AND status IN ('done','rejected')`, tenant, awb, action)!.n;
  const key = `ndr-${ndrId}-${action}-${rev}-${createHash('sha256').update(json).digest('hex').slice(0, 12)}`;
  run('INSERT INTO writes (conv, tenant, awb, action, body, idem_key, status, created_at) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(idem_key) DO NOTHING',
    conv, tenant, awb, action, json, key, 'pending', Date.now());
  addEvent(tenant, awb, conv, 'tms_write_started', { action, ...summary(action, JSON.parse(json)) });
  return get('SELECT * FROM writes WHERE idem_key = ?', key)!;
}
function enqueueOnly(tenant: string, awb: string, conv: string | null, action: Action, json: string): WriteResult {
  insertWrite(tenant, awb, conv, action, json);
  return { kind: 'queued' };
}

const finish = (w: any, status: string, error: string | null = null) =>
  run('UPDATE writes SET status=?, error=?, done_at=? WHERE id=?', status, error, Date.now(), w.id);

async function send(w: any): Promise<WriteResult> {
  const { tenant, awb, conv, action } = w;
  const body = JSON.parse(w.body);
  try {
    const tms = clientFor(tenant);
    if (action === 'reattempt' || action === 'rto') {
      const s = await tms.getShipment(awb);
      if (s.opted_out) { finish(w, 'rejected', 'OPTED_OUT'); return { kind: 'opted_out' }; }
      const cur = s.next_attempt;
      if (action === 'reattempt' && cur?.date === body.date && cur?.slot === body.slot && s.status === 'REATTEMPT_SCHEDULED') {
        finish(w, 'done');
        addEvent(tenant, awb, conv, 'tms_write_done', { action, ...summary(action, body), note: 'already in the TMS, not sent again' });
        return { kind: 'done', shipment: s };
      }
      if (action === 'rto' && /RTO/.test(s.status)) { finish(w, 'done'); return { kind: 'done', shipment: s }; }
      const ours = get(`SELECT body FROM writes WHERE tenant=? AND awb=? AND action='reattempt' AND status='done' ORDER BY id DESC LIMIT 1`, tenant, awb);
      const o = ours ? JSON.parse(ours.body) : null;
      const bookedElsewhere = cur && !(o && o.date === cur.date && o.slot === cur.slot);
      if (bookedElsewhere || /RTO|RETURN|DELIVERED|CANCEL/.test(s.status)) {
        finish(w, 'rejected', 'CONFLICT');
        addEvent(tenant, awb, conv, 'tms_write_skipped', { action, tms_status: s.status, next_attempt: cur });
        return { kind: 'conflict', shipment: s };
      }
    }
    const shipment = await tms.write(awb, action, body, w.idem_key, (attempt, why) =>
      addEvent(tenant, awb, conv, 'tms_write_retry', { action, attempt, why }));
    finish(w, 'done');
    addEvent(tenant, awb, conv, 'tms_write_done', { action, ...summary(action, body), tms_status: shipment.status });
    return { kind: 'done', shipment };
  } catch (e) {
    const err = e as TmsError;
    if (err instanceof TmsError && !err.retryable) {
      finish(w, 'rejected', err.code);
      addEvent(tenant, awb, conv, 'tms_write_rejected', { action, code: err.code });
      return err.code === 'OPTED_OUT' ? { kind: 'opted_out' } : { kind: 'rejected', code: err.code };
    }
    run('UPDATE writes SET error=?, next_try_at=? WHERE id=?', String(err.message).slice(0, 200), Date.now() + RETRY_LATER_MS, w.id);
    addEvent(tenant, awb, conv, 'tms_write_queued', { action, why: err instanceof TmsError ? err.code : 'ERROR' });
    log.error('tms_write_queued', { awb, action, why: err.message });
    return { kind: 'queued' };
  }
}

export type Settled = { conv: string | null; tenant: string; awb: string; action: Action; body: any; result: WriteResult };

/** Outbox: retries writes whose outcome is unknown. Oldest first, so order per shipment is kept. */
export async function settlePending(now = Date.now()): Promise<Settled[]> {
  const out: Settled[] = [];
  const seen = new Set<string>();
  for (const w of all('SELECT * FROM writes WHERE status=? ORDER BY id', 'pending')) {
    const k = `${w.tenant}:${w.awb}`;
    if (seen.has(k) || w.next_try_at > now) { seen.add(k); continue; }
    const result = await withLock(`w:${k}`, async () => {
      const fresh = get('SELECT * FROM writes WHERE id=?', w.id)!;
      if (fresh.status !== 'pending') return null;
      if (now - fresh.created_at > GIVE_UP_AFTER_MS) { finish(fresh, 'rejected', 'GAVE_UP'); return { kind: 'rejected', code: 'GAVE_UP' } as WriteResult; }
      return send(fresh);
    });
    if (!result) continue;
    if (result.kind === 'queued') seen.add(k);
    else out.push({ conv: w.conv, tenant: w.tenant, awb: w.awb, action: w.action, body: JSON.parse(w.body), result });
  }
  return out;
}

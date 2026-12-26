import { createHash } from 'node:crypto';
import { clock } from '../clock.ts';
import { addEvent, all, get, loadNdr, loadTenantKey, paused, run, tx } from '../db.ts';
import { log } from '../log.ts';
import { checkDate, isoDay } from '../nlu/when.ts';
import { liveBooking, TmsClient, TmsError, type Address, type Shipment } from '../tms/client.ts';
import type { Priority } from '../tms/limiter.ts';

export type Action = 'reattempt' | 'address' | 'payment-mode' | 'rto' | 'opt-out';
type Outcome =
  | { kind: 'done'; shipment: Shipment | null }
  | { kind: 'conflict'; shipment: Shipment } // the TMS already says something else; do not overwrite
  | { kind: 'rejected'; code: string }
  | { kind: 'opted_out' };
/** `id` is the row in `writes`. Whoever acts on the result marks that row as told, see markTold(). */
export type WriteResult = (Outcome & { id: number }) | { kind: 'queued' }; // queued: outcome unknown, the outbox will settle it

const RETRY_LATER_MS = 30_000;
const GIVE_UP_AFTER_MS = 6 * 3600_000;
const SAME_ADDRESS_MS = 10 * 60_000;
/** The TMS accepts nothing after an opt-out. So what the customer confirmed before STOP goes first, but STOP waits no longer than this. We ourselves stop writing to them at once. */
const OPT_OUT_WAITS_MS = 10 * 60_000;
/** After this long, somebody else may have changed the address in the TMS since the customer confirmed theirs. */
const STALE_MS = 60_000;
/** A call we gave up on can still reach the TMS for about this long. */
const MAY_ARRIVE_MS = 60_000;
const OUTBOX_PARALLEL = 6;
/** On its way back, or at the customer's: nothing can be booked or changed any more. */
export const GONE = /RTO|RETURN|DELIVERED|CANCEL/;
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
  try {
    return await next;
  } finally {
    if (locks.get(key) === next) locks.delete(key);
  }
}

const canonical = (o: Record<string, unknown>) => JSON.stringify(Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : 1))));
const summary = (action: Action, body: any) =>
  action === 'reattempt' ? { date: body.date, slot: body.slot } : action === 'address' ? { pincode: body.pincode } : body;

/** Rejects if `p` takes longer than `ms`. The work itself carries on. */
export async function within<T>(ms: number, p: Promise<T>): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  try {
    return await Promise.race([
      p,
      new Promise<never>((_, no) => {
        timer = setTimeout(() => no(new Error('took too long')), ms);
      }),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** Does a later decision make an earlier one pointless? Evening, then morning: only morning counts. STOP ends the messages, not what was confirmed before it. */
const isBooking = (a: string) => a === 'reattempt' || a === 'rto';
const replaces = (later: string, earlier: string) => (isBooking(later) && isBooking(earlier)) || (later === 'address' && earlier === 'address');

/**
 * The only path that writes to the TMS.
 * 1. The decision is saved with its idempotency key before anything is sent or waited for, so a crash or a
 *    lost response is always retried with the same key and the TMS de-duplicates it.
 * 2. The key contains a revision (how many of these writes came before). Without it, changing
 *    evening -> morning -> evening would replay the first "evening" and leave the TMS on morning.
 * 3. During an outage only the customer's last decision is sent, and no slot goes out while their new address
 *    is unsettled or was refused. A payment link that fails holds nothing else back.
 * 4. Bookings and returns read the shipment first, so we never book over somebody else's booking. Only the desk
 *    can do that, and only over the booking it was shown (`over`). An address that had to wait is not written over
 *    one that somebody has changed in the TMS since: for an address, `over` is the one this chat saw there last.
 * 5. If the TMS needs longer than `waitMs` the caller gets 'queued'. The write carries on, and the
 *    conversation hears the result from untold().
 * 6. A customer who goes back on a decision that is not saved yet stops it, see hold(). Only a new yes sends it.
 * 7. While somebody has paused the agent, nothing it was told goes out except an opt-out, see maySend().
 *
 * States: pending -> done | rejected | replaced (a newer decision counts) | held (taken back, but an earlier try may
 * have arrived) -> done | withdrawn (it never reached the TMS).
 */
export async function executeWrite(
  tenant: string,
  awb: string,
  conv: string | null,
  action: Action,
  body: Record<string, unknown>,
  waitMs = 600_000,
  over?: { date: string; slot: string } | Address,
  desk = false,
): Promise<WriteResult> {
  const plan = saveIntent(tenant, awb, conv, action, canonical(body));
  if (plan.known) return plan.known;
  if (over) run('UPDATE writes SET over = ? WHERE id = ?', JSON.stringify(over), plan.id);
  if (desk) run('UPDATE writes SET desk = 1 WHERE id = ?', plan.id);
  const work = withLock(`w:${tenant}:${awb}`, () => settle(tenant, awb, plan.id));
  work.catch((e) => log.error('write_failed', { awb, action, why: (e as Error).message }));
  const late = Symbol();
  let timer: NodeJS.Timeout | undefined;
  const r = await Promise.race([
    work,
    new Promise<typeof late>((y) => {
      timer = setTimeout(() => y(late), waitMs);
    }),
  ]);
  clearTimeout(timer);
  return r === late ? { kind: 'queued' } : (r as WriteResult);
}
/** Saves a write that has to wait behind another one on the same shipment. The outbox sends it. */
export const enqueue = (tenant: string, awb: string, conv: string | null, action: Action, body: Record<string, unknown>) => {
  saveIntent(tenant, awb, conv, action, canonical(body));
};

/** Finds or saves the row for this decision. Runs without waiting for anything, so what the customer confirmed cannot be lost. */
function saveIntent(tenant: string, awb: string, conv: string | null, action: Action, json: string): { id: number; known?: WriteResult } {
  return tx(() => {
    // Finished, but we died before the conversation heard about it: this is that same decision being replayed.
    const missed =
      conv &&
      get(
        `SELECT id FROM writes WHERE conv=? AND action=? AND body=? AND told=0 AND status IN ('done','rejected') ORDER BY id DESC LIMIT 1`,
        conv,
        action,
        json,
      );
    if (missed) return { id: missed.id, known: untoldResult(missed.id)! };
    // The last decision still waiting is this very one: a repeated "yes", or a message answered again after a crash.
    const waiting = pending(tenant, awb)
      .filter((p) => p.action === action || replaces(action, p.action))
      .at(-1);
    if (waiting?.action === action && waiting.body === json) return { id: waiting.id };
    // Taken back, and now confirmed after all: the same key again, because the first try may have arrived.
    const last = isBooking(action)
      ? get(`SELECT * FROM writes WHERE tenant=? AND awb=? AND action IN ('reattempt','rto') ORDER BY id DESC LIMIT 1`, tenant, awb)
      : get('SELECT * FROM writes WHERE tenant=? AND awb=? AND action=? ORDER BY id DESC LIMIT 1', tenant, awb, action);
    if (last?.held_at && ['held', 'withdrawn'].includes(last.status) && last.action === action && last.body === json) {
      run(`UPDATE writes SET status='pending', conv=?, told=?, held_at=NULL, created_at=? WHERE id=?`, conv, conv ? 0 : 1, Date.now(), last.id);
      addEvent(tenant, awb, conv, 'tms_write_started', { action, ...summary(action, JSON.parse(json)) });
      return { id: last.id };
    }
    // A repeat of something already saved. Never for bookings and returns: the desk may have changed them since, so those always ask the TMS.
    if (!waiting && !isBooking(action)) {
      const saved = get(
        'SELECT id, body, result, done_at FROM writes WHERE tenant=? AND awb=? AND action=? AND status=? ORDER BY id DESC LIMIT 1',
        tenant,
        awb,
        action,
        'done',
      );
      if (saved?.body === json && (action !== 'address' || Date.now() - saved.done_at < SAME_ADDRESS_MS))
        return { id: saved.id, known: { kind: 'done', shipment: saved.result ? JSON.parse(saved.result).shipment : null, id: saved.id } };
    }
    const rev = get('SELECT COUNT(*) AS n FROM writes WHERE tenant=? AND awb=? AND action=?', tenant, awb, action)!.n;
    const key = `ndr-${loadNdr(tenant, awb)?.ndr_id ?? awb}-${action}-${rev}-${createHash('sha256').update(json).digest('hex').slice(0, 12)}`;
    const row = run(
      'INSERT INTO writes (conv, tenant, awb, action, body, idem_key, status, created_at, told) VALUES (?,?,?,?,?,?,?,?,?)',
      conv,
      tenant,
      awb,
      action,
      json,
      key,
      'pending',
      Date.now(),
      conv ? 0 : 1,
    );
    addEvent(tenant, awb, conv, 'tms_write_started', { action, ...summary(action, JSON.parse(json)) });
    return { id: Number(row.lastInsertRowid) };
  });
}
/** Address corrections come first: a slot must not be booked to the address the customer has just corrected. */
const pending = (tenant: string, awb: string) =>
  all(`SELECT * FROM writes WHERE tenant=? AND awb=? AND status='pending' ORDER BY action = 'address' DESC, id`, tenant, awb);

const held = (tenant: string, awb: string) => all(`SELECT * FROM writes WHERE tenant=? AND awb=? AND status='held' ORDER BY id`, tenant, awb);

/** Everything the customer has confirmed and the TMS has not. */
export const waiting = (tenant: string, awb: string): { id: number; action: Action; body: any; sent: boolean }[] =>
  pending(tenant, awb)
    .filter((w) => w.action !== 'opt-out')
    .map((w) => ({ id: w.id, action: w.action, body: JSON.parse(w.body), sent: w.sent_at !== null }));

/**
 * The customer goes back on something the TMS has not confirmed. It is not sent any more, not even by a retry that is
 * already running. A try that never got an answer may have arrived all the same, so the outbox looks before it calls it withdrawn.
 */
export function hold(ids: number[], by: { who?: string } = {}) {
  for (const id of ids) {
    const w = get(`SELECT * FROM writes WHERE id=? AND status='pending'`, id);
    if (!w) continue;
    run('UPDATE writes SET status=?, held_at=?, told=? WHERE id=?', w.sent_at ? 'held' : 'withdrawn', Date.now(), w.sent_at ? 0 : 1, id);
    addEvent(w.tenant, w.awb, w.conv, 'tms_write_held', {
      action: w.action,
      ...summary(w.action, JSON.parse(w.body)),
      sent: Boolean(w.sent_at),
      ...by,
    });
  }
}
/**
 * Asks the TMS now which of the decisions just taken back it has all the same. Null: nobody can say yet, because the TMS
 * does not answer, a try is still running, or the last one timed out and may still arrive. The outbox finds out later.
 */
export async function arrived(
  tenant: string,
  awb: string,
  ids: number[],
  ms: number,
): Promise<{ id: number; action: Action; shipment: Shipment }[] | null> {
  let s: Shipment;
  try {
    s = await within(ms, clientFor(tenant).getShipment(awb));
  } catch {
    return null;
  }
  const mine = held(tenant, awb).filter((w) => ids.includes(w.id)),
    there = mine.filter((w) => inTms(w.action, JSON.parse(w.body), s));
  if (!there.length && (locks.has(`w:${tenant}:${awb}`) || mine.some((w) => /timeout|abort/i.test(w.error ?? '')))) return null;
  return there.map((w) => {
    late(w, s);
    return { id: w.id, action: w.action, shipment: s };
  });
}

/** The customer's last decision about delivery or return that the TMS has not confirmed yet. */
export function waitingBooking(tenant: string, awb: string): { action: 'reattempt' | 'rto'; date?: string; slot?: string } | null {
  const w = pending(tenant, awb)
    .filter((x) => isBooking(x.action))
    .at(-1);
  return w ? { action: w.action, ...summary(w.action, JSON.parse(w.body)) } : null;
}

/** A decision made after this one that counts instead of it: already in the TMS, or on its way. */
export const overtakenBy = (id: number): { action: Action; status: 'pending' | 'done' } | null => {
  const w = get('SELECT tenant, awb, action FROM writes WHERE id=?', id)!;
  return (
    (all(
      `SELECT action, status FROM writes WHERE tenant=? AND awb=? AND id > ? AND status IN ('pending','done') ORDER BY id DESC`,
      w.tenant,
      w.awb,
      id,
    ).find((x) => replaces(x.action, w.action)) as any) ?? null
  );
};
/** While the agent is paused, only opt-outs and what a person decided go to the TMS. The rest waits, and the desk can stop it. */
const maySend = (w: any) => !paused() || w.action === 'opt-out' || w.desk === 1;
/** Must `w` wait for `other`, which is not settled either? */
const waitsFor = (w: any, other: any, now: number) =>
  (w.action === 'reattempt' && other.action === 'address') ||
  (w.action === 'opt-out' && other.action !== 'opt-out' && now - w.created_at < OPT_OUT_WAITS_MS);

/** Sends what is waiting for one shipment, until write `id` is settled (or everything, without an id). Call it while holding the shipment's lock. */
async function settle(tenant: string, awb: string, id: number | null, priority: Priority = 'write', now = Date.now()): Promise<WriteResult> {
  const failed = new Set<number>(); // in this round
  for (;;) {
    const mine = id === null ? null : get('SELECT status, result, error FROM writes WHERE id=?', id)!;
    if (mine && mine.status !== 'pending')
      return mine.status === 'done' || mine.status === 'rejected' ? { ...outcomeOf(mine), id: id! } : { kind: 'queued' };
    const open = pending(tenant, awb),
      doubts = held(tenant, awb),
      old = [...doubts, ...open].find((w) => open.some((x) => x.id > w.id && replaces(x.action, w.action)));
    if (old) {
      replace(
        old,
        open.find((x) => x.id > old.id && replaces(x.action, old.action)),
      );
      continue;
    }
    // Failed moments ago: leave it to the outbox rather than make the customer wait again.
    const w = open.find((x) => x.next_try_at <= now && !failed.has(x.id) && maySend(x) && !open.some((o) => o !== x && waitsFor(x, o, now)));
    if (!w) {
      const doubt = id === null && doubts.find((x) => Math.max(x.next_try_at, x.sent_at + MAY_ARRIVE_MS) <= now && !failed.has(x.id));
      if (!doubt) return { kind: 'queued' };
      failed.add(doubt.id);
      await look(doubt, priority, now);
      continue;
    }
    let r = await send(w, priority);
    if (r.kind === 'queued') {
      failed.add(w.id);
      if (now - w.created_at <= GIVE_UP_AFTER_MS || w.action === 'opt-out' || !stands(w)) continue;
      addEvent(tenant, awb, w.conv, 'tms_write_rejected', { action: w.action, code: 'GAVE_UP' });
      r = finish(w, 'rejected', { kind: 'rejected', code: 'GAVE_UP' }, 'GAVE_UP');
    }
    if (w.action === 'address' && (r.kind === 'rejected' || r.kind === 'conflict'))
      for (const x of pending(tenant, awb).filter((p) => p.action === 'reattempt')) {
        addEvent(tenant, awb, x.conv, 'tms_write_rejected', { action: 'reattempt', code: 'ADDRESS_NOT_SAVED' });
        finish(x, 'rejected', { kind: 'rejected', code: 'ADDRESS_NOT_SAVED' }, 'ADDRESS_NOT_SAVED');
        markTold(x.id); // the customer hears about the address
      }
  }
}
/** The customer decided something else before this one was settled. It may have reached the TMS, so send() counts it as ours. */
function replace(w: any, by: any) {
  run(`UPDATE writes SET status='replaced', told=1, done_at=? WHERE id=?`, Date.now(), w.id);
  run('UPDATE writes SET next_try_at = MAX(next_try_at, ?) WHERE id=?', w.next_try_at, by.id);
  if (w.status === 'pending')
    addEvent(w.tenant, w.awb, w.conv, 'tms_write_replaced', {
      action: w.action,
      ...summary(w.action, JSON.parse(w.body)),
      by: { action: by.action, ...summary(by.action, JSON.parse(by.body)) },
    });
}
/** Nobody has taken this decision back, and there is no newer one. */
const stands = (w: any) => get('SELECT status FROM writes WHERE id=?', w.id)!.status === 'pending' && !overtakenBy(w.id);
/** Asked again right before every single try, so a retry that is already running stops too. */
const goes = (w: any) => stands(w) && maySend(w);
const sameAddress = (a: Address, b: Address) => a.line1 === b.line1 && a.pincode === b.pincode;
/** Does the TMS already say what this decision asks for? */
const inTms = (action: Action, body: any, s: Shipment): boolean => {
  const b = liveBooking(s, isoDay(clock.now()));
  if (action === 'reattempt') return s.status === 'REATTEMPT_SCHEDULED' && b?.date === body.date && b?.slot === body.slot;
  if (action === 'rto') return /RTO/.test(s.status);
  if (action === 'address') return sameAddress(s.address, body);
  return action === 'payment-mode' ? /PREPAID/.test(s.payment_mode) : s.opted_out;
};
/** Taken back, but the TMS has it. */
function late(w: any, s: Shipment) {
  addEvent(w.tenant, w.awb, w.conv, 'tms_write_done', { action: w.action, ...summary(w.action, JSON.parse(w.body)), late: true });
  finish(w, 'done', { kind: 'done', shipment: s });
}
/** Outbox: was a decision that the customer took back saved all the same? */
async function look(w: any, priority: Priority, now: number) {
  const { tenant, awb, conv, action } = w;
  try {
    const s = await clientFor(tenant).getShipment(awb, priority);
    if (get('SELECT status FROM writes WHERE id=?', w.id)!.status !== 'held') return; // confirmed again meanwhile
    if (inTms(action, JSON.parse(w.body), s)) late(w, s);
    else withdraw(w);
  } catch (e) {
    run('UPDATE writes SET error=?, next_try_at=? WHERE id=?', String((e as Error).message).slice(0, 200), Date.now() + RETRY_LATER_MS, w.id);
    if (now - w.held_at <= GIVE_UP_AFTER_MS) return;
    addEvent(tenant, awb, conv, 'tms_write_rejected', { action, code: 'GAVE_UP' });
    finish(w, 'rejected', { kind: 'rejected', code: 'GAVE_UP' }, 'GAVE_UP');
  }
}
function withdraw(w: any) {
  run(`UPDATE writes SET status='withdrawn', told=1, done_at=? WHERE id=?`, Date.now(), w.id);
  addEvent(w.tenant, w.awb, w.conv, 'tms_write_withdrawn', { action: w.action, ...summary(w.action, JSON.parse(w.body)) });
}

const outcomeOf = (w: any): Outcome => (w.result ? JSON.parse(w.result) : { kind: 'rejected', code: w.error ?? 'UNKNOWN' });
const finish = (w: any, status: 'done' | 'rejected', o: Outcome, error: string | null = null): WriteResult => {
  if (status === 'rejected' && error !== 'GAVE_UP' && get('SELECT status FROM writes WHERE id=?', w.id)!.status === 'held') {
    withdraw(w); // taken back while the TMS was refusing it: nothing to tell
    return { kind: 'queued' };
  }
  run('UPDATE writes SET status=?, error=?, done_at=?, result=? WHERE id=?', status, error, Date.now(), JSON.stringify(o), w.id);
  return { ...o, id: w.id };
};

async function send(w: any, priority: Priority = 'write'): Promise<WriteResult> {
  const { tenant, awb, conv, action } = w;
  const body = JSON.parse(w.body);
  try {
    const tms = clientFor(tenant);
    if (action !== 'opt-out') {
      const s = await tms.getShipment(awb, priority);
      if (!goes(w)) return { kind: 'queued' }; // the TMS was slow, and the customer has said something else since
      if (s.opted_out) return finish(w, 'rejected', { kind: 'opted_out' }, 'OPTED_OUT');
      const cur = liveBooking(s, isoDay(clock.now()));
      if (isBooking(action) && inTms(action, body, s)) {
        addEvent(tenant, awb, conv, 'tms_write_done', { action, ...summary(action, body), note: 'already in the TMS, not sent again' });
        return finish(w, 'done', { kind: 'done', shipment: s });
      }
      // Ours: the last booking we saved, and any we dropped after it that may have arrived all the same.
      const ours = all(
        `SELECT body FROM writes WHERE tenant=?1 AND awb=?2 AND action='reattempt' AND status IN ('done','replaced','held','withdrawn')
        AND id >= COALESCE((SELECT MAX(id) FROM writes WHERE tenant=?1 AND awb=?2 AND action='reattempt' AND status='done'), 0)`,
        tenant,
        awb,
      ).map((x) => JSON.parse(x.body));
      if (w.over) ours.push(JSON.parse(w.over));
      const bookedElsewhere = (action === 'reattempt' || action === 'rto') && cur && !ours.some((o) => o.date === cur.date && o.slot === cur.slot);
      if (bookedElsewhere || GONE.test(s.status)) {
        addEvent(tenant, awb, conv, 'tms_write_skipped', { action, tms_status: s.status, next_attempt: cur });
        return finish(w, 'rejected', { kind: 'conflict', shipment: s }, 'CONFLICT');
      }
      const waited = w.error || Date.now() - w.created_at > STALE_MS; // an earlier try failed, or this server was down
      if (action === 'address' && w.over && waited) {
        const known = all(`SELECT body FROM writes WHERE tenant=? AND awb=? AND action='address'`, tenant, awb).map((x) => JSON.parse(x.body));
        if (![JSON.parse(w.over), ...known].some((x) => sameAddress(s.address, x))) {
          addEvent(tenant, awb, conv, 'tms_write_skipped', { action, tms_address: `${s.address.line1}, ${s.address.city} ${s.address.pincode}` });
          return finish(w, 'rejected', { kind: 'conflict', shipment: s }, 'CONFLICT');
        }
      }
      if (action === 'reattempt' && checkDate(body.date, body.slot, clock.now())) {
        // "this morning", but the TMS was down until the afternoon
        addEvent(tenant, awb, conv, 'tms_write_rejected', { action, code: 'SLOT_PASSED' });
        return finish(w, 'rejected', { kind: 'rejected', code: 'SLOT_PASSED' }, 'SLOT_PASSED');
      }
    }
    const shipment = await tms.write(awb, action, body, w.idem_key, {
      priority,
      onRetry: (attempt, why) => addEvent(tenant, awb, conv, 'tms_write_retry', { action, attempt, why }),
      before: () => {
        if (!goes(w)) return false;
        run('UPDATE writes SET sent_at=? WHERE id=?', Date.now(), w.id);
        return true;
      },
    });
    addEvent(tenant, awb, conv, 'tms_write_done', { action, ...summary(action, body), tms_status: shipment.status });
    return finish(w, 'done', { kind: 'done', shipment });
  } catch (e) {
    const err = e as TmsError;
    if (err instanceof TmsError && !err.retryable) {
      addEvent(tenant, awb, conv, 'tms_write_rejected', { action, code: err.code });
      return finish(w, 'rejected', err.code === 'OPTED_OUT' ? { kind: 'opted_out' } : { kind: 'rejected', code: err.code }, err.code);
    }
    if (!goes(w)) return { kind: 'queued' };
    run('UPDATE writes SET error=?, next_try_at=? WHERE id=?', String(err.message).slice(0, 200), Date.now() + RETRY_LATER_MS, w.id);
    addEvent(tenant, awb, conv, 'tms_write_queued', { action, why: err instanceof TmsError ? err.code : 'ERROR' });
    log.error('tms_write_queued', { awb, action, why: err.message });
    return { kind: 'queued' };
  }
}

/** Outbox: retries writes whose outcome is unknown, a few shipments at a time. */
export async function settlePending(now = Date.now()): Promise<void> {
  const lockOf = (w: any) => `w:${w.tenant}:${w.awb}`;
  const jobs = all(
    `SELECT tenant, awb FROM writes WHERE (told = 0 OR status = 'pending') AND status IN ('pending','held') GROUP BY tenant, awb ORDER BY MIN(id)`,
  ).filter((w) => !locks.has(lockOf(w))); // locked: someone is sending it right now
  await Promise.all(
    Array.from({ length: OUTBOX_PARALLEL }, async () => {
      for (let j; (j = jobs.shift());) {
        const { tenant, awb } = j;
        await withLock(lockOf(j), () => settle(tenant, awb, null, 'customer', now));
      }
    }),
  );
}

/** `back`: the customer had taken it back, but the TMS has it. */
export type Settled = { id: number; conv: string; action: Action; body: any; back: boolean };
/** Finished writes whose conversation has not been updated yet, because of a slow TMS or a crash in between. */
export const untold = (conv: string | null = null): Settled[] =>
  all(
    `SELECT id, conv, action, body, held_at FROM writes WHERE told = 0 AND status IN ('done','rejected') AND conv IS NOT NULL AND conv = COALESCE(?, conv) ORDER BY id`,
    conv,
  ).map((w) => ({
    id: w.id,
    conv: w.conv,
    action: w.action,
    body: JSON.parse(w.body),
    back: w.held_at !== null,
  }));
/** The result if the conversation still needs to hear it. Call it while holding the conversation's lock. */
export function untoldResult(id: number): WriteResult | null {
  const w = get('SELECT status, told, result, error FROM writes WHERE id=?', id);
  if (!w || w.told || (w.status !== 'done' && w.status !== 'rejected')) return null;
  return { ...outcomeOf(w), id };
}
/** Call it in the same transaction that saves the conversation. */
export const markTold = (id: number) => run('UPDATE writes SET told = 1 WHERE id = ?', id);

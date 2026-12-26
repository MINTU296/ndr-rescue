import { config } from './config.ts';
import { addEvent, all, get, isSuppressed, paused, run, saveSetting, saveTenant, setting, tx, upsertShipment } from './db.ts';
import { log } from './log.ts';
import { blockHash, clock, giveUp, remind, settledElsewhere, startConversation, supersede, tellSettled } from './agent/engine.ts';
import { clientFor, settlePending, withLock, within } from './agent/writeback.ts';
import { istNow } from './nlu/when.ts';
import { TmsClient, type Ndr } from './tms/client.ts';
import type { Priority } from './tms/limiter.ts';
import { callNext, sweepCalls } from './voice/calls.ts';

/** `unread`: how many of the oldest pages a full read still has to go through. It starts above 0, because nothing has been read yet. */
export const pilot = { tenant: '', lastSync: 0, lastError: '', lastPage: 1, total: 0, unread: Infinity };
const inPilot = (brand: string) => config.pilotBrands.length === 0 || config.pilotBrands.includes(brand);
export const isQuiet = (now: number) => {
  const h = istNow(now).getUTCHours(),
    { quietStart: s, quietEnd: e } = config;
  return s === e ? false : s > e ? h >= s || h < e : h >= s && h < e;
};
/** The same moment, or the end of the quiet hours if it lies in them. */
export const quietUntil = (t: number) => {
  if (!isQuiet(t)) return t;
  const ist = istNow(t);
  return t - (ist.getTime() % 3600_000) + ((config.quietEnd - ist.getUTCHours() + 24) % 24) * 3600_000;
};

/** The switch in the console wins over AUTO_OUTREACH, and survives a restart. */
export const outreachOn = () => {
  const s = setting('auto_outreach');
  return s === undefined ? config.autoOutreach : s === '1';
};
/** The agent's off switch. It remembers who used it, so that everybody at the desk knows whom to ask. */
export const setPaused = (on: boolean, who = '') => {
  saveSetting('paused', on ? who || 'Somebody' : '');
  log.info('agent_switched', { paused: on });
};
export const setOutreach = (on: boolean) => {
  saveSetting('auto_outreach', on ? '1' : '0');
  log.info('outreach_switched', { on });
};

export function initPilot() {
  if (!config.tmsApiKey) return;
  const c = new TmsClient(config.tmsApiKey);
  saveTenant(c.keyHash, config.tmsApiKey);
  pilot.tenant = c.keyHash;
}

/**
 * New NDRs are appended at the end, so the quick poll reads the last pages. The full sweep reads every page.
 * Both go backwards: a parcel that gets booked leaves the list and everything behind it moves one place forward.
 * Read forwards, a parcel could slip onto a page we had already read. Read backwards, we meet it again.
 * If the TMS fails in the middle of a full read, the next poll goes on from that page instead of waiting for the next sweep.
 */
export async function sync(full: boolean) {
  if (!pilot.tenant) return;
  const tms = clientFor(pilot.tenant);
  let fresh = 0;
  if (full) pilot.unread = Infinity;
  try {
    const first = await tms.listNdr(pilot.unread === Infinity ? 1 : pilot.lastPage),
      last = Math.max(1, Math.ceil(first.total / 50));
    pilot.unread = Math.min(pilot.unread, last);
    for (let n = last; n >= 1; n--) {
      const p = n === last && n === first.page ? first : await tms.listNdr(n),
        before = fresh;
      for (const x of p.data) if (inPilot(x.brand) && upsertShipment(pilot.tenant, x)) fresh++;
      pilot.total = p.total;
      if (n === pilot.unread) pilot.unread--;
      else if (n < last && fresh === before) {
        if (!pilot.unread) break;
        n = pilot.unread + 1;
      } // nothing new here, so on to what is still unread
    }
    pilot.lastPage = last;
    pilot.lastSync = Date.now();
    pilot.lastError = '';
    if (fresh || full) log.info('ndr_sync', { full, fresh, total: pilot.total });
  } catch (e) {
    pilot.lastError = (e as Error).message;
    log.error('ndr_sync_failed', { why: pilot.lastError });
  }
}

/** The webhook is only a hint ("it drops events"): we re-read the NDR from the TMS instead of trusting the body. */
export async function onWebhook(awb: string | null) {
  if (!pilot.tenant) return;
  if (!awb) return sync(false);
  const n = await clientFor(pilot.tenant).getNdr(awb);
  if (n && n.status !== 'closed' && inPilot(n.brand)) upsertShipment(pilot.tenant, n);
}

/** `priority`: a person who clicks does not wait behind the agent's own reads. */
export async function contact(tenant: string, awb: string, priority: Priority = 'background') {
  return withLock(`o:${tenant}:${awb}`, async () => {
    const s = get('SELECT * FROM shipments WHERE tenant=? AND awb=?', tenant, awb);
    if (!s || s.outreach !== 'pending') return null;
    const done = (v: string) => run('UPDATE shipments SET outreach=? WHERE tenant=? AND awb=?', v, tenant, awb);
    if (isSuppressed(tenant, s.phone_hash)) {
      done('suppressed');
      addEvent(tenant, awb, null, 'not_contacted', { why: 'customer has opted out' });
      return null;
    }
    // One extra read per customer: never message someone who opted out elsewhere or is already booked.
    const ship = await clientFor(tenant).getShipment(awb, priority);
    if (ship.opted_out) {
      tx(() => {
        done('suppressed');
        addEvent(tenant, awb, null, 'not_contacted', { why: 'opted out in the TMS' });
        blockHash(tenant, s.phone_hash); // the customer opted out, not the parcel
      });
      return null;
    }
    if (ship.status !== 'NDR') {
      done('skipped');
      addEvent(tenant, awb, null, 'not_contacted', {
        why: ship.next_attempt
          ? `already booked in the TMS for ${ship.next_attempt.date}, ${ship.next_attempt.slot}`
          : /RTO/.test(ship.status)
            ? 'already being returned'
            : `TMS status is ${ship.status}`,
      });
      return null;
    }
    if (!(await supersede(tenant, awb))) {
      done('contacted');
      return null;
    }
    return tx(() => {
      done('contacted');
      return startConversation(tenant, JSON.parse(s.ndr) as Ndr, 'web', ship);
    }); // together, so a crash cannot greet twice
  });
}

/** Newest failures first, so fresh NDRs meet the 30-minute promise even while a backlog drains. */
export async function outreach(limit = 5) {
  if (paused() || !outreachOn() || !pilot.tenant || isQuiet(clock.now())) return;
  for (const s of all('SELECT awb FROM shipments WHERE tenant=? AND outreach=? ORDER BY attempted_at DESC LIMIT ?', pilot.tenant, 'pending', limit)) {
    if (paused() || !outreachOn()) return; // switched off while this batch was running
    try {
      await contact(pilot.tenant, s.awb);
    } catch (e) {
      log.warn('outreach_failed', { awb: s.awb, why: (e as Error).message });
    }
  }
}

const REMINDER_CHECK_MS = 20_000,
  TMS_FAILURES = 3;
/** One reminder, then one phone call if calls are on, then the desk. Reminders and calls respect quiet hours; handing over to the desk contacts nobody. */
export async function followUps(now = clock.now()) {
  const R = config.reminderAfterMin * 60_000,
    H = config.handoffAfterMin * 60_000;
  // The desk first: that needs no TMS, so it must not wait for one that is down.
  for (const c of all(`SELECT id FROM conversations WHERE status='active' AND reminded_at < ?`, now - H))
    if (!(await callNext(c.id, isQuiet(now)))) await giveUp(c.id);
  if (!isQuiet(now) && !paused()) {
    let failed = 0;
    for (const c of all(
      `SELECT id, tenant, awb, channel FROM conversations WHERE status='active' AND reminded_at IS NULL AND last_agent_at < ? AND (last_customer_at IS NULL OR last_customer_at <= last_agent_at)`,
      now - R,
    )) {
      if (c.channel === 'web') {
        try {
          if (await settledElsewhere(c.id, await within(REMINDER_CHECK_MS, clientFor(c.tenant).getShipment(c.awb, 'background')))) continue;
        } catch (e) {
          log.warn('reminder_postponed', { awb: c.awb, why: (e as Error).message });
          if (++failed >= TMS_FAILURES) break; // the TMS is down, so the others would only wait for it too
          continue;
        } // tried again in 20 seconds
      }
      await remind(c.id);
    }
  }
}

export async function drainOutbox() {
  await settlePending();
  await tellSettled();
}

const loop = (name: string, ms: number, fn: () => Promise<unknown>) => {
  const tick = async () => {
    try {
      await fn();
    } catch (e) {
      log.error('loop_failed', { name, why: (e as Error).message });
    }
    setTimeout(tick, ms).unref();
  };
  void tick();
};
export function startLoops() {
  loop('outbox', 5_000, drainOutbox);
  loop('follow_ups', 20_000, () => followUps());
  loop('calls', 30_000, () => sweepCalls());
  if (!pilot.tenant) return;
  let n = 0;
  loop('sync', config.pollIntervalSec * 1000, () => sync(n++ % 30 === 0));
  loop('outreach', 3_000, () => outreach());
  if (config.publicUrl.startsWith('https://'))
    void clientFor(pilot.tenant)
      .registerWebhook(`${config.publicUrl}/webhooks/tms/${webhookSecret()}`)
      .catch((e) => log.warn('webhook_register_failed', { why: e.message }));
}
import { createHmac } from 'node:crypto';
export const webhookSecret = () => createHmac('sha256', config.appSecret).update('webhook').digest('hex').slice(0, 32);

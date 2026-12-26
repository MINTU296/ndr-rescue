import { clock } from '../clock.ts';
import { all, get } from '../db.ts';
import { config } from '../config.ts';
import { quietUntil } from '../orchestrator.ts';

/** Which chats a number is about. Test-hook chats are always left out. */
export type Scope = { since?: number; brand?: string };
const where = (s: Scope): [string, unknown[]] => {
  const w = [`c.channel = 'web'`, 'c.contacted_at IS NOT NULL'],
    p: unknown[] = [];
  if (s.since) {
    w.push('c.contacted_at >= ?');
    p.push(s.since);
  }
  if (s.brand) {
    w.push('c.brand = ?');
    p.push(s.brand);
  }
  return [w.join(' AND '), p];
};
/** Parcels, not chats: one that failed twice has two chats, but it is one order to rescue. */
const parcels = (when: string, name: string) => `COUNT(DISTINCT CASE WHEN ${when} THEN c.awb END) AS ${name}`;
const COUNTS = [
  'COUNT(DISTINCT c.awb) AS contacted',
  parcels('c.last_customer_at IS NOT NULL', 'replied'),
  parcels("c.status = 'resolved' OR c.outcome IN ('reattempt','rto')", 'resolved'),
  parcels("c.outcome = 'reattempt'", 'rescued'),
  parcels("c.outcome = 'failed_again'", 'failed_again'),
  parcels("c.outcome = 'rto'", 'rto'),
  parcels("c.status = 'opted_out'", 'opted_out'),
  parcels("c.status IN ('needs_ops','human')", 'with_desk'),
].join(', ');
/** Of a sorted list. */
export const median = (x: number[]) => (x.length ? (x[Math.floor((x.length - 1) / 2)]! + x[Math.floor(x.length / 2)]!) / 2 : null);
export const CONTACT_TARGET_MIN = 30;
/** When the first message is due. We do not write at night, so after a failure at 23:00 the 30 minutes start at 9:00. */
const dueAt = (failed: number) => quietUntil(failed) + CONTACT_TARGET_MIN * 60_000;

/** "Rescued" = a new delivery is booked in the TMS, not yet delivered. */
export function metrics(scope: Scope = {}, tenant = '') {
  const [W, p] = where(scope);
  const r = get(
    `SELECT ${COUNTS}, COUNT(*) AS chats, SUM(c.cost_inr) AS llm_inr, SUM(c.llm_calls) AS llm_calls FROM conversations c WHERE ${W}`,
    ...p,
  )!;
  const mins = all(
    `SELECT (c.resolved_at - c.contacted_at) / 60000.0 AS m FROM conversations c WHERE ${W} AND c.resolved_at IS NOT NULL AND c.outcome IN ('reattempt','rto') ORDER BY m`,
    ...p,
  ).map((x) => x.m as number);
  const calls = get(
    `SELECT COUNT(*) AS made, COALESCE(SUM(k.answered_at IS NOT NULL),0) AS answered, COALESCE(SUM(k.result IN ('booked','waiting') AND c.outcome = 'reattempt'),0) AS booked, COALESCE(SUM(k.result IN ('returned','waiting') AND c.outcome = 'rto'),0) AS returned, COALESCE(SUM(k.cost_inr),0) AS cost_inr
    FROM calls k JOIN conversations c ON c.id = k.conv WHERE ${W} AND COALESCE(k.result,'') != 'failed'`,
    ...p,
  )!;
  const cost = (r.llm_inr ?? 0) + r.chats * config.channelCostInr + calls.cost_inr;
  return {
    contacted: r.contacted,
    replied: r.replied,
    resolved: r.resolved,
    rescued: r.rescued,
    failed_again: r.failed_again,
    rto: r.rto,
    opted_out: r.opted_out,
    with_desk: r.with_desk,
    rescued_pct: r.contacted ? (100 * r.rescued) / r.contacted : null,
    median_minutes: median(mins),
    cost_inr: cost,
    cost_per_rescue_inr: r.rescued ? cost / r.rescued : null,
    llm_calls: r.llm_calls ?? 0,
    calls,
    waiting: get(`SELECT COUNT(*) AS n FROM shipments WHERE tenant = ? AND outreach = 'pending'`, tenant)!.n,
  };
}

/** Everything the Performance page shows, for one slice. */
export function report(scope: Scope, tenant: string) {
  const [W, p] = where(scope);
  const J = 'FROM conversations c JOIN shipments s ON s.tenant = c.tenant AND s.awb = c.awb';
  // A later failed attempt moves attempted_at past our first message; those pairs say nothing about speed.
  const first = all(
    `SELECT unixepoch(s.attempted_at) * 1000 AS failed, c.contacted_at AS at ${J} WHERE ${W} AND c.contacted_at >= unixepoch(s.attempted_at) * 1000 ORDER BY at - failed`,
    ...p,
  );
  // Still not contacted and already past the target: late, whatever happens next. Leaving them out would flatter the number.
  const late = all(
    `SELECT unixepoch(s.attempted_at) * 1000 AS failed FROM shipments s WHERE s.tenant = ? AND s.outreach = 'pending' AND unixepoch(s.attempted_at) * 1000 < ?${scope.since ? ' AND unixepoch(s.attempted_at) * 1000 >= ?' : ''}${scope.brand ? ' AND s.brand = ?' : ''}`,
    tenant,
    clock.now() - CONTACT_TARGET_MIN * 60_000,
    ...(scope.since ? [scope.since] : []),
    ...(scope.brand ? [scope.brand] : []),
  ).filter((x) => dueAt(x.failed) < clock.now()).length;
  const whole = all(
    `SELECT (c.resolved_at - unixepoch(s.attempted_at) * 1000) / 60000.0 AS m ${J} WHERE ${W} AND c.resolved_at IS NOT NULL AND c.outcome IN ('reattempt','rto') AND m >= 0 ORDER BY m`,
    ...p,
  ).map((x) => x.m as number);
  const by = (col: 'reason' | 'brand' | 'lang') =>
    all(`SELECT c.${col} AS name, ${COUNTS} FROM conversations c WHERE ${W} GROUP BY 1 ORDER BY contacted DESC, name`, ...p);
  const m = metrics(scope, tenant);
  return {
    ...m,
    contact_median_minutes: median(first.map((x) => (x.at - x.failed) / 60_000)),
    since_failure_median_minutes: median(whole),
    contacted_in_time_pct: first.length + late ? (100 * first.filter((x) => x.at <= dueAt(x.failed)).length) / (first.length + late) : null,
    late_not_contacted: late,
    freight_inr: m.rescued * config.rtoCostInr,
    rto_cost_inr: config.rtoCostInr,
    order_value_inr: get(`SELECT COALESCE(SUM(json_extract(s.ndr, '$.cod_amount')),0) AS v ${J} WHERE ${W} AND c.outcome = 'reattempt'`, ...p)!.v,
    by: { reason: by('reason'), brand: by('brand'), lang: by('lang') },
    handoffs: all(
      `SELECT json_extract(e.detail, '$.why') AS why, COUNT(DISTINCT e.conv) AS n FROM events e JOIN conversations c ON c.id = e.conv WHERE e.type = 'handed_to_ops' AND ${W} GROUP BY 1 ORDER BY n DESC, why LIMIT 8`,
      ...p,
    ),
  };
}

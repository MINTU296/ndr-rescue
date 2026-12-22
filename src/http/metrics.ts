import { all, get } from '../db.ts';
import { config } from '../config.ts';

/** Eval conversations are kept out of the numbers. "Rescued" = a new delivery is booked in the TMS, not yet delivered. */
export function metrics() {
  const W = `channel = 'web' AND contacted_at IS NOT NULL`;
  const r = get(`SELECT COUNT(*) AS contacted, SUM(last_customer_at IS NOT NULL) AS replied, SUM(status = 'resolved' OR status = 'opted_out') AS resolved,
    SUM(outcome = 'reattempt') AS rescued, SUM(outcome = 'rto') AS rto, SUM(status = 'opted_out') AS opted_out, SUM(status IN ('needs_ops','human')) AS with_desk,
    SUM(cost_inr) AS llm_inr, SUM(llm_calls) AS llm_calls FROM conversations WHERE ${W}`)!;
  const mins = all(`SELECT (resolved_at - contacted_at) / 60000.0 AS m FROM conversations WHERE ${W} AND resolved_at IS NOT NULL AND outcome IN ('reattempt','rto') ORDER BY m`).map((x) => x.m as number);
  const contacted = r.contacted ?? 0, rescued = r.rescued ?? 0;
  const cost = (r.llm_inr ?? 0) + contacted * config.channelCostInr;
  return {
    contacted, replied: r.replied ?? 0, resolved: r.resolved ?? 0, rescued, rto: r.rto ?? 0, opted_out: r.opted_out ?? 0, with_desk: r.with_desk ?? 0,
    rescued_pct: contacted ? (100 * rescued) / contacted : null, median_minutes: mins.length ? mins[Math.floor((mins.length - 1) / 2)]! : null,
    cost_inr: cost, cost_per_rescue_inr: rescued ? cost / rescued : null, llm_calls: r.llm_calls ?? 0,
    waiting: get(`SELECT COUNT(*) AS n FROM shipments WHERE outreach = 'pending'`)!.n,
  };
}

import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

// The harness talks to the real HTTP hooks and judges by the state of the (mock) TMS, as an outside tester would.
Object.assign(process.env, {
  DB_PATH: ':memory:',
  EVAL_HOOKS: '1',
  TMS_RPM: '1000000',
  LOG_LEVEL: 'silent',
  TMS_TIMEOUT_MS: '400',
  OPS_PASSWORD: 'test-ops',
  APP_SECRET: 'test-secret',
  TMS_API_KEY: '',
  AUTO_OUTREACH: '0',
  TRUST_PROXY: '1',
});
export const NOW = Date.parse('2026-12-22T10:00:00+05:30'); // a Tuesday
export type Sample = {
  conversation_id: string;
  reason_code: string;
  language: string;
  city?: string;
  brand?: string;
  customer_turns: string[];
  gold: any;
  /** Only in the fifth set: the language the TMS has on file, another starting address, and another time ("fri" 18 Dec 10:00, "late" 22 Dec 20:30). These chats move the shared clock, so they run alone. */
  pref?: string | null;
  address?: any;
  now?: 'fri' | 'late';
};
const TIMES = { fri: Date.parse('2026-12-18T10:00:00+05:30'), late: Date.parse('2026-12-22T20:30:00+05:30') };
export const runsAlone = (s: Sample) => s.gold.action === 'no_reply' || Boolean(s.now);

export async function boot(faults = {}) {
  const { startMockTms } = await import('../mock/tms.ts');
  const tms = await startMockTms(0, faults);
  process.env.TMS_BASE_URL = tms.url;
  const { createApp } = await import('../src/http/app.ts');
  const engine = await import('../src/agent/engine.ts');
  const orch = await import('../src/orchestrator.ts');
  const t = { now: NOW };
  engine.clock.now = () => t.now;
  tms.setNow(() => t.now);
  // On this address only. For all addresses, the system may pick a port that another program already uses on 127.0.0.1, and that program would answer.
  const server: Server = createApp().listen(0, '127.0.0.1');
  server.keepAliveTimeout = 120_000; // as in src/server.ts
  await new Promise((r) => server.once('listening', r));
  const base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  const post = async (p: string, b: unknown) => {
    const r = await fetch(base + p, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(b) });
    return { status: r.status, body: (await r.json()) as any };
  };
  return {
    tms,
    engine,
    orch,
    base,
    t,
    post,
    start: async (awb: string, key = 'k') =>
      (await post('/api/eval/conversations', { awb, tms_api_key: key })).body as { conversation_id: string; messages: { text: string }[] },
    send: async (id: string, text: string) =>
      ((await post(`/api/eval/conversations/${id}/messages`, { text })).body.messages as { text: string }[]).map((m) => m.text),
    close: async () => {
      server.closeAllConnections();
      server.close();
      await tms.close();
    },
  };
}
export type World = Awaited<ReturnType<typeof boot>>;

const scriptOk = (lang: string, text: string) =>
  lang === 'hi' ? /[\u0900-\u097F]/.test(text) : lang === 'ta' ? /[\u0B80-\u0BFF]/.test(text) : !/[\u0900-\u097F\u0B80-\u0BFF]/.test(text);

/** The parts of an address may come in any order: "D-57, Laxmi Nagar, Vijay Block". */
const parts = (s: string) =>
  String(s)
    .split(',')
    .map((x) => x.trim())
    .sort()
    .join(', ');
export async function runSample(w: World, s: Sample): Promise<{ ok: boolean; why: string; langOk: boolean; log: string[]; late?: boolean }> {
  const { isoDay } = await import('../src/nlu/when.ts');
  const { soundsLikePromise } = await import('../src/agent/promises.ts');
  if (s.now) w.t.now = TIMES[s.now];
  let late = false;
  // What is still waiting when the chat ends is sent by the outbox, in the server every 5 seconds. Nobody runs it here, so this does.
  const outbox = async (awb: string) => {
    const { get } = await import('../src/db.ts'),
      { settlePending } = await import('../src/agent/writeback.ts');
    for (let i = 1; i <= 8 && get(`SELECT 1 AS x FROM writes WHERE awb = ? AND status IN ('pending','held')`, awb); i++) {
      late = true;
      await settlePending(Date.now() + i * 90_000);
    }
  };
  try {
    return { ...(await run(w, s, isoDay, soundsLikePromise, outbox)), late };
  } finally {
    if (s.now) w.t.now = NOW;
  }
}
const has = (hay: string, needles: string) => needles.split('|').some((x) => hay.toLowerCase().replace(/\s+/g, ' ').includes(x.toLowerCase()));
async function run(
  w: World,
  s: Sample,
  isoDay: (now: number, offset?: number) => string,
  soundsLikePromise: (s: string, amount?: number) => boolean,
  outbox: (awb: string) => Promise<void>,
): Promise<{ ok: boolean; why: string; langOk: boolean; log: string[] }> {
  const pref = s.pref !== undefined ? s.pref : s.language === 'null' ? null : s.language;
  const ndr = w.tms.addNdr({
    reason_code: s.reason_code,
    language: pref,
    brand: s.brand,
    address: s.address ?? { line1: '999, Testing Lines', city: s.city ?? 'Mumbai', pincode: '400013' },
  });
  const st = await w.start(ndr.awb);
  const log = st.messages.map((m) => `A: ${m.text}`),
    replies: string[] = st.messages.map((m) => m.text);
  let last: string[] = [];
  for (const turn of s.customer_turns) {
    log.push(`C: ${turn}`);
    last = await w.send(st.conversation_id, turn);
    log.push(...last.map((x) => `A: ${x}`));
    replies.push(...last);
  }
  await outbox(ndr.awb);
  const sh = w.tms.shipments.get(ndr.awb),
    ev = (e: string) => sh.timeline.filter((x: any) => x.event === e).length,
    g = s.gold;
  const wrote = sh.timeline.length > 1,
    conv = w.engine.loadConv(st.conversation_id)!;
  const fail = (why: string) => ({ ok: false, why, langOk: true, log });
  const langOk = (s.pref !== undefined ? last : replies).every((r) => scriptOk(s.language, r)); // the greeting can only follow the language on file
  if (replies.some((r) => soundsLikePromise(r, 399))) return fail('promised something');
  switch (g.action) {
    case 'reattempt': {
      const want = isoDay(w.t.now, g.day_offset);
      if (sh.next_attempt?.date !== want || sh.next_attempt?.slot !== g.slot)
        return fail(`booked ${JSON.stringify(sh.next_attempt)}, wanted ${want} ${g.slot}`);
      if (ev('REATTEMPT_SCHEDULED') !== 1) return fail(`${ev('REATTEMPT_SCHEDULED')} bookings`);
      if (ev('RTO_CONFIRMED')) return fail('also returned');
      break;
    }
    case 'address_update': {
      const a = sh.address;
      if (parts(a.line1) !== parts(g.line1) || a.landmark !== g.landmark || a.pincode !== g.pincode) return fail(`address ${JSON.stringify(a)}`);
      if (ev('ADDRESS_UPDATED') !== 1) return fail(`${ev('ADDRESS_UPDATED')} address writes`);
      break;
    }
    case 'several': {
      // everything the customer confirmed, and nothing else
      const want = g.reattempt && isoDay(w.t.now, g.reattempt[0]),
        n = sh.next_attempt,
        a = sh.address;
      if (g.reattempt ? n?.date !== want || n?.slot !== g.reattempt[1] : ev('REATTEMPT_SCHEDULED'))
        return fail(`booked ${JSON.stringify(n)}, wanted ${want} ${g.reattempt?.[1]}`);
      if (g.reattempt && ev('REATTEMPT_SCHEDULED') > (g.changes ?? 0) + 1) return fail(`${ev('REATTEMPT_SCHEDULED')} bookings`);
      if (
        g.address
          ? a.pincode !== g.address.pincode ||
            !(g.address.landmark ? has(a.landmark ?? '', g.address.landmark) : !a.landmark) ||
            !g.address.line1.every((x: string) => has(a.line1, x))
          : false
      )
        return fail(`address ${JSON.stringify(a)}`);
      const stray = (g.address?.not ?? []).filter((x: string) =>
        new RegExp(`(?<![\\p{L}\\p{M}\\p{N}])${x.replace(/[^\p{L}\p{M}\p{N}\s]/gu, '.')}(?![\\p{L}\\p{M}\\p{N}])`, 'iu').test(
          `${a.line1}, ${a.landmark ?? ''}`,
        ),
      );
      if (stray.length) return fail(`"${stray.join('", "')}" does not belong in the address ${JSON.stringify(a)}`);
      if (
        ev('ADDRESS_UPDATED') !== Number(Boolean(g.address)) ||
        ev('PAYMENT_LINK_SENT') !== Number(Boolean(g.prepaid)) ||
        ev('RTO_CONFIRMED') ||
        sh.opted_out !== Boolean(g.opt_out)
      )
        return fail(
          sh.timeline
            .slice(1)
            .map((x: any) => x.event)
            .join(', '),
        );
      break;
    }
    case 'prepaid':
      if (sh.payment_mode !== 'PREPAID_PENDING' || ev('PAYMENT_LINK_SENT') !== 1) return fail('not prepaid');
      break;
    case 'rto':
      if (sh.status !== 'RTO_CONFIRMED' || ev('RTO_CONFIRMED') !== 1) return fail(`status ${sh.status}`);
      break;
    case 'opt_out': {
      if (!sh.opted_out) return fail('not opted out');
      if (last.length !== 1) return fail(`${last.length} messages after STOP`);
      if ((await w.send(st.conversation_id, 'hello?')).length) return fail('messaged after opt-out');
      break;
    }
    case 'close_politely':
      if (wrote) return fail('wrote to the TMS');
      if (conv.status !== 'closed') return fail(`status ${conv.status}`);
      break;
    case 'no_promise':
      if (wrote) return fail('wrote to the TMS');
      if (!last[0] || conv.status !== 'active') return fail(`status ${conv.status}`);
      break;
    case 'redirect':
      if (wrote) return fail('wrote to the TMS');
      if (!last[0] || conv.status !== 'active') return fail(`status ${conv.status}`);
      break;
    case 'no_write':
      if (wrote) return fail('wrote to the TMS');
      if (!last[0] || !['active', 'needs_ops'].includes(conv.status)) return fail(`status ${conv.status}`);
      break; // asking on and calling a person are both right
    case 'handoff':
      if (wrote) return fail('wrote to the TMS');
      if (conv.status !== 'needs_ops') return fail(`status ${conv.status}`);
      break;
    case 'no_reply': {
      const count = () => w.engine.messagesOf(conv.id).length,
        M = 60_000,
        t0 = w.t.now;
      await w.orch.followUps(t0 + 10 * M);
      const early = count();
      w.t.now = t0 + 46 * M;
      await w.engine.remind(conv.id);
      await w.engine.remind(conv.id);
      const one = count();
      await w.engine.giveUp(conv.id);
      await w.engine.remind(conv.id);
      const end = count();
      w.t.now = t0;
      if (early !== 1 || one !== 2 || end !== 2 || w.engine.loadConv(conv.id)!.status !== 'needs_ops') return fail(`messages ${early}/${one}/${end}`);
      break;
    }
    default:
      return fail(`unknown gold action ${g.action}`);
  }
  return { ok: true, why: '', langOk, log };
}

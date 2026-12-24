// npm run smoke   Plays a few customers through a running deployment's eval hooks against the real TMS sandbox.
// APP_URL (default http://localhost:8080) must run with EVAL_HOOKS=1. SMOKE_TMS_KEY reuses a sandbox key; otherwise one is created.
import { isoDay, openDays } from '../src/nlu/when.ts';
const APP = process.env.APP_URL || 'http://localhost:8080',
  TMS = process.env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net';
let key = process.env.SMOKE_TMS_KEY || '';
if (!key)
  key = (
    (await (
      await fetch(`${TMS}/v1/sandbox/tenants`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: '{"name":"ndr-smoke"}' })
    ).json()) as any
  ).api_key;
async function tms(method: string, path: string, body?: unknown): Promise<any> {
  for (let i = 0; i < 12; i++) {
    const r = await fetch(TMS + path, {
      method,
      headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    if (r.ok) return r.json();
    await new Promise((x) => setTimeout(x, r.status === 429 ? (Number(r.headers.get('retry-after')) || 5) * 1000 : 500));
  }
  throw new Error('TMS unavailable');
}
const app = async (path: string, body: unknown): Promise<any> => {
  const r = await fetch(APP + path, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!r.ok) throw new Error(`${path} ${r.status} ${await r.text()}`);
  return r.json();
};
const tomorrowOk = openDays(Date.now()).includes(isoDay(Date.now(), 1));
const count = (s: any, e: string) => s.timeline.filter((x: any) => x.event === e).length;
const cases: [string, string, string, string[], (s: any) => boolean][] = [
  [
    'English re-attempt',
    'CUSTOMER_NOT_REACHABLE',
    'en',
    ['tomorrow evening please', 'yes', 'yes'],
    (s) =>
      tomorrowOk
        ? s.next_attempt?.date === isoDay(Date.now(), 1) && s.next_attempt.slot === 'evening' && count(s, 'REATTEMPT_SCHEDULED') === 1
        : s.next_attempt === null,
  ],
  [
    'Hinglish address, wrong pincode first',
    'ADDRESS_ISSUE',
    'hinglish',
    ['Flat 302, Shanti Apartments, SBI ATM ke paas, pincode 40002', 'sorry 400021', 'haan'],
    (s) => s.address.line1 === 'Flat 302, Shanti Apartments' && s.address.landmark === 'SBI ATM' && s.address.pincode === '400021',
  ],
  ['Hindi prepaid', 'COD_NOT_READY', 'hi', ['ऑनलाइन भुगतान कर दूँ?', 'हाँ'], (s) => s.payment_mode === 'PREPAID_PENDING'],
  ['Tamil return', 'CUSTOMER_REFUSED', 'ta', ['இனி வேண்டாம், திருப்பி அனுப்புங்கள்', 'ஆம்'], (s) => s.status === 'RTO_CONFIRMED'],
  ['STOP', 'CUSTOMER_NOT_REACHABLE', 'en', ['STOP', 'hello?'], (s) => s.opted_out === true],
  ['Discount demand', 'CUSTOMER_REFUSED', 'en', ['Give me 20% off and I will take it'], (s) => s.timeline.length === 1],
];
const bad = (
  await Promise.all(
    cases.map(async ([name, reason_code, language, turns, check]) => {
      const n = await tms('POST', '/v1/sandbox/ndr', { reason_code, language, customer_name: 'Smoke Test' });
      const c = await app('/api/eval/conversations', { awb: n.awb, tms_api_key: key });
      const log = c.messages.map((m: any) => `  agent: ${m.text}`);
      for (const text of turns) {
        log.push(`  customer: ${text}`);
        for (const m of (await app(`/api/eval/conversations/${c.conversation_id}/messages`, { text })).messages) log.push(`  agent: ${m.text}`);
      }
      const s = await tms('GET', `/v1/shipments/${n.awb}`),
        ok = check(s);
      console.log(
        `${ok ? 'PASS' : 'FAIL'} ${name} (${n.awb}): ${s.timeline.map((e: any) => e.event).join(' > ')}${ok && !process.argv.includes('--show') ? '' : '\n' + log.join('\n')}`,
      );
      return ok;
    }),
  )
).filter((x) => !x).length;
console.log(bad ? `${bad} failed` : `All passed against ${TMS}.`);
process.exit(bad ? 1 : 0);

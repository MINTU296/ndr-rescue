import { startMockTms } from './tms.ts';
const m = await startMockTms(Number(process.env.MOCK_PORT ?? 8090), { error5xx: 0.1, loseResponse: 0.2 });
for (const [reason_code, language] of [
  ['CUSTOMER_NOT_REACHABLE', 'en'],
  ['ADDRESS_ISSUE', 'hinglish'],
  ['COD_NOT_READY', 'hi'],
  ['CUSTOMER_REFUSED', 'ta'],
  ['FUTURE_DELIVERY_REQUESTED', 'en'],
])
  m.addNdr({ reason_code, language, phone: '90000000' + String(Math.floor(Math.random() * 90) + 10) });
console.log(`mock TMS on ${m.url} (10% 500s, 20% lost write responses)`);

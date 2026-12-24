import { createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { isoDay, weekday } from '../src/nlu/when.ts';

/**
 * A local stand-in for the TMS sandbox, matched to the behaviour observed on the real one
 * (error codes, idempotent replay, status rules), plus the faults we need on demand.
 */
export type Faults = { error5xx: number; loseResponse: number; hang: number; rateLimit: number };
export type MockTms = {
  url: string;
  close: () => Promise<void>;
  shipments: Map<string, any>;
  faults: Faults;
  requests: { method: string; path: string; key: string | null }[];
  now: () => number;
  setNow: (f: () => number) => void;
  addNdr: (o: any) => any;
};

export async function startMockTms(port = 0, faults: Partial<Faults> = {}): Promise<MockTms> {
  const f: Faults = { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0, ...faults };
  const shipments = new Map<string, any>();
  const ndrs: any[] = [];
  const idem = new Map<string, any>();
  const requests: MockTms['requests'] = [];
  let now = () => Date.now();
  let n = 0;
  const hits = new Map<string, number[]>();
  const addNdr = (o: any) => {
    const id = String(++n).padStart(6, '0');
    const ndr = {
      ndr_id: `NDRM${id}`,
      awb: `DLVM${id}`,
      brand: o.brand ?? 'Wakefit',
      reason_code: o.reason_code ?? 'CUSTOMER_NOT_REACHABLE',
      courier_remark: o.courier_remark ?? 'Phone switched off, no answer at door',
      attempt_no: 1,
      attempted_at: new Date(now()).toISOString(),
      payment_mode: 'COD',
      cod_amount: 399,
      customer: { name: o.customer_name ?? 'Meenal Testkar', phone: o.phone ?? '9000000001', preferred_language: o.language ?? null },
      address: o.address ?? { line1: '999, Testing Lines', city: o.city ?? 'Mumbai', pincode: '400013' },
      items: [{ sku: 'SKU1', name: 'Kurta', qty: 1 }],
    };
    ndrs.push(ndr);
    shipments.set(ndr.awb, {
      awb: ndr.awb,
      brand: ndr.brand,
      status: 'NDR',
      payment_mode: 'COD',
      cod_amount: 399,
      address: { ...ndr.address },
      next_attempt: null,
      opted_out: false,
      timeline: [{ at: ndr.attempted_at, event: 'DELIVERY_FAILED', detail: ndr.reason_code }],
    });
    return ndr;
  };
  const err = (s: number, code: string, message = code) => ({ s, b: { error: { code, message } } });
  const pin = (p: string) => ({ pincode: p, valid: /^\d{6}$/.test(p), serviceable: /^(400|110|560|302|411|641|226|500|600|800)0[1-9]\d$/.test(p) });
  const act = (sh: any, action: string, b: any): { s: number; b: any } => {
    const log = (event: string, detail = '') => sh.timeline.push({ at: new Date(now()).toISOString(), event, detail });
    if (action === 'opt-out') {
      sh.opted_out = true;
      log('CUSTOMER_OPTED_OUT');
    } else if (sh.opted_out) return err(409, 'OPTED_OUT');
    else if (action === 'reattempt') {
      if (!['morning', 'afternoon', 'evening'].includes(b.slot)) return err(422, 'BAD_SLOT');
      if (!(b.date >= isoDay(now()) && b.date <= isoDay(now(), 3)) || weekday(b.date) === 0) return err(422, 'BAD_DATE');
      sh.status = 'REATTEMPT_SCHEDULED';
      sh.next_attempt = { date: b.date, slot: b.slot };
      log('REATTEMPT_SCHEDULED', `${b.date} ${b.slot}`);
    } else if (action === 'address') {
      if (!b.line1 || String(b.line1).length < 5) return err(422, 'BAD_ADDRESS');
      if (!pin(b.pincode).valid) return err(422, 'BAD_PINCODE');
      if (!pin(b.pincode).serviceable) return err(422, 'NOT_SERVICEABLE');
      sh.address = b;
      log('ADDRESS_UPDATED', b.pincode);
    } else if (action === 'payment-mode') {
      sh.payment_mode = 'PREPAID_PENDING';
      sh.payment_link = `https://pay.example/${sh.awb}`;
      log('PAYMENT_LINK_SENT', sh.payment_link);
    } else if (action === 'rto') {
      sh.status = 'RTO_CONFIRMED';
      /* like the real one, next_attempt stays */ log('RTO_CONFIRMED', b.reason);
    } else return err(404, 'NOT_FOUND');
    const { timeline, brand, cod_amount, ...pub } = sh;
    return { s: 200, b: { payment_link: null, ...pub } };
  };
  const server: Server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const u = new URL(req.url!, 'http://x');
      const p = u.pathname;
      const body = raw ? JSON.parse(raw) : {};
      const send = (r: { s: number; b: any }, h: Record<string, string> = {}) => {
        res.writeHead(r.s, { 'content-type': 'application/json', ...h });
        res.end(JSON.stringify(r.b));
      };
      const key = (req.headers['idempotency-key'] as string) ?? null;
      requests.push({ method: req.method!, path: p, key });
      if (p === '/v1/sandbox/tenants' && req.method === 'POST')
        return send({ s: 201, b: { name: body.name ?? 'local', api_key: 'local-' + Math.random().toString(36).slice(2, 12) } });
      const auth = String(req.headers.authorization ?? '');
      if (!auth.startsWith('Bearer ')) return send(err(401, 'UNAUTHORIZED'));
      if (f.rateLimit) {
        const t = (hits.get(auth) ?? []).filter((x) => Date.now() - x < 60_000);
        if (t.length >= f.rateLimit) return send(err(429, 'RATE_LIMITED'), { 'retry-after': '1' });
        hits.set(auth, [...t, Date.now()]);
      }
      if (Math.random() < f.error5xx) return send(err(500, 'INTERNAL', 'Upstream timeout'));
      const seg = p.split('/');
      if (req.method === 'GET' && p === '/v1/ndr') {
        const awb = u.searchParams.get('awb');
        const st = u.searchParams.get('status');
        const list = ndrs.filter((x) => (awb ? x.awb === awb : !st || (st === 'open') === (shipments.get(x.awb).status === 'NDR')));
        const page = Number(u.searchParams.get('page') ?? 1),
          per = Math.min(50, Number(u.searchParams.get('per_page') ?? 50));
        return send({
          s: 200,
          b: {
            data: list.slice((page - 1) * per, page * per),
            page,
            per_page: per,
            total: list.length,
            next_page: page * per < list.length ? page + 1 : null,
          },
        });
      }
      if (req.method === 'GET' && seg[2] === 'pincodes') return send({ s: 200, b: pin(seg[3]!) });
      if (p === '/v1/sandbox/ndr') return send({ s: 201, b: addNdr(body) });
      if (p === '/v1/webhooks') return send({ s: 201, b: { ok: true } });
      const sh = shipments.get(seg[3] ?? '');
      if (!sh) return send(err(404, 'NOT_FOUND'));
      if (req.method === 'GET') return send({ s: 200, b: sh });
      const k = key && `${auth}:${key}`;
      const r = k && idem.has(k) ? idem.get(k) : act(sh, seg[4]!, body);
      if (k && r.s < 400) idem.set(k, r);
      // The write has happened; now lose the answer.
      if (Math.random() < f.loseResponse) return void req.socket.destroy();
      if (Math.random() < f.hang) return;
      send(r);
    });
  });
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  return {
    url: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    shipments,
    faults: f,
    requests,
    now: () => now(),
    setNow: (x) => {
      now = x;
    },
    addNdr,
    close: () =>
      new Promise((r) => {
        server.closeAllConnections();
        server.close(() => r());
      }),
  };
}

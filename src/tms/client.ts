import { createHash } from 'node:crypto';
import { config } from '../config.ts';
import { log } from '../log.ts';
import { RateLimiter, type Priority } from './limiter.ts';

export type Slot = 'morning' | 'afternoon' | 'evening';
export type Address = { line1: string; landmark?: string | null; city: string; pincode: string };
export type Ndr = {
  ndr_id: string;
  awb: string;
  brand: string;
  reason_code: string;
  courier_remark: string;
  attempt_no: number;
  attempted_at: string;
  payment_mode: string;
  cod_amount: number;
  customer: { name: string; phone: string; preferred_language: string | null };
  address: Address;
  items: { sku: string; name: string; qty: number }[];
  status?: string;
};
export type Shipment = {
  awb: string;
  status: string;
  payment_mode: string;
  payment_link?: string | null;
  address: Address;
  next_attempt: { date: string; slot: Slot } | null;
  opted_out: boolean;
  timeline?: { at: string; event: string; detail: string }[];
};
/** The booking that still counts. When an attempt fails again, the parcel goes back to NDR with the old slot still on it. */
export const liveBooking = (s: Shipment, today: string) =>
  s.status === 'NDR' && s.next_attempt && s.next_attempt.date <= today ? null : s.next_attempt;
export type Page = { data: Ndr[]; page: number; total: number; next_page: number | null };

/** `retryable` means we do not know whether the call took effect; anything else is a definite answer. */
export class TmsError extends Error {
  status: number;
  code: string;
  retryable: boolean;
  constructor(status: number, code: string, message: string, retryable: boolean) {
    super(message);
    this.status = status;
    this.code = code;
    this.retryable = retryable;
  }
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const limiters = new Map<string, RateLimiter>();
const limiterFor = (keyHash: string) => {
  let l = limiters.get(keyHash);
  if (!l) limiters.set(keyHash, (l = new RateLimiter(config.tmsRpm)));
  return l;
};
export const hashKey = (k: string) => createHash('sha256').update(k).digest('hex').slice(0, 16);

type Opts = {
  body?: unknown;
  idempotencyKey?: string;
  priority?: Priority;
  onRetry?: (n: number, why: string) => void;
  /** Asked right before every try. False: do not send it any more. */
  before?: () => boolean;
};

// Serviceability is the same for everyone, so one short-lived cache saves scarce requests.
const pinCache = new Map<string, { at: number; v: { valid: boolean; serviceable: boolean } }>();

export class TmsClient {
  readonly keyHash: string;
  private readonly key: string;
  private readonly base: string;
  private readonly limiter: RateLimiter;

  constructor(apiKey: string, base = config.tmsBaseUrl) {
    this.key = apiKey;
    this.base = base;
    this.keyHash = hashKey(apiKey);
    this.limiter = limiterFor(this.keyHash);
  }

  private async request<T>(method: string, path: string, o: Opts = {}): Promise<T> {
    if (method === 'POST' && !o.idempotencyKey && !path.startsWith('/v1/sandbox') && path !== '/v1/webhooks') {
      throw new Error(`refusing to send ${path} without an idempotency key`);
    }
    let last = new TmsError(0, 'NETWORK', 'no attempt made', true);
    for (let attempt = 1; attempt <= config.tmsMaxAttempts; attempt++) {
      await this.limiter.acquire(o.priority);
      if (o.before && !o.before()) throw new TmsError(0, 'TAKEN_BACK', 'taken back before it was sent', true);
      let waitMs = Math.min(4000, 250 * 2 ** (attempt - 1)) * (0.5 + Math.random() / 2);
      try {
        const res = await fetch(this.base + path, {
          method,
          headers: {
            authorization: `Bearer ${this.key}`,
            ...(o.body !== undefined ? { 'content-type': 'application/json' } : {}),
            ...(o.idempotencyKey ? { 'idempotency-key': o.idempotencyKey } : {}),
          },
          body: o.body !== undefined ? JSON.stringify(o.body) : undefined,
          signal: AbortSignal.timeout(config.tmsTimeoutMs),
        });
        const text = await res.text(); // a cut-off body throws here and is retried like any lost response
        let json: any = null;
        try {
          json = JSON.parse(text);
        } catch {
          /* handled below */
        }
        if (res.ok && json !== null) return json as T;
        const code = json?.error?.code ?? `HTTP_${res.status}`;
        if (res.status === 429) {
          const ra = Number(res.headers.get('retry-after'));
          waitMs = Number.isFinite(ra) && ra > 0 ? Math.min(ra, 60) * 1000 : 5000;
          this.limiter.pause(waitMs);
          last = new TmsError(429, 'RATE_LIMITED', 'rate limited', true);
        } else if (res.ok || res.status >= 500 || res.status === 408) {
          last = new TmsError(res.status, code, json?.error?.message ?? 'server error', true);
        } else {
          throw new TmsError(res.status, code, json?.error?.message ?? 'request rejected', false);
        }
      } catch (e) {
        if (e instanceof TmsError && !e.retryable) throw e;
        if (!(e instanceof TmsError))
          last = new TmsError(0, 'NETWORK', /timeout|abort/i.test((e as Error).name) ? 'timeout, no answer' : 'cannot be reached', true);
      }
      log.warn('tms_retry', { method, path: path.split('?')[0], attempt, code: last.code });
      if (attempt < config.tmsMaxAttempts) {
        o.onRetry?.(attempt, last.code);
        await sleep(waitMs);
      }
    }
    throw last;
  }

  listNdr(page: number, status: 'open' | 'closed' = 'open', perPage = 50) {
    return this.request<Page>('GET', `/v1/ndr?status=${status}&page=${page}&per_page=${perPage}`, { priority: 'background' });
  }

  async getNdr(awb: string): Promise<Ndr | null> {
    try {
      const p = await this.request<Page>('GET', `/v1/ndr?awb=${encodeURIComponent(awb)}`);
      return p.data.find((n) => n.awb === awb) ?? null;
    } catch (e) {
      if (e instanceof TmsError && e.status === 404) return null;
      throw e;
    }
  }

  getShipment(awb: string, priority: Priority = 'customer') {
    return this.request<Shipment>('GET', `/v1/shipments/${encodeURIComponent(awb)}`, { priority });
  }

  async checkPincode(pin: string): Promise<{ valid: boolean; serviceable: boolean }> {
    if (!/^[1-9]\d{5}$/.test(pin)) return { valid: false, serviceable: false };
    const hit = pinCache.get(this.base + pin);
    if (hit && Date.now() - hit.at < 10 * 60_000) return hit.v;
    const v = await this.request<{ valid: boolean; serviceable: boolean }>('GET', `/v1/pincodes/${pin}`);
    pinCache.set(this.base + pin, { at: Date.now(), v });
    return v;
  }

  write(awb: string, action: string, body: unknown, idempotencyKey: string, o: Pick<Opts, 'priority' | 'onRetry' | 'before'> = {}) {
    return this.request<Shipment>('POST', `/v1/shipments/${encodeURIComponent(awb)}/${action}`, { priority: 'write', ...o, body, idempotencyKey });
  }

  registerWebhook(url: string) {
    return this.request<unknown>('POST', '/v1/webhooks', { body: { url }, priority: 'background' });
  }
}

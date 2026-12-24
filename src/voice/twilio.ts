import { createHmac, timingSafeEqual } from 'node:crypto';
import { config } from '../config.ts';

/**
 * `maybePlaced`: Twilio did not answer, so the phone may be ringing. Twilio has no idempotency key,
 * so in that case we must not try again: the customer would get two calls.
 */
export class PhoneError extends Error {
  readonly maybePlaced: boolean;
  readonly known: boolean;
  constructor(message: string, maybePlaced: boolean, known = true) {
    super(message);
    this.maybePlaced = maybePlaced;
    this.known = known;
  }
}
/** What the desk reads. Twilio's own texts contain the phone number. */
const WHY: Record<number, string> = {
  20003: 'Twilio did not accept the account keys',
  20429: 'too many calls at once',
  21210: 'TWILIO_FROM is not a number of this Twilio account',
  21212: 'TWILIO_FROM is not a valid number',
  21211: 'the phone number is not valid',
  21217: 'the phone number is not valid',
  21214: 'the phone number cannot be reached',
  21215: 'calls to this country are not enabled in Twilio',
  21219: 'a Twilio trial account can only call verified numbers',
};
const NOT_SENT = new Set(['ECONNREFUSED', 'ENOTFOUND', 'EAI_AGAIN']);

async function api(method: 'GET' | 'POST', path: string, form?: Record<string, string>): Promise<any> {
  let res: Response;
  try {
    res = await fetch(`${config.twilioBaseUrl}/2010-04-01/Accounts/${config.twilioSid}${path}`, {
      method,
      body: form && new URLSearchParams(form),
      signal: AbortSignal.timeout(10_000),
      headers: { authorization: 'Basic ' + Buffer.from(`${config.twilioSid}:${config.twilioToken}`).toString('base64') },
    });
  } catch (e) {
    throw new PhoneError('Twilio did not answer', !NOT_SENT.has((e as any)?.cause?.code));
  }
  const body: any = await res.json().catch(() => null);
  if (res.ok && body) return body;
  throw new PhoneError(WHY[body?.code] ?? `Twilio error ${body?.code ?? res.status}`, res.ok || res.status >= 500, body?.code in WHY);
}

/** Rings for 25 seconds, and never lasts longer than 4 minutes. Nothing is recorded. */
export async function placeCall(to: string, url: string, statusUrl: string): Promise<string> {
  const form = { To: to, From: config.twilioFrom, Url: url, StatusCallback: statusUrl };
  try {
    return (await api('POST', '/Calls.json', { ...form, Method: 'POST', StatusCallbackMethod: 'POST', Timeout: '25', TimeLimit: '240' })).sid;
  } catch (e) {
    if (!(e instanceof PhoneError) || e.maybePlaced || e.known) throw e;
    return (await api('POST', '/Calls.json', form)).sid; // refused for a reason we do not know: trial accounts accept fewer fields. Nothing rang yet.
  }
}
export const fetchCall = async (sid: string): Promise<{ status: string; seconds: number }> => {
  const c = await api('GET', `/Calls/${encodeURIComponent(sid)}.json`);
  return { status: String(c.status), seconds: Number(c.duration) || 0 };
};

/** Twilio signs every request: the exact URL we gave it, then each field name and value in name order. */
export const signature = (token: string, url: string, form: Record<string, unknown>) =>
  createHmac('sha1', token)
    .update(
      Object.keys(form)
        .sort()
        .reduce((s, k) => s + k + String(form[k]), url),
    )
    .digest('base64');
export function fromTwilio(url: string, form: Record<string, unknown>, header: string): boolean {
  if (!config.twilioToken) return false; // without a secret anyone could sign
  const a = Buffer.from(signature(config.twilioToken, url, form)),
    b = Buffer.from(header);
  return a.length === b.length && timingSafeEqual(a, b);
}

/** Indian mobile numbers as they come from the TMS, in the form that Twilio dials. Null if it is not one. */
export function dialable(phone: string): string | null {
  const d = phone.replace(/\D/g, '').replace(/^0+/, ''),
    n = d.length === 12 && d.startsWith('91') ? d.slice(2) : d;
  return /^[6-9]\d{9}$/.test(n) ? '+91' + n : null;
}

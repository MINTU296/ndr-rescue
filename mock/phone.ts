import { createHmac, randomBytes } from 'node:crypto';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

/**
 * A local stand-in for Twilio's phone calls: the same request to place one, the same signed requests back to the app,
 * and the same small set of spoken commands. Anything the real one would refuse throws here, so a test notices.
 * The person on the phone is played by a test, or by you on the page of `npm run mock-phone`.
 * It shares no code with the app: importing the app's settings here would fix them before a test can point them at the fake TMS.
 */
const signature = (token: string, url: string, form: Record<string, string>) =>
  createHmac('sha1', token)
    .update(
      url +
        Object.entries(form)
          .sort(([a], [b]) => (a < b ? -1 : 1))
          .flat()
          .join(''),
    )
    .digest('base64');
const VOICES: Record<string, RegExp> = {
  'en-IN': /^Polly\.(Aditi|Raveena|Kajal-Neural)$/,
  'hi-IN': /^Polly\.(Aditi|Kajal-Neural)$|^Google\.hi-IN-Wavenet-[A-F]$/,
  'ta-IN': /^Google\.ta-IN-(Wavenet|Standard)-[CD]$/,
};
export type Phone = Awaited<ReturnType<typeof startMockPhone>>;
export type Ringing = {
  sid: string;
  to: string;
  status: string;
  heard: string[];
  lang: string;
  keys: string;
  hops: number;
  next: string | null;
  form: URLSearchParams;
  startedAt: number;
};

const text = (x: string) => {
  if (/&(?!amp;|lt;|gt;|quot;)|[<>]/.test(x)) throw new Error('bad XML text: ' + x);
  return x
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, '&');
};
const attrs = (s: string) => Object.fromEntries([...s.matchAll(/([a-zA-Z]+)="([^"]*)"/g)].map((m) => [m[1]!, text(m[2]!)]));

export async function startMockPhone(port = 0, account = { sid: 'ACtest', token: 'test-token' }) {
  const calls: Ringing[] = [],
    faults = { loseAnswer: false, refuse: 0, plainOnly: false, loseStatus: false, twice: false };
  const wake: (() => void)[] = [];
  const signed = async (url: string, form: Record<string, string>) => {
    const send = () =>
      fetch(url, {
        method: 'POST',
        headers: { 'content-type': 'application/x-www-form-urlencoded', 'x-twilio-signature': signature(account.token, url, form) },
        body: new URLSearchParams(form),
      });
    const r = faults.twice ? (await Promise.all([send(), send()]))[1]! : await send();
    if (!r.ok) throw new Error(`the app answered ${r.status} to ${url}`);
    return r.text();
  };
  const base = (c: Ringing) => ({
    CallSid: c.sid,
    AccountSid: account.sid,
    From: c.form.get('From')!,
    To: c.to,
    CallStatus: c.status,
    Direction: 'outbound-api',
  });

  /** Does what the app said. Returns the words that the person hears. */
  async function play(c: Ringing, doc: string): Promise<string> {
    const body = /^<\?xml version="1\.0" encoding="UTF-8"\?><Response>(.*)<\/Response>$/s.exec(doc)?.[1];
    if (body === undefined) throw new Error('not a TwiML document: ' + doc.slice(0, 80));
    if (++c.hops > 40) throw new Error('the call never ends');
    const said: string[] = [];
    c.next = null;
    const speech = (s: string) => {
      for (const m of s.matchAll(/<Say ([^>]*)>(.*?)<\/Say>|(.)/gs)) {
        if (m[3]) throw new Error('unexpected ' + s);
        const a = attrs(m[1]!);
        if (!VOICES[a.language!]?.test(a.voice!)) throw new Error(`no voice ${a.voice} for ${a.language}`);
        c.lang = a.language!;
        said.push(text(m[2]!));
      }
    };
    let rest = body;
    while (rest) {
      const m =
        /^<Gather ([^>]*)>(.*?)<\/Gather>|^<Say [^>]*>.*?<\/Say>|^<Pause length="(\d+)"\/>|^<Redirect method="POST">(.*?)<\/Redirect>|^<Hangup\/>/s.exec(
          rest,
        );
      if (!m) throw new Error('unknown command: ' + rest.slice(0, 80));
      rest = rest.slice(m[0].length);
      if (m[1]) {
        const a = attrs(m[1]);
        if (a.input !== 'dtmf' || a.numDigits !== '1' || a.actionOnEmptyResult !== 'true' || !/^https?:\/\//.test(a.action ?? ''))
          throw new Error('unexpected Gather ' + m[1]);
        speech(m[2]!);
        c.next = a.action!;
        break;
      }
      if (m[0].startsWith('<Say')) speech(m[0]);
      else if (m[3]) await new Promise((r) => setTimeout(r, 300));
      else if (m[4]) {
        said.push(await play(c, await signed(text(m[4]), base(c))));
        break;
      } else {
        await over(c, 'completed');
        break;
      }
    }
    const words = said.filter(Boolean).join(' ');
    if (words) c.heard.push(words);
    return words;
  }
  async function over(c: Ringing, status: string) {
    if (['completed', 'busy', 'no-answer', 'failed'].includes(c.status)) return;
    const seconds = c.status === 'in-progress' ? Math.max(1, Math.round((Date.now() - c.startedAt) / 1000)) : 0;
    c.status = status;
    c.next = null;
    Object.assign(c, { seconds });
    if (!faults.loseStatus) await signed(c.form.get('StatusCallback')!, { ...base(c), CallDuration: String(seconds) }).catch(() => {});
  }
  const phone = {
    url: '',
    calls,
    faults,
    account,
    /** The next phone that rings. */
    async ring(): Promise<Ringing> {
      for (let i = 0; i < 100; i++) {
        const c = calls.find((x) => x.status === 'ringing');
        if (c) return c;
        await new Promise<void>((r) => {
          const t = setTimeout(r, 50);
          wake.push(() => {
            clearTimeout(t);
            r();
          });
        });
      }
      throw new Error('no phone rang');
    },
    async pickUp(c: Ringing) {
      c.status = 'in-progress';
      c.startedAt = Date.now();
      return play(c, await signed(c.form.get('Url')!, base(c)));
    },
    /** A key, or '' for silence. */
    async press(c: Ringing, key: string) {
      if (!c.next) throw new Error('nobody is asking for a key');
      c.keys += key || '-';
      return play(c, await signed(c.next, { ...base(c), ...(key ? { Digits: key } : {}) }));
    },
    hangUp: (c: Ringing) => over(c, 'completed'),
    decline: (c: Ringing, how: 'busy' | 'no-answer' | 'failed' = 'no-answer') => over(c, how),
    close: async () => {},
  };

  const server = createServer((req, res) => {
    let raw = '';
    req.on('data', (d) => (raw += d));
    req.on('end', () => {
      const send = (s: number, b: unknown) => {
          res.writeHead(s, { 'content-type': 'application/json' });
          res.end(JSON.stringify(b));
        },
        path = req.url!,
        root = `/2010-04-01/Accounts/${account.sid}/Calls`;
      if (page && !path.startsWith('/2010')) return void page(req.method!, path, raw, res);
      if (req.headers.authorization !== 'Basic ' + Buffer.from(`${account.sid}:${account.token}`).toString('base64'))
        return send(401, { code: 20003, message: 'Authenticate' });
      if (req.method === 'GET') {
        const c = calls.find((x) => path === `${root}/${x.sid}.json`);
        return c
          ? send(200, { sid: c.sid, status: c.status, duration: (c as any).seconds === undefined ? null : String((c as any).seconds) })
          : send(404, { code: 20404 });
      }
      if (path !== root + '.json') return send(404, { code: 20404 });
      const form = new URLSearchParams(raw),
        to = form.get('To') ?? '';
      if (faults.refuse) return send(400, { code: faults.refuse, message: `The number ${to} is unverified.` });
      if (faults.plainOnly && form.has('Timeout')) return send(400, { code: 99999, message: 'Not available on trial accounts' });
      if (!/^\+\d{8,15}$/.test(to)) return send(400, { code: 21211, message: 'Invalid To' });
      for (const k of ['From', 'Url', 'StatusCallback']) if (!form.get(k)) return send(400, { code: 21213, message: k + ' is missing' });
      const c: Ringing = {
        sid: 'CA' + randomBytes(16).toString('hex'),
        to,
        status: 'ringing',
        heard: [],
        lang: '',
        keys: '',
        hops: 0,
        next: null,
        form,
        startedAt: 0,
      };
      calls.push(c);
      wake.splice(0).forEach((f) => f());
      if (faults.loseAnswer) return void req.socket.destroy(); // the phone rings, but the app never hears so
      send(201, { sid: c.sid, status: 'queued' });
    });
  });
  let page: ((method: string, path: string, body: string, res: import('node:http').ServerResponse) => void) | null = null;
  await new Promise<void>((r) => server.listen(port, '127.0.0.1', r));
  phone.url = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  phone.close = () =>
    new Promise<void>((r) => {
      server.closeAllConnections();
      server.close(() => r());
    });
  return Object.assign(phone, {
    onPage: (f: NonNullable<typeof page>) => {
      page = f;
    },
  });
}

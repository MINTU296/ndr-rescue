// npm run mock-phone   A pretend phone in your browser: it rings, speaks, and takes your keys. No account, no cost.
import { readFileSync } from 'node:fs';
import { startMockPhone } from './phone.ts';
const p = await startMockPhone(Number(process.env.MOCK_PHONE_PORT ?? 8091), { sid: 'ACdemo', token: 'demo' });
const html = readFileSync(new URL('./phone.html', import.meta.url));
p.onPage(async (method, path, body, res) => {
  const json = (b: unknown, s = 200) => {
    res.writeHead(s, { 'content-type': 'application/json' });
    res.end(JSON.stringify(b));
  };
  if (method === 'GET' && path === '/') {
    res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' });
    return void res.end(html);
  }
  const c = p.calls.at(-1);
  if (method === 'GET' && path === '/state')
    return json(c ? { sid: c.sid, to: c.to, status: c.status, lang: c.lang, heard: c.heard, asking: Boolean(c.next) } : null);
  if (method !== 'POST' || !c) return json({}, 404);
  try {
    const b = body ? JSON.parse(body) : {};
    if (path === '/answer' && c.status === 'ringing') await p.pickUp(c);
    else if (path === '/decline') await p.decline(c);
    else if (path === '/hangup') await p.hangUp(c);
    else if (path === '/press' && c.next && /^[0-9*#]?$/.test(b.key)) await p.press(c, b.key);
    json({});
  } catch (e) {
    json({ error: (e as Error).message }, 500);
  }
});
console.log(
  `pretend phone on ${p.url}\nPut this in .env and restart the app:\nTWILIO_BASE_URL=${p.url}\nTWILIO_ACCOUNT_SID=ACdemo\nTWILIO_AUTH_TOKEN=demo\nTWILIO_FROM=+15005550006\nCALL_TEST_NUMBER=+919000000000\nPUBLIC_URL=http://localhost:8080`,
);

import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

/** Several people at one desk: whose chat it is, who is still waiting, and what somebody else changed in the TMS. */
let w: World;
let db: typeof import('../src/db.ts');
let T = '';
let phone = 9300000000;
type Desk = { cookie: string; get: (path: string) => Promise<any>; post: (path: string, body?: unknown) => Promise<{ status: number; body: any }> };
const signIn = async (name?: string): Promise<Desk> => {
  const r = await fetch(w.base + '/api/ops/login', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ password: 'test-ops', name }),
    }),
    cookie = r.headers.get('set-cookie')!.split(';')[0]!;
  const call = async (path: string, body?: unknown) => {
    const x = await fetch(w.base + '/api/ops' + path, {
      method: body ? 'POST' : 'GET',
      headers: { cookie, 'content-type': 'application/json' },
      body: body ? JSON.stringify(body) : undefined,
    });
    return { status: x.status, body: (await x.json()) as any };
  };
  return { cookie, get: async (path) => (await call(path)).body, post: (path, body = {}) => call(path, body) };
};
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  const { TmsClient } = await import('../src/tms/client.ts');
  const c = new TmsClient('pilot-key');
  db.saveTenant(c.keyHash, 'pilot-key');
  w.orch.pilot.tenant = T = c.keyHash;
});
beforeEach(() => {
  w.t.now = NOW;
});
after(() => w.close());

const feed = (o: any = {}) => {
  const n = w.tms.addNdr({ language: 'en', phone: String(++phone), ...o });
  db.upsertShipment(T, n);
  return n;
};
const live = async (o: any = {}) => {
  const n = feed(o),
    c = (await w.orch.contact(T, n.awb))!,
    at = `/conversations/${c.id}`;
  return {
    n,
    id: c.id,
    at,
    sh: w.tms.shipments.get(n.awb),
    conv: () => w.engine.loadConv(c.id)!,
    say: async (...t: string[]) => {
      for (const x of t) await w.engine.handleCustomer(c.id, x);
    },
  };
};
const row = async (d: Desk, brand: string, view = 'desk') => (await d.get(`/conversations?view=${view}&brand=${encodeURIComponent(brand)}`)).rows[0];

test('two people cannot answer the same customer by accident', async () => {
  const a = await signIn('Fatima'),
    b = await signIn('Arjun'),
    x = await live({ brand: 'Two Co' });
  await x.say('I want to talk to a person');
  assert.equal((await a.post(x.at + '/takeover')).status, 200);
  assert.equal((await row(b, 'Two Co')).desk, 'Fatima');
  for (const [path, body] of [
    ['/takeover', {}],
    ['/message', { text: 'Hello from me too' }],
    ['/action', { action: 'reattempt', date: '2026-12-23', slot: 'evening' }],
  ] as const) {
    const r = await b.post(x.at + path, body);
    assert.ok(r.status >= 400 && r.status < 500, path);
    assert.match(r.body.error, /Fatima has this chat/, path);
  }
  assert.equal(x.sh.next_attempt, null);
  assert.equal((await a.post(x.at + '/message', { text: 'How can I help?' })).status, 200);
  assert.equal((await b.post(x.at + '/takeover', { force: true })).status, 200);
  assert.equal((await a.post(x.at + '/message', { text: 'One more thing' })).status, 409);
  const c = await b.get(x.at);
  assert.equal(c.desk, 'Arjun');
  assert.equal(c.messages.find((m: any) => m.role === 'ops').who, 'Fatima');
  assert.deepEqual(
    c.timeline.filter((e: any) => e.type === 'taken_over').map((e: any) => e.detail),
    [{ who: 'Fatima' }, { who: 'Arjun', from: 'Fatima' }],
  );
  assert.equal((await b.post(x.at + '/release')).status, 200);
  assert.equal(x.conv().desk, null);
});
test('customers never see who at the desk wrote to them', async () => {
  const a = await signIn('Fatima'),
    x = await live();
  await a.post(x.at + '/takeover');
  await a.post(x.at + '/message', { text: 'We are looking into it.' });
  const t = await (await fetch(`${w.base}/api/chat/${db.get('SELECT token FROM conversations WHERE id=?', x.id)!.token}`)).text();
  assert.match(t, /looking into it/);
  assert.doesNotMatch(t, /Fatima/);
});
test('without names the desk works as one person', async () => {
  const a = await signIn(),
    b = await signIn(),
    x = await live();
  await a.post(x.at + '/takeover');
  assert.equal((await b.post(x.at + '/message', { text: 'Hello' })).status, 200);
});
test('signing out ends the session for good, and only that one', async () => {
  const a = await signIn('Fatima'),
    b = await signIn('Fatima');
  assert.notEqual(a.cookie, b.cookie);
  assert.equal((await a.get('/metrics')).me, 'Fatima');
  await a.post('/logout');
  assert.equal((await fetch(w.base + '/api/ops/metrics', { headers: { cookie: a.cookie } })).status, 401, 'a copied cookie must stop working');
  assert.equal((await b.get('/metrics')).me, 'Fatima');
  db.run('UPDATE sessions SET expires_at=1');
  assert.equal((await fetch(w.base + '/api/ops/metrics', { headers: { cookie: b.cookie } })).status, 401);
  for (const c of ['ops=' + '0'.repeat(64), 'ops=', 'ops=abc'])
    assert.equal((await fetch(w.base + '/api/ops/metrics', { headers: { cookie: c } })).status, 401, c);
});
test('the waiting clock stops when the desk replies and starts with the customer’s next message', async () => {
  const a = await signIn('Fatima'),
    x = await live({ brand: 'Clock Co' }),
    later = (min: number) => {
      w.t.now = NOW + min * 60_000;
    };
  await x.say('I want to talk to a person');
  assert.equal((await row(a, 'Clock Co')).since, NOW);
  later(5);
  await a.post(x.at + '/takeover');
  assert.equal((await row(a, 'Clock Co')).since, NOW, 'taking over is not an answer');
  later(6);
  await a.post(x.at + '/message', { text: 'How can I help?' });
  assert.equal((await row(a, 'Clock Co')).since, null);
  later(20);
  await x.say('are you there?');
  later(25);
  await x.say('hello??');
  assert.equal((await row(a, 'Clock Co')).since, NOW + 20 * 60_000);
  const y = await live({ brand: 'Clock Co' });
  await y.say('I want to talk to a person');
  later(40);
  await a.post(x.at + '/message', { text: 'Yes, here.' });
  assert.deepEqual(
    (await a.get('/conversations?view=desk&brand=Clock%20Co')).rows.map((r: any) => r.id),
    [y.id, x.id],
    'who is waiting comes first',
  );
});
test('the desk sees somebody else’s booking and can replace exactly that one', async () => {
  const a = await signIn('Fatima'),
    x = await live();
  await a.post(x.at + '/takeover');
  const book = (over?: unknown) => a.post(x.at + '/action', { action: 'reattempt', date: '2026-12-24', slot: 'evening', over });
  const theirs = (slot: string) => {
    x.sh.status = 'REATTEMPT_SCHEDULED';
    x.sh.next_attempt = { date: '2026-12-23', slot };
  };
  theirs('morning');
  let r = (await book()).body;
  assert.equal(r.result, 'conflict');
  assert.deepEqual(r.tms, { date: '2026-12-23', slot: 'morning' });
  assert.equal(x.sh.next_attempt.slot, 'morning');
  theirs('afternoon');
  r = (await book(r.tms)).body;
  assert.equal(r.result, 'conflict', 'it changed again since the desk looked');
  assert.deepEqual(r.tms, { date: '2026-12-23', slot: 'afternoon' });
  r = (await book(r.tms)).body;
  assert.equal(r.result, 'done');
  assert.deepEqual([x.sh.next_attempt.date, x.sh.next_attempt.slot], ['2026-12-24', 'evening']);
});
test('a slot changed in the TMS itself shows up in the console', async () => {
  const a = await signIn(),
    x = await live();
  await x.say('tomorrow evening', 'yes');
  assert.equal(x.conv().st.booked!.slot, 'evening');
  x.sh.next_attempt = { date: '2026-12-24', slot: 'morning' };
  await a.get(x.at + '/tms');
  assert.deepEqual((await a.get(x.at)).booked, { date: '2026-12-24', slot: 'morning' });
  assert.equal(x.conv().outcome, 'reattempt');
  await a.get(x.at + '/tms');
  assert.equal(db.all(`SELECT 1 FROM events WHERE conv=? AND type='tms_changed'`, x.id).length, 1, 'said once');
});
test('a rescued parcel that fails again is no longer counted as rescued', async () => {
  const a = await signIn(),
    brand = 'Again Co',
    x = await live({ brand });
  await x.say('tomorrow evening', 'yes');
  assert.equal((await a.get('/report?brand=Again%20Co')).rescued, 1);
  db.upsertShipment(T, { ...x.n, ndr_id: x.n.ndr_id + 'B', attempt_no: 2 });
  const r = await a.get('/report?brand=Again%20Co');
  assert.deepEqual([r.rescued, r.failed_again], [0, 1]);
  const link = async () =>
    (await (await fetch(w.base + '/api/chat/' + db.get('SELECT token FROM conversations WHERE id=?', x.id)!.token)).json()) as any;
  assert.equal((await link()).messages.length, 5, 'no new chat yet: the old one');
  Object.assign(x.sh, { status: 'NDR', next_attempt: null });
  await w.orch.contact(T, x.n.awb);
  const now = await link();
  assert.equal(now.messages.length, 1, 'the old link opens the new chat');
  assert.equal(now.order.booked, null);
});
test('parcels the agent skipped can be found, with the reason, also by phone number', async () => {
  const a = await signIn(),
    n = feed({ brand: 'Skip Co' }),
    sh = w.tms.shipments.get(n.awb);
  sh.status = 'REATTEMPT_SCHEDULED';
  sh.next_attempt = { date: '2026-12-23', slot: 'morning' };
  assert.equal((await a.get('/waiting?q=' + phone)).rows[0].awb, n.awb);
  assert.equal((await a.get('/waiting?q=' + String(phone).slice(0, 8))).rows.length, 0);
  await w.orch.contact(T, n.awb);
  assert.equal((await a.get('/waiting?q=' + phone)).rows.length, 0);
  const r = (await a.get('/waiting?state=skipped&q=' + phone)).rows[0];
  assert.equal(r.awb, n.awb);
  assert.equal(r.why, 'already booked in the TMS for 2026-12-23, morning');
});
test('a long list says how many there are and can show the rest', async () => {
  const a = await signIn(),
    brand = 'Long Co';
  for (let i = 0; i < 3; i++) await live({ brand });
  const some = await a.get('/conversations?view=&limit=2&brand=Long%20Co');
  assert.equal(some.rows.length, 2);
  assert.equal(some.counts.every, 3);
  assert.equal((await a.get('/conversations?view=&limit=4&brand=Long%20Co')).rows.length, 3);
});
test('the median of an even count lies between the two middle values', async () => {
  const { median } = await import('../src/http/metrics.ts');
  assert.deepEqual([median([]), median([4]), median([1, 9]), median([1, 2, 9]), median([1, 2, 4, 90])], [null, 4, 5, 2, 3]);
});

test('booking for a customer does not take the chat away from the person who has it', async () => {
  const x = await live(),
    a = await signIn('Fatima');
  await x.say('I want to talk to a person');
  await a.post(x.at + '/takeover');
  assert.equal((await a.post(x.at + '/action', { action: 'reattempt', date: '2026-12-23', slot: 'evening' })).body.result, 'done');
  assert.equal(x.conv().status, 'human');
  assert.equal(x.conv().desk, 'Fatima');
  assert.equal(x.conv().outcome, 'reattempt');
  assert.equal(x.sh.next_attempt.slot, 'evening');
  const last = (await a.get(x.at)).messages.at(-1);
  assert.equal(last.role, 'ops');
  assert.equal(last.who, 'Fatima');
  const n = (await a.get(x.at)).messages.length;
  w.t.now += 30 * 86400_000;
  await x.say('will he call before coming?');
  assert.equal((await a.get(x.at)).messages.length, n + 1, 'the agent stays quiet');
  assert.equal((await a.get('/metrics')).ping.id, x.id);
  await a.post(x.at + '/message', { text: 'Yes, he will call you.' });
  await a.post(x.at + '/release');
  assert.equal(x.conv().status, 'resolved');
});

test('nobody phones a customer that a colleague is talking to', async () => {
  const x = await live(),
    a = await signIn('Fatima'),
    b = await signIn('Rahul');
  await a.post(x.at + '/takeover');
  const r = await b.post(x.at + '/call');
  assert.equal(r.status, 409);
  assert.match(r.body.error, /Fatima has this chat/);
});

test('my chats, and search by the end of a phone number', async () => {
  const mine = await live({ brand: 'Mine Co', phone: '9812345678' }),
    theirs = await live({ brand: 'Mine Co', phone: '9812399999' }),
    a = await signIn('Asha'),
    b = await signIn('Bala');
  await a.post(mine.at + '/takeover');
  await b.post(theirs.at + '/takeover');
  const ids = async (q: string) => (await a.get('/conversations?brand=Mine%20Co&' + q)).rows.map((r: any) => r.id);
  assert.deepEqual(await ids('mine=1'), [mine.id]);
  assert.deepEqual(await ids('q=45678'), [mine.id]);
  assert.deepEqual(await ids('q=99999'), [theirs.id]);
  assert.deepEqual(await ids('q=9812345678'), [mine.id]);
  feed({ brand: 'Mine Co', phone: '9700011122' });
  assert.equal((await a.get('/waiting?brand=Mine%20Co&q=11122')).total, 1);
});

test('the agent does not offer what the brand has switched off', async () => {
  const { saveBrand } = await import('../src/brands.ts');
  saveBrand('Strict Co', { tone: 'formal', languages: ['en', 'hi', 'hinglish', 'ta'], actions: ['reattempt', 'address'] });
  for (const language of ['en', 'hi', 'hinglish', 'ta'])
    for (const reason_code of ['COD_NOT_READY', 'CUSTOMER_REFUSED']) {
      const x = await live({ brand: 'Strict Co', language, reason_code }),
        chips = (await import('../src/agent/chips.ts')).chips;
      const said = db
        .all('SELECT text FROM messages WHERE conv = ?', x.id)
        .map((m) => m.text)
        .join('\n');
      assert.doesNotMatch(said, /payment link|return|online|पेमेंट लिंक|ऑनलाइन|वापस|लौटा|பேமெண்ட் லிங்க்|ஆன்லைனில்|திருப்பி/i, said);
      assert.doesNotMatch(chips(x.conv(), NOW).join(), /online|return|ऑनलाइन|वापस|ஆன்லைன்|திருப்பி/i);
      await x.say('give me a discount');
      assert.doesNotMatch(db.all('SELECT text FROM messages WHERE conv = ? ORDER BY id DESC LIMIT 1', x.id)[0]!.text, /or a return|return it/i);
    }
  const x = await live({ brand: 'Strict Co', reason_code: 'COD_NOT_READY' });
  await x.say('i had no cash', 'tomorrow evening', 'yes');
  assert.equal(x.sh.next_attempt?.slot, 'evening');
  assert.equal(x.sh.payment_mode, 'COD');
});

test('one parcel with two chats counts once', async () => {
  const x = await live({ brand: 'Twice Co' }),
    a = await signIn();
  await x.say('tomorrow evening', 'yes');
  db.upsertShipment(T, { ...x.n, ndr_id: x.n.ndr_id + '-2', attempt_no: 2 });
  x.sh.status = 'NDR';
  x.sh.next_attempt = { date: '2026-12-21', slot: 'evening' };
  const again = (await w.orch.contact(T, x.n.awb))!;
  await w.engine.handleCustomer(again.id, 'thursday morning');
  await w.engine.handleCustomer(again.id, 'yes');
  const r = await a.get('/report?brand=Twice%20Co');
  assert.equal(r.contacted, 1);
  assert.equal(r.replied, 1);
  assert.equal(r.rescued, 1);
  assert.equal(r.by.brand[0].contacted, 1);
});

test('the history of a parcel shows what the TMS recorded, chat or not', async () => {
  const a = await signIn(),
    n = feed();
  const h = await a.get(`/shipments/${n.awb}/history`);
  assert.equal(h.tms[0].event, 'DELIVERY_FAILED');
  assert.equal(h.ours[0].type, 'ndr_received');
  const x = await live();
  await x.say('tomorrow evening', 'yes');
  const both = await a.get(`/shipments/${x.n.awb}/history?chat=${x.id}`);
  assert.equal(both.tms.at(-1).event, 'REATTEMPT_SCHEDULED');
  assert.ok(both.ours.length > 3);
  assert.equal((await a.get('/shipments/NOPE/history')).error, 'Not found');
});

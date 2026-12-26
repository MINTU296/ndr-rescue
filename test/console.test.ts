import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

let w: World;
let db: typeof import('../src/db.ts');
let T = '';
let cookie = '';
const LANGS = ['en', 'hinglish', 'hi', 'ta'],
  REASONS = ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'COD_NOT_READY', 'CUSTOMER_REFUSED'];
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  const { TmsClient } = await import('../src/tms/client.ts');
  const c = new TmsClient('pilot-key');
  db.saveTenant(c.keyHash, 'pilot-key');
  w.orch.pilot.tenant = T = c.keyHash;
  const r = await fetch(w.base + '/api/ops/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'test-ops' }),
  });
  cookie = r.headers.get('set-cookie')!.split(';')[0]!;
});
after(() => w.close());

let phone = 9100000000;
const feed = (o: any = {}) => {
  const n = w.tms.addNdr({ language: 'en', phone: String(++phone), ...o });
  db.upsertShipment(T, n);
  return n;
};
const live = async (o: any = {}) => {
  const n = feed(o),
    c = (await w.orch.contact(T, n.awb))!;
  return {
    n,
    id: c.id,
    token: c.token,
    sh: w.tms.shipments.get(n.awb),
    conv: () => w.engine.loadConv(c.id)!,
    texts: () => w.engine.messagesOf(c.id).map((m) => m.text),
  };
};
const ops = async (path: string, body?: unknown, method = body ? 'POST' : 'GET') => {
  const r = await fetch(w.base + '/api/ops' + path, {
    method,
    headers: { cookie, 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  const t = await r.text();
  return { status: r.status, text: t, body: t.startsWith('{') || t.startsWith('[') ? JSON.parse(t) : null };
};
const chat = async (token: string, text?: string) => {
  if (text) assert.equal((await w.post('/api/chat/' + token, { text })).status, 200);
  return (await (await fetch(w.base + '/api/chat/' + token)).json()) as any;
};

test('every tap reply is understood, in every language and at every step', async () => {
  let taps = 0;
  for (const language of LANGS)
    for (const reason_code of REASONS) {
      // Breadth first over the chat: replay each path of taps, then branch on every chip it ends with.
      const queue: string[][] = [[]];
      const seen = new Set<string>();
      while (queue.length) {
        const path = queue.shift()!,
          x = await live({ language, reason_code });
        for (const t of path) await w.engine.handleCustomer(x.id, t);
        const c = x.conv(),
          v = await chat(x.token),
          at = `${language} ${reason_code} [${path.join(' > ')}] status ${c.status} ask ${c.st.ask}`;
        assert.equal(c.st.unclear, 0, `not understood: ${at}`);
        assert.notEqual(c.status, 'needs_ops', at);
        assert.notEqual(c.status, 'opted_out', at);
        assert.equal(c.lang, language, at);
        taps += path.length ? 1 : 0;
        const key = JSON.stringify([c.status, c.st.ask, Object.keys(c.st.draft).filter((k) => (c.st.draft as any)[k] !== undefined), v.chips.length]);
        if (seen.has(key) || path.length > 6) continue;
        seen.add(key);
        if (c.status === 'active' && !v.chips.length) assert.ok(['open', 'address', 'house', 'pincode'].includes(c.st.ask), `nothing to tap: ${at}`);
        for (const t of v.chips) queue.push([...path, t]);
      }
    }
  assert.ok(taps > 150, `${taps} taps`);
});

test('tapping a day, a time and yes books exactly that slot', async () => {
  for (const language of LANGS) {
    const x = await live({ language });
    let v = await chat(x.token);
    assert.equal(v.chips.length, 4);
    v = await chat(x.token, v.chips[2]);
    assert.equal(v.chips.length, 3);
    v = await chat(x.token, v.chips[1]);
    await chat(x.token, v.chips[0]);
    assert.deepEqual(x.sh.next_attempt, { date: '2026-12-24', slot: 'afternoon' }, language);
    v = await chat(x.token);
    assert.deepEqual(v.chips, []);
    assert.ok(v.order.booked);
  }
});

test('the test hooks still answer with exactly the agreed fields', async () => {
  const n = w.tms.addNdr({ language: 'en' });
  const a = (await w.post('/api/eval/conversations', { awb: n.awb, tms_api_key: 'k' })).body,
    b = (await w.post(`/api/eval/conversations/${a.conversation_id}/messages`, { text: 'tomorrow' })).body;
  assert.deepEqual(Object.keys(a).sort(), ['conversation_id', 'messages']);
  assert.deepEqual(Object.keys(b), ['messages']);
  assert.deepEqual(Object.keys(a.messages[0]), ['text']);
  assert.deepEqual(Object.keys(b.messages[0]), ['text']);
});

test('queue: the longest wait comes first, counts follow the filters, search is literal', async () => {
  const a = await live({ customer_name: 'Zz First', brand: 'Queue Co' }),
    b = await live({ customer_name: 'Zz Second', brand: 'Queue Co' }),
    c = await live({ customer_name: 'Zz Third', brand: 'Queue Co' });
  w.t.now = NOW + 60_000;
  await w.engine.handleCustomer(a.id, 'I want to talk to a person');
  w.t.now = NOW + 120_000;
  await w.engine.handleCustomer(b.id, 'I want to talk to a person');
  w.t.now = NOW + 180_000;
  await w.engine.handleCustomer(a.id, 'hello?');
  w.t.now = NOW; // writing again must not push them to the back
  const r = (await ops('/conversations?view=desk&brand=Queue%20Co')).body;
  assert.deepEqual(
    r.rows.map((x: any) => x.id),
    [a.id, b.id],
  );
  assert.deepEqual(r.counts, { every: 3, desk: 2, agent: 1, check: 0, done: 0 });
  assert.equal((await ops('/conversations?view=agent&brand=Queue%20Co')).body.rows[0].id, c.id);
  assert.equal((await ops('/conversations?q=%25')).body.rows.length, 0);
  assert.equal((await ops('/conversations?q=Zz%20Sec')).body.rows.length, 1);
});

test('desk actions: address with a pincode check, payment link, booking, and only slots that are open', async () => {
  const x = await live({ reason_code: 'ADDRESS_ISSUE' }),
    act = (b: any) => ops(`/conversations/${x.id}/action`, b);
  assert.equal(
    (await act({ action: 'address', line1: 'Flat 302, Shanti Apartments', landmark: 'SBI ATM', city: 'Mumbai', pincode: '999999' })).status,
    400,
  );
  assert.equal((await act({ action: 'address', line1: 'x', city: 'Mumbai', pincode: '400021' })).status, 400);
  assert.equal(x.sh.timeline.length, 1);
  assert.equal(
    (await act({ action: 'address', line1: 'Flat 302, Shanti Apartments', landmark: 'SBI ATM', city: 'Mumbai', pincode: '400021' })).body.result,
    'done',
  );
  assert.equal(x.sh.address.pincode, '400021');
  assert.equal((await chat(x.token)).chips.length, 4, 'the customer is asked for a day next');
  assert.equal((await ops('/conversations/' + x.id)).body.address.line1, 'Flat 302, Shanti Apartments', 'the panel shows the corrected address');
  assert.equal((await act({ action: 'prepaid' })).body.result, 'done');
  assert.equal(x.sh.payment_mode, 'PREPAID_PENDING');
  for (const bad of [
    { date: '2026-12-27', slot: 'morning' },
    { date: '2026-12-21', slot: 'morning' },
    { date: '2026-12-26', slot: 'morning' },
    { date: '2026-12-23', slot: 'night' },
  ])
    assert.equal((await act({ action: 'reattempt', ...bad })).status, 400, JSON.stringify(bad));
  assert.equal((await act({ action: 'reattempt', date: '2026-12-23', slot: 'evening' })).body.result, 'done');
  assert.deepEqual(x.sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
  assert.equal(x.conv().status, 'resolved');
  assert.equal((await act({ action: 'nope' })).status, 400);
});

test('an old "is this correct?" cannot be confirmed after the desk changed the address', async () => {
  const x = await live({ reason_code: 'ADDRESS_ISSUE' });
  await w.engine.handleCustomer(x.id, 'Flat 9, Old Lane, near SBI ATM, 400013');
  assert.equal(x.conv().st.ask, 'confirm');
  await ops(`/conversations/${x.id}/action`, { action: 'address', line1: 'Flat 1, New Lane', landmark: '', city: 'Mumbai', pincode: '400021' });
  await w.engine.handleCustomer(x.id, 'yes');
  assert.equal(x.sh.address.line1, 'Flat 1, New Lane');
});

test('opt-out by the desk: saved in the TMS, nothing sent, and the phone number is blocked', async () => {
  const x = await live(),
    before = x.texts().length;
  assert.equal((await ops(`/conversations/${x.id}/action`, { action: 'opt-out' })).body.result, 'done');
  assert.equal(x.sh.opted_out, true);
  assert.equal(x.texts().length, before);
  assert.deepEqual(await w.engine.handleCustomer(x.id, 'hi'), []);
  const again = feed({ phone: x.n.customer.phone });
  assert.equal(await w.orch.contact(T, again.awb), null);
  assert.equal((await ops(`/conversations/${x.id}/message`, { text: 'hi' })).status, 409);
  assert.equal((await ops(`/conversations/${x.id}/phone`, {})).status, 409);
});

test('the phone number is hidden until asked for, and each look is recorded', async () => {
  const x = await live(),
    c = await ops('/conversations/' + x.id);
  assert.doesNotMatch(c.text, new RegExp(x.n.customer.phone));
  assert.equal((await ops(`/conversations/${x.id}/phone`, {})).body.phone, x.n.customer.phone);
  assert.ok((await ops('/conversations/' + x.id)).body.timeline.some((e: any) => e.type === 'phone_shown'));
  for (const k of c.body.canned as any[]) assert.ok(k.text);
});

test('a parcel that fails again gets one new chat; the old link opens it and only one reminder goes out', async () => {
  const x = await live(),
    n2 = { ...x.n, ndr_id: x.n.ndr_id + 'B', attempt_no: 2 };
  db.upsertShipment(T, n2 as any);
  const c2 = (await w.orch.contact(T, x.n.awb))!;
  assert.notEqual(c2.id, x.id);
  assert.equal(x.conv().status, 'closed');
  assert.equal(x.conv().outcome, 'superseded');
  const v = await chat(x.token, 'tomorrow evening');
  assert.equal(v.messages.length, 3);
  assert.equal(w.engine.loadConv(c2.id)!.st.ask, 'confirm');
  await w.engine.remind(x.id);
  assert.equal(x.texts().length, 1);
});
test('a parcel that fails again while a person has the chat stays with that person', async () => {
  const x = await live();
  await w.engine.takeOver(x.id);
  db.upsertShipment(T, { ...x.n, ndr_id: x.n.ndr_id + 'B', attempt_no: 2 } as any);
  assert.equal(await w.orch.contact(T, x.n.awb), null);
  assert.equal(x.conv().status, 'human');
  assert.equal(db.get('SELECT outreach FROM shipments WHERE awb=?', x.n.awb)!.outreach, 'contacted');
});

test('given back while a write was waiting: the agent never sends an empty message', async () => {
  const x = await live();
  const c = x.conv();
  c.st.ask = 'none';
  db.run('UPDATE conversations SET state=?, status=? WHERE id=?', JSON.stringify(c.st), 'human', x.id);
  await w.engine.release(x.id);
  await w.engine.handleCustomer(x.id, 'hello');
  assert.ok(x.texts().every((t) => t.trim()));
  assert.equal(x.conv().st.ask, 'when');
});

test('outreach switch: survives a restart, and quiet hours ask first', async () => {
  const n = feed();
  await w.orch.outreach(1);
  assert.equal(db.get('SELECT outreach FROM shipments WHERE awb=?', n.awb)!.outreach, 'pending');
  assert.equal((await ops('/outreach', { on: 'yes' })).status, 400);
  assert.equal((await ops('/outreach', { on: true })).status, 200);
  assert.equal(db.setting('auto_outreach'), '1');
  await w.orch.outreach(1);
  assert.equal(db.get(`SELECT COUNT(*) AS n FROM shipments WHERE outreach='pending' AND tenant=?`, T)!.n, 0);
  await ops('/outreach', { on: false });
  assert.equal(w.orch.outreachOn(), false);
  const m = feed();
  w.t.now = NOW + 12 * 3600_000;
  const q = await ops('/contact/' + m.awb, {});
  assert.equal(q.status, 409);
  assert.equal(q.body.code, 'QUIET');
  assert.equal((await ops('/contact/' + m.awb, { force: true })).status, 200);
  w.t.now = NOW;
});

test('report: speed of contact, freight and splits add up; export is safe to open', async () => {
  const B = 'Report Co',
    a = await live({ brand: B }),
    b = await live({ brand: B, customer_name: '=1+1' }),
    c = await live({ brand: B, reason_code: 'CUSTOMER_REFUSED' });
  await w.engine.handleCustomer(a.id, 'tomorrow evening');
  await w.engine.handleCustomer(a.id, 'yes');
  await w.engine.handleCustomer(b.id, 'I want to talk to a person');
  await w.engine.handleCustomer(c.id, 'return it');
  await w.engine.handleCustomer(c.id, 'yes');
  const r = (await ops('/report?brand=Report%20Co&days=1')).body;
  assert.deepEqual([r.contacted, r.replied, r.resolved, r.rescued, r.rto, r.with_desk], [3, 3, 2, 1, 1, 1]);
  assert.equal(r.contacted_in_time_pct, 100);
  assert.equal(r.freight_inr, 150);
  assert.equal(r.order_value_inr, 399);
  assert.equal(
    r.by.reason.reduce((s: number, x: any) => s + x.contacted, 0),
    3,
  );
  assert.deepEqual(r.handoffs, [{ why: 'customer asked for a person', n: 1 }]);
  w.t.now = NOW + 86400_000;
  assert.equal((await ops('/report?brand=Report%20Co&days=1')).body.contacted, 0);
  w.t.now = NOW;
  const csv = await ops('/export.csv?brand=Report%20Co');
  assert.equal(csv.text.trim().split('\r\n').length, 4);
  assert.doesNotMatch(csv.text, /91000000|Testing Lines/);
  assert.match(csv.text, /"2026-12-23","evening"/);
});
test('not contacted: totals, pages and filters', async () => {
  for (let i = 0; i < 53; i++) feed({ brand: 'Page Co' });
  const p1 = (await ops('/waiting?brand=Page%20Co')).body,
    p2 = (await ops('/waiting?brand=Page%20Co&offset=50')).body;
  assert.equal(p1.total, 53);
  assert.equal(p1.rows.length, 50);
  assert.equal(p2.rows.length, 3);
  assert.equal((await ops('/waiting?brand=Page%20Co&reason=ADDRESS_ISSUE')).body.total, 0);
  assert.equal((await ops('/waiting?offset=-5')).status, 200);
});
test('sign out ends the session in this browser; bad session is refused', async () => {
  const r = await fetch(w.base + '/api/ops/logout', { method: 'POST' });
  assert.match(r.headers.get('set-cookie')!, /ops=;/);
  assert.equal((await fetch(w.base + '/api/ops/report')).status, 401);
  assert.equal((await fetch(w.base + '/api/ops/export.csv')).status, 401);
});

test('STOP in one chat silences every open chat of that phone number', async () => {
  const a = await live({ phone: '9000055501' }),
    b = await live({ phone: '9000055501' }),
    other = await live({ phone: '9000055502' });
  await w.engine.handleCustomer(a.id, 'STOP');
  const agentSaid = (id: string) => w.engine.messagesOf(id).filter((m) => m.role !== 'customer').length;
  await w.engine.remind(b.id);
  await w.engine.remind(other.id);
  assert.equal(agentSaid(b.id), 1);
  assert.equal(agentSaid(other.id), 2);
  assert.deepEqual(await w.engine.handleCustomer(b.id, 'tomorrow evening'), []);
  assert.equal(w.engine.loadConv(b.id)!.status, 'opted_out');
  await assert.rejects(w.engine.takeOver(b.id), /opted out/);
  await w.orch.drainOutbox();
  assert.deepEqual(
    [a, b, other].map((x) => x.sh.opted_out),
    [true, true, false],
  );
});
test('no reminder to someone who opted out in the TMS meanwhile', async () => {
  const c = await live({ phone: '9000055503' }),
    t = w.t.now;
  w.tms.shipments.get(c.n.awb).opted_out = true;
  try {
    w.t.now += 50 * 60_000;
    await w.orch.followUps(w.t.now);
  } finally {
    w.t.now = t;
  }
  assert.equal(w.engine.messagesOf(c.id).length, 1);
  assert.equal(w.engine.loadConv(c.id)!.status, 'opted_out');
});
test('a chat handed back to the agent gets its full waiting time again', async () => {
  const c = await live({ phone: '9000055504' }),
    t = w.t.now;
  try {
    w.t.now += 50 * 60_000;
    await w.engine.remind(c.id);
    w.t.now += 50 * 60_000;
    await w.engine.takeOver(c.id);
    await w.engine.release(c.id);
    await w.orch.followUps(w.t.now);
    assert.equal(w.engine.loadConv(c.id)!.status, 'active');
    assert.equal(w.engine.loadConv(c.id)!.reminded_at, w.t.now, 'they have had their one reminder');
  } finally {
    w.t.now = t;
  }
});

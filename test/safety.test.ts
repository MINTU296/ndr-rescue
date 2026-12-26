import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { boot, type World } from '../eval/harness.ts';

let w: World;
before(async () => {
  w = await boot();
});
after(() => w.close());
const NDR = {
  awb: 'DLV1',
  customer: { name: 'Meenal Testkar', phone: '9000012345', preferred_language: null },
  address: { line1: '999, Testing Lines', city: 'Mumbai', pincode: '400013' },
  courier_remark: '',
} as any;

test('nothing personal survives masking', async () => {
  const { maskForLlm } = await import('../src/nlu/mask.ts');
  const cases = [
    'Hi I am Meenal Testkar call me on 9000012345',
    'my number is +91 90000 12345',
    'mail meenal.t@gmail.com',
    'I live at Flat 302, Shanti Apartments, near SBI ATM 400021, come tomorrow',
    'पता: B-17, ग्रीन पार्क, डाकघर के पास, ४०००२१',
    'my name is Nakul Testwal and this is not mine',
    '999, Testing Lines is right',
  ];
  for (const c of cases)
    assert.doesNotMatch(
      maskForLlm(c, NDR),
      /Meenal|Testkar|9000|90000|12345|gmail|302|Shanti|SBI|400021|B-17|डाकघर|Nakul|Testwal|Testing/i,
      maskForLlm(c, NDR),
    );
  for (const c of [
    'ரயில்வே கேட் பக்கத்துல வாங்க',
    'எதிர்ல ஆவின் பூத் இருக்கு',
    'paas mein Reliance Fresh hai, kal aana',
    'पास में डाकघर है, कल आना',
    'kovil kitta irukku',
    'landmark: City Mall ok?',
    'address: Lal Kothi',
    'H.No 45, Street 7, Lal Kothi',
    'पता: लाल कोठी, कल आना',
  ])
    assert.doesNotMatch(maskForLlm(c, NDR), /ரயில்வே|ஆவின்|Reliance|डाकघर|kovil|City Mall|Lal Kothi|लाल/i, maskForLlm(c, NDR));
  assert.match(maskForLlm('I live at Flat 302, near SBI ATM, come tomorrow', NDR), /come tomorrow/);
});

test('the LLM is asked only when rules are unsure, sees masked text, and its answer still needs a yes', async () => {
  const { config } = await import('../src/config.ts');
  const { setLlmClient } = await import('../src/nlu/llm.ts');
  const prompts: string[] = [];
  let fail = false;
  setLlmClient({
    beta: {
      messages: {
        create: async (q: any) => {
          prompts.push(JSON.stringify(q));
          if (fail) throw new Error('down');
          return {
            stop_reason: 'end_turn',
            usage: { input_tokens: 1000, output_tokens: 100 },
            content: [
              {
                type: 'text',
                text: JSON.stringify({ flags: ['want'], answer: 'none', days_from_today: 1, slot: 'evening', any_time: false, language: 'en' }),
              },
            ],
          };
        },
      },
    },
  } as any);
  (config as any).llmEnabled = true;
  try {
    const ndr = w.tms.addNdr({ language: 'en' });
    const c = await w.start(ndr.awb);
    await w.send(c.conversation_id, 'tomorrow evening');
    assert.equal(prompts.length, 0);
    const ndr2 = w.tms.addNdr({ language: 'en' });
    const c2 = await w.start(ndr2.awb);
    const r = await w.send(c2.conversation_id, 'once Meenal gets back from her shift, ring 9000012345');
    const sent = JSON.parse(prompts[0]!);
    assert.equal(sent.model, 'claude-sonnet-5-6');
    assert.equal(sent.output_config.effort, 'medium');
    assert.equal(prompts.length, 1);
    assert.doesNotMatch(prompts[0]!, /Meenal|9000012345/);
    assert.match(r.join(), /Wednesday, 23 Dec, evening/);
    assert.equal(w.tms.shipments.get(ndr2.awb).next_attempt, null);
    fail = true;
    const ndr3 = w.tms.addNdr({ language: 'en' });
    const c3 = await w.start(ndr3.awb);
    assert.equal((await w.send(c3.conversation_id, 'hmm whatever floats your boat')).length, 1); // falls back to rules
  } finally {
    (config as any).llmEnabled = false;
    setLlmClient(null);
  }
});

test('logs carry no phone, name, address, message text or key', async () => {
  const { log, setLogSink } = await import('../src/log.ts');
  const lines: string[] = [];
  const old = process.env.LOG_LEVEL;
  process.env.LOG_LEVEL = 'info';
  setLogSink((l) => lines.push(l));
  log.info('x', {
    awb: 'DLV1',
    name: 'Meenal',
    phone: '9000012345',
    why: 'failed for 9000012345 Bearer sk_123',
    address: { line1: 'Flat 1' },
    nested: { text: 'hello' },
  });
  const ndr = w.tms.addNdr({ language: 'en', phone: '9812345678' });
  const c = await w.start(ndr.awb, 'sk_secret_key');
  w.tms.faults.error5xx = 0.4;
  await w.send(c.conversation_id, 'Flat 7, Hill Road, near SBI ATM, 400021, tomorrow evening');
  await w.send(c.conversation_id, 'yes');
  w.tms.faults.error5xx = 0;
  process.env.LOG_LEVEL = old;
  setLogSink(() => {});
  assert.doesNotMatch(lines.join('\n'), /Meenal|9000012345|sk_123|Flat|hello|9812345678|sk_secret_key|Hill Road|tomorrow/);
  assert.match(lines[0]!, /DLV1/);
});

test('console needs a sign-in, hooks validate input, the TMS key is not stored in the clear', async () => {
  assert.equal((await fetch(w.base + '/api/ops/metrics')).status, 401);
  assert.equal((await w.post('/api/ops/login', { password: 'nope' })).status, 401);
  const r = await fetch(w.base + '/api/ops/login', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ password: 'test-ops' }),
  });
  const cookie = r.headers.get('set-cookie')!.split(';')[0]!;
  assert.equal((await fetch(w.base + '/api/ops/metrics', { headers: { cookie } })).status, 200);
  assert.equal((await w.post('/api/eval/conversations', {})).status, 400);
  assert.equal((await w.post('/api/eval/conversations', { awb: 'NOPE', tms_api_key: 'k' })).status, 404);
  assert.equal((await w.post('/api/eval/conversations/c_x/messages', { text: 'hi' })).status, 404);
  await w.start(w.tms.addNdr({}).awb, 'plain-key-123');
  const { all } = await import('../src/db.ts');
  assert.doesNotMatch(JSON.stringify(all('SELECT * FROM tenants')), /plain-key-123/);
});

/** A pilot parcel with its web chat, for one phone number. */
const parcel = async (phone: string) => {
  const db = await import('../src/db.ts'),
    { TmsClient } = await import('../src/tms/client.ts'),
    tenant = new TmsClient('pilot-key').keyHash;
  db.saveTenant(tenant, 'pilot-key');
  const n = w.tms.addNdr({ language: 'en', phone });
  db.upsertShipment(tenant, n);
  return { awb: n.awb as string, sh: w.tms.shipments.get(n.awb), contact: () => w.orch.contact(tenant, n.awb) };
};
test('STOP gets through even when the chat has used up its messages for this minute', async () => {
  const x = await parcel('9811111101'),
    c = (await x.contact())!,
    say = async (text: string) => (await w.post(`/api/chat/${c.token}`, { text })).status;
  for (let i = 0; i < 20; i++) assert.equal(await say('hello'), 200);
  assert.equal(await say('hello'), 429);
  assert.equal(await say('मैसेज मत भेजो'), 200);
  assert.equal(w.engine.loadConv(c.id)!.status, 'opted_out');
  assert.equal(x.sh.opted_out, true);
  assert.equal(await say('STOP'), 429, 'once is enough');
});
test('an opt-out that somebody else put into the TMS counts for all parcels of that phone', async () => {
  const [a, b, d] = await Promise.all([parcel('9811111102'), parcel('9811111102'), parcel('9811111102')]);
  const open = (await d.contact())!;
  a.sh.opted_out = true;
  assert.equal(await a.contact(), null);
  assert.equal(await b.contact(), null, 'the other parcel is not messaged');
  assert.equal(w.engine.loadConv(open.id)!.status, 'opted_out', 'the chat that was open goes silent');
  await w.orch.drainOutbox();
  assert.equal(d.sh.opted_out, true);
  // The same when we only hear of it in the middle of a chat.
  const [p, q] = await Promise.all([parcel('9811111103'), parcel('9811111103')]);
  const c = (await p.contact())!;
  await w.engine.handleCustomer(c.id, 'tomorrow evening');
  p.sh.opted_out = true;
  assert.deepEqual(await w.engine.handleCustomer(c.id, 'yes'), []);
  assert.equal(await q.contact(), null);
});
test('a private chat link or the webhook secret never gets into the logs, and a huge message is refused politely', async () => {
  const { setLogSink } = await import('../src/log.ts');
  const lines: string[] = [],
    old = process.env.LOG_LEVEL,
    x = await parcel('9811111104'),
    c = (await x.contact())!;
  process.env.LOG_LEVEL = 'info';
  setLogSink((l) => lines.push(l));
  const db = await import('../src/db.ts'),
    row = db.get('SELECT state FROM conversations WHERE id = ?', c.id)!.state;
  try {
    db.run("UPDATE conversations SET state = 'broken' WHERE id = ?", c.id);
    assert.equal((await w.post(`/api/chat/${c.token}`, { text: 'hello' })).status, 500);
    const big = await w.post(`/api/chat/${c.token}`, { text: 'x'.repeat(40_000) });
    assert.deepEqual([big.status, big.body.error], [413, 'That message is too long.']);
  } finally {
    db.run('UPDATE conversations SET state = ? WHERE id = ?', row, c.id);
    process.env.LOG_LEVEL = old;
    setLogSink(() => {});
  }
  assert.match(lines.join('\n'), /request_failed/);
  assert.ok(!lines.join('\n').includes(c.token), lines.join('\n'));
});

test('while the TMS is down, the desk still gets the chats that are due, before any reminder is checked', async () => {
  const cfg = (await import('../src/config.ts')).config as any,
    old = { attempts: cfg.tmsMaxAttempts, now: w.t.now },
    chat = async (phone: string) => (await (await parcel(phone)).contact())!.id;
  for (let i = 0; i < 5; i++) await chat(`98000000${10 + i}`);
  const due = await chat('9800000099');
  w.t.now += 50 * 60_000;
  await w.engine.remind(due);
  w.t.now += (cfg.handoffAfterMin + 1) * 60_000;
  cfg.tmsMaxAttempts = 2;
  w.tms.faults.error5xx = 1;
  try {
    const from = w.tms.requests.length,
      running = w.orch.followUps(w.t.now);
    while (w.engine.loadConv(due)!.status !== 'needs_ops') await new Promise((y) => setTimeout(y, 1));
    assert.ok(w.tms.requests.length - from <= 1, `the TMS was asked ${w.tms.requests.length - from} times first`);
    await running;
    assert.equal(w.engine.loadConv(due)!.needs_ops, 'no reply after one reminder');
  } finally {
    w.tms.faults.error5xx = 0;
    cfg.tmsMaxAttempts = old.attempts;
    w.t.now = old.now;
  }
});

test('a message made to be slow is read at once', async () => {
  const [{ understandRules }, { maskForLlm }, { parseAddress, swapInAddress }, { soundsLikePromise }, { correctNames }] = await Promise.all([
    import('../src/nlu/rules.ts'),
    import('../src/nlu/mask.ts'),
    import('../src/nlu/address.ts'),
    import('../src/agent/promises.ts'),
    import('../src/nlu/corrections.ts'),
  ]);
  // The server does one thing at a time. A pattern that tries every way to split a line of dashes would stop it for everybody.
  const parts = ['-', '- ', '1-', '1.', ', ', '. ', 'ai', 'ia', 'aei', 'iya', 'th', 'tth', 'ng', 'zh', 'kku', 'a ', 'ா', 'ங்க', 'ी', 'नहीं '],
    starts = [
      '',
      'nal',
      'nalan',
      'inn',
      'naal',
      'anuppa',
      'panna',
      'poda',
      'chah',
      'saay',
      'kizh',
      'viy',
      'ven',
      'flat 12, ',
      'not ',
      'refund ',
      'நாள',
      'चाह',
    ];
  const read = (s: string) => {
    understandRules(s, Date.now());
    maskForLlm(s);
    parseAddress(s);
    soundsLikePromise(s);
    correctNames(s, { line1: 'Flat 9, Block C, Linking Road, Khar West', landmark: 'Axis Bank' });
    swapInAddress('Flat 9, Block C, Linking Road, Khar West', s);
  };
  // The first use of a pattern takes longer, because it is compiled then. The server does the same at its start.
  for (const s of ['I was in office, come tomorrow', 'मैं घर पर नहीं था, कल भेजिए', 'நான் வீட்டுல இல்ல, நாளைக்கு வாங்க']) read(s);
  const slow: string[] = [];
  /** Three times in a row, in processor time: a busy computer is no slow pattern. */
  const isSlow = (s: string, ms: number) =>
    [1, 2, 3].every(() => {
      const t = process.cpuUsage();
      read(s);
      return process.cpuUsage(t).user / 1000 > ms;
    });
  for (const a of starts)
    for (const b of parts) {
      const s = a + b.repeat(Math.ceil(120 / b.length)) + 'x';
      if (isSlow(s, 250)) slow.push(`${a}${b}`);
    }
  // As long as we accept a message. Spaces of two kinds in turn once took more than a minute.
  for (const b of ['\u00a0\u2003', '\t \n', '\u3000', 'change to ', 'Linking Road nahi ', 'Axis Bank, ', '9 nahi ', 'landmark X, ', 'நான் '])
    for (const [head, tail] of [
      ['', ''],
      ['change', ' to'],
      ['', ' Linking Road nahi, SV Road hai'],
    ] as const) {
      const s = (head + b.repeat(Math.ceil(2000 / b.length))).slice(0, 2000 - tail.length) + tail;
      if (isSlow(s, 700)) slow.push(JSON.stringify(head + b));
    }
  assert.deepEqual(slow, []);
});

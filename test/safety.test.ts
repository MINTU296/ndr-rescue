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

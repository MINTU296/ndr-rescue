import { config } from './config.ts';
import { createApp } from './http/app.ts';
import { log } from './log.ts';
import { recover } from './agent/engine.ts';
import { db } from './db.ts';
import { parseAddress } from './nlu/address.ts';
import { correctNames } from './nlu/corrections.ts';
import { understandRules } from './nlu/rules.ts';
import { initPilot, outreachOn, startLoops } from './orchestrator.ts';
import { callsOff } from './voice/calls.ts';

initPilot();
// Compiles the patterns now, not on the first customer. It takes whole sentences: a bare "tomorrow evening" does not reach most of them.
for (const t of ['I was in office, please come tomorrow evening', 'मैं घर पर नहीं था, कल शाम को भेजिए', 'நான் வீட்டுல இல்ல, நாளைக்கு சாயங்காலம் வாங்க'])
  understandRules(t, Date.now());
void recover().catch((e) => log.error('recover_failed', { why: e.message })); // takes its locks now, so old messages are answered before new ones
const server = createApp().listen(config.port, () => {
  log.info('started', {
    port: config.port,
    eval_hooks: config.evalHooks,
    llm: config.llmEnabled,
    auto_outreach: outreachOn(),
    calls: callsOff() ? 'off' : config.callTestNumber ? 'test number only' : 'customers',
    auto_calls: config.autoCalls,
  });
  if (config.opsPasswordGenerated) process.stderr.write(`OPS_PASSWORD is not set. For this run it is: ${config.opsPassword}\n`);
  if (config.appSecretGenerated) log.warn('app_secret_missing', { effect: 'open conversations and sign-ins are lost on restart' });
  startLoops();
  for (const t of ['12, Hill Road, near the bank, 400050', '12, गांधी मार्ग, मंदिर के पास, 400050', '12, காந்தி தெரு, கோவில் பக்கத்துல, 600017'])
    parseAddress(t);
  for (const t of ['it is Lake Road, not Hill Road', 'Hill Road नहीं, Lake Road है', 'Hill Road இல்ல, Lake Road தான்'])
    correctNames(t, { line1: '12, Hill Road', landmark: 'State Bank' });
});
// A hosting proxy reuses connections. Node closes idle ones after 5 s, and a request that arrives at that moment fails with a 502.
server.keepAliveTimeout = 120_000;
server.headersTimeout = 125_000;

// Let running requests finish. Whatever does not make it is picked up by recover() and the outbox on the next start.
let stopping = false;
for (const s of ['SIGTERM', 'SIGINT'] as const)
  process.on(s, () => {
    if (stopping) return;
    stopping = true;
    log.info('stopping', { signal: s });
    const end = () => {
      try {
        db.close();
      } catch {
        /* already closed */
      }
      process.exit(0);
    };
    server.close(end);
    server.closeIdleConnections();
    setTimeout(end, 10_000).unref();
  });

import { config } from './config.ts';
import { createApp } from './http/app.ts';
import { log } from './log.ts';
import { initPilot, startLoops } from './orchestrator.ts';

initPilot();
createApp().listen(config.port, () => {
  log.info('started', { port: config.port, eval_hooks: config.evalHooks, llm: config.llmEnabled, auto_outreach: config.autoOutreach });
  if (config.opsPasswordGenerated) process.stderr.write(`OPS_PASSWORD is not set. For this run it is: ${config.opsPassword}\n`);
  if (config.appSecretGenerated) log.warn('app_secret_missing', { effect: 'open conversations and sign-ins are lost on restart' });
  startLoops();
});

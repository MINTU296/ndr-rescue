import { randomBytes } from 'node:crypto';

const env = process.env;
const num = (k: string, d: number) => {
  const v = env[k];
  if (v === undefined || v === '') return d;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`${k} must be a number`);
  return n;
};
const flag = (k: string) => env[k] === '1' || env[k] === 'true';

const EFFORTS = ['low', 'medium', 'high'] as const;
const effort = (env.LLM_EFFORT || 'medium') as (typeof EFFORTS)[number];
if (!EFFORTS.includes(effort)) throw new Error(`LLM_EFFORT must be one of ${EFFORTS.join(', ')}`);

export const config = {
  port: num('PORT', 8080),
  dbPath: env.DB_PATH || 'data/app.db',
  tmsBaseUrl: (env.TMS_BASE_URL || 'https://d2fx6o52qv8n2b.cloudfront.net').replace(/\/+$/, ''),
  tmsApiKey: env.TMS_API_KEY || '',
  tmsRpm: num('TMS_RPM', 28), // the TMS allows 30; keep a little headroom
  tmsTimeoutMs: num('TMS_TIMEOUT_MS', 8000),
  tmsMaxAttempts: num('TMS_MAX_ATTEMPTS', 7),
  // How many proxies in front of us to believe about the caller's address. With none, a caller could fake it and dodge the login limit.
  trustProxy: num('TRUST_PROXY', env.RENDER ? 1 : 0),
  opsPassword: env.OPS_PASSWORD || randomBytes(9).toString('base64url'),
  opsPasswordGenerated: !env.OPS_PASSWORD,
  appSecret: env.APP_SECRET || randomBytes(32).toString('hex'),
  appSecretGenerated: !env.APP_SECRET,
  evalHooks: flag('EVAL_HOOKS'),
  llmEnabled: Boolean(env.ANTHROPIC_API_KEY) && env.LLM_DISABLED !== '1',
  llmModel: env.LLM_MODEL || 'claude-sonnet-5-6',
  llmEffort: effort,
  llmInUsd: num('LLM_INPUT_USD_PER_MTOK', 2),
  llmOutUsd: num('LLM_OUTPUT_USD_PER_MTOK', 10),
  usdInr: num('USD_INR', 90),
  channelCostInr: num('CHANNEL_COST_INR', 0),
  autoOutreach: flag('AUTO_OUTREACH'),
  pilotBrands: (env.PILOT_BRANDS || '').split(',').map((s) => s.trim()).filter(Boolean),
  reminderAfterMin: num('REMINDER_AFTER_MIN', 45),
  handoffAfterMin: num('HANDOFF_AFTER_MIN', 45),
  quietStart: num('QUIET_START_HOUR', 21),
  quietEnd: num('QUIET_END_HOUR', 9),
  opsContact: env.OPS_CONTACT || '',
  rtoCostInr: num('RTO_COST_INR', 150), // return freight per order; the client says 150 to 200, we count the low end
  publicUrl: (env.PUBLIC_URL || env.RENDER_EXTERNAL_URL || '').replace(/\/+$/, ''),
  replyCapSec: num('REPLY_CAP_SEC', 12), // longest a customer waits on the TMS before we say "noted" and finish in the outbox
  evalReplyCapSec: num('EVAL_REPLY_CAP_SEC', 85), // the test hooks must answer after the write, but before a proxy cuts them off
  pollIntervalSec: num('POLL_INTERVAL_SEC', 60),
};
export type Config = typeof config;

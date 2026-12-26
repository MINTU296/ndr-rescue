import { DatabaseSync } from 'node:sqlite';
import { createCipheriv, createDecipheriv, createHash, createHmac, randomBytes } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { config } from './config.ts';
import type { Ndr } from './tms/client.ts';

if (config.dbPath !== ':memory:') mkdirSync(dirname(config.dbPath), { recursive: true });
export const db = new DatabaseSync(config.dbPath);
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA synchronous = FULL; -- an idempotency key must survive a power cut once the write has been sent
CREATE TABLE IF NOT EXISTS tenants (key_hash TEXT PRIMARY KEY, key_enc TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS shipments (
  tenant TEXT NOT NULL, awb TEXT NOT NULL, ndr_id TEXT NOT NULL, brand TEXT NOT NULL, reason TEXT NOT NULL,
  attempted_at TEXT NOT NULL, customer_name TEXT NOT NULL, phone_hash TEXT NOT NULL, ndr TEXT NOT NULL,
  first_seen_at INTEGER NOT NULL, outreach TEXT NOT NULL DEFAULT 'pending', PRIMARY KEY (tenant, awb));
CREATE INDEX IF NOT EXISTS ship_outreach ON shipments(tenant, outreach, attempted_at);
CREATE TABLE IF NOT EXISTS conversations (
  id TEXT PRIMARY KEY, token TEXT NOT NULL UNIQUE, tenant TEXT NOT NULL, awb TEXT NOT NULL, channel TEXT NOT NULL,
  brand TEXT NOT NULL, reason TEXT NOT NULL, status TEXT NOT NULL, lang TEXT NOT NULL, state TEXT NOT NULL,
  outcome TEXT, needs_ops TEXT, created_at INTEGER NOT NULL, contacted_at INTEGER, last_customer_at INTEGER,
  last_agent_at INTEGER, reminded_at INTEGER, resolved_at INTEGER, updated_at INTEGER NOT NULL,
  llm_calls INTEGER NOT NULL DEFAULT 0, cost_inr REAL NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS conv_awb ON conversations(tenant, awb);
CREATE INDEX IF NOT EXISTS conv_status ON conversations(status, updated_at);
CREATE TABLE IF NOT EXISTS messages (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT NOT NULL, role TEXT NOT NULL, text TEXT NOT NULL, at INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS msg_conv ON messages(conv, id);
CREATE TABLE IF NOT EXISTS events (
  id INTEGER PRIMARY KEY AUTOINCREMENT, tenant TEXT NOT NULL, awb TEXT NOT NULL, conv TEXT, at INTEGER NOT NULL,
  type TEXT NOT NULL, detail TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS ev_awb ON events(tenant, awb, id);
CREATE TABLE IF NOT EXISTS writes (
  id INTEGER PRIMARY KEY AUTOINCREMENT, conv TEXT, tenant TEXT NOT NULL, awb TEXT NOT NULL, action TEXT NOT NULL,
  body TEXT NOT NULL, idem_key TEXT NOT NULL UNIQUE, status TEXT NOT NULL, error TEXT, created_at INTEGER NOT NULL,
  done_at INTEGER, next_try_at INTEGER NOT NULL DEFAULT 0);
CREATE INDEX IF NOT EXISTS wr_awb ON writes(tenant, awb, id);
CREATE TABLE IF NOT EXISTS opt_outs (tenant TEXT NOT NULL, phone_hash TEXT NOT NULL, at INTEGER NOT NULL, PRIMARY KEY (tenant, phone_hash));
CREATE TABLE IF NOT EXISTS brand_config (brand TEXT PRIMARY KEY, json TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL, password TEXT NOT NULL, expires_at INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS calls (
  id TEXT PRIMARY KEY, conv TEXT NOT NULL, kind TEXT NOT NULL, phone_hash TEXT NOT NULL, lang TEXT NOT NULL, sid TEXT,
  step TEXT NOT NULL DEFAULT 'menu', offer TEXT NOT NULL DEFAULT '{}', date TEXT, slot TEXT, turn INTEGER NOT NULL DEFAULT 0, misses INTEGER NOT NULL DEFAULT 0, xml TEXT,
  created_at INTEGER NOT NULL, answered_at INTEGER, ended_at INTEGER, result TEXT, seconds INTEGER NOT NULL DEFAULT 0, cost_inr REAL NOT NULL DEFAULT 0);
-- Twilio has no idempotency key. So the database itself makes sure that a chat calls by itself only once, and that a phone never rings twice at the same time.
CREATE UNIQUE INDEX IF NOT EXISTS call_once ON calls(conv) WHERE kind = 'auto';
CREATE UNIQUE INDEX IF NOT EXISTS call_live ON calls(phone_hash) WHERE ended_at IS NULL;
CREATE INDEX IF NOT EXISTS call_conv ON calls(conv, created_at);
`);
// Columns added after the first release. Existing rows count as finished.
const addColumn = (table: string, col: string, def: string) => {
  if (!db.prepare(`SELECT 1 FROM pragma_table_info('${table}') WHERE name = ?`).get(col)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${col} ${def}`);
    return true;
  }
  return false;
};
addColumn('messages', 'handled', 'INTEGER NOT NULL DEFAULT 1'); // 0 = a customer message the agent has not answered yet
addColumn('messages', 'who', 'TEXT'); // which person at the desk wrote it; customers never see this
addColumn('conversations', 'desk', 'TEXT'); // the person at the desk who has this chat
addColumn('conversations', 'checked_at', 'INTEGER'); // when a person last looked at what is booked now; NULL = nobody has
addColumn('writes', 'desk', 'INTEGER NOT NULL DEFAULT 0'); // 1 = a person at the desk decided this, not the customer in the chat
addColumn('writes', 'over', 'TEXT'); // the booking in the TMS that the desk has agreed to replace
addColumn('writes', 'result', 'TEXT');
addColumn('writes', 'sent_at', 'INTEGER'); // when it last left this server; NULL = it never did
addColumn('writes', 'held_at', 'INTEGER'); // when the customer took it back, before the TMS had confirmed it
if (addColumn('writes', 'told', 'INTEGER NOT NULL DEFAULT 1')) db.exec(`UPDATE writes SET told = 0 WHERE status = 'pending'`); // 0 = the conversation does not know the result yet
db.exec(
  `CREATE INDEX IF NOT EXISTS msg_open ON messages(id) WHERE handled = 0; CREATE INDEX IF NOT EXISTS wr_open ON writes(id) WHERE told = 0 OR status = 'pending';`,
);

type Row = Record<string, any>;
const cache = new Map<string, ReturnType<typeof db.prepare>>();
const stmt = (sql: string) => {
  let s = cache.get(sql);
  if (!s) cache.set(sql, (s = db.prepare(sql)));
  return s;
};
export const all = <T = Row>(sql: string, ...p: any[]) => stmt(sql).all(...p) as T[];
export const get = <T = Row>(sql: string, ...p: any[]) => stmt(sql).get(...p) as T | undefined;
export const run = (sql: string, ...p: any[]) => stmt(sql).run(...p);

/** All or nothing. `fn` must be synchronous. */
let depth = 0;
export function tx<T>(fn: () => T): T {
  if (depth) return fn();
  db.exec('BEGIN IMMEDIATE');
  depth++;
  try {
    const r = fn();
    db.exec('COMMIT');
    return r;
  } catch (e) {
    db.exec('ROLLBACK');
    throw e;
  } finally {
    depth--;
  }
}

// --- TMS keys are encrypted at rest; an eval conversation needs its key again on the next message. ---
const aes = createHash('sha256')
  .update('tms-key:' + config.appSecret)
  .digest();
const seal = (s: string) => {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', aes, iv);
  const body = Buffer.concat([c.update(s, 'utf8'), c.final()]);
  return Buffer.concat([iv, c.getAuthTag(), body]).toString('base64');
};
const open = (s: string) => {
  const b = Buffer.from(s, 'base64');
  const d = createDecipheriv('aes-256-gcm', aes, b.subarray(0, 12));
  d.setAuthTag(b.subarray(12, 28));
  return Buffer.concat([d.update(b.subarray(28)), d.final()]).toString('utf8');
};
export const saveTenant = (hash: string, key: string) =>
  run('INSERT INTO tenants VALUES (?,?) ON CONFLICT(key_hash) DO UPDATE SET key_enc = excluded.key_enc', hash, seal(key));
export const loadTenantKey = (hash: string): string | null => {
  const r = get('SELECT key_enc FROM tenants WHERE key_hash = ?', hash);
  if (!r) return null;
  try {
    return open(r.key_enc);
  } catch {
    return null;
  } // APP_SECRET changed
};

export const phoneHash = (p: string) => createHmac('sha256', config.appSecret).update(p.replace(/\D/g, '').slice(-10)).digest('hex').slice(0, 24);

export function addEvent(tenant: string, awb: string, conv: string | null, type: string, detail: unknown = {}, at = Date.now()) {
  run('INSERT INTO events (tenant, awb, conv, at, type, detail) VALUES (?,?,?,?,?,?)', tenant, awb, conv, at, type, JSON.stringify(detail));
}

/** Returns true if this NDR was new to us (new shipment, or a new failed attempt on a known one). */
export function upsertShipment(tenant: string, n: Ndr): boolean {
  const old = get('SELECT ndr_id FROM shipments WHERE tenant = ? AND awb = ?', tenant, n.awb);
  if (old?.ndr_id === n.ndr_id) return false;
  run(
    `INSERT INTO shipments (tenant, awb, ndr_id, brand, reason, attempted_at, customer_name, phone_hash, ndr, first_seen_at)
       VALUES (?,?,?,?,?,?,?,?,?,?)
       ON CONFLICT(tenant, awb) DO UPDATE SET ndr_id = excluded.ndr_id, reason = excluded.reason,
         attempted_at = excluded.attempted_at, ndr = excluded.ndr, outreach = 'pending'`,
    tenant,
    n.awb,
    n.ndr_id,
    n.brand,
    n.reason_code,
    n.attempted_at,
    n.customer.name,
    phoneHash(n.customer.phone),
    JSON.stringify(n),
    Date.now(),
  );
  // The delivery we had booked has failed as well, so it was no rescue.
  if (old)
    run(
      `UPDATE conversations SET outcome = 'failed_again' WHERE tenant = ? AND awb = ? AND channel = 'web' AND outcome = 'reattempt'`,
      tenant,
      n.awb,
    );
  addEvent(tenant, n.awb, null, 'ndr_received', {
    reason: n.reason_code,
    remark: n.courier_remark,
    attempt_no: n.attempt_no,
    attempted_at: n.attempted_at,
  });
  return true;
}
export const loadNdr = (tenant: string, awb: string): Ndr | null => {
  const r = get('SELECT ndr FROM shipments WHERE tenant = ? AND awb = ?', tenant, awb);
  return r ? JSON.parse(r.ndr) : null;
};

export const setting = (key: string) => get<{ value: string }>('SELECT value FROM settings WHERE key = ?', key)?.value;
export const saveSetting = (key: string, value: string) =>
  run('INSERT INTO settings VALUES (?,?) ON CONFLICT(key) DO UPDATE SET value = excluded.value', key, value);

/** The agent's off switch: it answers nobody and saves nothing until somebody turns it on again. STOP still works. */
export const paused = () => Boolean(setting('paused'));

export const isSuppressed = (tenant: string, hash: string) =>
  Boolean(get('SELECT 1 AS x FROM opt_outs WHERE tenant = ? AND phone_hash = ?', tenant, hash));

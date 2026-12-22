// Structured logs. Message text is never logged, and every value is redacted anyway as a second net.
const SENSITIVE = /^(name|phone|customer_name|line1|landmark|address|text|message|note|api_key|tms_api_key|authorization|password|secret)$/i;

export function redactString(s: string): string {
  return s
    .replace(/Bearer\s+\S+/gi, 'Bearer [REDACTED]')
    .replace(/[\w.+-]+@[\w-]+\.[\w.]+/g, '[EMAIL]')
    .replace(/(?<![A-Za-z0-9])(?:\+?91[\s-]?)?[6-9]\d{4}[\s-]?\d{5}(?![A-Za-z0-9])/g, '[PHONE]');
}

function redact(v: unknown, depth = 0): unknown {
  if (typeof v === 'string') return redactString(v);
  if (v === null || typeof v !== 'object' || depth > 4) return v;
  if (Array.isArray(v)) return v.map((x) => redact(x, depth + 1));
  return Object.fromEntries(
    Object.entries(v).map(([k, x]) => [k, SENSITIVE.test(k) ? '[REDACTED]' : redact(x, depth + 1)]),
  );
}

let sink: (line: string) => void = (l) => process.stdout.write(l + '\n');
export const setLogSink = (f: (line: string) => void) => { sink = f; };

function write(level: string, event: string, data: Record<string, unknown> = {}) {
  if (process.env.LOG_LEVEL === 'silent') return;
  sink(JSON.stringify({ at: new Date().toISOString(), level, event, ...(redact(data) as object) }));
}
export const log = {
  info: (e: string, d?: Record<string, unknown>) => write('info', e, d),
  warn: (e: string, d?: Record<string, unknown>) => write('warn', e, d),
  error: (e: string, d?: Record<string, unknown>) => write('error', e, d),
};

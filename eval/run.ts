// npm run eval [-- --faults] [-- --show] [-- --save]   Scores the pack's 300 conversations and our own sets. --save updates eval/last-report.json.
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { boot, runSample, runsAlone, type Sample } from './harness.ts';

const faults = process.argv.includes('--faults') ? { error5xx: 0.1, loseResponse: 0.3 } : {};
const show = process.argv.includes('--show');
const PACK = process.env.PACK_DIR || 'data/pack';
const read = (p: string) =>
  readFileSync(p, 'utf8')
    .trim()
    .split('\n')
    .map((l) => JSON.parse(l) as Sample);
const sets: [string, Sample[]][] = [['held-out (ours)', read('eval/heldout.jsonl')]];
if (existsSync('eval/blind.jsonl')) sets.push(['blind (written without seeing the code)', read('eval/blind.jsonl')]);
if (existsSync('eval/blind2.jsonl')) sets.push(['second blind set (written without seeing the code)', read('eval/blind2.jsonl')]);
if (existsSync('eval/blind3.jsonl')) sets.push(['third blind set (written without seeing the code)', read('eval/blind3.jsonl')]);
if (existsSync('eval/blind4.jsonl')) sets.push(['fourth blind set (written without seeing the code)', read('eval/blind4.jsonl')]);
if (existsSync('eval/blind5.jsonl')) sets.push(['fifth blind set (written by an outside reviewer)', read('eval/blind5.jsonl')]);
if (existsSync('eval/blind6.jsonl')) sets.push(['sixth blind set (written without seeing the code)', read('eval/blind6.jsonl')]);
if (existsSync('eval/blind7.jsonl')) sets.push(['seventh blind set (written without seeing the code)', read('eval/blind7.jsonl')]);
if (existsSync('eval/blind8.jsonl')) sets.push(['eighth blind set (written without seeing the code)', read('eval/blind8.jsonl')]);
if (existsSync('eval/blind9.jsonl')) sets.push(['ninth blind set (written without seeing the code)', read('eval/blind9.jsonl')]);
if (existsSync('eval/blind10.jsonl')) sets.push(['tenth blind set (written without seeing the code)', read('eval/blind10.jsonl')]);
if (existsSync('eval/blind11.jsonl')) sets.push(['eleventh blind set (written without seeing the code)', read('eval/blind11.jsonl')]);
if (existsSync('eval/judges.jsonl')) sets.push(['judge set (written by our own test judges, without seeing the code)', read('eval/judges.jsonl')]);
if (existsSync('eval/probes.jsonl')) sets.push(['probes (written to break the agent)', read('eval/probes.jsonl')]);
if (existsSync(`${PACK}/sample_conversations.jsonl`)) sets.unshift(['client pack', read(`${PACK}/sample_conversations.jsonl`)]);
else console.log(`No pack at ${PACK} (see README), scoring only our own set.`);

process.env.TMS_TIMEOUT_MS = '5000'; // the tests' 0.4 s is too tight for 16 chats at once on a busy machine
const w = await boot(faults);
const { get } = await import('../src/db.ts');
const { config } = await import('../src/config.ts');
const report: any = {
  at: new Date().toISOString(),
  llm: config.llmEnabled ? `${config.llmModel}, ${config.llmEffort} effort` : 'off (local rules only)',
  faults,
  sets: {},
};
for (const [name, samples] of sets) {
  const by: Record<string, [number, number]> = {};
  let ok = 0,
    lang = 0,
    late = 0;
  const bad: string[] = [];
  const queue = [...samples];
  // Some samples move the shared clock, so they run alone.
  const one = async (s: Sample) => {
    const r = await runSample(w, s);
    for (const k of [s.gold.action, `lang:${s.language}`]) {
      by[k] ??= [0, 0];
      by[k][1]++;
      if (r.ok) by[k][0]++;
    }
    if (r.late) late++;
    if (r.ok) ok++;
    else bad.push(`${s.conversation_id} [${s.language}/${s.gold.action}] ${r.why}${show ? '\n    ' + r.log.join('\n    ') : ''}`);
    if (r.langOk) lang++;
    else if (show) bad.push(`${s.conversation_id} language\n    ${r.log.join('\n    ')}`);
  };
  const talk = queue.filter((s) => !runsAlone(s));
  await Promise.all(
    Array.from({ length: config.llmEnabled ? 4 : 16 }, async () => {
      for (let s; (s = talk.shift());) await one(s);
    }),
  );
  for (const s of queue.filter(runsAlone)) await one(s);
  console.log(
    `\n${name}: outcome ${ok}/${samples.length} (${((100 * ok) / samples.length).toFixed(1)}%), reply script matches customer ${lang}/${samples.length}${late ? `, ${late} saved by the outbox just after the chat` : ''}`,
  );
  console.log(
    Object.entries(by)
      .sort()
      .map(([k, [a, b]]) => `  ${k.padEnd(18)} ${a}/${b}`)
      .join('\n'),
  );
  if (bad.length) console.log('  misses:\n  ' + bad.join('\n  '));
  report.sets[name] = { total: samples.length, correct: ok, language_ok: lang, by };
}
const c = get("SELECT SUM(cost_inr) AS inr, SUM(llm_calls) AS calls, SUM(outcome = 'reattempt') AS rescued, COUNT(*) AS n FROM conversations")!;
report.cost = { conversations: c.n, llm_calls: c.calls, llm_inr: c.inr, rescued: c.rescued, inr_per_rescue: c.rescued ? c.inr / c.rescued : null };
console.log(
  `\nLLM: ${report.llm}. ${c.calls} calls, ₹${c.inr.toFixed(2)} in total, ₹${(c.inr / Math.max(1, c.rescued)).toFixed(2)} per rescued shipment.`,
);
const out = process.env.EVAL_REPORT || (process.argv.includes('--save') ? 'eval/last-report.json' : '');
if (out) writeFileSync(out, JSON.stringify(report, null, 2) + '\n');
await w.close();
process.exit(Object.values(report.sets).some((s: any) => s.correct < s.total) ? 1 : 0); // CI fails on any regression

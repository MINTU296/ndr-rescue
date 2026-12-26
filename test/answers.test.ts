import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, test } from 'node:test';
import { boot } from '../eval/harness.ts';

// The agent's two most important questions, answered in some 700 ways. Every answer is a whole chat against the fake TMS.
const w = await boot();
after(() => w.close());
type ByLanguage = Record<string, string[]>;
const SAID: Record<string, ByLanguage> = JSON.parse(readFileSync(new URL('./answers.json', import.meta.url), 'utf8'));
const TOMORROW_EVENING: Record<string, string> = { en: 'tomorrow evening', hinglish: 'kal shaam ko', hi: 'कल शाम को', ta: 'நாளைக்கு சாயங்காலம்' };

/** Plays the chat and gives the last answer, and whether a delivery is booked. */
async function answer(lang: string, reason_code: string, ...said: string[]) {
  const ndr = w.tms.addNdr({ reason_code, language: lang }),
    { conversation_id } = await w.start(ndr.awb);
  let reply = '';
  for (const t of said) reply = (await w.send(conversation_id, t)).join(' ');
  return { reply, booked: w.tms.shipments.get(ndr.awb)!.timeline.some((e: { event: string }) => e.event === 'REATTEMPT_SCHEDULED') };
}
/** The wordings for which `right` is false, with the answer they got. */
async function misses(
  list: ByLanguage,
  play: (lang: string, t: string) => ReturnType<typeof answer>,
  right: (r: Awaited<ReturnType<typeof answer>>) => boolean,
) {
  const out: string[] = [];
  for (const [lang, said] of Object.entries(list))
    for (const t of said) {
      const r = await play(lang, t);
      if (!right(r)) out.push(`${lang} "${t}" -> ${r.reply.slice(0, 160)}`);
    }
  return out;
}
const ASKS_DAY = /Which day|kis din|किस दिन|எந்த நாள்/i,
  ASKS_RETURN = /send (?:this order|it|the order) back|return the order|[vw]apas bhej|return kar dein|वापस भेज|திருப்பி அனுப்ப(?:வா|ட்டுமா)/i;

// "The courier says you did not take the order. Do you still want it?"
const refused = (lang: string, t: string) => answer(lang, 'CUSTOMER_REFUSED', t);
test('"I will keep it" in many words: the agent asks for the day', async () =>
  assert.deepEqual(await misses(SAID.wants_it!, refused, (r) => ASKS_DAY.test(r.reply) && !ASKS_RETURN.test(r.reply)), []));
test('what only sounds like "I will keep it" books nothing and asks for no day alone', async () =>
  assert.deepEqual(await misses(SAID.does_not_say_so!, refused, (r) => !ASKS_DAY.test(r.reply) || ASKS_RETURN.test(r.reply)), []));
test('"no return" can mean both, so the agent asks and writes nothing', async () => {
  const unclear = { en: ['no return'], ta: ['திரும்ப அனுப்ப வேண்டாம்'] };
  assert.deepEqual(await misses(unclear, refused, (r) => ASKS_RETURN.test(r.reply) && !r.booked), []);
});
test('"I ordered it by mistake", "no longer needed": the agent asks whether to send it back', async () =>
  assert.deepEqual(await misses(SAID.rather_not!, refused, (r) => ASKS_RETURN.test(r.reply)), []));

// "Delivery on Wednesday, evening. Is this correct?"
const summary = (lang: string, t: string) => answer(lang, 'CUSTOMER_NOT_REACHABLE', TOMORROW_EVENING[lang]!, t);
test('agreeing without the word yes books the delivery', async () => assert.deepEqual(await misses(SAID.agrees!, summary, (r) => r.booked), []));
test('"correct it", "let me see", "maybe": no yes, so nothing is booked', async () =>
  assert.deepEqual(await misses(SAID.does_not_agree!, summary, (r) => !r.booked), []));
test('saying the same day once more is a yes', async () => assert.deepEqual(await misses(SAID.same_day_again!, summary, (r) => r.booked), []));
test('another day, or a question about the day, is no yes', async () =>
  assert.deepEqual(await misses(SAID.another_day_or_a_question!, summary, (r) => !r.booked), []));

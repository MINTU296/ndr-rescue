import assert from 'node:assert/strict';
import { after, before, beforeEach, test } from 'node:test';
import { boot, NOW, type World } from '../eval/harness.ts';

/** The customer said yes, the TMS did not answer, and now they say something else. What they take back must not be saved later. */
let w: World;
let db: typeof import('../src/db.ts');
let cfg: any;
const real = globalThis.fetch;
/** Milliseconds that the TMS takes to answer a booking, and calls that fail before they reach it. */
let slow = 0,
  broken: RegExp | null = null;
globalThis.fetch = (async (u: any, o: any) => {
  if (broken?.test(String(u))) return new Response('{}', { status: 500 });
  const r = await real(u, o);
  if (slow && /\/reattempt$/.test(String(u))) await new Promise((y) => setTimeout(y, slow));
  return r;
}) as any;
before(async () => {
  w = await boot();
  db = await import('../src/db.ts');
  cfg = (await import('../src/config.ts')).config;
  cfg.tmsMaxAttempts = 2;
});
after(async () => {
  globalThis.fetch = real;
  await w.close();
});
beforeEach(() => {
  healthy();
  w.t.now = NOW;
});
const healthy = () => {
  slow = 0;
  broken = null;
  Object.assign(w.tms.faults, { error5xx: 0, loseResponse: 0, hang: 0, rateLimit: 0 });
};
const down = () => {
  healthy();
  w.tms.faults.error5xx = 1;
};
/** The TMS saves the write, but its answer never arrives. */
const losing = () => {
  healthy();
  w.tms.faults.loseResponse = 1;
};
/** The outbox runs again, more than a minute after the last try. */
const later = async () => {
  for (let i = 0; i < 4; i++) {
    db.run('UPDATE writes SET next_try_at = 0, sent_at = CASE WHEN sent_at IS NULL THEN NULL ELSE 1 END');
    await w.orch.drainOutbox();
  }
};
const recover = async () => {
  healthy();
  await later();
};
const open = async (o: any = {}) => {
  const ndr = w.tms.addNdr({ language: 'en', ...o }),
    id = (await w.start(ndr.awb)).conversation_id as string,
    sh = w.tms.shipments.get(ndr.awb);
  return {
    id,
    awb: ndr.awb as string,
    sh,
    say: async (...turns: string[]) => {
      let r: string[] = [];
      for (const t of turns) r = await w.send(id, t);
      return r.join('\n');
    },
    conv: () => w.engine.loadConv(id)!,
    texts: () =>
      w.engine
        .messagesOf(id)
        .filter((m) => m.role === 'agent')
        .map((m) => m.text),
    tms: () => sh.timeline.slice(1).map((e: any) => `${e.event} ${e.detail}`.trim()),
    events: () => db.all('SELECT type FROM events WHERE awb = ? ORDER BY id', ndr.awb).map((e) => e.type as string),
  };
};
const EVE = 'REATTEMPT_SCHEDULED 2026-12-23 evening',
  RTO = 'RTO_CONFIRMED Customer does not want it';
const BOOK = ['tomorrow evening', 'yes'],
  RETURN = ['cancel it, I dont want it', 'yes'];

/** The TMS is down while they decide, and works again afterwards. Returns the sentences that ended wrongly. */
async function wrong(first: string[], sentences: string[], saved: string[]) {
  const bad: string[] = [];
  for (const t of sentences) {
    const x = await open();
    await x.say(first[0]!);
    down();
    await x.say(first[1]!);
    const reply = await x.say(t);
    await recover();
    if (JSON.stringify(x.tms()) !== JSON.stringify(saved)) bad.push(`${t} -> ${reply} -> TMS: ${x.tms().join(', ') || 'nothing'}`);
  }
  return bad;
}
test('a booking that is taken back during an outage is never saved', async () => {
  const taken = [
    ...['wait', 'no', 'nahi', 'hold on', 'no that is wrong', 'dont book it', 'mat karo', 'ruko abhi', 'galat ho gaya', 'नहीं रुको', 'இல்ல இருங்க'],
    ...['no, not tomorrow, I will be out of town', 'actually dont deliver tomorrow', 'kal nahi', 'not evening', 'कल नहीं', 'நாளைக்கு வேணாம்'],
    ...['i am busy tomorrow evening', 'kal shaadi hai', 'tomorrow evening i have a meeting', 'let me check and tell you'],
    ...['make it morning', 'thursday', 'cancel it', 'வேண்டாம்', 'wrong number'],
  ];
  assert.deepEqual(await wrong(BOOK, taken, []), []);
});
test('thanks, questions and the same again do not stop a booking', async () => {
  const neutral = [
    ...['ok', 'ok thanks', 'yes', '👍', 'ok no problem', 'koi baat nahi', 'no issues', 'कोई बात नहीं', 'சரி', 'நன்றி', 'ok will let you know'],
    ...['tomorrow evening', 'kal shaam ko', 'please deliver', 'jaldi karo', 'hello?', 'who is this', 'can i get a discount'],
    ...['is it booked?', 'not confirmed yet?', 'no reply yet?', 'how long should i wait', 'how much do i have to pay?'],
    ...['abhi tak confirm nahi hua', 'अभी तक कन्फर्म नहीं हुआ?', 'இன்னும் கன்ஃபர்ம் ஆகலையா'],
  ];
  assert.deepEqual(await wrong(BOOK, neutral, [EVE]), []);
});
test('a return that is taken back during an outage is never saved', async () => {
  const taken = [
    ...['no wait, I do want it. please deliver, do not return', 'no no, I want the parcel', 'no wait, do not cancel it', 'actually deliver it'],
    ...['sorry, please deliver it, dont return', 'mujhe chahiye, return mat karo', 'नहीं, मुझे चाहिए', 'वापस मत भेजो', 'வேணும், திருப்பி அனுப்பாதீங்க'],
    ...['wait', 'no', 'nahi', 'ruko', 'रुको', 'இல்ல', 'let me think', 'dont do it', 'that was by mistake', 'sorry galti se bola', 'changed my mind'],
    ...['come tomorrow evening instead', 'can i pay online?'],
  ];
  assert.deepEqual(await wrong(RETURN, taken, []), []);
});
test('thanks, questions and "cancel it" again do not stop a return', async () => {
  const neutral = [
    ...['ok', 'thanks', 'theek hai', 'ok no problem', 'yes send it back', 'i dont want it', 'cancel it', 'dont come, i dont want it'],
    ...['when will it be done?', 'is it done?', 'abhi tak confirm nahi hua?', 'hello?', 'who are you'],
  ];
  assert.deepEqual(await wrong(RETURN, neutral, [RTO]), []);
});

test('the reply says that nothing was saved, and asks what they want instead', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  assert.match(await x.say('yes'), /Our system is slow/);
  healthy();
  const r = await x.say('no');
  assert.match(r, /I have not saved that/);
  assert.match(r, /What should I change\?/);
  assert.match(await x.say('morning'), /Wednesday, 23 Dec, morning/, 'the day still holds');
  assert.match(await x.say('yes'), /is booked for Wednesday, 23 Dec, morning/);
  assert.deepEqual(x.tms(), ['REATTEMPT_SCHEDULED 2026-12-23 morning']);
});
test('questions are answered while the decision waits', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes');
  assert.match(await x.say('how much do i have to pay?'), /₹399[\s\S]*Our system is slow/);
  assert.match(await x.say('who is this'), /automated assistant[\s\S]*Our system is slow/);
  await recover();
  assert.deepEqual(x.tms(), [EVE]);
});
test('a payment link or an address on top of a waiting booking stops nothing', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes');
  assert.match(await x.say('can i pay online?'), /Pay ₹399 online/);
  await x.say('yes');
  await recover();
  assert.deepEqual(
    x
      .tms()
      .map((e: string) => e.replace(/ https.*/, ''))
      .sort(),
    ['PAYMENT_LINK_SENT', EVE],
  );
});

test('"wait", but the TMS had saved the booking and lost its answer: the customer hears the truth', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  losing();
  await x.say('yes');
  healthy();
  const r = await x.say('no wait');
  assert.match(r, /booked for Wednesday, 23 Dec, evening/);
  assert.doesNotMatch(r, /not saved/);
  assert.deepEqual(x.conv().st.booked, { date: '2026-12-23', slot: 'evening' });
  await x.say('thursday morning', 'yes');
  await recover();
  assert.deepEqual(x.tms(), [EVE, 'REATTEMPT_SCHEDULED 2026-12-24 morning']);
});
test('the same while the TMS stays silent: "if it went through, I will tell you", and later the agent does', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  losing();
  await x.say('yes');
  down();
  assert.match(await x.say('no wait'), /I will not save that\. If it went through already, I will tell you here/);
  healthy();
  await w.orch.drainOutbox();
  assert.ok(!x.events().includes('tms_write_withdrawn'), 'within the first minute a lost call can still arrive, so nobody decides yet');
  await later();
  assert.match(x.texts().at(-1)!, /already saved, so the delivery is booked for Wednesday, 23 Dec, evening/);
  assert.equal(x.conv().status, 'resolved');
  assert.deepEqual(x.tms(), [EVE]);
  const y = await open();
  await y.say('tomorrow evening');
  broken = /reattempt/;
  await y.say('yes');
  down();
  await y.say('no wait');
  const said = y.texts().length;
  await recover();
  assert.ok(y.events().includes('tms_write_withdrawn'));
  assert.deepEqual([y.tms(), y.texts().length], [[], said], 'it never arrived, so there is nothing to tell');
});
test('a return that was saved before the "no": said openly, and a person takes over', async () => {
  const x = await open();
  await x.say(RETURN[0]!);
  losing();
  await x.say('yes');
  healthy();
  assert.match(await x.say('no wait, I do want it'), /Sorry, the return was already saved before your message came/);
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(x.conv().needs_ops!, /took back the return, but the TMS had already saved it/);
  const y = await open();
  await y.say(RETURN[0]!);
  losing();
  await y.say('yes');
  down();
  assert.match(await y.say('no wait, I do want it'), /I am stopping the return\. If it went through already/);
  await recover();
  assert.match(y.texts().at(-1)!, /the return was already saved/);
  assert.equal(y.conv().status, 'needs_ops');
});
test('taken back while the call is still running: no claim that it was not saved', async () => {
  const x = await open(),
    cap = cfg.evalReplyCapSec;
  await x.say('tomorrow evening');
  slow = 900;
  cfg.evalReplyCapSec = 0.2;
  try {
    assert.match(await x.say('yes'), /Our system is slow/);
    const r = await x.say('no wait');
    assert.ok(/booked for Wednesday, 23 Dec, evening/.test(r) || /If it went through already/.test(r), r);
  } finally {
    cfg.evalReplyCapSec = cap;
  }
  await new Promise((y) => setTimeout(y, 1200));
  await recover();
  assert.match(x.texts().join('\n'), /booked for Wednesday, 23 Dec, evening/);
  assert.deepEqual(x.conv().st.booked, { date: '2026-12-23', slot: 'evening' });
});
test('taken back and then confirmed after all: one booking', async () => {
  for (const fault of [down, losing]) {
    const x = await open();
    await x.say('tomorrow evening');
    fault();
    await x.say('yes');
    down();
    await x.say('wait', 'ok tomorrow evening is fine', 'yes');
    await recover();
    assert.deepEqual(x.tms(), [EVE]);
    assert.equal(x.conv().status, 'resolved');
    assert.match(x.texts().at(-1)!, /is booked for Wednesday, 23 Dec, evening/);
  }
});
test('the TMS answered in the meantime: the customer hears that before their next message is read', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes');
  healthy();
  db.run('UPDATE writes SET next_try_at = 0');
  const { settlePending } = await import('../src/agent/writeback.ts');
  await settlePending(); // saved, but nobody has told the chat yet
  assert.match(await x.say('no, not evening'), /what time suits you/i);
  assert.match(x.texts().at(-2)!, /is booked for Wednesday, 23 Dec, evening/);
  await x.say('morning', 'yes');
  assert.deepEqual(x.tms(), [EVE, 'REATTEMPT_SCHEDULED 2026-12-23 morning']);
});
test('a person has the chat: the agent says nothing, but it does not save what the customer takes back', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes');
  await w.engine.takeOver(x.id, 'Asha');
  const said = x.texts().length;
  await x.say('thanks');
  assert.ok(!x.events().includes('tms_write_held'));
  await x.say('not tomorrow please');
  assert.ok(x.events().includes('tms_write_held'));
  await recover();
  assert.deepEqual([x.tms(), x.texts().length, x.conv().status], [[], said, 'human']);
});
test('nobody can say for hours whether it was saved: the desk is asked to check', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  losing();
  await x.say('yes');
  down();
  await x.say('no wait');
  db.run('UPDATE writes SET held_at = held_at - ? WHERE awb = ?', 7 * 3600_000, x.awb);
  await later();
  assert.equal(x.conv().status, 'needs_ops');
  assert.match(x.conv().needs_ops!, /took back the new delivery, but the TMS did not answer for hours/);
});
test('taken back, and then silence: one reminder, then the desk', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes', 'wait');
  healthy();
  w.t.now += 7 * 3600_000;
  await w.engine.remind(x.id);
  assert.match(x.texts().at(-1)!, /reminder[\s\S]*Please check:[\s\S]*Wednesday, 23 Dec, evening/, 'the reminder repeats the open question');
  await w.engine.giveUp(x.id);
  assert.equal(x.conv().status, 'needs_ops');
});

test('"ok" after "take your time" is no yes, but "yes" is', async () => {
  for (const [first, wait, okay] of [
    ['tomorrow evening', 'wait', 'ok'],
    ['tomorrow evening', 'let me check', 'theek hai'],
    ['kal shaam', 'ruko', 'ok bhai'],
    ['कल शाम', 'एक मिनट', 'ठीक है'],
    ['நாளைக்கு சாயந்திரம்', 'இருங்க', 'சரி'],
    ['cancel it, I dont want it', 'let me ask my wife', 'ok thanks'],
    ['cancel it, I dont want it', 'hold on', '👍'],
  ] as const) {
    const x = await open();
    await x.say(first);
    await x.say(wait);
    const r = await x.say(okay);
    assert.deepEqual(x.tms(), [], `${first} | ${wait} | ${okay} -> ${r}`);
    assert.match(r, /Please check|Ek baar check|एक बार|ஒருமுறை|send this order back/, 'the summary again');
    await x.say('yes');
    assert.equal(x.tms().length, 1);
  }
  const y = await open();
  await y.say('tomorrow evening', 'wait', 'yes');
  assert.deepEqual(y.tms(), [EVE]);
  const z = await open();
  await z.say('tomorrow evening', 'wait', 'ok', 'ok');
  assert.deepEqual(z.tms(), [EVE], 'the second "ok" answers the summary');
});
test('after a person has written, "yes" is not the answer to the old summary of the agent', async () => {
  const x = await open();
  await x.say('cancel it, I dont want it');
  await w.engine.takeOver(x.id, 'Asha');
  await w.engine.opsMessage(x.id, 'Shall I ask the courier to call you today?', 'Asha');
  await w.engine.release(x.id, 'Asha');
  assert.match(await x.say('yes'), /send this order back/);
  assert.deepEqual(x.tms(), []);
  await x.say('yes');
  assert.deepEqual(x.tms(), [RTO]);
});
test('a reminder does not offer a slot that is over', async () => {
  const x = await open();
  await x.say('today afternoon');
  assert.equal(x.conv().st.ask, 'confirm');
  w.t.now += 7 * 3600_000;
  await w.engine.remind(x.id);
  assert.match(x.texts().at(-1)!, /Which day and time/i);
  await x.say('yes');
  assert.deepEqual(x.tms(), []);
});
test('the test hook also returns what the agent wrote between two calls', async () => {
  const x = await open();
  await x.say('tomorrow evening');
  down();
  await x.say('yes');
  await recover();
  const r = await w.send(x.id, 'thanks');
  assert.match(r[0]!, /is booked for Wednesday, 23 Dec, evening/);
  assert.equal(r.length, 2);
  assert.equal((await w.send(x.id, 'thanks')).length, 1);
});

test('booked, then "not tomorrow" and silence: one reminder, then the desk, and the TMS keeps what was confirmed', async () => {
  const x = await open({}),
    min = 60_000;
  db.run(`UPDATE conversations SET channel = 'web' WHERE id = ?`, x.id);
  const say = (t: string) => w.engine.handleCustomer(x.id, t);
  await say('tomorrow evening');
  await say('yes');
  assert.equal(x.conv().status, 'resolved');
  await say('wait no, not tomorrow');
  assert.deepEqual([x.conv().status, x.conv().outcome], ['active', 'reattempt'], 'open again, and still a booked parcel in the numbers');
  w.t.now = NOW + (cfg.reminderAfterMin + 1) * min;
  await w.orch.followUps(w.t.now);
  await w.orch.followUps(w.t.now);
  assert.equal(db.all(`SELECT 1 FROM events WHERE conv = ? AND type = 'reminder_sent'`, x.id).length, 1);
  assert.ok(x.conv().reminded_at);
  w.t.now += (cfg.handoffAfterMin + 1) * min;
  await w.orch.followUps(w.t.now);
  assert.deepEqual([x.conv().status, x.conv().needs_ops], ['needs_ops', 'customer stopped replying while changing a booked delivery']);
  assert.deepEqual(x.sh.next_attempt, { date: '2026-12-23', slot: 'evening' });
  w.t.now = NOW;
  await say('thursday');
  await say('yes');
  assert.deepEqual(x.sh.next_attempt, { date: '2026-12-24', slot: 'evening' });
  assert.equal(x.conv().status, 'resolved');
});
test('booked, then a question or thanks: nothing is open, so nobody is chased', async () => {
  const x = await open({});
  await x.say('tomorrow evening', 'yes', 'thanks');
  assert.equal(x.conv().status, 'resolved');
  await x.say('which order is this?');
  assert.equal(x.conv().status, 'resolved');
});

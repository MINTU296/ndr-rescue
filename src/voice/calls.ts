import { randomBytes } from 'node:crypto';
import { DeskError, giveUp, loadConv, opsOptOut, phoneHeard, phonePerson, phoneWrite, settledElsewhere, type Conv } from '../agent/engine.ts';
import { clientFor, waitingBooking, withLock } from '../agent/writeback.ts';
import { brandConfig } from '../brands.ts';
import { clock } from '../clock.ts';
import { config } from '../config.ts';
import { addEvent, all, get, loadNdr, paused, phoneHash, run, tx } from '../db.ts';
import { log } from '../log.ts';
import { checkDate, isoDay, openDays } from '../nlu/when.ts';
import { liveBooking, type Slot } from '../tms/client.ts';
import { ask, end, hangUp, speak, spokenDay, spokenSlot, spokenWhen, voiceFor, type Line, type Voice } from './script.ts';
import { dialable, fetchCall, PhoneError, placeCall } from './twilio.ts';

/**
 * A phone call for customers who do not answer the chat. They press keys; nothing is recorded and no speech is read,
 * because an address or a name heard wrongly in four languages would do more harm than good.
 *
 * Twilio asks us for each step (POST /webhooks/voice/<call>/<turn>) and we answer with what to say and which keys count.
 * The call lives in the database, so it goes on after a restart. A step that Twilio asks for twice gets the same answer
 * and is not done twice. A booking or return goes through the same saved decision and TMS write as in the chat.
 */
type Step = 'menu' | 'day' | 'slot' | 'confirm' | 'confirm_rto';
type Call = {
  id: string;
  conv: string;
  kind: 'auto' | 'desk';
  lang: Voice;
  sid: string | null;
  step: Step;
  offer: string;
  date: string | null;
  slot: Slot | null;
  turn: number;
  misses: number;
  xml: string | null;
  created_at: number;
  answered_at: number | null;
  ended_at: number | null;
  result: string | null;
  seconds: number;
};
const SLOTS: Slot[] = ['morning', 'afternoon', 'evening'];
const DAY = 86400_000,
  MIN = 60_000;
const TMS_WAIT_MS = 3000; // a caller hears silence meanwhile; after this the outbox finishes the job
const MAX_MISSES = 3;
const load = (id: string) => get<Call>('SELECT * FROM calls WHERE id = ?', id);
const note = (c: Conv, type: string, detail: unknown = {}) => addEvent(c.tenant, c.awb, c.id, type, detail, clock.now());

/** Why nobody can be called at all, in words for the desk. Null once calls are set up. Real customers are only rung on purpose. */
export const callsOff = (): string | null =>
  !config.twilioSid || !config.twilioToken || !config.twilioFrom
    ? 'Phone calls are not set up.'
    : !config.publicUrl
      ? 'Phone calls need PUBLIC_URL, so that Twilio can reach this app.'
      : !config.callTestNumber && !config.callCustomers
        ? 'Phone calls need CALL_TEST_NUMBER, or CALL_CUSTOMERS=1 to ring real customers.'
        : null;
const numberFor = (c: Conv) => config.callTestNumber || dialable(loadNdr(c.tenant, c.awb)!.customer.phone);
const urlOf = (id: string, turn: number | 'status') => `${config.publicUrl}/webhooks/voice/${id}/${turn}`;

/** For the chat page in the console. */
export function callInfo(c: Conv) {
  const last = get<Call>('SELECT * FROM calls WHERE conv = ? ORDER BY created_at DESC, rowid DESC LIMIT 1', c.id);
  return {
    off: c.channel !== 'web' ? 'Test chats cannot be called.' : callsOff(),
    test: config.callTestNumber.slice(-4),
    live: Boolean(last && !last.ended_at),
    possible: ['active', 'needs_ops', 'human'].includes(c.status),
    last: last?.ended_at ? { at: last.created_at, result: last.result, seconds: last.seconds } : null,
  };
}

// ---------- Placing a call ----------
/** After the reminder got no answer. True: a call is on its way or waits for the morning. False: the desk takes over now. */
export async function callNext(convId: string, quiet: boolean): Promise<boolean> {
  if (!config.autoCalls || callsOff() || paused()) return false;
  if (get(`SELECT 1 AS x FROM messages WHERE conv = ? AND role = 'ops'`, convId)) return false; // a person is in touch with them already
  const c = loadConv(convId)!,
    now = clock.now();
  const mine = all<Call>('SELECT * FROM calls WHERE conv = ?', convId);
  if (mine.some((x) => !x.ended_at)) return true;
  const to = numberFor(c),
    can = brandConfig(c.brand).actions;
  if (mine.length || c.channel !== 'web' || c.last_customer_at || !to || !(can.includes('reattempt') || can.includes('rto'))) return false;
  if (get('SELECT 1 AS x FROM calls WHERE phone_hash = ? AND created_at > ?', phoneHash(to), now - DAY)) return false; // several parcels, one call a day
  if (get(`SELECT COUNT(*) AS n FROM calls WHERE kind = 'auto' AND created_at > ?`, now - DAY)!.n >= config.callsPerDay) return false;
  if (quiet) return true;
  try {
    await startCall(convId, 'auto');
    return true;
  } catch (e) {
    if (e instanceof DeskError) return false;
    log.warn('call_postponed', { awb: c.awb, why: (e as Error).message }); // the TMS did not answer: tried again with the next round
    return true;
  }
}

export async function startCall(convId: string, kind: 'auto' | 'desk'): Promise<void> {
  const off = callsOff();
  if (off) throw new DeskError(off);
  if (paused()) throw new DeskError('The agent is paused. Turn it on first.');
  const first = loadConv(convId)!,
    to = numberFor(first);
  if (first.channel !== 'web') throw new DeskError('Test chats cannot be called.');
  if (!to) throw new DeskError('This customer has no Indian mobile number.');
  // Never ring someone who has opted out elsewhere, or whose parcel is already booked.
  const s = await clientFor(first.tenant).getShipment(first.awb, kind === 'desk' ? 'customer' : 'background');
  if (s.opted_out || liveBooking(s, isoDay(clock.now())) || /RTO/.test(s.status)) {
    await settledElsewhere(convId, s);
    throw new DeskError('No call needed: the TMS already has a booking, a return or an opt-out for this parcel.');
  }
  const id = randomBytes(18).toString('base64url');
  await withLock(`c:${convId}`, async () => {
    const c = loadConv(convId)!;
    if (!(kind === 'auto' ? ['active'] : ['active', 'needs_ops', 'human']).includes(c.status))
      throw new DeskError('This chat is already settled, so there is no reason to call.');
    if (get('SELECT 1 AS x FROM calls WHERE phone_hash = ? AND ended_at IS NULL', phoneHash(to)))
      throw new DeskError('This phone is already being called.');
    tx(() => {
      run(
        'INSERT INTO calls (id, conv, kind, phone_hash, lang, created_at) VALUES (?,?,?,?,?,?)',
        id,
        convId,
        kind,
        phoneHash(to),
        voiceFor(c.lang),
        clock.now(),
      );
      note(c, 'call_started', { by: kind, test: Boolean(config.callTestNumber) });
    });
  });
  try {
    const sid = await placeCall(to, urlOf(id, 0), urlOf(id, 'status'));
    run('UPDATE calls SET sid = ? WHERE id = ?', sid, id);
    log.info('call_placed', { awb: first.awb, by: kind });
  } catch (e) {
    const err = e as PhoneError;
    if (err.maybePlaced !== false) return void log.warn('call_unsure', { awb: first.awb, why: err.message }); // it may be ringing: Twilio's next request or sweepCalls() will tell
    log.warn('call_failed', { awb: first.awb, why: err.message });
    await endCall(id, 'failed', 0, err.message);
    if (kind === 'desk') throw new DeskError(`Not called: ${err.message}.`);
  }
}

// ---------- During the call ----------
type Say =
  { say: string; step: Step; offer: Record<string, string>; date?: string; slot?: Slot } | { bye: string; result: string } | { drop: string };

/** Twilio's request for one step. `key` is empty when nothing was pressed. Null: no such call. */
export const onTurn = (id: string, turn: number, key: string, sid: string): Promise<string | null> =>
  withLock(`call:${id}`, async () => {
    const call = load(id);
    if (!call) return null;
    if (turn < call.turn && call.xml) return call.xml; // asked again: same answer, nothing done twice
    if (turn !== call.turn || call.ended_at) return hangUp();
    if (!turn) {
      call.answered_at = clock.now();
      run('UPDATE calls SET answered_at = ?, sid = COALESCE(sid, ?) WHERE id = ?', call.answered_at, sid || null, id);
      note(loadConv(call.conv)!, 'call_answered');
    }
    const r = await next(call, key),
      l = call.lang;
    const xml = 'drop' in r ? hangUp() : 'bye' in r ? end(l, `${r.bye} ${speak(l, 'goodbye')}`) : ask(l, r.say, urlOf(id, turn + 1));
    if ('say' in r)
      run(
        'UPDATE calls SET step = ?, offer = ?, date = ?, slot = ?, misses = ?, turn = ?, xml = ? WHERE id = ?',
        r.step,
        JSON.stringify(r.offer),
        r.date ?? null,
        r.slot ?? null,
        call.misses,
        turn + 1,
        xml,
        id,
      );
    else run('UPDATE calls SET result = ?, turn = ?, xml = ? WHERE id = ?', 'drop' in r ? r.drop : r.result, turn + 1, xml, id);
    return xml;
  });

async function next(call: Call, key: string): Promise<Say> {
  const c = loadConv(call.conv)!,
    l = call.lang,
    now = clock.now(),
    t = (k: Line, p: Record<string, string> = {}) => speak(l, k, p);
  // The chat or the desk may have settled it while the phone was ringing.
  if (c.status === 'opted_out') return { drop: 'stopped' }; // not one more word
  if (c.st.rtoDone) return { bye: t('already_returned'), result: 'settled' };
  if (c.st.booked) return { bye: t('already_booked', { when: spokenWhen(l, c.st.booked.date, c.st.booked.slot, now) }), result: 'settled' };
  if (waitingBooking(c.tenant, c.awb)) return { bye: t('waiting'), result: 'settled' };
  if (c.status === 'closed') return { bye: t('chat'), result: 'settled' };
  if (!call.turn) return menu(c, l, now, `${t('hello', { brand: c.brand })} ${c.st.addressDone ? '' : t(reasonLine(c.reason))}`.trim());

  const pick = key === '9' ? 'stop' : (JSON.parse(call.offer) as Record<string, string>)[key];
  if (!pick) {
    if (++call.misses >= MAX_MISSES) return { bye: t('chat'), result: 'no_choice' };
    return question(call, c, now, t(key ? 'wrong_key' : 'no_key'));
  }
  call.misses = 0;
  note(c, 'call_key', { step: call.step, pick });
  await phoneHeard(c.id);
  if (pick === 'stop') {
    await opsOptOut(c.id, 'phone', TMS_WAIT_MS);
    return { bye: t('stopped'), result: 'stopped' };
  }
  if (pick === 'person') {
    await phonePerson(
      c.id,
      c.reason === 'ADDRESS_ISSUE' && !c.st.addressDone
        ? 'customer wants to give the address to a person, asked on the phone'
        : 'customer asked for a person on the phone',
    );
    return { bye: t('person'), result: 'person' };
  }
  if (pick === 'menu') return menu(c, l, now);
  if (pick === 'rto') return { say: t('confirm_rto'), step: 'confirm_rto', offer: { 1: 'yes', 2: 'menu' } };
  if (pick === 'deliver') return day(l, now);
  if (call.step === 'day') return slots(l, now, pick);
  if (call.step === 'slot') return confirm(l, now, call.date!, pick as Slot);

  const rto = call.step === 'confirm_rto'; // and the key was "yes"
  const r = await phoneWrite(
    c.id,
    rto ? 'rto' : 'reattempt',
    rto ? { reason: 'Customer confirmed the return on a phone call' } : { date: call.date, slot: call.slot, note: 'Confirmed on a phone call.' },
    TMS_WAIT_MS,
  );
  switch (r) {
    case 'done':
      return rto
        ? { bye: t('returned'), result: 'returned' }
        : {
            bye: `${t('booked', { when: spokenWhen(l, call.date!, call.slot!, now) })}${c.reason === 'COD_NOT_READY' && !c.st.prepaidDone ? ' ' + t('cash') : ''}`,
            result: 'booked',
          };
    case 'queued':
      return { bye: t('waiting'), result: 'waiting' };
    case 'opted_out':
      return { drop: 'stopped' };
    case 'bad_date':
      return day(l, now, t('too_late'));
    default:
      return { bye: t('person'), result: 'person' };
  }
}

const reasonLine = (r: string): Line =>
  (['ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'COD_NOT_READY', 'CUSTOMER_REFUSED'].includes(r) ? r : 'CUSTOMER_NOT_REACHABLE') as Line;
const join = (...x: string[]) => x.filter(Boolean).join(' ');

function menu(c: Conv, l: Voice, now: number, before = ''): Say {
  const can = brandConfig(c.brand).actions,
    address = c.reason === 'ADDRESS_ISSUE' && !c.st.addressDone; // no slot to an address the courier could not find
  const offer: Record<string, string> = {};
  if (can.includes('reattempt') && !address && openDays(now).length) offer[1] = 'deliver';
  if (can.includes('rto')) offer[2] = 'rto';
  offer[3] = 'person';
  offer[9] = 'stop';
  const line = (pick: string): Line => (pick === 'person' && address ? 'key_address' : (`key_${pick}` as Line));
  const keys = Object.entries(offer);
  if (address) keys.sort(([a], [b]) => Number(b === '3') - Number(a === '3')); // the address is what matters here, so that key comes first
  return { say: join(before, ...keys.map(([key, pick]) => speak(l, line(pick), { key }))), step: 'menu', offer };
}
function day(l: Voice, now: number, before = ''): Say {
  const open = openDays(now),
    offer = Object.fromEntries(open.map((d, i) => [i + 1, d]));
  return {
    say: join(before, speak(l, 'ask_day'), ...open.map((d, i) => speak(l, 'key_for', { what: spokenDay(l, d, now), key: String(i + 1) }))),
    step: 'day',
    offer,
  };
}
function slots(l: Voice, now: number, date: string, before = ''): Say {
  const open = SLOTS.map((s, i) => [String(i + 1), s] as const).filter(([, s]) => !checkDate(date, s, now)); // 1 is always the morning, whatever is still open
  if (!open.length) return day(l, now, speak(l, 'too_late'));
  return {
    say: join(before, speak(l, 'ask_slot'), ...open.map(([key, s]) => speak(l, 'key_for', { what: spokenSlot(l, s), key }))),
    step: 'slot',
    offer: Object.fromEntries(open),
    date,
  };
}
const confirm = (l: Voice, now: number, date: string, slot: Slot, before = ''): Say => ({
  say: join(before, speak(l, 'confirm', { when: spokenWhen(l, date, slot, now) })),
  step: 'confirm',
  offer: { 1: 'yes', 2: 'deliver' },
  date,
  slot,
});
/** The question that is open, asked once more. */
function question(call: Call, c: Conv, now: number, before: string): Say {
  const l = call.lang;
  switch (call.step) {
    case 'day':
      return day(l, now, before);
    case 'slot':
      return slots(l, now, call.date!, before);
    case 'confirm':
      return confirm(l, now, call.date!, call.slot!, before);
    case 'confirm_rto':
      return { say: join(before, speak(l, 'confirm_rto')), step: 'confirm_rto', offer: { 1: 'yes', 2: 'menu' } };
    default:
      return menu(c, l, now, before);
  }
}

// ---------- After the call ----------
const OVER = new Set(['completed', 'busy', 'no-answer', 'failed', 'canceled']);
/** Twilio's last word on a call. Without a result the chat goes to the desk, as it would without a call. */
export const endCall = (id: string, status: string, seconds: number, why = '') =>
  withLock(`call:${id}`, async () => {
    const call = load(id);
    if (!call || call.ended_at || !(OVER.has(status) || status === 'unknown')) return;
    const result =
      call.result ??
      (call.answered_at || status === 'completed'
        ? 'no_choice'
        : status === 'unknown'
          ? 'unknown'
          : status === 'busy' || status === 'no-answer'
            ? 'no_answer'
            : 'failed');
    const c = loadConv(call.conv)!;
    tx(() => {
      run(
        'UPDATE calls SET ended_at = ?, result = ?, seconds = ?, cost_inr = ? WHERE id = ?',
        clock.now(),
        result,
        seconds,
        Math.ceil(seconds / 60) * config.callUsdPerMin * config.usdInr,
        id,
      );
      note(c, 'call_ended', { result, seconds, ...(why ? { why } : {}) });
    });
    if (call.kind !== 'auto' || (call.result && call.result !== 'no_choice')) return;
    await giveUp(
      call.conv,
      {
        no_choice: 'picked up our call but chose nothing',
        no_answer: 'no reply to the chat, the reminder or our call',
        unknown: 'no reply, and we do not know if our call got through',
      }[result] ?? 'no reply, and our call could not be placed',
    );
  });

/** Calls we never heard the end of: a restart, or a request from Twilio that got lost. */
export async function sweepCalls(now = clock.now()) {
  for (const x of all<Call>('SELECT * FROM calls WHERE ended_at IS NULL AND created_at < ?', now - 6 * MIN)) {
    if (x.sid) {
      const s = await fetchCall(x.sid).catch(() => null);
      if (s && OVER.has(s.status)) {
        await endCall(x.id, s.status, s.seconds);
        continue;
      }
    }
    if (!x.sid || x.created_at < now - 30 * MIN) await endCall(x.id, 'unknown', 0);
  }
}

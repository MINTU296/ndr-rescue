import { randomBytes } from 'node:crypto';
import { brandConfig } from '../brands.ts';
import { clock } from '../clock.ts';
import { config } from '../config.ts';
import { addEvent, all, get, loadNdr, paused, phoneHash, run, tx } from '../db.ts';
import { log } from '../log.ts';
import {
  CITY_BY_PIN,
  fixesPart,
  fixHouseNumber,
  floorIn,
  hasHouseNumber,
  hasOwnNumber,
  isBareHouse,
  isWhole,
  landmarkIn,
  looksLikeAddress,
  looksLikeName,
  onlyPart,
  parseAddress,
  swapInAddress,
  objectsTo,
  addedPart,
  placeIn,
} from '../nlu/address.ts';
import { agrees } from '../nlu/agree.ts';
import { understandLlm } from '../nlu/llm.ts';
import { checked, correctNames, isInside, isTalkedAbout, onlyNames } from '../nlu/corrections.ts';
import { rulesAreEnough, secondThoughts, stopsNow, takesBack, understandRules, yesButNot, type Flag, type Nlu } from '../nlu/rules.ts';
import { clean, detectLang, hasUnsupportedScript, norm, openingLang, type Lang } from '../nlu/text.ts';
import { checkDate, isoDay, openDays, type DateProblem } from '../nlu/when.ts';
import { liveBooking, type Address, type Ndr, type Shipment, type Slot } from '../tms/client.ts';
import { addr, day, days, say, slot as slotName, when, type Key } from './templates.ts';
import {
  arrived,
  clientFor,
  enqueue,
  executeWrite,
  GONE,
  hold,
  markTold,
  overtakenBy,
  untold,
  untoldResult,
  waiting,
  waitingBooking,
  withLock,
  within,
  type Action,
  type Settled,
  type WriteResult,
} from './writeback.ts';

type Ask =
  'open' | 'when' | 'slot' | 'day' | 'payment' | 'address' | 'house' | 'landmark' | 'pincode' | 'confirm' | 'confirm_rto' | 'choice' | 'none';
type Draft = {
  date?: string;
  slot?: Slot;
  line1?: string;
  landmark?: string | null;
  pincode?: string;
  city?: string;
  prepaid?: boolean;
  rto?: string;
  /** They only said that they had refused it. "Ok" is then not enough for a return. */
  onlyRefused?: boolean;
  callFirst?: boolean;
};
export type State = {
  ask: Ask;
  draft: Draft;
  addressDone: boolean;
  prepaidDone: boolean;
  collecting: boolean;
  askedHouse: boolean;
  booked: { date: string; slot: Slot } | null;
  rtoDone: boolean;
  changes: number;
  unclear: number;
  pin?: string;
  stopAsked?: boolean;
  askedStreet?: boolean;
  /** The address in the TMS when this chat last looked. */ seen?: Address;
  /** A day that does not suit the customer. We do not offer it again. */ avoid?: string;
  /** We told the customer that we do not deliver to this pincode. */ unserved?: string;
  /** The summary the customer said "no" to. If they then change one part of it, the rest still holds. */ last?: Draft;
  /** A summary is open, but it is not the last thing they read. 'wait': they asked for time, so a polite "ok" is no yes to it.
   *  'desk': a person has written since, so no yes is. */ paused?: 'wait' | 'desk';
  /** Promised "a person will reply". Until the customer asks for something the agent can do, it only says so again.
   *  'silence' means the desk got it because the customer went quiet; if they write again, the agent takes it back. */ handed?: 'person' | 'silence';
};
export type Status = 'active' | 'waiting_tms' | 'resolved' | 'needs_ops' | 'human' | 'opted_out' | 'closed';
export type Conv = {
  id: string;
  token: string;
  tenant: string;
  awb: string;
  channel: string;
  brand: string;
  reason: string;
  status: Status;
  lang: Lang;
  outcome: string | null;
  needs_ops: string | null;
  st: State;
  /** Who at the desk has this chat, if they gave a name. */ desk: string | null;
  created_at: number;
  contacted_at: number | null;
  last_customer_at: number | null;
  last_agent_at: number | null;
  reminded_at: number | null;
  resolved_at: number | null;
};

export { clock };
/** Something the desk cannot do right now. The console shows the text. */
const swapPart = (line1: string, text: string) => checked(line1, swapInAddress(line1, text));

export class DeskError extends Error {}

const blocked = (c: Conv) =>
  get(
    'SELECT 1 AS x FROM opt_outs o JOIN shipments s ON s.tenant = o.tenant AND s.phone_hash = o.phone_hash WHERE s.tenant = ? AND s.awb = ?',
    c.tenant,
    c.awb,
  );
/** Blocks the phone number, and closes the customer's other open chats here and in the TMS. */
function blockPhone(c: Conv) {
  if (c.channel !== 'web') return; // the sandbox gives every test parcel the same phone
  blockHash(c.tenant, phoneHash(loadNdr(c.tenant, c.awb)!.customer.phone), c.id);
}
export function blockHash(tenant: string, hash: string, but = '') {
  run('INSERT INTO opt_outs VALUES (?,?,?) ON CONFLICT DO NOTHING', tenant, hash, clock.now());
  for (const o of all(
    `SELECT c.id, c.awb FROM conversations c JOIN shipments s ON s.tenant = c.tenant AND s.awb = c.awb WHERE c.tenant = ? AND s.phone_hash = ? AND c.id != ? AND c.channel = 'web' AND c.status IN ('active','waiting_tms','needs_ops','human')`,
    tenant,
    hash,
    but,
  )) {
    run(
      `UPDATE conversations SET status = 'opted_out', outcome = 'opted_out', needs_ops = NULL, resolved_at = ?, updated_at = ? WHERE id = ?`,
      clock.now(),
      clock.now(),
      o.id,
    );
    addEvent(tenant, o.awb, o.id, 'opted_out', { source: 'another chat' }, clock.now());
    enqueue(tenant, o.awb, o.id, 'opt-out', {});
  }
}
export function loadConv(id: string): Conv | null {
  const r = get('SELECT * FROM conversations WHERE id = ? OR token = ?', id, id);
  if (!r) return null;
  const c = { ...r, st: JSON.parse(r.state) } as Conv;
  // STOP covers the phone number, so it also silences a chat about another parcel, whatever that chat was doing.
  if (c.channel === 'web' && c.status !== 'opted_out' && blocked(c)) {
    c.status = 'opted_out';
    c.outcome ??= 'opted_out';
    c.needs_ops = null;
    c.st.ask = 'none';
  }
  return c;
}
function save(c: Conv) {
  run(
    `UPDATE conversations SET status=?, lang=?, state=?, outcome=?, needs_ops=?, desk=?, contacted_at=?, last_customer_at=?, last_agent_at=?, reminded_at=?, resolved_at=?, updated_at=? WHERE id=?`,
    c.status,
    c.lang,
    JSON.stringify(c.st),
    c.outcome,
    c.needs_ops,
    c.desk,
    c.contacted_at,
    c.last_customer_at,
    c.last_agent_at,
    c.reminded_at,
    c.resolved_at,
    clock.now(),
    c.id,
  );
}
const event = (c: Conv, type: string, detail: unknown = {}) => addEvent(c.tenant, c.awb, c.id, type, detail, clock.now());
function post(c: Conv, role: 'agent' | 'ops' | 'customer', text: string, who: string | null = null) {
  const r = run(
    'INSERT INTO messages (conv, role, text, at, handled, who) VALUES (?,?,?,?,?,?)',
    c.id,
    role,
    text,
    clock.now(),
    role === 'customer' ? 0 : 1,
    who,
  );
  if (role !== 'customer') c.last_agent_at = clock.now();
  return Number(r.lastInsertRowid);
}
/** The summary also asks what is near the new address, because we do not know it yet. */
const asksLandmark = (st: State) => st.draft.line1 !== undefined && st.draft.landmark === undefined;
/** "Haan bhej do", "yes send it", "ஆமா அனுப்பிடுங்க", and nothing else: no "to me", no "again". */
const SEND_IT =
  /^[^\p{L}]*(?:(?:yes|yeah|ok|okay|sure|please|pls|haan|ha|han|ji|bilkul|theek hai|kar do|sir|madam|bhai|wahi|हां|जी|बिल्कुल|ठीक है|भाई|कर दो|aamanga|aama|seri|sari|ஆம்|ஆமா|ஆமாங்க|சரி)[^\p{L}\p{M}]+)+(?:(?:please|pls)\s+)?(?:send(?:\s+(?:it|that|this))?|(?:usko|ise|isko|use)?\s*bhej\s*(?:do|dijiye|dena|de|dein|dijiyega)|(?:उसको|इसे|इसको|उसे)?\s*भेज\s*(?:दो|दीजिए|देना|दें|दे)|anup+(?:u|i|idu|iru|ividu)(?:nga|ngo)|அனுப்(?:பு|பிடு|பிரு|பிவிடு)ங்க(?:ள்)?)[^\p{L}\p{M}]*(?:(?:please|pls|ji|bhai|sir|जी|भाई)[^\p{L}\p{M}]*)*$/u;
const BARE_NO =
  /^\W*(?:no|nope|nah?i|nahin|nhi|na|illai?|नहीं|नही|ना|இல்லை|இல்ல)(?:[\s,.]+(?:hai|है|no|nahi|नहीं|sir|madam|ji|जी|thanks|thank you|bhai|bro))*[\s.!।]*$/iu;
const place = (a: Address): Address => ({ line1: a.line1, landmark: a.landmark ?? '', city: a.city, pincode: a.pincode });
/** The address the courier has now: what the TMS said last, or else what the failure report says. */
export const addressOf = (c: Conv, ndr: Ndr): Address => c.st.seen ?? ndr.address;
const cityOf = (a: Address) => CITY_BY_PIN[String(a.pincode).slice(0, 3)] ?? a.city;
/** Not when the courier has the right city with a wrong pincode: "The order was going to Delhi" under an address in Delhi confuses. */
const otherCity = (from: Address, to: Address) => {
  const now = cityOf(to).toLowerCase();
  return cityOf(from).toLowerCase() !== now && from.city.trim().toLowerCase() !== now;
};
/** Which part of a plan the customer says no to: "not tomorrow" the day, "subah nahi" the time, "kal subah nahi" both. */
function refusedPart(n: Nlu, plan: { date?: string; slot?: Slot }): { date: boolean; slot: boolean } | null {
  const { date, slot } = n.not ?? {};
  if ((!date && !slot) || (date && date !== plan.date) || (slot && slot !== plan.slot)) return null;
  return { date: Boolean(date), slot: Boolean(slot) };
}
/** Decisions that are still on their way to the TMS, as the summary the customer said yes to. */
function planOf(open: { action: Action; body: any }[]): Draft {
  const p: Draft = {};
  for (const { action, body } of open)
    if (action === 'address') Object.assign(p, { line1: body.line1, landmark: body.landmark || null, pincode: body.pincode, city: body.city });
    else if (action === 'payment-mode') p.prepaid = true;
    else if (action === 'rto') {
      delete p.date;
      delete p.slot;
      p.rto = body.reason;
    } else {
      delete p.rto;
      Object.assign(p, { date: body.date, slot: body.slot, ...(/Call before/.test(body.note ?? '') ? { callFirst: true } : {}) });
    }
  return p;
}
/** Do we still need an address from them? Not when they confirmed one that is only waiting for the TMS. */
const needsAddress = (c: Conv) => c.st.collecting && !c.st.addressDone && !waiting(c.tenant, c.awb).some((w) => w.action === 'address');
/** "ok", "theek hai, thanks": says that they have read it, not that they agree. */
const OKAY =
  /^[^\p{L}\p{N}]*(?:(?:ok|okay|okey|okk|k|kk|fine|sure|alright|good|great|cool|thi?k|theek|hai|a[c]+h+a|thanks?|thank you|thx|tq|sir|madam|bhai|ji|se?a?ri(?:nga)?|no problem|ठीक|है|अच्छा|ओके|धन्यवाद|शुक्रिया|जी|भाई|சரிங்க|சரி|ஓகே|நன்றி)(?![\p{L}\p{M}\p{N}])[^\p{L}\p{N}]*)*$/u;
const GOODBYE = new RegExp(OKAY.source.replace('(?:ok|', '(?:ok|bye|good night|ta ta|बाय|பை|'), 'u');
const isSummary = (ask: Ask) => ask === 'confirm' || ask === 'confirm_rto';
/** The answer to "what should I change?" when it is nothing after all. */
const NOTHING_ELSE =
  /^\W*(?:(?:ok|okay|haan|ji|sorry|acc?ha)\s+)?(?:nothing|no change|no changes|same|it'?s (?:ok|fine)|leave it|keep it|as it is|go ahead|kuch(?:h)? (?:bhi )?nahi|wahi|vahi|rehne do|same hi|कुछ नहीं|वही|रहने दो|ஒண்ணும் இல்ல\S*|ஒன்னும் இல்ல\S*|எதுவும் இல்ல\S*|அதே|onnum illa\w*)(?:\s+(?:to change|else|please|only|thik|theek|hai|bhai|sir|as it is))*\W*$/iu;
/** "No other address", "yahi address hai": there is nothing to change about a place we cannot deliver to. */
const ONLY_HERE =
  /\b(?:no other|only (?:this|one|address)|(?:don'?t|do not) have (?:any |an )?other|this is (?:my|the) only|yahi|(?:dusra|doosra|aur koi)\b.{0,16}\b(?:nahi|nahin|nhi)|same (?:pin\w*|address))\b|यही|(?:दूसरा|और कोई).{0,16}नहीं|(?:வேற|வேறு).{0,16}இல்|இதுதான்/iu;
/** An address in Latin letters says little about the language, except for words like these. */
const PLACE_LANG: [RegExp, Lang][] = [
  [/\b(?:ke? (?:pa+s|sa+mne|pi+che|pe+che|ba+gal|upar|uper|niche|neeche|andar)|ghar (?:no|number|ka|ke)|makan|gali (?:me|mein))\b/i, 'hinglish'],
  [/\b(?:pakkath?u?la|pakkathil|pakkam|edh?irla|edh?ire|ethirla|ethire|pinnadi|munnadi|veetu|veedu)\b/i, 'ta'],
];
const ENGLISH_AROUND = /\b(?:my|the|is|near|opposite|opp|behind|beside|next to|please)\b/i;
const pickLang = (c: Conv, l: Lang): Lang => {
  const ok = brandConfig(c.brand).languages;
  if (ok.includes(l)) return l;
  if (l === 'hi' && ok.includes('hinglish')) return 'hinglish';
  if (l === 'hinglish' && ok.includes('hi')) return 'hi';
  return ok.includes('en') ? 'en' : ok[0]!;
};
const amount = (n: Ndr) => Number(n.cod_amount).toLocaleString('en-IN');
const itemName = (n: Ndr) => n.items.map((i) => i.name).join(', ') || n.awb;
const openKey = (reason: string): Key => {
  const k = `open_${reason}`;
  return (
    ['CUSTOMER_NOT_REACHABLE', 'ADDRESS_ISSUE', 'FUTURE_DELIVERY_REQUESTED', 'COD_NOT_READY', 'CUSTOMER_REFUSED'].includes(reason)
      ? k
      : 'open_CUSTOMER_NOT_REACHABLE'
  ) as Key;
};

/** The same sentence without what this brand has switched off: no payment link, or no return. */
export const fit = (brand: string, k: Key): Key => {
  const can = brandConfig(brand).actions;
  if (!can.includes('prepaid') && k === 'open_COD_NOT_READY') return 'open_cash_only';
  if (!can.includes('rto'))
    return (
      ({ open_CUSTOMER_REFUSED: 'open_refused_deliver', want_or_return: 'want_only', no_promise: 'no_promise_only' } as Partial<Record<Key, Key>>)[
        k
      ] ?? k
    );
  return k;
};
// ---------- Start ----------
export function startConversation(tenant: string, ndr: Ndr, channel: 'eval' | 'web', shipment: Shipment | null): Conv {
  return tx(() => start(tenant, ndr, channel, shipment));
}
function start(tenant: string, ndr: Ndr, channel: 'eval' | 'web', shipment: Shipment | null): Conv {
  const now = clock.now();
  const id = 'c_' + randomBytes(12).toString('base64url');
  const st: State = {
    ask: 'open',
    draft: {},
    addressDone: false,
    prepaidDone: false,
    collecting: ndr.reason_code === 'ADDRESS_ISSUE',
    askedHouse: false,
    booked: /RTO/.test(shipment?.status ?? '') ? null : shipment ? liveBooking(shipment, isoDay(clock.now())) : null,
    rtoDone: /RTO/.test(shipment?.status ?? ''),
    changes: 0,
    unclear: 0,
    ...(shipment?.address ? { seen: place(shipment.address) } : {}),
  };
  run(
    `INSERT INTO conversations (id, token, tenant, awb, channel, brand, reason, status, lang, state, created_at, updated_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?)`,
    id,
    randomBytes(16).toString('base64url'),
    tenant,
    ndr.awb,
    channel,
    ndr.brand,
    ndr.reason_code,
    'active',
    'en',
    JSON.stringify(st),
    now,
    now,
  );
  const c = loadConv(id)!;
  c.lang = pickLang(c, openingLang(ndr.customer.preferred_language, ndr.address.city));
  if (shipment?.opted_out) {
    c.status = 'opted_out';
    c.outcome = 'opted_out';
    c.st.ask = 'none';
    event(c, 'not_contacted', { why: 'customer has opted out' });
    save(c);
    blockPhone(c);
    return c;
  }
  const name =
    clean(ndr.customer.name)
      .replace(/[^\p{L}\p{M} .'-]/gu, '')
      .split(' ')[0]
      ?.slice(0, 30) || '';
  const wave = brandConfig(ndr.brand).tone === 'friendly' ? ' 👋' : '';
  const hello = say(c.lang, 'hello', { name, brand: ndr.brand, item: itemName(ndr) }).replace(' ,', ',') + wave;
  let body: string;
  if (st.rtoDone) {
    body = say(c.lang, 'already_rto');
    st.ask = 'none';
  } else if (st.booked) {
    body = say(c.lang, 'already_booked', { when: when(c.lang, st.booked.date, st.booked.slot) });
    st.ask = 'none';
  } else body = say(c.lang, fit(c.brand, openKey(c.reason)), { amount: amount(ndr) });
  c.st = st;
  if (st.ask === 'none') {
    c.status = 'resolved';
    c.outcome = st.rtoDone ? 'rto' : 'already_booked';
    c.resolved_at = now;
  }
  c.contacted_at = now;
  event(c, 'conversation_started', { channel, reason: c.reason, language: c.lang });
  post(c, 'agent', `${hello}\n${body}\n${say(c.lang, 'stop_hint')}`);
  save(c);
  return c;
}

// ---------- Incoming customer message ----------
/** STOP gets through even when the chat's message limit is used up. */
export const saysStop = (raw: string) => understandRules(clean(raw.slice(0, 2000)), clock.now()).flags.has('stop');
export function handleCustomer(id: string, raw: string): Promise<string[]> {
  return withLock(`c:${id}`, async () => {
    const text = raw.slice(0, 2000);
    // The TMS has just answered an older decision: the customer hears that first, and what they write now is about it. After STOP they hear nothing.
    if (!saysStop(text)) untold(id).forEach(applySettled);
    const c = loadConv(id);
    if (!c) throw new Error('no such conversation');
    // Saved as "not handled" first. If we die before the answer is saved, recover() picks it up again.
    const message = tx(() => {
      const m = post(c, 'customer', text);
      c.last_customer_at = clock.now();
      c.reminded_at = null;
      event(c, 'customer_message');
      save(c);
      return m;
    });
    return answer(c, message, text);
  });
}

/** Booked, and now the customer wants something else but has not confirmed it. The TMS keeps the booking, so somebody has to stay on it: the chat is open again until this is settled. */
function track(c: Conv) {
  const settledOnce = Boolean(c.st.booked || c.st.rtoDone);
  if (c.status === 'resolved' && settledOnce && c.st.ask !== 'none') c.status = 'active';
  else if (c.status === 'active' && settledOnce && c.st.ask === 'none') c.status = 'resolved';
}
async function answer(c: Conv, message: number, text: string): Promise<string[]> {
  let replies: string[] = [],
    told: number[] = [];
  if (c.status !== 'opted_out') {
    // legal: never message again, whatever they write
    const turn = new Turn(c, text);
    try {
      replies = await turn.run();
      told = turn.told;
    } catch (e) {
      log.error('turn_failed', { awb: c.awb, why: (e as Error).message });
      c = loadConv(c.id)!;
      if (c.status !== 'opted_out') {
        markOps(c, 'the agent hit an error on the last message');
        replies = [say(c.lang, 'handoff')];
      }
    }
  }
  tx(() => {
    replies = replies.filter((r) => r.trim());
    for (const r of replies) post(c, 'agent', r);
    told.forEach(markTold);
    run('UPDATE messages SET handled = 1 WHERE id = ?', message);
    track(c);
    save(c);
  });
  return replies;
}

/** At startup: answer customer messages that were saved but not answered. Repeating a turn is safe, because its writes keep their keys. */
export const recover = () =>
  Promise.all(
    all(`SELECT id, conv, text FROM messages WHERE handled = 0 ORDER BY id`).map((m) =>
      withLock(`c:${m.conv}`, async () => {
        const c = loadConv(m.conv);
        if (!c || get('SELECT handled FROM messages WHERE id = ?', m.id)!.handled) return;
        event(c, 'message_recovered');
        if (c.status === 'opted_out') await executeWrite(c.tenant, c.awb, c.id, 'opt-out', {}); // STOP was saved here, but maybe not in the TMS
        await answer(c, m.id, m.text);
      }),
    ),
  );

class Turn {
  private readonly c: Conv;
  private readonly raw: string;
  private readonly ndr: Ndr;
  private readonly now = clock.now();
  private pre: string[] = [];
  /** Writes whose result this turn has dealt with. */
  readonly told: number[] = [];
  private readonly deadline: number;
  constructor(c: Conv, raw: string) {
    this.c = c;
    this.raw = raw;
    this.text = clean(raw);
    this.ndr = loadNdr(c.tenant, c.awb)!;
    this.deadline = Date.now() + capMs(c);
  }

  // What the steps of run() find out about this message, in this order.
  private text: string;
  /** The address with a name in it put right: "Linking Road nahi, SV Road". That sentence is no longer in `text`. */
  private fixed: ReturnType<typeof correctNames> = null;
  private n!: Nlu;
  /** The whole message as the local rules read it, with the address still in it. */
  private whole!: Nlu;
  /** The question they are answering asks for a landmark. */
  private nearAsked = false;
  private a: ReturnType<typeof parseAddress> | null = null;
  private gotAddress = false;
  /** They want something done: a day, a return, a payment link, another address. */
  private hasAction = false;
  /** The question this message answers. */
  private asked: State['ask'] = 'open';
  /** The message changed the draft. */
  private changed = false;
  private badDate: DateProblem | null = null;
  /** They said no to the day or the time of the plan, and named no other. */
  private refused = false;
  /** What they confirmed before and the TMS has not saved yet. */
  private open: ReturnType<typeof waiting> = [];
  /** The draft from before recall(). Null: nothing was recalled. */
  private aside: Draft | null = null;
  /** They only ask or repeat something while their decision is still being saved. */
  private noted = false;
  /** This message stopped a decision, and the reply says so. */
  private stopped = false;

  /** How long the customer can still be kept waiting on the TMS. */
  private left() {
    return Math.max(1000, this.deadline - Date.now());
  }
  private async write(action: Action, body: Record<string, unknown>) {
    const { c } = this,
      r = await executeWrite(c.tenant, c.awb, c.id, action, body, this.left(), action === 'address' ? c.st.seen : undefined);
    if (r.kind !== 'queued') this.told.push(r.id);
    return r;
  }

  private say(k: Key, p: Record<string, string> = {}) {
    return say(this.c.lang, fit(this.c.brand, k), p);
  }
  private reply(...parts: string[]) {
    return [[...this.pre, ...parts].filter(Boolean).join('\n')];
  }

  /** Each step either answers the customer, which ends the turn, or returns null and leaves the message to the next one. */
  async run(): Promise<string[]> {
    this.recall();
    return (
      (await this.understand()) ??
      (await this.takeBack()) ??
      (await this.endOrHandOver()) ??
      (await this.answerQuestions()) ??
      this.merge() ??
      (await this.confirm()) ??
      this.fixDate() ??
      (await this.openAnswer()) ??
      this.next()
    );
  }

  /** Their last decision is still on its way to the TMS. What they write now is read as if its summary were still in front of them. */
  private recall() {
    const { c } = this;
    if (c.status === 'opted_out') return;
    this.open = waiting(c.tenant, c.awb);
    if (!this.open.length || c.st.ask !== 'none') return;
    this.aside = c.st.draft;
    c.st.draft = planOf(this.open);
    c.st.ask = c.st.draft.rto ? 'confirm_rto' : 'confirm';
  }
  /** The message was not about that decision. */
  private forget() {
    if (!this.aside) return;
    this.c.st.draft = this.aside;
    this.c.st.ask = this.asked = 'none';
    this.aside = null;
  }

  /** Steps 1 and 2: what does the message say? */
  private async understand(): Promise<string[] | null> {
    const { c } = this,
      st = c.st,
      d = st.draft;
    let { text } = this;
    // 1. Address first, and locally, so that no address reaches the date parser or the LLM.
    const addressAsk =
      ['address', 'house', 'landmark', 'pincode'].includes(st.ask) ||
      (st.ask === 'open' && st.collecting) ||
      (st.ask === 'confirm' && d.line1 !== undefined);
    let probe = (this.whole = understandRules(text, this.now, st.draft.date ?? null));
    if (probe.flags.has('stop')) return this.optOut();
    // "14 nahi 15" is a house number only while we talk about the address and about no day.
    this.fixed = correctNames(
      text,
      this.known(),
      (addressAsk || (st.ask === 'open' && c.reason === 'ADDRESS_ISSUE')) && !(st.ask === 'confirm' && d.date),
    );
    if (this.fixed) {
      text = this.text = this.fixed.rest;
      probe = this.whole = understandRules(text, this.now, st.draft.date ?? null);
    }
    // "Is this correct?" "I will be home." That is a yes, but only as an answer to this question.
    if (st.ask === 'confirm' && !this.fixed && !d.rto && !probe.yes && agrees(text))
      probe = this.whole = {
        ...probe,
        yes: true,
        no: false,
        date: null,
        slot: null,
        far: false,
        flexible: false,
        not: undefined,
        avoid: null,
        unsure: false,
        unknown: 0,
        flags: new Set(),
      };
    if (c.status === 'human' || paused()) {
      // A person from the desk has this chat, or the agent is switched off, so it does nothing. But it does not save what the customer plainly takes back.
      this.n = probe;
      if (this.open.length && this.clearly(planOf(this.open))) hold(this.open.map((w) => w.id));
      this.forget();
      if (c.status === 'human') return [];
      if (c.status === 'needs_ops' && st.handed === 'person') return [this.say('person_coming')];
      return this.handoff('the agent is paused');
    }
    this.nearAsked = st.ask === 'landmark' || (st.ask === 'confirm' && asksLandmark(st));
    const needsStreet = d.line1 !== undefined && isBareHouse(d.line1); // "A-9" so far, now "Ganesh Nagar"
    const quiet = probe.flags.size === 0 && !probe.yes && !probe.no && !probe.date && !probe.slot;
    // Under a summary only two things are surely an address: "house no 61", and a place when we have nothing but a landmark so far.
    const addsPart =
      st.ask === 'confirm' &&
      d.line1 !== undefined &&
      (fixHouseNumber(d.line1, text) !== null || (d.line1 === this.ndr.address.line1 && /,/.test(text) && !/\d/.test(text) && looksLikeName(text)));
    const force =
      (['address', 'house', 'open'].includes(st.ask) || this.nearAsked || addsPart || needsStreet) &&
      addressAsk &&
      quiet &&
      (addsPart || (needsStreet && /\p{L}{3}/u.test(text)) || st.ask === 'house' || this.nearAsked || /[,\d]/.test(text));
    const mayHoldAddress =
      addressAsk ||
      this.fixed !== null ||
      st.collecting ||
      probe.flags.has('address_bad') ||
      (looksLikeAddress(text) && (/(?<!\d)\d{6}(?!\d)/.test(text) || swapPart(this.own().line1, text) !== null)) ||
      fixesPart(text);
    let a = mayHoldAddress ? parseAddress(text, { force }) : null;
    // "Is this address correct?" "Linking Road is closed, come from SV Road": talk about the address, and no new one.
    if (a?.line1 && st.ask === 'confirm' && d.line1 && !a.pincode && !a.badPincode) {
      const names = isWhole(a.line1) ? (isTalkedAbout(a.line1) ? null : a.line1) : onlyNames(a.line1, this.known());
      if (names) a.line1 = names;
      else delete a.line1;
    }
    if (a?.landmark && st.ask === 'confirm' && d.line1 && !a.line1 && isInside(a.landmark, d.line1)) delete a.landmark;
    // A yes to the address, with something behind it: "yes, second floor" adds to it. "Yes, come from gate no 2" is for the courier and must not replace it.
    if (
      st.ask === 'confirm' &&
      d.line1 &&
      probe.yes &&
      !probe.no &&
      !a?.pincode &&
      !(a?.line1 && (isWhole(a.line1) || this.corrected(d.line1, a.line1, text)))
    ) {
      const more = floorIn(text) ?? addedPart(text);
      if (more && !d.line1.toLowerCase().includes(more.toLowerCase())) a = { rest: '', ...a, line1: `${d.line1}, ${more}` };
      else delete a?.line1;
    }
    if (a?.line1 && probe.flags.has('address_ok') && !hasHouseNumber(a.line1) && !a.landmark && !a.pincode) delete a.line1; // "the address is right, he went to the wrong tower" is no address
    const parsed = Boolean(a && (a.line1 || a.landmark)),
      gotAddress = parsed || this.fixed !== null;
    let n = parsed ? understandRules(a!.rest, this.now, st.draft.date ?? null) : probe;
    if (gotAddress) for (const f of ['pin_same', 'no_landmark'] as const) if (probe.flags.has(f)) n.flags.add(f);

    // 2. The LLM only sees masked text, and only when the local rules are unsure.
    const maybeAddress = this.nearAsked || (addressAsk && st.ask !== 'open' && st.ask !== 'confirm');
    if (config.llmEnabled && !gotAddress && !a?.pincode && !a?.badPincode && !maybeAddress && (!rulesAreEnough(text, n) || this.doubtfulReturn(n))) {
      const r = await understandLlm(text, st.ask === 'open' ? c.reason : st.ask, this.ndr, this.now);
      if (r) {
        run('UPDATE conversations SET llm_calls = llm_calls + 1, cost_inr = cost_inr + ? WHERE id = ?', r.costInr, c.id);
        const rules = n;
        n = r.nlu;
        for (const x of ['promise', 'where', 'why', 'grievance', 'busy', 'exact', 'slots', 'huh', 'keep'] as const)
          if (rules.flags.has(x)) n.flags.add(x);
        n.avoid = rules.avoid;
        n.not = rules.not;
        if (n.date === n.avoid || n.date === n.not?.date) n.date = null;
        if (n.slot === n.not?.slot) n.slot = null;
        n.date ??= n.far ? null : rules.date;
        n.slot ??= rules.slot;
        n.askLang = rules.askLang;
        n.lang = rules.lang ?? n.lang;
        if (n.flags.has('stop')) {
          if (!rules.flags.has('stop_maybe')) return this.optOut();
          n.flags.delete('stop');
          n.flags.add('stop_maybe'); // "a message every single day!": an opt-out cannot be undone, so ask
        }
      }
    }
    event(c, 'understood', {
      by: n.source,
      flags: [...n.flags],
      yes: n.yes,
      no: n.no,
      date: n.date,
      slot: n.slot,
      address: gotAddress || Boolean(a?.pincode),
    });
    this.switchLang(n, gotAddress, a?.rest ?? '');
    const f = n.flags;
    Object.assign(this, {
      n,
      a,
      gotAddress,
      asked: st.ask,
      hasAction: Boolean(
        n.date || n.slot || f.has('rto') || f.has('prepaid') || f.has('want') || f.has('keep') || gotAddress || a?.pincode || a?.pinWrong,
      ),
    });
    return null;
  }

  /** Without the summary in front of them, because they talk about something else or to a person, only plain words count against it. */
  private clearly(plan: Draft): boolean {
    const { n } = this,
      f = n.flags;
    if (plan.rto) return Boolean(n.date || n.slot || f.has('keep') || (f.has('want') && !f.has('rto')));
    return Boolean(
      plan.date && (f.has('rto') || refusedPart(n, plan) || (n.date && n.date !== plan.date) || (n.slot && n.slot !== plan.slot) || n.far),
    );
  }
  /** Does this message go against what they confirmed before? Another day, "no", "wait", "cancel it", another house number. */
  private against(plan: Draft, address: boolean): boolean {
    const { n, text } = this,
      f = n.flags;
    if (this.clearly(plan) || f.has('wrong_person') || f.has('received')) return true;
    if (plan.rto)
      return takesBack(text) || (!f.has('rto') && (address || n.far || f.has('prepaid') || f.has('cash') || secondThoughts(text, n, 'return')));
    return Boolean(
      f.has('rto') ||
      secondThoughts(text, n, 'booking') ||
      (plan.date && f.has('busy') && (!n.avoid || n.avoid === plan.date)) ||
      (plan.line1 && (address || swapPart(plan.line1, text))) ||
      (plan.prepaid && (f.has('no_prepaid') || (f.has('cash') && !f.has('prepaid')))),
    );
  }
  /** Step 3: the TMS has not confirmed their last decision, and now they say something else. That decision must not be saved any more. */
  private async takeBack(): Promise<string[] | null> {
    const { c, n, a, text, open } = this,
      st = c.st,
      f = n.flags;
    if (!open.length) return null;
    const plan = planOf(open),
      address = Boolean(this.gotAddress || a?.pincode || a?.badPincode || a?.pinWrong || f.has('address_bad'));
    if (this.aside && !this.against(plan, address)) {
      this.forget();
      // An address, a payment or a first day on top is new. Everything else is a question, a thank you or the same again.
      this.noted = Boolean(plan.rto) || !(address || (f.has('prepaid') && !plan.prepaid) || (!plan.date && (n.date || n.slot || n.far)));
      if (this.noted) this.hasAction = false;
      return null;
    }
    if (!this.aside && !this.clearly(plan)) return null;
    st.draft = { ...plan, ...st.draft };
    if (c.status === 'waiting_tms') c.status = 'active';
    const ids = open.map((w) => w.id);
    // Together, so that after a crash the same message finds the same question.
    tx(() => {
      hold(ids);
      save(c);
    });
    if (!plan.rto && (n.date || n.slot || n.far || f.has('rto') || address)) return null; // the next summary shows what counts now
    const there = open.some((w) => w.sent) ? await arrived(c.tenant, c.awb, ids, Math.min(5000, this.left())) : [];
    for (const x of there ?? []) this.told.push(x.id);
    const pay = there?.find((x) => x.action === 'payment-mode');
    if (pay) this.pre.push(applyDone(c, 'payment-mode', {}, pay.shipment));
    if (there?.some((x) => x.action === 'rto')) {
      returned(c);
      return this.handoff(TOO_LATE, 'was_saved_rto');
    }
    if (there?.some((x) => x.action === 'reattempt')) {
      if (st.booked) st.changes++;
      st.booked = { date: plan.date!, slot: plan.slot! };
      finish(c, 'reattempt');
      this.asked = 'none';
      return null; // afterBooking() answers
    }
    this.stopped = true;
    this.pre.push(this.say(plan.rto ? (there ? 'rto_stopped' : 'rto_stopping') : there ? 'not_saved' : 'stopping'));
    // "Changed my mind", "by mistake", "mat karo": a no to that summary, whatever else the words mean.
    if (takesBack(text) || !(n.yes || n.no || this.hasAction || f.size || n.not?.date || n.not?.slot)) {
      n.no = true;
      f.delete('rto');
    }
    return null;
  }

  /** Step 4: things that end the conversation or hand it to a person. */
  private async endOrHandOver(): Promise<string[] | null> {
    const { c, n, a, text, gotAddress, hasAction } = this,
      st = c.st,
      d = st.draft,
      f = n.flags;
    if (f.has('wrong_person') && !f.has('not_ordered')) return this.handoff('wrong person or number', 'wrong_person');
    if (f.has('received') && !f.has('rto') && !f.has('want')) return this.handoff('customer says it was already delivered');
    if (f.has('paid')) return this.handoff('customer says it is already paid');
    if (f.has('human') && gotAddress && /call me/iu.test(text))
      d.callFirst = true; // "flat 12, ... the guard can call me on 98..."
    else if (f.has('human') && !n.date) return this.handoff('customer asked for a person');
    if (f.has('damaged') && !f.has('rto')) return this.handoff('customer says the parcel is damaged, open or wrong');
    if (f.has('grievance') && !hasAction) return this.handoff('customer complains about the courier (behaviour or extra money)', 'sorry');
    if (st.unserved && st.ask === 'pincode' && !gotAddress && (n.no || f.has('pin_same') || a?.pincode === st.unserved || ONLY_HERE.test(text)))
      return this.handoff(`we do not deliver to pincode ${st.unserved}, and the customer has no other address`);
    if (c.status === 'needs_ops' && st.handed === 'silence') {
      c.status = 'active';
      c.needs_ops = null;
    }
    const waiting = c.status === 'needs_ops';
    if (f.has('abuse') && !hasAction && !waiting) {
      const again = c.status === 'closed';
      if (isSummary(st.ask)) st.paused = 'wait';
      if (c.status !== 'resolved') {
        c.status = 'closed';
        c.outcome ??= 'abusive';
      }
      if (again) return []; // one polite close, no argument
      event(c, 'closed_politely');
      return [this.say('close_polite', { contact: config.opsContact ? ` (${config.opsContact})` : '' })];
    }
    if (st.stopAsked && ((n.yes && !n.no && !hasAction) || (!n.date && !n.slot && stopsNow(text)))) return this.optOut();
    const goesOn = st.stopAsked && n.no && !n.yes && !hasAction && !n.date && !n.slot && !f.has('stop_maybe');
    st.stopAsked = false;
    if (goesOn && c.status === 'active') return this.reply(await this.question()); // "no" to "shall we stop?" is no "no" to the parcel
    const asksToStop = f.has('stop_maybe') && !hasAction && !f.has('who');
    if (waiting && st.handed && !hasAction && !f.has('address_bad') && !asksToStop) {
      if (f.has('promise')) this.pre.push(this.say('no_promise'));
      if (f.has('who')) this.pre.push(this.say('who', { brand: c.brand }));
      if (f.has('which')) this.pre.push(this.say('which', { brand: c.brand, item: itemName(this.ndr) }));
      if (f.has('amount')) this.pre.push(this.say('amount', { amount: amount(this.ndr) }));
      return this.reply(this.say('person_coming'));
    }
    delete st.handed;
    if (asksToStop) {
      st.stopAsked = true;
      event(c, 'stop_checked');
      return [this.say('ask_stop')];
    }
    if (c.status === 'waiting_tms' && !this.noted) c.status = 'active';
    // Needs a person: the agent carries on helping, but the chat stays in the desk's list until it is settled.
    if (c.status === 'closed') {
      const byDesk = c.outcome === CLOSED;
      if (byDesk && !hasAction && (f.has('thanks') || OKAY.test(text))) return [];
      c.outcome = null;
      if (byDesk || hasAction || n.yes) c.status = 'active';
    }
    return null;
  }

  /** Step 5: answers and disclaimers that go in front of the next question. */
  private async answerQuestions(): Promise<string[] | null> {
    const { c, n, a, gotAddress } = this,
      st = c.st,
      d = st.draft,
      f = n.flags;
    if (f.has('promise')) this.pre.push(this.say('no_promise'));
    if (f.has('complaint') || f.has('grievance')) this.pre.push(this.say('sorry'));
    if (f.has('grievance')) event(c, 'courier_complaint'); // they also want something done now, so the agent goes on
    if (f.has('where') && !st.booked && !st.rtoDone) this.pre.push(this.say('where'));
    if (f.has('why')) this.pre.push(this.say('why'));
    if (f.has('who')) this.pre.push(this.say('who', { brand: c.brand }));
    if (f.has('which')) this.pre.push(this.say('which', { brand: c.brand, item: itemName(this.ndr) }));
    if (f.has('amount')) this.pre.push(this.say('amount', { amount: amount(this.ndr) }));
    if (f.has('exact')) this.pre.push(this.say('exact_time'));
    if (
      f.has('small_change') &&
      !f.has('prepaid') &&
      !st.prepaidDone &&
      /COD/i.test(this.ndr.payment_mode) &&
      brandConfig(c.brand).actions.includes('prepaid')
    )
      this.pre.push(this.say('small_change', { amount: amount(this.ndr) }));
    if (this.noted) return this.reply(this.say('queued')); // the last answer is still being saved
    // Also for "leave it with the watchman": the customer can tell the courier who takes it.
    if (f.has('handover') || f.has('call_first')) d.callFirst = true;
    // The note goes to the TMS with the booking. Once that is saved, only a second booking could add it.
    if (f.has('call_first')) this.pre.push(this.say(st.booked && st.ask === 'none' && !n.date && !n.slot ? 'call_first_late' : 'call_first'));

    return st.booked || st.rtoDone ? this.afterBooking(n, gotAddress || Boolean(a?.pincode)) : null;
  }

  /** Step 6: merge what the customer said into the draft. */
  private merge(): string[] | null {
    const { c, n, a, text, gotAddress, asked } = this,
      st = c.st,
      d = st.draft,
      f = n.flags;
    const snapshot = () => [d.date, d.slot, d.line1, d.landmark, d.pincode, d.prepaid, d.rto].map(String).join('|');
    const before = snapshot();
    if (st.last && (n.date || n.slot || f.has('prepaid') || f.has('no_prepaid') || a?.line1 || a?.landmark || a?.pincode)) {
      const old = st.last,
        moved = Boolean(a?.line1 && old.line1 && !this.corrected(old.line1, a.line1, text));
      const { line1: _l, landmark: _m, pincode: _p, city: _c, ...rest } = old;
      Object.assign(d, moved ? rest : old);
      if (n.date && !n.slot && d.slot && checkDate(n.date, d.slot, this.now)) delete d.slot;
      delete st.last;
    }
    if (this.fixed) {
      const { line1, landmark } = this.fixed,
        own = this.own();
      if (d.line1 === undefined) Object.assign(d, st.last ?? { pincode: own.pincode, city: own.city });
      delete st.last;
      Object.assign(d, { line1, landmark: landmark === '' ? undefined : landmark });
      st.collecting = true;
    }
    const line1 = d.line1;
    if (a) this.mergeAddress(a, n, text);
    // Not when it has just been put right: "14 illa 41" would turn the new 41 back into 14.
    if (d.line1 && d.line1 === line1 && !a?.line1 && !n.date) d.line1 = this.corrected(d.line1, text, text) ?? d.line1; // "not 88, it's 86"
    let badDate: DateProblem | null = n.far ? 'too_far' : null;
    if (n.date) {
      badDate = checkDate(n.date, n.slot ?? null, this.now);
      if (badDate) {
        delete d.date;
      } else d.date = n.date;
    }
    if (n.far) delete d.date;
    if (f.has('busy') && (n.avoid ??= d.date ?? st.booked?.date ?? null)) {
      st.avoid = n.avoid;
      if (d.date === n.avoid) delete d.date;
    }
    const no = refusedPart(n, d);
    if (no) {
      if (no.date && !no.slot) st.avoid = d.date;
      if (no.date) delete d.date;
      if (no.slot) delete d.slot;
      this.refused = true;
    } else if (n.not?.date && !n.not.slot && !d.date) st.avoid = n.not.date;
    if (n.slot) d.slot = n.slot;
    if (!n.date && n.slot && d.date && checkDate(d.date, d.slot!, this.now)) {
      badDate = 'past';
      delete d.date;
    }
    if (n.flexible && !n.slot)
      d.slot = (['morning', 'afternoon', 'evening'] as Slot[]).find((s) => !checkDate(d.date ?? isoDay(this.now, 1), s, this.now)) ?? 'morning';
    if (f.has('prepaid') && !st.prepaidDone && !/PREPAID/.test(this.ndr.payment_mode)) d.prepaid = true;
    if (f.has('no_prepaid') || (f.has('cash') && !f.has('prepaid'))) d.prepaid = false;
    // "Haan bhej do" to "shall we send it back?", after they asked for that themselves: "send it" is the sending back.
    if (asked === 'confirm_rto' && d.rto && !d.onlyRefused && n.yes && SEND_IT.test(norm(text))) f.delete('want');
    const wants = Boolean(f.has('want') && !f.has('rto')) || f.has('keep') || Boolean(n.date || n.slot || n.far);
    if (f.has('rto') && f.has('prepaid') && !wants) {
      st.ask = 'choice';
      delete d.prepaid;
      return this.reply(this.say('want_or_return'));
    } // a return cannot be undone, so ask
    // Asked "shall we send it back?", they talk about paying online or about the address: they want the parcel.
    const turned =
      asked === 'confirm_rto' && !f.has('rto') && Boolean(f.has('prepaid') || f.has('cash') || f.has('address_bad') || gotAddress || a?.pincode);
    if (wants || turned) delete d.rto;
    if (f.has('rto')) d.onlyRefused = f.has('refused') && (d.onlyRefused ?? !d.rto);
    if (!(wants || turned) && f.has('rto')) d.rto ??= f.has('not_ordered') ? 'Customer says not ordered' : 'Customer does not want it';
    this.badDate = badDate;
    this.changed = snapshot() !== before;
    if (this.nearAsked && d.line1 && d.landmark === undefined && !a?.wantsLandmark) d.landmark = null; // it helps but is not needed, so one question is enough
    if (this.changed) st.unclear = 0; // a bare "yes" to "which day?" answers nothing, so it does not count as progress
    return null;
  }

  /** Step 7: a yes counts only if nothing changed, and never when it is tied to a discount. */
  private async confirm(): Promise<string[] | null> {
    const { c, n, a, gotAddress, asked, changed, badDate } = this,
      st = c.st,
      d = st.draft,
      f = n.flags,
      paused = st.paused;
    delete st.paused;
    if (isSummary(asked)) {
      if (paused && n.yes && !n.no && !changed && (paused === 'desk' || OKAY.test(norm(this.text)))) return this.reply(await this.question());
      const clash = n.unsure || f.has('promise') || f.has('later') || badDate || a?.badPincode || (f.has('address_bad') && !gotAddress);
      const sameRto = asked === 'confirm_rto' && Boolean(d.rto);
      if (sameRto && n.yes && this.doubtfulReturn(n)) return this.reply(await this.question());
      if (sameRto && d.onlyRefused && !f.has('rto') && OKAY.test(norm(this.text))) {
        delete d.rto;
        st.ask = 'choice';
        return this.reply(this.say('want_or_return'));
      }
      if (asked === 'confirm' && this.refused && !d.rto && !badDate) {
        st.ask = d.date ? 'slot' : d.slot ? 'day' : 'when';
        return this.reply(await this.question());
      }
      const butNot =
        asked === 'confirm' &&
        n.yes &&
        !changed &&
        !n.date &&
        !n.slot &&
        !f.has('call_first') &&
        (yesButNot(this.raw) || (d.line1 !== undefined && objectsTo(this.text, d.line1, d.landmark)));
      if ((n.yes || this.sameAgain()) && !n.no && !changed && !clash && !butNot && (asked === 'confirm' ? !d.rto : sameRto)) return this.execute();
      if (sameRto && f.has('rto') && !n.no && !clash && !changed) return this.execute(); // "cancel it" again is a yes
      if ((n.no || butNot) && !changed && !f.has('rto') && !n.date && !n.slot) {
        if (asked === 'confirm_rto') {
          delete d.rto;
          return this.next(); // with the day they had chosen before, if there was one
        }
        const hadAddress = d.line1 !== undefined;
        st.last = { ...d };
        st.draft = { callFirst: d.callFirst };
        if (hadAddress) {
          st.collecting = true;
          st.askedHouse = false;
          st.ask = 'address';
        } else st.ask = 'when';
        return this.reply(this.say(this.stopped ? 'ask_change' : 'what_change'));
      }
    }
    if (f.has('address_ok')) st.collecting = false;
    if (f.has('address_bad') && !st.addressDone) st.collecting = true;
    // We asked for the address and they only name a day, again: the address on file has to do. The courier is told to call first.
    if (
      st.collecting &&
      ['address', 'house', 'pincode'].includes(asked) &&
      (n.date || n.slot) &&
      !a?.line1 &&
      !a?.landmark &&
      !a?.pincode &&
      !a?.badPincode &&
      !d.line1 &&
      !d.pincode &&
      !f.has('address_bad')
    ) {
      st.collecting = false;
      d.callFirst = true;
    }
    return null;
  }

  /** The day and the time of the plan once more, and nothing else: "kal shaam ko bhej do". That is a yes too, as long as the plan is only about the day. */
  private sameAgain() {
    const { n, asked } = this,
      d = this.c.st.draft;
    return (
      asked === 'confirm' &&
      Boolean(n.date || n.slot) &&
      d.line1 === undefined &&
      !d.landmark &&
      !d.pincode &&
      !d.prepaid &&
      !n.unknown &&
      !/\?/.test(this.raw) &&
      [...n.flags].every((x) => (['want', 'keep', 'thanks', 'greeting'] as Flag[]).includes(x))
    );
  }

  /** A day we cannot deliver on, or "later". */
  private fixDate(): string[] | null {
    const { c, n, asked, changed, badDate } = this,
      st = c.st,
      d = st.draft,
      f = n.flags;
    if (badDate) {
      const open = openDays(this.now, d.slot ?? null).filter((x) => x !== st.avoid);
      st.ask = 'when';
      return this.reply(this.say(`bad_${badDate}` as Key), this.say('ask_when', { days: days(c.lang, open) }));
    }
    if (f.has('later') && !f.has('busy') && !changed && !n.date && !n.slot) {
      if (isSummary(asked)) st.paused = 'wait';
      return this.reply(this.say('later'));
    }
    return null;
  }

  /** Step 8: a bare yes or no to an open question, or nothing we understood. */
  private async openAnswer(): Promise<string[] | null> {
    const { c, n, asked, changed } = this,
      st = c.st,
      d = st.draft,
      f = n.flags;
    if (!changed && !d.rto) {
      if (this.plainNo() && ['open', 'choice', 'when', 'day', 'slot'].includes(asked) && !f.has('no_landmark')) {
        if (asked === 'open' && ['CUSTOMER_NOT_REACHABLE', 'CUSTOMER_REFUSED'].includes(c.reason) && !st.addressDone)
          d.rto = 'Customer does not want it';
        else if (asked === 'choice') d.rto = 'Customer does not want it';
        else {
          st.ask = 'choice';
          return this.reply(this.say('want_or_return'));
        }
        return this.next();
      }
      // They said no to the summary and were asked what to change. "Nothing", or a plain yes, brings the summary back.
      if (st.last && ['when', 'address'].includes(asked) && !f.has('later') && (NOTHING_ELSE.test(norm(this.text)) || (n.yes && !(n.unknown ?? 0)))) {
        Object.assign(d, st.last);
        delete st.last;
        st.ask = 'confirm';
        return this.reply(this.confirmText());
      }
      const online = brandConfig(c.brand).actions.includes('prepaid');
      if (online && f.has('no_cash') && c.reason === 'COD_NOT_READY' && d.prepaid === undefined) {
        st.ask = 'payment';
        return this.reply(this.say('ask_payment'));
      }
      const engaged =
        n.yes ||
        n.date ||
        n.slot ||
        f.has('want') ||
        f.has('keep') ||
        f.has('cash') ||
        f.has('complaint') ||
        f.has('address_ok') ||
        f.has('address_bad') ||
        f.has('status') ||
        f.has('no_prepaid') ||
        n.flexible ||
        f.has('no_landmark') ||
        f.has('pin_same') ||
        f.has('missed') ||
        f.has('no_cash') ||
        f.has('busy') ||
        f.has('where') ||
        f.has('why') ||
        f.has('exact') ||
        f.has('slots') ||
        n.not?.date ||
        n.not?.slot ||
        f.has('handover') ||
        f.has('call_first') ||
        f.has('grievance');
      if (f.has('promise')) {
        if (!this.repeatable()) st.ask = 'choice';
        return this.reply(this.repeatable() ? await this.question() : this.say('want_or_return'));
      }
      if (!engaged && !n.askLang && !f.has('greeting') && !f.has('thanks') && !f.has('who') && !f.has('which') && !f.has('amount') && !f.has('huh')) {
        if (++st.unclear >= 4) return this.handoff('could not understand the customer');
        // There is a no in it, but not one we can be sure about: ask, and offer both.
        if (n.no && ['open', 'choice', 'when', 'day', 'slot'].includes(asked)) {
          st.ask = 'choice';
          return this.reply(this.say('want_or_return'));
        }
        return this.reply(this.say('off_topic'), await this.question());
      }
      if (!engaged) return this.reply(await this.question()); // "hello", "english please", "what do you mean?"
      if (online && n.yes && asked === 'open' && c.reason === 'COD_NOT_READY' && !f.has('want') && !f.has('cash')) {
        st.ask = 'payment';
        return this.reply(this.say('ask_payment'));
      }
      if (n.yes && asked === 'payment' && !f.has('cash')) d.prepaid = true;
      // The same question for the fourth time helps nobody.
      if (!f.has('address_ok') && !f.has('address_bad') && ['when', 'day', 'slot', 'address', 'house', 'landmark', 'pincode'].includes(asked)) {
        if (++st.unclear >= 4) return this.handoff('could not understand the customer');
      }
    }
    return null;
  }

  /** "koi aaya nahi" and "fraud to nahi hai?" have a no in them but refuse nothing. A return cannot be undone, so only a plain no counts. */
  private plainNo() {
    const { n } = this;
    const says = (
      [
        'want',
        'keep',
        'complaint',
        'grievance',
        'who',
        'which',
        'promise',
        'missed',
        'where',
        'status',
        'why',
        'exact',
        'slots',
        'huh',
        'busy',
      ] as const
    ).some((x) => n.flags.has(x));
    return n.no && !says && !n.not?.date && !n.not?.slot && (n.source === 'llm' || !n.unknown);
  }

  /** A return cannot be undone. "ok ..." with words nobody could place is not enough of a yes for it. */
  private doubtfulReturn(n: Nlu) {
    return this.c.st.ask === 'confirm_rto' && n.source === 'rules' && n.yes && !n.flags.has('rto') && (n.unknown ?? 0) > 1;
  }

  private repeatable() {
    return ['confirm', 'confirm_rto', 'address', 'house', 'landmark', 'pincode', 'slot', 'day'].includes(this.c.st.ask);
  }

  private switchLang(n: Nlu, gotAddress: boolean, rest: string) {
    const { c } = this;
    let l: Lang | null = n.askLang ?? n.lang;
    if (!n.askLang && gotAddress)
      l =
        (rest && detectLang(rest)) ||
        (/[\u0900-\u097F]{3}/.test(this.raw)
          ? 'hi'
          : /[\u0B80-\u0BFF]{3}/.test(this.raw)
            ? 'ta'
            : ENGLISH_AROUND.test(this.raw)
              ? null
              : (PLACE_LANG.find(([re]) => re.test(this.raw))?.[1] ?? null));
    if (!l && hasUnsupportedScript(this.raw)) l = 'en';
    if (l) c.lang = pickLang(c, l);
  }

  private own() {
    return addressOf(this.c, this.ndr);
  }
  /** The address they are talking about: the new one, the one they have just said no to, or the one on file. */
  private known(): { line1: string; landmark: string | null | undefined } {
    const { draft, last } = this.c.st,
      from = draft.line1 !== undefined ? draft : last?.line1 !== undefined ? last : this.own();
    return { line1: from.line1!, landmark: from.landmark };
  }
  /** The address we have, with the one part the customer put right. Null if they sent a new address. */
  private corrected(line1: string, said: string, text: string) {
    return swapPart(line1, text) ?? fixHouseNumber(line1, said) ?? (onlyPart(text) ? fixHouseNumber(line1, text) : null);
  }

  private mergeAddress(a: ReturnType<typeof parseAddress>, n: Nlu, text: string) {
    const st = this.c.st,
      d = st.draft,
      own = this.own(),
      noHouse = /house number missing/i.test(this.ndr.courier_remark) && !st.addressDone;
    // "The address is right, only the house number is wrong, it is 25": the rest is what we have on file.
    if (!d.line1 && !(noHouse && !hasOwnNumber(own.line1)) && !(a.line1 && (a.pincode || a.badPincode) && isWhole(a.line1))) {
      const fixed =
        swapPart(own.line1, text) ??
        (this.whole.flags.has('address_ok') || onlyPart(text)
          ? (fixHouseNumber(own.line1, a.line1 ?? text) ?? fixHouseNumber(own.line1, text))
          : null);
      if (fixed) {
        Object.assign(d, { line1: fixed, pincode: own.pincode, city: own.city });
        const near = a.landmark || own.landmark;
        if (near) d.landmark = near;
        st.collecting = true;
        if (!a.pincode && !a.badPincode) return;
        delete a.line1; // and the pincode is new as well
      }
    }
    if (this.nearAsked && d.line1 && !a.pincode && !a.badPincode) {
      const swapped = swapPart(d.line1, text); // "402, not 204" is no landmark
      if (swapped) {
        d.line1 = swapped;
        return;
      }
      if (!a.line1 || !(isWhole(a.line1) || this.corrected(d.line1, a.line1, text))) {
        const near = n.flags.has('no_landmark') || n.flags.has('dont_know') || BARE_NO.test(text) ? null : landmarkIn(text, a);
        if (near !== undefined) {
          d.landmark = near;
          return;
        }
        delete a.line1;
      }
    }
    if (a.line1) {
      const short = a.line1.split(/[\s,]+/).length <= 3,
        bare = isBareHouse(a.line1);
      if (!d.line1 && bare && !a.pincode && noHouse && !hasOwnNumber(own.line1)) {
        d.line1 = own.line1;
        d.pincode ??= own.pincode;
        d.city ??= own.city;
      } // the courier only missed the house number
      const joined = !d.line1
        ? null
        : bare && !hasOwnNumber(d.line1)
          ? `${a.line1}, ${d.line1}`
          : !bare && isBareHouse(d.line1) && !hasOwnNumber(a.line1)
            ? `${d.line1.replace(/^.*(?:\ska|\sका|\sis)\s+(?:(?:no|number|nambar|नंबर)\s+)?(?=\S*\d)/iu, '')}, ${a.line1}`
            : null;
      const fixed = d.line1 && !(a.pincode && isWhole(a.line1)) ? this.corrected(d.line1, a.line1, text) : null;
      // "Nehru gali" on its own does not replace "B 12, Gandhi gali, Saket": it takes the place of the street, or goes behind it.
      const placed =
        fixed || joined || !d.line1 || d.line1 === own.line1 || !hasOwnNumber(d.line1) || isWhole(a.line1) ? null : placeIn(d.line1, a.line1);
      if (!fixed && !joined && d.line1 === own.line1 && (d.landmark || null) === (own.landmark || null)) delete d.landmark; // a new place, so ask what is near it
      d.line1 =
        fixed ?? joined ?? placed ?? (st.ask === 'house' && d.line1 && short && !hasHouseNumber(d.line1) ? `${a.line1}, ${d.line1}` : a.line1);
      st.collecting = true;
    }
    if (a.landmark) {
      d.landmark = a.landmark;
      st.collecting = true;
    } else if (d.line1 && n.flags.has('no_landmark')) d.landmark = null;
    if (a.pincode) {
      d.pincode = a.pincode;
      d.city = a.city;
      delete st.pin;
      st.collecting = true;
    } else if (a.badPincode) {
      delete d.pincode;
      st.pin = a.badPincode;
      st.collecting = true;
    } else if (a.pinWrong) {
      if (!d.line1 && !st.addressDone) d.line1 = own.line1;
      delete d.pincode;
      delete d.city;
      st.collecting = true;
    } else if (
      st.ask === 'pincode' &&
      !a.line1 &&
      !a.landmark &&
      !n.date &&
      text.replace(/\D/g, '').length >= 3 &&
      (text.match(/\p{L}/gu)?.length ?? 0) < 16
    ) {
      delete d.pincode;
      st.pin = text.replace(/\D/g, '').slice(0, 12);
    }
    if (n.flags.has('pin_same') && !d.pincode) {
      d.pincode = own.pincode;
      delete st.pin;
    }
    if (a.city && !d.city) d.city = a.city;
    // Only the pincode was wrong, or only a landmark is missing: the rest is what we have on file.
    if (!d.line1 && (d.pincode || d.landmark || a.wantsLandmark) && !noHouse) {
      d.line1 = own.line1;
      if (!d.pincode && !st.pin) {
        d.pincode = own.pincode;
        d.city = own.city;
      }
      if (a.wantsLandmark) st.collecting = true;
      else if (d.landmark === undefined && own.landmark) d.landmark = own.landmark;
    }
  }

  /** Decides the next question, or shows the summary to confirm. */
  private async next(): Promise<string[]> {
    const { c } = this,
      st = c.st,
      d = st.draft;
    const allowed = brandConfig(c.brand).actions;
    if (d.rto) {
      if (!allowed.includes('rto')) return this.handoff('return requested, brand handles returns itself');
      st.ask = 'confirm_rto';
      return this.reply(d.rto.includes('not ordered') ? this.say('not_ordered') : '', this.say('confirm_rto'));
    }
    if ((d.date || d.slot) && !allowed.includes('reattempt')) return this.handoff('new delivery slot requested, not enabled for this brand');
    if (d.prepaid && !allowed.includes('prepaid')) return this.handoff('online payment requested, not enabled for this brand');
    if (d.line1 || needsAddress(c)) {
      if (!allowed.includes('address')) return this.handoff('address change requested, not enabled for this brand');
      const q = await this.addressQuestion();
      if (q) return this.reply(q);
    }
    if ((d.date && d.slot) || d.line1 || d.prepaid) {
      st.ask = 'confirm';
      return this.reply(this.confirmText());
    }
    if (!allowed.includes('reattempt')) return this.handoff('customer wants delivery, new slots are not enabled for this brand');
    if (d.date) st.ask = 'slot';
    else if (d.slot) st.ask = 'day';
    else st.ask = 'when';
    return this.reply(await this.question());
  }

  private async addressQuestion(): Promise<string | null> {
    const st = this.c.st,
      d = st.draft;
    if (!d.line1) {
      const first = st.ask === 'open' && this.c.reason === 'ADDRESS_ISSUE';
      st.ask = 'address';
      return st.pin ? this.say('bad_pincode', { pin: st.pin }) : this.say(first ? 'open_ADDRESS_ISSUE' : 'ask_address');
    }
    if (isBareHouse(d.line1) && !st.askedStreet) {
      st.askedStreet = true;
      st.ask = 'address';
      return this.say('ask_street');
    }
    if (!hasHouseNumber(d.line1) && !st.askedHouse) {
      st.askedHouse = true;
      st.ask = 'house';
      return this.say('ask_house');
    }
    if (st.pin) {
      const pin = st.pin;
      st.ask = 'pincode';
      return this.say('bad_pincode', { pin });
    }
    if (!d.pincode) {
      st.ask = 'pincode';
      return this.say('ask_pincode');
    }
    try {
      const r = await within(this.left(), clientFor(this.c.tenant).checkPincode(d.pincode));
      event(this.c, 'pincode_checked', { pincode: d.pincode, ...r });
      if (!r.valid || !r.serviceable) {
        const pin = d.pincode;
        delete d.pincode;
        delete d.city;
        st.ask = 'pincode';
        if (r.valid) st.unserved = pin;
        return this.say(r.valid ? 'no_service' : 'bad_pincode', { pin });
      }
    } catch {
      log.warn('pincode_check_failed', { awb: this.c.awb }); /* the address write validates it again */
    }
    if (d.landmark === undefined && this.a?.wantsLandmark) {
      st.ask = 'landmark'; // they want to add one, but did not say which
      return this.say('ask_landmark');
    }
    return null; // otherwise the summary asks for it
  }

  private address(): Address {
    const d = this.c.st.draft;
    return {
      line1: d.line1!,
      landmark: d.landmark ?? '',
      city: d.city ?? CITY_BY_PIN[d.pincode!.slice(0, 3)] ?? this.ndr.address.city,
      pincode: d.pincode!,
    };
  }

  confirmText(): string {
    const d = this.c.st.draft,
      l = this.c.lang,
      list: string[] = [];
    if (d.line1) {
      list.push(this.say('li_address', { addr: addr(l, this.address()) }));
      if (otherCity(this.own(), this.address())) list.push(this.say('li_city', { from: this.own().city }));
    }
    if (d.prepaid) list.push(this.say('li_prepaid', { amount: amount(this.ndr) }));
    if (d.date && d.slot) list.push(this.say('li_slot', { when: when(l, d.date, d.slot) }));
    return this.say(asksLandmark(this.c.st) ? 'confirm_landmark' : 'confirm', { list: list.join('\n') });
  }

  /** Repeats whatever is currently being asked, in the customer's current language. */
  private async question(): Promise<string> {
    const { c } = this,
      st = c.st,
      d = st.draft,
      l = c.lang;
    const open = days(
      l,
      openDays(this.now, d.slot ?? null).filter((x) => x !== st.avoid),
    );
    switch (st.ask) {
      case 'open':
        return this.say(openKey(c.reason), { amount: amount(this.ndr) });
      case 'slot':
        return this.say('ask_slot', { day: day(l, d.date!) });
      case 'day':
        return this.say('ask_day', { slot: slotName(l, d.slot!), days: open });
      case 'payment':
        return this.say('ask_payment');
      case 'address':
        return this.say('ask_address');
      case 'house':
        return this.say('ask_house');
      case 'landmark':
        return this.say('ask_landmark');
      case 'pincode':
        return this.say('ask_pincode');
      case 'confirm':
        return this.confirmText();
      case 'confirm_rto':
        return this.say('confirm_rto');
      case 'choice':
        return this.say('want_or_return');
      case 'none':
        return '';
      default:
        return st.unclear > 1 ? this.say('ask_when_short') : this.say('ask_when', { days: open }); // the list of days once is enough
    }
  }

  // ---------- Acting ----------
  private async execute(): Promise<string[]> {
    const { c } = this,
      st = c.st,
      d = st.draft,
      allowed = brandConfig(c.brand).actions;
    if (
      (d.rto && !allowed.includes('rto')) ||
      (d.line1 && !allowed.includes('address')) ||
      (d.prepaid && !allowed.includes('prepaid')) ||
      (!d.rto && d.date && d.slot && !allowed.includes('reattempt'))
    )
      return this.handoff('confirmed, but this is no longer enabled for the brand');
    if (!d.rto && d.date && d.slot && checkDate(d.date, d.slot, this.now)) {
      delete d.date;
      st.ask = 'when';
      return this.reply(this.say('bad_past'), await this.question());
    } // the slot ended while we waited for the yes
    event(c, 'customer_confirmed', { rto: Boolean(d.rto), address: Boolean(d.line1), prepaid: Boolean(d.prepaid), date: d.date, slot: d.slot });
    const jobs: [Action, Record<string, unknown>][] = [];
    if (d.rto) jobs.push(['rto', { reason: d.rto }]);
    else {
      if (d.line1) jobs.push(['address', { ...this.address() }]);
      if (d.prepaid) jobs.push(['payment-mode', { mode: 'prepaid' }]);
      if (d.date && d.slot)
        jobs.push([
          'reattempt',
          { date: d.date, slot: d.slot, note: d.callFirst ? 'Confirmed on chat. Call before delivery.' : 'Confirmed on chat.' },
        ]);
    }
    const said: string[] = [];
    for (const [action, body] of jobs) {
      const r = await this.write(action, body);
      if (r.kind === 'opted_out') return this.silence();
      if (r.kind === 'queued') {
        // Later steps wait behind this one; the outbox keeps their order and reports back.
        for (const [a2, b2] of jobs.slice(jobs.findIndex((j) => j[0] === action) + 1)) enqueue(c.tenant, c.awb, c.id, a2, b2);
        c.status = 'waiting_tms';
        st.ask = 'none';
        st.draft = {};
        return this.reply(...said, this.say('queued'));
      }
      if (r.kind === 'conflict') {
        markOps(c, conflict(action, r.shipment));
        return this.reply(...said, conflictText(c, action, r.shipment), this.say('handoff'));
      }
      if (r.kind === 'rejected') {
        if (r.code === 'BAD_PINCODE' || r.code === 'NOT_SERVICEABLE') {
          const pin = d.pincode!;
          delete d.pincode;
          st.ask = 'pincode';
          st.unserved = pin;
          return this.reply(...said, this.say('no_service', { pin }));
        }
        if (r.code === 'BAD_DATE' || r.code === 'SLOT_PASSED') {
          delete d.date;
          st.ask = 'when';
          return this.reply(...said, this.say('bad_past'), await this.question());
        }
        markOps(c, refused(action, r.code));
        return this.reply(...said, this.say('handoff'));
      }
      said.push(applyDone(c, action, body, r.shipment));
    }
    if (c.status !== 'resolved' && !st.rtoDone) {
      if (st.booked)
        finish(c, 'reattempt'); // e.g. address corrected after the slot was already booked
      else if (!brandConfig(c.brand).actions.includes('reattempt')) {
        markOps(c, 'saved, but new slots are not enabled for this brand');
        said.push(this.say('handoff'));
      } else {
        st.ask = d.date ? 'slot' : d.slot ? 'day' : 'when';
        said.push(await this.question());
      }
    }
    return this.reply(...said);
  }

  /** The order is already booked or going back. Returns null when the normal flow should continue. */
  private async afterBooking(n: Nlu, address: boolean): Promise<string[] | null> {
    const { c } = this,
      st = c.st,
      d = st.draft,
      f = n.flags;
    if (st.ask !== 'none') return null; // a change is already being discussed
    // A newer decision is still on its way to the TMS, so the booking we know is old. They add an address or a payment to it.
    if (waitingBooking(c.tenant, c.awb) && st.booked) {
      st.ask = 'when';
      return null;
    }
    if (st.booked && !(f.has('thanks') && !n.date && !n.slot)) {
      if (!(await this.refresh())) return this.silence();
      if (!st.booked && !st.rtoDone) {
        c.status = 'active';
        c.outcome = null;
        st.ask = 'when';
        return null;
      }
    }
    if (st.rtoDone) {
      if (n.date || n.slot || f.has('want') || f.has('keep'))
        return this.handoff('customer wants delivery after confirming the return', 'already_rto');
      return this.reply(f.has('thanks') || n.yes ? this.say('bye') : this.say('already_rto'));
    }
    const b = st.booked!;
    const newSlot = (n.date && n.date !== b.date) || (n.slot && n.slot !== b.slot) || n.far;
    if (f.has('busy') && !n.date && (n.avoid ??= b.date) === b.date) {
      d.slot = b.slot;
      st.ask = 'when';
      return null;
    } // "wait, I have a function that day"
    const no = refusedPart(n, b);
    if (no && !n.date && !n.slot) {
      if (st.changes >= MAX_CHANGES) return this.handoff('customer keeps changing the slot');
      Object.assign(d, b); // merge() takes out what they refused
      st.ask = 'when';
      return null;
    }
    if (newSlot) {
      if (st.changes >= MAX_CHANGES) return this.handoff('customer keeps changing the slot');
      Object.assign(d, b);
      st.ask = 'when';
      return null; // in place: run() holds this same draft
    }
    if (f.has('rto') || address || f.has('address_bad') || f.has('prepaid')) {
      st.ask = 'when';
      return null;
    }
    if (f.has('call_first') && !n.no) return this.reply(); // the answer to that says it is booked
    // "ok bye", "theek hai", a thumbs up: nothing is asked, so the booking is not read out again
    const done = GOODBYE.test(this.raw) && /[\p{L}👍🙏]/u.test(this.raw);
    if ((done || ((f.has('thanks') || f.has('greeting')) && !n.yes)) && !this.pre.length) return this.reply(this.say('bye'));
    return this.reply(this.say('already_booked', { when: when(c.lang, b.date, b.slot) }), n.no ? this.say('want_or_return') : '');
  }

  /** The desk or the courier may have changed the booking since. Returns false if the customer has opted out elsewhere. */
  private async refresh(): Promise<boolean> {
    const { c } = this;
    try {
      const s = await within(this.left(), clientFor(c.tenant).getShipment(c.awb));
      if (s.opted_out) return false;
      follow(c, s);
      if (s.address) c.st.seen = place(s.address);
    } catch {
      log.warn('refresh_failed', { awb: c.awb }); /* answer from what we last knew */
    }
    return true;
  }

  private async optOut(): Promise<string[]> {
    const { c } = this;
    this.forget();
    // Suppress locally first: if the TMS is down the customer still never hears from us again.
    c.status = 'opted_out';
    c.outcome = settled(c) ?? 'opted_out';
    c.st.ask = 'none';
    c.needs_ops = null;
    c.resolved_at ??= clock.now();
    const l = detectLang(this.raw);
    if (l) c.lang = pickLang(c, l);
    tx(() => {
      blockPhone(c);
      event(c, 'opted_out');
      save(c);
    });
    await this.write('opt-out', {});
    return [this.say('opted_out')];
  }
  private silence(): string[] {
    stoppedInTms(this.c);
    return [];
  }
  private handoff(why: string, k?: Key): string[] {
    markOps(this.c, why);
    return this.reply(k ? this.say(k) : '', this.say('handoff'));
  }
}

/** The outcome of a chat that a person has closed without a booking or a return. */
const CLOSED = 'closed_by_desk';
/** What the chat had already achieved. A later STOP ends the messages, not the booking. */
const settled = (c: Conv) => (c.outcome === 'reattempt' || c.outcome === 'rto' ? c.outcome : null);
/** The TMS says that this customer has opted out, through us or anybody else. That holds for their phone, so for their other parcels too. */
function stoppedInTms(c: Conv) {
  c.status = 'opted_out';
  c.outcome = settled(c) ?? 'opted_out';
  c.st.ask = 'none';
  c.needs_ops = null;
  event(c, 'opted_out', { source: 'TMS' });
  blockPhone(c);
}
/** People do go evening, morning, evening. After this many changes a person should ask what is going on. */
const MAX_CHANGES = 4;
const capMs = (c: Conv) => (c.channel === 'eval' ? config.evalReplyCapSec : config.replyCapSec) * 1000;
function conflictText(c: Conv, a: Action, s: Shipment) {
  if (/RTO/.test(s.status)) return say(c.lang, 'already_rto'); // checked first: the TMS keeps next_attempt after a return
  const b = a === 'address' ? null : liveBooking(s, isoDay(clock.now()));
  return b ? say(c.lang, 'already_booked', { when: when(c.lang, b.date, b.slot) }) : '';
}
/** Takes over what the TMS says now, if it differs from what this chat had booked. */
function follow(c: Conv, s: Shipment): boolean {
  const st = c.st,
    b = st.booked,
    now = liveBooking(s, isoDay(clock.now())),
    rto = /RTO/.test(s.status);
  if (rto ? st.rtoDone : now?.date === b?.date && now?.slot === b?.slot) return false;
  event(c, 'tms_changed', { tms_status: s.status, next_attempt: rto ? null : now });
  if (rto) {
    st.booked = null;
    st.rtoDone = true;
    c.outcome = 'rto';
  } else if (now) {
    st.booked = { date: now.date, slot: now.slot };
    if (st.rtoDone) {
      st.rtoDone = false;
      if (c.outcome === 'rto') c.outcome = 'already_booked';
    }
  } else if (s.status === 'NDR') st.booked = null;
  return true;
}
export function markOps(c: Conv, why: string) {
  // The waiting time shown to the desk runs from the first hand-over, so a second one is a different event.
  event(c, c.status === 'needs_ops' ? 'asked_desk_again' : 'handed_to_ops', { why });
  c.status = 'needs_ops';
  c.needs_ops = why;
  c.st.handed = 'person';
}
const ACTION: Record<Action, string> = {
  reattempt: 'the new delivery',
  address: 'the new address',
  'payment-mode': 'the payment link',
  rto: 'the return',
  'opt-out': 'the opt-out',
};
/** For the desk: somebody else was in the TMS first. */
const conflict = (a: Action, s: Shipment) =>
  a === 'address' && !GONE.test(s.status)
    ? 'the address in the TMS was changed after the customer confirmed theirs: compare the two'
    : 'the TMS already has a different booking or status';
/** For the desk: what was not saved, and why. */
const refused = (a: Action, code: string) =>
  code === 'GAVE_UP'
    ? `the TMS did not answer for hours: check there whether ${ACTION[a]} was saved`
    : `the TMS did not accept ${ACTION[a]} (${code})`;
/** For the desk: the one thing the agent cannot undo. */
const TOO_LATE = 'the customer took back the return, but the TMS had already saved it';
function returned(c: Conv) {
  c.st.rtoDone = true;
  c.st.booked = null;
  c.st.ask = 'none';
  c.st.draft = {};
  c.outcome = 'rto';
}
function finish(c: Conv, outcome: string) {
  c.status = 'resolved';
  c.outcome = outcome;
  c.resolved_at ??= clock.now();
  c.needs_ops = null;
  c.st.ask = 'none';
  c.st.draft = {};
  event(c, 'resolved', { outcome });
}
/** Updates the conversation after a successful write and returns the sentence for the customer. */
function applyDone(c: Conv, action: Action, body: any, shipment: Shipment | null): string {
  const st = c.st,
    d = st.draft;
  if (action !== 'payment-mode') run('UPDATE conversations SET checked_at = NULL WHERE id = ?', c.id);
  if (action === 'address') {
    const from = addressOf(c, loadNdr(c.tenant, c.awb)!);
    if (otherCity(from, body)) event(c, 'other_city', { from: from.city, to: body.city }); // the desk should know: the parcel is in the first one
    st.seen = place(body);
    st.addressDone = true;
    st.collecting = false;
    delete d.line1;
    delete d.landmark;
    delete d.pincode;
    delete d.city;
    return say(c.lang, 'done_address');
  }
  if (action === 'payment-mode') {
    st.prepaidDone = true;
    delete d.prepaid;
    return say(c.lang, 'done_prepaid', { link: shipment?.payment_link ?? '' });
  }
  if (action === 'reattempt') {
    if (st.booked) st.changes++;
    st.booked = { date: body.date, slot: body.slot };
    delete st.avoid;
    finish(c, 'reattempt');
    return say(c.lang, 'done_slot', { when: when(c.lang, body.date, body.slot) });
  }
  if (action === 'rto') {
    st.rtoDone = true;
    st.booked = null;
    finish(c, 'rto');
    return say(c.lang, 'done_rto');
  }
  return '';
}

// ---------- Not triggered by the customer ----------
export const remind = (id: string) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id);
    if (!c || c.status !== 'active' || c.reminded_at) return;
    const ndr = loadNdr(c.tenant, c.awb)!,
      { date, slot } = c.st.draft;
    if (c.st.ask === 'confirm' && date && slot && checkDate(date, slot, clock.now())) {
      delete c.st.draft.date; // the slot they never confirmed is over
      c.st.ask = 'when';
    }
    delete c.st.paused; // the reminder repeats the question
    const k: Key =
      c.st.ask === 'open' ? openKey(c.reason) : c.st.ask === 'confirm_rto' ? 'confirm_rto' : needsAddress(c) ? 'ask_address' : 'ask_when';
    tx(() => {
      post(
        c,
        'agent',
        `${say(c.lang, 'reminder')}\n${
          c.st.ask === 'confirm'
            ? new Turn(c, '').confirmText()
            : say(c.lang, fit(c.brand, k), { amount: amount(ndr), days: days(c.lang, openDays(clock.now())) })
        }`,
      );
      c.reminded_at = clock.now();
      event(c, 'reminder_sent');
      save(c);
    });
  });
/** Before a reminder: the desk may have booked, returned or opted out this parcel in the TMS since. Returns true if there is nothing left to ask. */
export const settledElsewhere = (id: string, s: Shipment) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id),
      next = liveBooking(s, isoDay(clock.now())),
      ours = next?.date === c?.st.booked?.date && next?.slot === c?.st.booked?.slot; // the booking they are changing
    if (!c || c.status !== 'active' || !(s.opted_out || (next && !ours) || /RTO/.test(s.status))) return c?.status !== 'active';
    c.st.ask = 'none';
    c.resolved_at ??= clock.now();
    if (s.opted_out) stoppedInTms(c);
    else {
      c.status = 'resolved';
      c.outcome ??= /RTO/.test(s.status) ? 'rto' : 'already_booked';
      c.st.rtoDone = /RTO/.test(s.status);
      c.st.booked = c.st.rtoDone ? null : next;
      c.st.draft = {};
      event(c, 'tms_changed', { tms_status: s.status, next_attempt: next });
    }
    save(c);
    return true;
  });
/** After a call without a result, `why` says how it went. If the customer wrote in the chat meanwhile (which clears the reminder), the agent keeps it. */
export const giveUp = (id: string, why?: string) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id);
    if (!c || c.status !== 'active' || (why && !c.reminded_at)) return;
    const silent = c.st.booked ? 'customer stopped replying while changing a booked delivery' : 'customer stopped replying';
    markOps(c, why ?? (c.last_customer_at ? silent : 'no reply after one reminder'));
    c.st.handed = 'silence';
    save(c);
  });

/** Tells conversations about writes that finished after the customer was told "noted", or just before a crash. */
export const tellSettled = () => Promise.all(untold().map((s) => withLock(`c:${s.conv}`, async () => applySettled(s))));
/** Call it while holding the conversation's lock. */
function applySettled(s: Settled) {
  const r = untoldResult(s.id); // a turn that was still running may have dealt with it
  if (!r || r.kind === 'queued') return;
  const c = loadConv(s.conv);
  tx(() => {
    markTold(s.id);
    if (!c || s.action === 'opt-out') return;
    if (c.status === 'opted_out') {
      // not a word to the customer, but what they confirmed before STOP counts
      if (r.kind !== 'done') {
        if (s.action !== 'payment-mode' && !s.back) event(c, 'confirmed_not_saved', { action: s.action });
        return;
      }
      if (s.action === 'reattempt') {
        c.st.booked = { date: s.body.date, slot: s.body.slot };
        c.outcome = 'reattempt';
      } else if (s.action === 'rto') {
        c.st.booked = null;
        c.st.rtoDone = true;
        c.outcome = 'rto';
      }
      return save(c);
    }
    const newer = overtakenBy(s.id);
    if (newer) {
      // The customer or the desk has decided something else since. Saying "booked for evening" now would be wrong.
      if (r.kind === 'done' && newer.status === 'pending' && s.action === 'reattempt') {
        c.st.booked = { date: s.body.date, slot: s.body.slot };
        save(c);
      }
      return;
    }
    if (r.kind === 'opted_out') {
      stoppedInTms(c);
      return save(c);
    }
    if (s.back) {
      tooLate(c, s, r);
      return save(c);
    }
    const { status, needs_ops } = c,
      { ask, draft, handed } = c.st;
    if (r.kind === 'done') {
      post(c, 'agent', applyDone(c, s.action, s.body, r.shipment));
      const more = get('SELECT 1 AS x FROM writes WHERE conv = ? AND told = 0', c.id);
      if (status === 'human') c.status = 'human';
      else if (status === 'needs_ops' && handed === 'person') {
        c.status = 'needs_ops'; // they were promised a person, and a booking does not settle that
        c.needs_ops = needs_ops;
      } else if (status === 'active' && ask !== 'none') {
        c.status = 'active';
        c.st.ask = ask;
        c.st.draft = draft;
      } // the customer has moved on to a change
      else if (!more && (c.status as Status) !== 'resolved') {
        if (c.st.booked) finish(c, 'reattempt');
        else if (!brandConfig(c.brand).actions.includes('reattempt')) markOps(c, 'saved, but new slots are not enabled for this brand');
        else {
          c.status = 'active';
          c.st.ask = 'when';
          post(c, 'agent', say(c.lang, 'ask_when', { days: days(c.lang, openDays(clock.now())) }));
        }
      }
    } else if (r.kind === 'rejected' && (r.code === 'SLOT_PASSED' || r.code === 'BAD_DATE') && status !== 'human') {
      if (status === 'active' && ask !== 'none') return save(c); // they are already choosing another time
      c.status = 'active';
      c.st.ask = 'when';
      post(c, 'agent', `${say(c.lang, 'bad_past')}\n${say(c.lang, 'ask_when', { days: days(c.lang, openDays(clock.now())) })}`);
    } else {
      const told = status === 'needs_ops' && c.st.handed === 'person';
      markOps(
        c,
        s.action === 'address' && r.kind === 'rejected' && r.code !== 'GAVE_UP'
          ? 'the TMS did not accept the new address, so nothing is booked'
          : r.kind === 'rejected'
            ? refused(s.action, r.code)
            : conflict(s.action, r.shipment),
      );
      if (status === 'human')
        c.status = 'human'; // a person is already on it
      else if (!told)
        post(c, 'agent', [r.kind === 'conflict' ? conflictText(c, s.action, r.shipment) : '', say(c.lang, 'handoff')].filter(Boolean).join('\n'));
    }
    save(c);
  });
}
/** The customer took this back while the TMS was silent. Now it turns out that it had been saved, or after hours nobody can tell. */
function tooLate(c: Conv, s: Settled, r: WriteResult) {
  const { status } = c,
    { ask, draft } = c.st,
    held = status === 'human',
    toDesk = (why: string, ...text: string[]) => {
      markOps(c, why);
      if (held) c.status = 'human';
      else post(c, 'agent', [...text, say(c.lang, 'handoff')].join('\n'));
    };
  if (r.kind !== 'done')
    return toDesk(`the customer took back ${ACTION[s.action]}, but the TMS did not answer for hours: check there that it was not saved`);
  if (s.action === 'rto') {
    returned(c);
    return toDesk(TOO_LATE, say(c.lang, 'was_saved_rto'));
  }
  if (s.action === 'address') return; // they are changing it, and the next one replaces it
  if (s.action === 'payment-mode') {
    if (!held) post(c, 'agent', applyDone(c, s.action, s.body, r.shipment));
    return;
  }
  if (c.st.booked) c.st.changes++;
  if (!held) post(c, 'agent', say(c.lang, 'was_saved', { when: when(c.lang, s.body.date, s.body.slot) }));
  // In the middle of choosing something else, or with a person: that goes on.
  const busy = ask !== 'none' && Boolean(draft.date || draft.slot || draft.rto || draft.line1 || draft.prepaid);
  if (!held && !busy && status !== 'needs_ops') finish(c, 'reattempt');
  else c.outcome = 'reattempt';
  c.st.booked = { date: s.body.date, slot: s.body.slot };
}

// ---------- Ops desk ----------
const by = (who: string) => (who ? { who } : {});
/** Two people must not answer the same customer. */
export const mustHave = (c: Conv, who: string) => {
  if (c.status === 'human' && c.desk && c.desk !== who) throw new DeskError(`${c.desk} has this chat. Take it over first.`);
};
export const takeOver = (id: string, who = '', force = false) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!;
    if (c.status === 'opted_out') throw new DeskError('Customer opted out');
    if (!force) mustHave(c, who);
    const from = c.status === 'human' && c.desk && c.desk !== who ? { from: c.desk } : {};
    c.status = 'human';
    c.desk = who || null;
    event(c, 'taken_over', { ...by(who), ...from });
    save(c);
  });
/** Asks the TMS what it has now. Somebody may have changed the booking there, without this console. */
export async function checkTms(id: string): Promise<Shipment> {
  const { tenant, awb } = loadConv(id)!,
    s = await clientFor(tenant).getShipment(awb);
  await withLock(`c:${id}`, async () => {
    const c = loadConv(id)!;
    if (s.address && JSON.stringify(c.st.seen) !== JSON.stringify(place(s.address))) {
      c.st.seen = place(s.address);
      save(c);
    }
    // An open chat is still talking about the slot, and a write on its way will change the TMS again.
    if (
      c.status !== 'active' &&
      c.status !== 'opted_out' &&
      !waitingBooking(tenant, awb) &&
      (s.next_attempt || c.st.booked || /RTO/.test(s.status)) &&
      follow(c, s)
    )
      save(c);
  });
  return s;
}
export const release = (id: string, who = '') =>
  withLock(`c:${id}`, async () => {
    let c = loadConv(id)!;
    if (c.status !== 'human') return;
    if (paused()) throw new DeskError('The agent is paused, so it cannot take this chat. Turn it on first, or close the chat.');
    c.status = waiting(c.tenant, c.awb).length ? 'waiting_tms' : c.st.booked || c.st.rtoDone ? 'resolved' : 'active';
    track(c);
    c.needs_ops = null;
    if (c.status === 'waiting_tms') {
      c.st.ask = 'none';
      c.st.draft = {};
    }
    if (c.status === 'active' && c.st.ask === 'none') c.st.ask = 'when'; // taken over while a write was waiting
    const last = get("SELECT role FROM messages WHERE conv = ? AND role != 'customer' ORDER BY id DESC LIMIT 1", id);
    if (last?.role === 'ops' && isSummary(c.st.ask)) c.st.paused = 'desk'; // a "yes" now answers that person, not the agent's old summary
    // One reminder is the limit, and after a person has written the agent does not write on its own. If the customer stays silent, the chat comes back here.
    c.reminded_at = c.reminded_at || last?.role === 'ops' ? clock.now() : null;
    c.last_agent_at = clock.now(); // the customer gets the full waiting time again
    delete c.st.handed;
    c.desk = null;
    event(c, 'released_to_agent', by(who));
    save(c);
    // Nobody has answered these yet.
    const open = all(
      'SELECT id, text FROM messages WHERE conv = ? AND role = ? AND id > COALESCE((SELECT MAX(id) FROM messages WHERE conv = ? AND role != ?), 0) ORDER BY id',
      id,
      'customer',
      id,
      'customer',
    );
    if (open.length) {
      c = loadConv(id)!;
      await answer(c, open.at(-1)!.id, open.map((m) => m.text).join('\n'));
    }
  });
/** Nothing more to do here: a wrong number, or settled in another way. The customer's next message opens the chat again. */
export const closeChat = (id: string, who = '') =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!,
      settledOnce = Boolean(c.st.booked || c.st.rtoDone);
    if (c.status === 'opted_out') throw new DeskError('Customer opted out');
    mustHave(c, who);
    if (waiting(c.tenant, c.awb).length) throw new DeskError('Something is still on its way to the TMS. Wait for it, or stop it first.');
    c.status = settledOnce ? 'resolved' : 'closed';
    if (!settledOnce) c.outcome = CLOSED;
    c.st.ask = settledOnce ? 'none' : 'when';
    c.st.draft = {};
    delete c.st.handed;
    delete c.st.paused;
    c.needs_ops = null;
    c.desk = null;
    event(c, 'closed_by_desk', by(who));
    save(c);
  });
/** A person stops what the TMS has not confirmed yet. They get the chat too, because the customer was told that it is being saved. */
export const stopWrites = (id: string, who = '') =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!,
      open = waiting(c.tenant, c.awb);
    mustHave(c, who);
    if (!open.length) throw new DeskError('Nothing is waiting any more. Check the TMS.');
    hold(
      open.map((w) => w.id),
      by(who),
    );
    if (c.status === 'opted_out' || c.status === 'human') return;
    c.status = 'human';
    c.desk = who || null;
    event(c, 'taken_over', by(who));
    save(c);
  });
/** A person has looked at what the agent booked and found it right. */
export const markChecked = (id: string, who = '') =>
  withLock(`c:${id}`, async () => {
    run('UPDATE conversations SET checked_at = ? WHERE id = ?', clock.now(), id);
    event(loadConv(id)!, 'booking_checked', by(who));
  });
/** `warned`: the text was about money, and the person sent it all the same. */
export const opsMessage = (id: string, text: string, who = '', warned = false) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!;
    if (c.status !== 'human') throw new DeskError('Take over the conversation first');
    mustHave(c, who);
    post(c, 'ops', text, who || null);
    event(c, 'ops_message', { ...by(who), ...(warned ? { warned } : {}) });
    save(c);
  });
export const opsWrite = (
  id: string,
  action: Exclude<Action, 'opt-out'>,
  body: Record<string, unknown>,
  who = '',
  over?: { date: string; slot: string },
) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!;
    if (c.status === 'opted_out') throw new DeskError('Customer opted out');
    mustHave(c, who);
    if (c.st.rtoDone && action !== 'rto') throw new DeskError('This order is already being returned');
    event(c, 'ops_action', { action, ...by(who), ...(over ? { over } : {}) });
    const held = c.status === 'human';
    const r = await executeWrite(c.tenant, c.awb, c.id, action, body, config.replyCapSec * 1000, action === 'address' ? c.st.seen : over, true);
    tx(() => {
      if (r.kind === 'done') {
        post(c, held ? 'ops' : 'agent', applyDone(c, action, body, r.shipment), held ? who || null : null);
        run('UPDATE conversations SET checked_at = ? WHERE id = ?', clock.now(), c.id); // a person did it
        if (held) c.status = 'human'; // booked, but whoever took the chat still has it, and gets the customer's next question
        // The desk has just answered what the agent was asking, so an old "is this correct?" must not be confirmed later.
        if ((action === 'address' || action === 'payment-mode') && !c.st.booked && !c.st.rtoDone) c.st.ask = 'when';
        if (c.status === 'active' && c.st.ask === 'when')
          post(c, 'agent', say(c.lang, 'ask_when', { days: days(c.lang, openDays(clock.now(), c.st.draft.slot ?? null)) }));
      } else if (r.kind === 'opted_out') stoppedInTms(c);
      else if (r.kind === 'queued' && c.status !== 'human') {
        c.status = 'waiting_tms';
        c.st.ask = 'none';
      }
      if (r.kind !== 'queued') markTold(r.id);
      save(c);
    });
    const inTms = r.kind === 'conflict' && r.shipment.status === 'REATTEMPT_SCHEDULED' ? r.shipment.next_attempt : null;
    return { result: r.kind === 'rejected' ? `rejected: ${r.code}` : r.kind, ...(inTms ? { tms: { date: inTms.date, slot: inTms.slot } } : {}) };
  });
/** The customer told a person to stop, or pressed 9 on a call. Nothing is sent to them, not even a goodbye. */
export const opsOptOut = (id: string, source: 'desk' | 'phone' = 'desk', waitMs = config.replyCapSec * 1000, who = '') =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!;
    if (c.status === 'opted_out') return;
    tx(() => {
      blockPhone(c);
      c.status = 'opted_out';
      c.outcome = settled(c) ?? 'opted_out';
      c.st.ask = 'none';
      c.needs_ops = null;
      c.resolved_at ??= clock.now();
      if (source === 'desk') event(c, 'ops_action', { action: 'opt-out', ...by(who) });
      event(c, 'opted_out', { source });
      save(c);
    });
    const r = await executeWrite(c.tenant, c.awb, c.id, 'opt-out', {}, waitMs);
    if (r.kind !== 'queued') markTold(r.id);
  });

// ---------- Phone calls (the call itself is in src/voice/calls.ts) ----------
/** A key was pressed, so the customer has answered us. The call has already said the next thing, so nobody owes them a reply. */
export const phoneHeard = (id: string) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!;
    if (c.status === 'opted_out') return;
    c.last_customer_at = c.last_agent_at = clock.now();
    save(c);
  });
export const phonePerson = (id: string, why: string) =>
  withLock(`c:${id}`, async () => {
    const c = loadConv(id)!,
      held = c.status === 'human';
    if (c.status === 'opted_out') return;
    markOps(c, why);
    if (held) c.status = 'human';
    else post(c, 'agent', say(c.lang, 'handoff'));
    save(c);
  });
export type PhoneResult = 'done' | 'queued' | 'opted_out' | 'bad_date' | 'conflict' | 'person';
/** What the customer confirmed on the phone: the same saved decision and the same TMS write as in the chat, which also gets the result in writing. */
export const phoneWrite = (id: string, action: 'reattempt' | 'rto', body: Record<string, unknown>, waitMs: number) =>
  withLock(`c:${id}`, async (): Promise<PhoneResult> => {
    const c = loadConv(id)!,
      held = c.status === 'human';
    if (c.status === 'opted_out') return 'opted_out';
    const toDesk = (why: string, text: string) => {
      markOps(c, why);
      if (held) c.status = 'human';
      post(c, 'agent', text);
    };
    if (!brandConfig(c.brand).actions.includes(action)) {
      toDesk('confirmed on the phone, but not enabled for this brand', say(c.lang, 'handoff'));
      save(c);
      return 'person';
    }
    event(c, 'customer_confirmed', { by: 'phone', rto: action === 'rto', date: body.date, slot: body.slot });
    const r = await executeWrite(c.tenant, c.awb, c.id, action, body, waitMs);
    return tx((): PhoneResult => {
      let out: PhoneResult = r.kind === 'rejected' ? 'person' : r.kind;
      if (r.kind === 'done') {
        post(c, 'agent', applyDone(c, action, body, r.shipment));
        if (held) c.status = 'human';
      } else if (r.kind === 'queued') {
        if (!held) c.status = 'waiting_tms';
        c.st.ask = 'none';
        c.st.draft = {};
      } else if (r.kind === 'opted_out') stoppedInTms(c);
      else if (r.kind === 'conflict')
        toDesk(conflict(action, r.shipment), [conflictText(c, action, r.shipment), say(c.lang, 'handoff')].filter(Boolean).join('\n'));
      else if (r.code === 'BAD_DATE' || r.code === 'SLOT_PASSED') out = 'bad_date';
      else toDesk(refused(action, r.code), say(c.lang, 'handoff'));
      if (r.kind !== 'queued') markTold(r.id);
      save(c);
      return out;
    });
  });
/** The courier failed again, so a new chat starts. Two open chats would remind the customer twice. Returns false if a person is in the old one. */
export async function supersede(tenant: string, awb: string): Promise<boolean> {
  for (const { id } of all(
    `SELECT id FROM conversations WHERE tenant=? AND awb=? AND channel='web' AND status IN ('active','needs_ops','human')`,
    tenant,
    awb,
  )) {
    const free = await withLock(`c:${id}`, async () => {
      const c = loadConv(id)!;
      if (c.status === 'human') {
        event(c, 'failed_again');
        save(c);
        return false;
      }
      if (c.status !== 'active' && c.status !== 'needs_ops') return true;
      c.status = 'closed';
      if (c.outcome !== 'failed_again') c.outcome = 'superseded';
      c.needs_ops = null;
      event(c, 'superseded');
      save(c);
      return true;
    });
    if (!free) return false;
  }
  return true;
}
export const messagesOf = (id: string) =>
  all<{ id: number; role: string; text: string; at: number; who: string | null }>(
    'SELECT id, role, text, at, who FROM messages WHERE conv = ? ORDER BY id',
    id,
  );

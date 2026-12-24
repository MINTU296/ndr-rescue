# NDR rescue agent for Dellivery

When a cash-on-delivery parcel cannot be delivered, this agent chats with the customer in English, Hindi, Hinglish or Tamil, fixes the problem, and writes the result to Dellivery's transport system (TMS). If nobody answers the chat, the desk can have it phone the customer. The NDR desk watches every chat, takes over when a person is needed, and can fix the delivery itself.

[Discovery note](docs/discovery.md) · [Walkthrough prep](docs/walkthrough.md)

## Run it
Needs Node 24 or newer. There is no build step.

```
npm install
npm run mock-tms                                  # terminal 1: a fake TMS that fails on purpose
```
Then copy `.env.example` to `.env`, set `TMS_BASE_URL=http://127.0.0.1:8090`, `TMS_API_KEY=demo`, and `OPS_PASSWORD`, and:
```
npm run dev                                       # terminal 2: http://localhost:8080/ops
```
For the real sandbox, leave `TMS_BASE_URL` alone and create a key with `POST /v1/sandbox/tenants`. The first sync of 2,000 events takes about two minutes because of the TMS rate limit.

The agent messages nobody until you turn on automatic outreach on the console's "Not contacted" page. `AUTO_OUTREACH` only sets the starting value.

## The two screens
**Desk console, `/ops`**
- **Chats:** the ones that need a person come first, longest wait on top, with the customer's latest message. The waiting time stops when the desk replies and starts again with the customer's next message. Search by name, AWB or phone number (its last digits are enough), or show only the chats you took over. Open one to read it, take over, or fix it: book a delivery, correct the address (with a pincode check), send a payment link, return the order, or opt the customer out (this cannot be undone, the TMS has no call for it). Once phone calls are set up, the desk can also call the customer from here. Each fix goes through the same safe write-back as the agent. If somebody has booked another slot in the TMS meanwhile, the console shows that slot and asks before replacing it.
- **Alerts:** a new customer waiting for a person gives a sound and a notice, which you can turn off.
- **Several people:** sign in with a name. A chat shows who has it, nobody else can write in it without taking it over first, and the timeline says who did what. A chat you took over stays yours, also after you book a delivery in it, until you give it back. Signing out ends the session on the server.
- **History:** what the TMS recorded for a parcel next to what happened in this console, for every parcel, also those without a chat.
- **Not contacted:** every failed parcel without a chat, with search and filters, and the ones the agent skipped, with the reason (already booked, returned or opted out in the TMS). Starting a chat in quiet hours asks first.
- **Performance:** rescues, speed of first contact against the 30-minute promise (parcels still waiting count as late), reply rate, time to resolve, cost per rescue and return freight avoided, split by reason, brand and language. A rescued parcel that fails again no longer counts as rescued.
- **Brand rules:** tone, languages and allowed actions for each brand. The agent does not offer what a brand does not allow, not even as a tap reply.
- Phone numbers are hidden until someone asks, and each look is written to the timeline. `/api/ops/export.csv` has no phones or addresses.

**Customer chat, `/c/<token>`:** works on a phone in all four languages. Tap replies cover the usual answers and are sent as ordinary text, so typing works the same way.

## How it works
```
TMS --poll / webhook--> orchestrator --> agent <--> customer chat (/c/<token>)
 ^                          |              |
 |                       reminders,        +--> LLM (optional, masked text, labels only)
 |                       phone call        |
 +---- write-back <---------+--------------+
        keys, retries, outbox              +--> timeline --> ops console (/ops)
```
| Part | Where |
|---|---|
| TMS client: retries, rate limit, pagination | `src/tms/` |
| Idempotent write-back and outbox | `src/agent/writeback.ts` |
| Conversation logic | `src/agent/engine.ts` |
| Every sentence the agent can say | `src/agent/templates.ts` |
| Understanding: dates, addresses, intents, LLM | `src/nlu/` |
| Phone calls: steps, spoken lines, Twilio | `src/voice/` |
| Polling, outreach, reminders | `src/orchestrator.ts` |
| HTTP, test hooks, console API | `src/http/` |

**No double bookings.** The write and its idempotency key are saved the moment the customer confirms, before anything is sent. A lost response is retried with the same key. If the TMS stays down, the write waits in an outbox and the customer is told once it is saved. If the customer changes their mind meanwhile, only the last decision is sent, and the customer is told about that one only. A customer can change a booked slot four times, then a person takes over. A booking confirmed before STOP is still saved, without another message. After 6 hours without an answer the desk takes over and is told to check the TMS. A slot is not booked if its time has passed or the new address was refused. Before every write the agent reads the shipment, so it never overwrites the desk and never changes an order that is already going back. The desk itself can replace a booking, but only the exact one it was shown.

**Survives a crash.** Each customer message is saved as "not answered" until its reply is saved, and each write as "not told" until the chat knows the result. After a restart both are picked up again, without a second booking or a second message.

**Slow TMS.** A live customer waits at most about 12 seconds (`REPLY_CAP_SEC`), then hears "noted" and gets the result later. The test hooks wait up to 85 seconds instead, because they must answer after the write.

**No promises.** The LLM only labels a message. Replies come from fixed templates. The console blocks desk messages that offer refunds, discounts or free delivery; it is a word filter, tested on 195 wordings in four languages, so a new trick could get past it. It also stops a few harmless sentences, and the desk has to reword those. Any amount other than the one due is blocked too.

**Personal data.** Names, numbers (also spelled out), emails, links, places and address clauses are hidden before the LLM sees a message (`src/nlu/mask.ts`). All 300 messages in our test lists come out clean, in four languages, also village addresses without a house number; a rare name written in lower case could still slip through. Addresses are parsed locally. Logs contain no message text. The app's own database does store chats and customer details, which the desk needs; TMS keys in it are encrypted.

## Phone calls
For customers who answer neither the chat nor the reminder. The client asked for "one reminder, then my team", so **by default only the desk starts a call**, with a button. `AUTO_CALLS=1` lets the agent place that one call by itself, once Ritu and legal agree.

An automated voice calls once, in English, Hindi or Tamil (Hinglish customers hear Hindi), and the customer presses keys:

| Key | What happens |
|---|---|
| 1 | Pick a day and a time. The call reads it back, and books it only after a second key |
| 2 | Return the order, also only after a second key |
| 3 | A person from the desk takes over |
| 9 | Stop all calls and messages, at any point in the call |

- **Same safe path as the chat.** A booking or return uses the same saved key, retries and outbox, and is confirmed in the chat in writing. If the TMS is slow, the caller hears "noted" and gets the result in the chat.
- **Keys only.** Nothing is recorded and no speech is read. Addresses are never taken by phone: that customer is offered a person instead of a slot.
- **It never calls** at night, after an opt-out, or if the TMS already has a booking. By itself it also skips anyone who ever replied, and any phone called in the last 24 hours. No answer, a busy line or no choice sends the chat to the desk with the reason.
- **Never two calls by accident.** Twilio cannot recognise a repeated request. So if its answer gets lost, the app does not try again.
- **What Twilio gets:** the phone number and the spoken words, which name the brand but no customer, item, amount or address. Requests that Twilio did not sign are refused.

**Try it without an account.** The phone is a page in your browser that rings, shows the words, reads them aloud if the browser has the voice, and takes your keys.
```
npm run mock-phone                                # prints the lines for .env, then open http://127.0.0.1:8091
```
Put those lines in `.env`, restart the app, open a chat in `/ops` and press "Call the customer".

**Ring a real phone.**
1. Create a Twilio account, get a voice number there, and allow calls to India in its geographic permissions.
2. Deploy the app, because Twilio must be able to reach it. Outside Render, also set `PUBLIC_URL`.
3. Set `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_FROM`, and `CALL_TEST_NUMBER` with your own phone.
4. Press "Call the customer" in a chat. Your phone rings, not the customer's.
5. `AUTO_CALLS=1` lets the app call by itself. With a test number that is one call a day, since it is always the same phone. `CALL_CUSTOMERS=1` without a test number rings real customers.

**No real phone has rung yet.** All of this was tested against our own stand-in for Twilio (`mock/phone.ts`). A free Twilio trial calls only numbers you have verified, and its documentation is unclear on whether an app like this one may steer the call, so you may need to upgrade the account. If the log says `call_request_refused`, the signature did not match: check `PUBLIC_URL` and the token.

## Test hooks
Set `EVAL_HOOKS=1`. They are open to anyone who has the URL, so leave them off in a real rollout.
- `POST /api/eval/conversations` with `{"awb", "tms_api_key"}`
- `POST /api/eval/conversations/{id}/messages` with `{"text"}`

The TMS sandbox gives every test NDR the same phone number. So in these test chats STOP blocks that shipment only. In live chats it blocks the phone number and closes the customer's other open chats too.

## Tests and accuracy
```
npm test                    # 197 tests, including lost responses, TMS outages, crashes and phone calls
npm run eval                # scores conversations by the final state of a fake TMS
npm run eval -- --faults    # same, with 10% errors and 30% of write responses lost
npm run eval -- --save      # also updates eval/last-report.json (the pushed one: rules only, no faults)
npm run smoke               # plays customers against a running app and the real sandbox
```
`npm run typecheck` and `npm run format` check the types and lay out the code. `npm run eval` scores the client's 300 samples if the pack is unzipped to `data/pack`. The pack is not in this repo.

Results with **local rules only, no LLM**, unless a row says otherwise:

| Set | First run | After fixes |
|---|---|---|
| Client pack, 300 | 297 (99.0%) | 300 |
| Our own set, 77 | 69 (89.6%) | 77 |
| Blind set, 80, written by a separate AI agent that had not seen the code | 71 (88.8%) | 80 |
| Second blind set, 100, written the same way, more slang and more opt-outs without the word STOP | 85 (85.0%); the first commit in this repo gives 82 | 100 |
| Third blind set, 100, written the same way | 89 (89.0%); 92 with Claude Sonnet 5.6 on | 100 |
| Fourth blind set, 100, written the same way | 82 (82.0%), measured before those fixes were committed; the commit before gives 80; 85 with Sonnet | 100 |
| Fifth set, 140, written by an outside reviewer | 128 (91.4%); 130 with Sonnet | 140 |
| **Sixth blind set, 100, written the same way as the first four** | **79 (79.0%); 88 with Claude Sonnet 5.6 on** | 100 |
| **Judge set, 205, written by outside judges without seeing the code** | **196 (95.6%); 198 (96.6%) with Sonnet** | 204 of the 204 kept in this repo |
| Probes, 41, written by reviewers to break the agent | kept as tests | 41 |

**Expect 88 to 97% on new customers with Sonnet on, and 79 to 96% with rules only. Not 100%.** The last column is on conversations we had already seen and fixed. The first runs on the two newest sets, in bold, are the honest numbers. The sixth is full of slang and half sentences, the judges' chats are plainer, and real customers will be somewhere between. The rules were written after reading the client pack, so its score says little about new phrasing.

Two things the sixth set taught us:
- **Adding wordings does not help with new customers.** The version before the last round of added phrases also scored 79 with rules only, and no chat ended differently. The gain on new phrasing comes from the model, so run it with a key.
- **The score is kinder than a reader.** It checks that the right parts are in an address, not that nothing else is. Reading the saved addresses by eye found four more with stray words. Those are fixed and tested, but the first-run numbers above do not count them.

First run on the sixth set, with Sonnet, by what the customer wanted:

| Wanted | Right | What went wrong |
|---|---|---|
| New delivery slot | 39 of 42 | 1 booked a day late, after the customer said yes to it; 2 got stuck on address questions |
| Address and more in one chat | 18 of 22 | 3 addresses saved with a wrong or missing part; 1 passed to a person for no reason |
| Online payment | 4 of 6 | **2 orders sent back although the customer wanted to pay online** |
| Return | 8 of 10 | 2 were asked to confirm once more than needed |
| STOP | 7 of 8 | 1 opted out at a complaint, one message before they asked for it |
| Abuse, discount demands, off-topic, asks for a person | 12 of 12 | |

So 6 of 100 ended with something wrong in the TMS. The two returns were the worst, because a return cannot be undone: while the agent asked "shall we send it back?", it ignored "can I pay online?" and took the next "ok, send the link" as a yes. Now any other wish at that question cancels the return, and a yes with words the agent cannot place is asked again. All of these are fixed and in the tests, so this set can no longer tell us how the agent does on new chats. The next measurement needs a new one.

The checks run on GitHub for every push (`.github/workflows/ci.yml`), but they have **never completed there**: the account's billing is locked, so every run so far stopped before it started. The numbers above come from a local machine.

## Cost per rescue
The console shows the measured cost. Rules answer most messages for free. On 100 conversations it had never seen, Claude Sonnet 5.6 at medium effort was called 63 times and cost ₹25.35: about ₹0.40 a call, ₹0.25 a conversation and ₹0.42 per rescued order. On the judges' plainer 204 conversations it was called 35 times: ₹14.53 in all, ₹0.14 per rescued order. WhatsApp fees are not included: set `CHANNEL_COST_INR`. A phone call costs about ₹4.50 for each started minute to an Indian mobile (Twilio's list price, December 2026) and is counted in the cost per rescue.

The default is Claude Sonnet 5.6 at medium effort; change it with `LLM_MODEL` and `LLM_EFFORT`, and update the two price settings with it. If you switch to Claude Opus 5.6, clear it with Dellivery's legal team first: Anthropic requires 30-day retention of requests for that model.

## Deploy
`render.yaml` sets up one small paid server with a disk on Render (about $7.25 a month when checked in December 2026). The free plan sleeps when idle and loses its database, so do not use it for judging.

1. Push this repo to GitHub.
2. In Render: New, Blueprint, pick the repo. It asks for `TMS_API_KEY` and `ANTHROPIC_API_KEY`.
3. When it is live, open `/healthz`. It should show `"eval_hooks":true` and `"llm":true`.
4. Copy `OPS_PASSWORD` from the service's environment settings and sign in at `/ops`.
5. Play six customers through it: `APP_URL=https://<your-app> npm run smoke`. This creates a sandbox key of its own.

The `Dockerfile` runs anywhere. It takes over a disk that belongs to root, then runs the app as an ordinary user. Mount a disk at `/data` to keep the chats.

The test hooks are open to anyone who has the URL, so set a spending limit on the Anthropic key.

## Requirements covered
| | Status | Where to look |
|---|---|---|
| M1 discovery note | Done | `docs/discovery.md` |
| M2 TMS integration: retries, limits, pagination, idempotency | Done | `src/tms/`, `src/agent/writeback.ts`, `test/tms.test.ts` |
| M3 conversation agent, four languages, one reminder | Done | `src/agent/`, `src/nlu/`, `test/agent.test.ts` |
| M4 write-back and timeline | Done | Timeline in `/ops`, `test/recovery.test.ts`, `test/outage.test.ts` |
| M5 ops console | Done | `/ops`, `test/console.test.ts`, `test/desk.test.ts`, `test/team.test.ts` |
| M6 safety: masking, no promises, STOP | Done | `src/nlu/mask.ts`, `src/agent/templates.ts`, `test/safety.test.ts`, `test/wordlists.test.ts`, `test/review.test.ts` |
| G1 eval harness, cost per rescue | Done | `eval/`, Performance in `/ops` |
| G2 settings per brand | Done | `config/brands.json`, Brand rules in `/ops` |
| Bonus: pincode check | Done | Before any address write, by the agent and the desk |
| Bonus: Hindi and Tamil script | Done | `src/agent/templates.ts` |
| Bonus: outbound voice call | Built, tested with a pretend phone. No real phone has rung yet | `src/voice/`, `test/calls.test.ts`, "Phone calls" above |

## Known limits
- One server only: SQLite and in-memory locks.
- About 7 bookings a minute per TMS key, or 4 if the address changes too: a new slot needs 4 calls, a payment link and a slot 6, an address and a slot 7, and the TMS allows 30 a minute. In a burst of 12 test conversations on one key, the slowest answer took 64 seconds; all 12 were right and the TMS never had to refuse a call.
- "Rescued" means booked, not delivered. The sandbox has no delivery result.
- The login limit counts tries per caller address. Behind a proxy set `TRUST_PROXY=1` (Render: automatic); without a proxy leave it at 0, or a caller could fake the address.
- Webhook registration needs a public URL and has not been tested against the real TMS. Polling covers it.
- Hindi and Tamil texts, in the chat and on the phone, have not been checked by native speakers.
- A phone call cannot tell a person from an answering machine. A machine presses no key, so the chat goes to the desk.
- Rules for automated calls in India (consent, caller numbers, do-not-disturb lists) have to be cleared with Dellivery's legal team before real customers are called.
- What you type in the console search travels in the web address, so a hosting provider may keep it in its access log.
- The console has one shared password. The name in the timeline is what the person typed at sign-in, so it helps the team but proves nothing. A real rollout needs personal accounts.
- Return freight avoided is an estimate: rescues times `RTO_COST_INR`.

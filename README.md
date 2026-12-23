# NDR rescue agent for Dellivery

When a cash-on-delivery parcel cannot be delivered, this agent chats with the customer in English, Hindi, Hinglish or Tamil, fixes the problem, and writes the result to Dellivery's transport system (TMS). The NDR desk watches every chat, takes over when a person is needed, and can fix the delivery itself.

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
- **Chats:** the ones that need a person come first, longest wait on top. Open one to read it, take over, or fix it: book a delivery, correct the address (with a pincode check), send a payment link, return the order, or opt the customer out. Each fix goes through the same safe write-back as the agent.
- **Not contacted:** every failed parcel without a chat, with search and filters. Starting a chat in quiet hours asks first.
- **Performance:** rescues, speed of first contact against the 30-minute promise, reply rate, time to resolve, cost per rescue and return freight avoided, split by reason, brand and language.
- **Brand rules:** tone, languages and allowed actions for each brand.
- Phone numbers are hidden until someone asks, and each look is written to the timeline. `/api/ops/export.csv` has no phones or addresses.

**Customer chat, `/c/<token>`:** works on a phone in all four languages. Tap replies cover the usual answers and are sent as ordinary text, so typing works the same way.

## How it works
```
TMS --poll / webhook--> orchestrator --> agent <--> customer chat (/c/<token>)
 ^                          |              |
 |                       reminders         +--> LLM (optional, masked text, labels only)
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
| Polling, outreach, reminders | `src/orchestrator.ts` |
| HTTP, test hooks, console API | `src/http/` |

**No double bookings.** The write and its idempotency key are saved before anything is sent. A lost response is retried with the same key. If the TMS stays down, the write waits in an outbox and the customer is told once it is saved. Before booking, the agent reads the shipment so it never overwrites the desk.

**Survives a crash.** Each customer message is saved as "not answered" until its reply is saved, and each write as "not told" until the chat knows the result. After a restart both are picked up again, without a second booking or a second message.

**Slow TMS.** A live customer waits at most about 12 seconds (`REPLY_CAP_SEC`), then hears "noted" and gets the result later. The test hooks wait up to 85 seconds instead, because they must answer after the write.

**No promises.** The LLM only labels a message. Replies come from fixed templates, and the console blocks desk messages that offer refunds, discounts or free delivery.

**Personal data.** Names, phones, emails, pincodes and address clauses are masked before the LLM sees a message. Addresses are parsed locally. Logs contain no message text. The app's own database does store chats and customer details, which the desk needs; TMS keys in it are encrypted.

## Test hooks
Set `EVAL_HOOKS=1`. They are open to anyone who has the URL, so leave them off in a real rollout.
- `POST /api/eval/conversations` with `{"awb", "tms_api_key"}`
- `POST /api/eval/conversations/{id}/messages` with `{"text"}`

The TMS sandbox gives every test NDR the same phone number. So in these test chats STOP blocks that shipment only. In live chats it blocks the phone number and closes the customer's other open chats too.

## Tests and accuracy
```
npm test                    # 71 tests, including lost responses, TMS outages and crashes
npm run eval                # scores conversations by the final state of a fake TMS
npm run eval -- --faults    # same, with 10% errors and 30% of write responses lost
npm run smoke               # plays customers against a running app and the real sandbox
```
`npm run eval` scores the client's 300 samples if the pack is unzipped to `data/pack`. The pack is not in this repo.

Results with **local rules only, no LLM**:

| Set | First run | After fixes |
|---|---|---|
| Client pack, 300 | 297 (99.0%) | 300 |
| Our own set, 77 | 69 (89.6%) | 77 |
| Blind set, 80, written by a separate AI agent that had not seen the code | 71 (88.8%) | 80 |
| Second blind set, 100, written the same way, more slang and more opt-outs without the word STOP | 85 (85.0%) | 100 |
| Third blind set, 100, written the same way | 89 (89.0%); 92 with Claude Sonnet 5.6 on | 100 |

**Expect about 90% on new customers, not 100%.** That is the first-run score on the newest set: 89 with rules only, 92 with the LLM on. With 100 conversations the true figure could be about 6 points either way. The last column is on conversations we had already seen and fixed. The rules were written after reading the client pack, so its score says little about new phrasing.

## Cost per rescue
The console shows the measured cost. Rules answer most messages for free. One full eval run with Claude Sonnet 5.6 at medium effort (all five sets, 657 conversations) made 35 calls and cost ₹13.43: about ₹0.38 a call and ₹0.06 per rescue. All 657 ended correctly, but we had already seen and fixed those conversations, so this shows that the LLM path works, not how accurate it is on new ones. WhatsApp fees are not included: set `CHANNEL_COST_INR`.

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
| M4 write-back and timeline | Done | Timeline in `/ops`, `test/recovery.test.ts` |
| M5 ops console | Done | `/ops`, `test/console.test.ts` |
| M6 safety: masking, no promises, STOP | Done | `src/nlu/llm.ts`, `src/agent/templates.ts`, `test/safety.test.ts` |
| G1 eval harness, cost per rescue | Done | `eval/`, Performance in `/ops` |
| G2 settings per brand | Done | `config/brands.json`, Brand rules in `/ops` |
| Bonus: pincode check | Done | Before any address write, by the agent and the desk |
| Bonus: Hindi and Tamil script | Done | `src/agent/templates.ts` |
| Bonus: outbound voice call | Not built | |

## Known limits
- One server only: SQLite and in-memory locks.
- About 7 bookings a minute per TMS key: each needs at least 4 calls and the TMS allows 30 a minute. In a burst of 12 test conversations on one key, the last answers took about 60 seconds.
- "Rescued" means booked, not delivered. The sandbox has no delivery result.
- Webhook registration needs a public URL and has not been tested against the real TMS. Polling covers it.
- Hindi and Tamil replies have not been checked by native speakers.
- Console access is one shared password, so the timeline shows that the desk acted, not who.
- Return freight avoided is an estimate: rescues times `RTO_COST_INR`.

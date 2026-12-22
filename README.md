# NDR rescue agent for Dellivery

When a cash-on-delivery parcel cannot be delivered, this agent chats with the customer in English, Hindi, Hinglish or Tamil, fixes the problem, and writes the result to Dellivery's transport system (TMS). The NDR desk watches every chat and can take over.

[Discovery note](docs/discovery.md) · [Walkthrough prep](docs/walkthrough.md)

## Run it
Needs Node 24 or newer. There is no build step.

```
npm install
npm run mock-tms                                  # terminal 1: a fake TMS that fails on purpose
```
Then copy `.env.example` to `.env`, set `TMS_BASE_URL=http://127.0.0.1:8090`, `TMS_API_KEY=demo`, `AUTO_OUTREACH=1` and `OPS_PASSWORD`, and:
```
npm run dev                                       # terminal 2: http://localhost:8080/ops
```
For the real sandbox, leave `TMS_BASE_URL` alone and create a key with `POST /v1/sandbox/tenants`. The first sync of 2,000 events takes about two minutes because of the TMS rate limit.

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

**No promises.** The LLM only labels a message. Replies come from fixed templates, and the console blocks desk messages that offer refunds, discounts or free delivery.

**Personal data.** Names, phones, emails, pincodes and address clauses are masked before the LLM sees a message. Addresses are parsed locally. Logs contain no message text. The app's own database does store chats and customer details, which the desk needs; TMS keys in it are encrypted.

## Test hooks
Set `EVAL_HOOKS=1`. They are open to anyone who has the URL, so leave them off in a real rollout.
- `POST /api/eval/conversations` with `{"awb", "tms_api_key"}`
- `POST /api/eval/conversations/{id}/messages` with `{"text"}`

The TMS sandbox gives every test NDR the same phone number. So in these test chats STOP blocks that shipment only. In live chats it blocks the phone number.

## Tests and accuracy
```
npm test                    # 31 tests, including lost responses and TMS outages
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

**Expect about 89% on new customers, not 100%.** The last column is on conversations we had already seen and fixed. The rules were written after reading the client pack, so its score says little about new phrasing.

## Cost per rescue
The console shows the measured cost. Rules answer most messages for free; in our own and blind sets, 8 of 319 messages would go to the LLM.

The LLM path is tested with a stub only, because no API key was available. As an estimate, at $4 and $20 per million tokens, ₹90 to the dollar, 900 tokens in and 250 out, one call costs about ₹0.8. Even if every message used the LLM and only a third of chats were rescued, that is about ₹5 per rescue, below the ₹10 limit. WhatsApp fees are not included: set `CHANNEL_COST_INR`.

The default model, Claude Opus 5.6, requires the provider to keep requests for 30 days. Clear that with Dellivery's legal team, or set `LLM_MODEL`.

## Deploy
`Dockerfile` works anywhere. `render.yaml` is a Render blueprint: connect the repo, then fill in `TMS_API_KEY` and, if you want the LLM, `ANTHROPIC_API_KEY`. The free plan sleeps when idle and loses its database on restart, so use a paid plan with the disk before anyone tests it.

## Requirements covered
| | |
|---|---|
| M1 to M6 | Done |
| G1 eval harness, cost per rescue | Done, cost with the LLM is an estimate until a key is set |
| G2 settings per brand | Done, in `config/brands.json` and the console |
| Bonus: pincode check | Done, before any address write |
| Bonus: Hindi and Tamil script | Done |
| Bonus: outbound voice call | Not built |

## Known limits
- One server only: SQLite and in-memory locks.
- "Rescued" means booked, not delivered. The sandbox has no delivery result.
- Webhook registration needs a public URL and has not been tested against the real TMS. Polling covers it.
- Hindi and Tamil replies have not been checked by native speakers.
- Console access is one shared password.

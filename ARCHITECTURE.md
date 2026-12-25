# Architecture

The agent reads failed deliveries from Dellivery's transport system (TMS), agrees a fix with the customer in a chat, and writes that fix back to the TMS. The NDR desk watches every chat in a console and can take over. How to run it is in the [README](README.md); why it is scoped this way is in the [discovery note](docs/discovery.md).

- [Diagram](#diagram)
- [From a message to a booking](#from-a-message-to-a-booking)
- [Writing to the TMS safely](#writing-to-the-tms-safely)
- [Data model](#data-model)
- [Trade-offs](#trade-offs)
- [When something fails](#when-something-fails)
- [What would change at 10 times the volume](#what-would-change-at-10-times-the-volume)

## Diagram
One Node 24 process and one SQLite file. Node runs the TypeScript directly, so there is no build step. The two web pages are plain HTML, CSS and JavaScript.

![Browsers and phone service on top, the app in the middle, the AI model and the TMS below](docs/images/diagram-architecture.png)

<sub>[Mermaid source](docs/diagrams/architecture.mmd)</sub>

| Part | Job | Code |
|---|---|---|
| Web routes | Customer chat, console, test hooks, TMS webhook | `src/http/` |
| Orchestrator | Timed loops: read the TMS, contact customers, remind, retry | `src/orchestrator.ts` |
| Conversation engine | Decides the next step of one chat | `src/agent/engine.ts` |
| Understanding | Dates, addresses and wishes in four languages; masking; the AI model | `src/nlu/` |
| Fixed replies | Every sentence the agent can say | `src/agent/templates.ts` |
| Write-back | The only path that changes a shipment in the TMS | `src/agent/writeback.ts` |
| TMS client | Retries, rate limit, pagination | `src/tms/` |
| Phone calls | Optional call by Twilio, answered with keys | `src/voice/` |

## From a message to a booking
1. The message is saved as "not answered" before anything else happens.
2. STOP is checked first. It works in every state.
3. Local rules look for a day, a time, an address, a wish, and a yes or no.
4. If the rules are unsure and a key is set, Claude labels the message. It sees masked text only and returns labels, never a reply.
5. The engine asks for one missing thing at a time, then repeats everything back.
6. Only a yes to that summary leads to a write.
7. The new chat state, the reply and "answered" are saved in one transaction.

[Flowchart of these steps](docs/images/diagram-message.png) · [States of a chat](docs/images/diagram-states.png)

## Writing to the TMS safely
The sandbox sometimes saves a write and then loses the answer. Sending it again blindly would book the parcel twice, and couriers penalise that.

1. **Save first.** The decision and its idempotency key go into `writes` before anything is sent. A crash or a lost answer is retried with the same key.
2. **The key counts revisions.** It is built from the failure id, the action, a revision number and a hash of the content. Without the number, evening → morning → evening would reuse the first key, and the TMS would stay on morning.
3. **Read before writing.** Except for an opt-out, the shipment is read first. If somebody else has booked it, or it is already going back, nothing is overwritten and the desk decides.
4. **One at a time.** A lock per shipment covers the agent, the desk and the outbox.
5. **Only the last decision counts.** If the customer changes their mind during an outage, the older write is marked `replaced` and is not retried.
6. **A slow TMS does not block the chat.** After 12 seconds the customer hears "noted". The outbox finishes the write and the chat then tells them.

[Flowchart of a safe write](docs/images/diagram-saving.png)

**Rate limit.** The TMS allows 30 calls a minute per key. We send at most 28 in 62.5 seconds. Confirmed writes go first, then calls a customer is waiting for, then background reading, which may use only 19 of the 28. A 429 pauses every call on that key.

**Retries.** Up to 7 attempts, 8 seconds each, with growing random pauses. Timeouts, 5xx, 408, 429 and cut-off answers are retried. Any other 4xx is a final answer.

**Reading failures.** The app reads the newest pages every 60 seconds and the whole list about every 30 minutes. It reads from the last page back, because a booked parcel leaves the list and moves the others forward. The webhook is only a hint: the app reads the failure again itself.

## Data model
![The eight main tables and how they are linked](docs/images/diagram-database.png)

<sub>[Mermaid source](docs/diagrams/database.mmd) · Schema: `src/db.ts`</sub>

| Table | One row is | Worth knowing |
|---|---|---|
| `tenants` | One TMS key | Encrypted (AES-256-GCM). Everything else points to its hash |
| `shipments` | One failed parcel | Key: tenant and AWB. `outreach` says whether the customer was contacted, skipped or blocked |
| `conversations` | One chat | `state` holds the draft and the last question as JSON. `token` is the customer's private link |
| `messages` | One chat message | `handled = 0` until it is answered, so a restart can pick it up |
| `writes` | One decision for the TMS | The outbox. `idem_key` is unique. `told = 0` until the chat knows the result |
| `events` | One step in the timeline | The app only ever adds to it. The console timeline is read from here |
| `calls` | One phone call | A unique index stops two calls ringing the same phone at once |
| `opt_outs` | One blocked phone number | Stored as a keyed hash, not as a number |

`brand_config`, `sessions` and `settings` stand alone. Links between tables are kept by the code, not by foreign keys. Chats and customer details are stored unencrypted, because the desk needs them.

## Trade-offs
| Decision | Why | What it costs |
|---|---|---|
| The AI model only labels messages; replies are fixed templates | A model can be talked into a discount. A template cannot | Replies sound less natural |
| Local rules first, model second | Most replies are "kal shaam" or "yes": free, instant, and they work when the model is down | Long word lists that are hard to maintain and were tuned on our test chats. On the hardest unseen chats, rules alone got 79 of 100 right, with the model 88 |
| Every booking and return needs a yes to a summary | A return cannot be undone, and a wrong day costs a courier trip | One more message. A quick "ok" to a wrong summary still gets through |
| Read the shipment before each write | Never overwrite the desk | A new slot takes 4 of the 30 calls a minute, so about 7 bookings a minute |
| SQLite inside the app | State, reply and outbox are saved in one transaction, with no second service to run | One server only |
| Locks and rate limit in memory | Simple and fast | Also one server only |
| Polling is the source of truth | The TMS team said the webhook drops events | Up to a minute of delay, and part of the call budget |
| Phone calls take keys, not speech | Speech in four languages is a second way to misread people | An address cannot be corrected by phone |
| One shared console password | Enough for a pilot desk | The name in the timeline is what the person typed. A rollout needs accounts |
| Test hooks without a login | The automated tests need them; the caller brings their own TMS key | Must be off in a real rollout (`EVAL_HOOKS=0`) |

## When something fails
| Failure | What happens |
|---|---|
| The TMS saves a write but the answer is lost | Retried with the same key; the TMS recognises it |
| The TMS is down | The customer hears "noted", and the outbox keeps trying. After 6 hours the desk takes over |
| The app crashes or restarts | Unanswered messages and unfinished writes are picked up again. This needs the disk to survive, which it does not on Render's free plan |
| The AI model is down or gives an unusable answer | The rules' reading is used |
| The agent does not understand four times | The chat goes to the desk |
| The customer changes a booked slot more than four times | The chat goes to the desk |

**Known weak spot.** The city is taken from the pincode. A customer who gives a pincode from another city, and says yes to the summary, moves the parcel there. The TMS accepts it, and the desk is not warned.

## What would change at 10 times the volume
1. **The TMS limit comes first.** Ask for a higher limit or a bulk call.
2. **Then SQLite.** Move to Postgres, with the locks in the database and a shared rate limiter, so that several servers can run.
3. **Then proof.** Take a "delivered" event from the TMS and keep a control group. Today "rescued" means booked, not delivered.

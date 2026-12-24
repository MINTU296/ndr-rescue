# NDR rescue agent for Dellivery

When a cash-on-delivery parcel cannot be delivered, this agent chats with the customer in English, Hindi, Hinglish or Tamil, fixes the problem, and writes the result to Dellivery's transport system (TMS). If nobody answers the chat, the desk can have it phone the customer. The NDR desk watches every chat, takes over when a person is needed, and can fix the delivery itself. ("NDR" is a non-delivery report: one failed delivery.)

There is no real WhatsApp behind it. The chat page stands in for it, so in a demo you open the customer's chat link yourself.

![The desk console: chats on the left, one chat in the middle, the shipment and the fixes on the right](docs/images/chats.png)

*All pictures show made-up customers on the fake TMS.*

- **Set up and use:** [Quick start](#quick-start) · [Log in](#log-in) · [How to use it](#how-to-use-it) · [Phone calls](#phone-calls) · [Deploy](#deploy)
- **How it is built:** [Architecture](#architecture) · [Workflows](#workflows) · [Safety rules](#safety-rules) · [Test hooks](#test-hooks)
- **Results:** [Tests and accuracy](#tests-and-accuracy) · [Cost per rescue](#cost-per-rescue) · [Requirements covered](#requirements-covered) · [Known limits](#known-limits)
- **More:** [Discovery note](docs/discovery.md) · [Walkthrough prep](docs/walkthrough.md)

## Quick start
You need [Node](https://nodejs.org) 24 or newer (`node --version`). There is no build step, and no account or key is needed for this local version.

**1. Get the code and install it.**
```
git clone https://github.com/MINTU296/ndr-rescue.git
cd ndr-rescue
npm install
```

**2. Start the fake TMS** and leave it running. It has five failed deliveries, and it fails on purpose now and then.
```
npm run mock-tms
```

**3. Make your settings file.** In a second terminal, in the same folder, copy `.env.example` to `.env` (in the Windows Command Prompt, write `copy` instead of `cp`):
```
cp .env.example .env
```
Open `.env` and set these four lines. Choose the last two yourself:
```
TMS_BASE_URL=http://127.0.0.1:8090
TMS_API_KEY=demo
OPS_PASSWORD=<the password you want to sign in with>
APP_SECRET=<any long random text>
```

**4. Start the app.**
```
npm run dev
```

**5. Open http://localhost:8080/ops** and [log in](#log-in).

The agent messages nobody until you start a chat or turn on automatic outreach.

| Optional | What to do |
|---|---|
| AI model for unclear messages | Set `ANTHROPIC_API_KEY`. Without it the agent runs on local rules only |
| Dellivery's real sandbox instead of the fake TMS | Leave `TMS_BASE_URL` as it is in `.env.example`, and create a key with `POST /v1/sandbox/tenants`. The first sync of 2,000 events takes about two minutes because of the TMS rate limit |
| Phone calls in the browser | See [Phone calls](#phone-calls) |

Every setting is explained in `.env.example`. After a change in `.env`, stop the app with Ctrl+C and start it again.

## Log in
<img src="docs/images/sign-in.png" width="380" alt="The sign-in page with a name and a password field">

1. Open `/ops`: http://localhost:8080/ops on your computer, or `https://<your-app>/ops` once it is deployed.
2. **Your name:** there are no user names to look up. Type your own name; the others on the desk see it on the chats you take.
3. **Password:** the value of `OPS_PASSWORD`. Everyone on the desk uses the same one.

| Where the app runs | Where the password is |
|---|---|
| Your computer | `OPS_PASSWORD` in `.env`. If that line is empty, the app makes one up at each start and prints it once in the terminal |
| Render | Made by Render. Open the service, then Environment, and reveal `OPS_PASSWORD` |

Never put the password in this repo. Send it to judges or colleagues privately.

- **"Wrong password."** Check `OPS_PASSWORD`, and restart the app if you have just changed it. A new password signs everybody out.
- **"Too many attempts."** Wait a minute. Ten wrong tries a minute are allowed.
- You stay signed in for a day. **Sign out** is at the bottom left.
- Customers never log in. They only open their chat link.

## How to use it
Go through it once with the fake TMS, in this order.

### 1. Contact customers
Open **Not contacted**. It lists every failed parcel without a chat.

![The page Not contacted, with a Start chat button on every row](docs/images/not-contacted.png)

- **Start chat** contacts one customer. At night, in quiet hours (21:00 to 9:00), it asks first.
- **Turn on automatic outreach** lets the agent contact everyone in the list, newest failure first, but not in quiet hours. With the real sandbox that is up to 2,000 chats. `AUTO_OUTREACH` in `.env` only sets the starting value; after that this button decides.
- Parcels that are already booked, returned or opted out in the TMS are skipped, with the reason.
- **History** shows what the TMS recorded for a parcel next to what happened in this console.

### 2. Be the customer
In **Chats**, open the chat (it is under "With agent") and press **Open** next to "Chat" on the right. This is the page the customer sees, `/c/<token>`. **Copy link** gives you the address, for a phone or a second browser.

| Hinglish: how to pay | The agent asks before it saves | Tamil: a new address |
|---|---|---|
| <img src="docs/images/customer-start.png" width="250" alt="First message in Hinglish with two tap replies"> | <img src="docs/images/customer-confirm.png" width="250" alt="Summary of the online payment with Yes and No buttons"> | <img src="docs/images/customer-tamil.png" width="250" alt="Tamil chat with a corrected address to confirm"> |

Type like a customer, or use the tap replies. Things to try:

| Write | What happens |
|---|---|
| `kal shaam bhej do`, then `haan` | Books tomorrow evening |
| `tomorrow`, then `morning`, then `no, evening`, then `yes` | The change of mind counts; nothing is saved before the yes |
| `Flat 302, Shanti Apartments, 12th Main, near SBI ATM, 560038`, then `yes` | Corrects the address, then asks for a day |
| `can I pay online?`, then `yes` | Sends a payment link instead of cash |
| `cancel it, I don't want it`, then `yes` | Returns the order to the seller |
| `can I talk to a person?` | The chat goes to the desk, under "Needs you" |
| `give me 10% off` | Refuses politely and carries on |
| `STOP` | No more messages, on this phone number. This cannot be undone |

### 3. Help the customers who need a person
**Chats** opens with **Needs you**: the customers waiting for a person, longest wait on top. The other views are **With agent**, **Finished** and **All**. Search by name, AWB or phone number (its last digits are enough).

Press **Take over** to write to the customer yourself. The agent stays silent until you press **Give back to agent**.

![A chat after Take over, with the form to book a delivery open](docs/images/take-over.png)

- **Fix it yourself**, on the right, saves straight to the TMS and tells the customer: book a delivery, correct the address (with a pincode check), switch to online payment, return the order, or stop all messages (this cannot be undone, the TMS has no call for it). You can use it without taking over. Each fix goes through the same safe write-back as the agent. If somebody has booked another slot in the TMS meanwhile, the console shows that slot and asks before replacing it.
- **Several people:** a chat shows who has it, and nobody else can write in it without taking it over first. A chat you took over stays yours, also after you book a delivery in it, until you give it back. "Only chats I took over" shows yours.
- **Waiting time** stops when the desk replies and starts again with the customer's next message.
- **Alerts:** a new customer waiting for a person gives a sound and a notice. You can turn that off at the bottom left.
- **Show number:** phone numbers are hidden until someone asks, and each look is written to the timeline.
- **Call the customer** works once [phone calls](#phone-calls) are set up.

### 4. Check what happened
The **Timeline** at the bottom right of a chat lists every step and who did it. **See what the TMS recorded** puts the TMS next to it:

![History of one parcel: the TMS entries on top, the console's own steps below](docs/images/history.png)

### 5. Watch the results
**Performance** shows rescues, speed of first contact against the 30-minute promise (parcels still waiting count as late), reply rate, time to resolve, cost per rescue and return freight avoided, split by reason, brand and language. A rescued parcel that fails again no longer counts as rescued.

![The Performance page with the pilot targets](docs/images/performance.png)

*The cost is ₹0.00 here because the pictures were taken without the AI model. Measured costs are under [Cost per rescue](#cost-per-rescue).*

### 6. Set the rules for each brand
**Brand rules** sets the tone, the languages and what the agent may do. The agent does not offer what a brand does not allow, not even as a tap reply. A change counts from its next message.

![The Brand rules page with tone, languages and allowed actions for each brand](docs/images/brand-rules.png)

### 7. Export
**Download as CSV** in Chats, under "Filters", gives the chats without phones or addresses.

## Architecture
One Node server with one SQLite file (the large box). The browsers, the phone service, the AI model and the TMS are outside. The TMS can also send a webhook to the web routes; it is only a hint, and the app then reads the failure again itself.

```mermaid
%%{init: {"flowchart": {"nodeSpacing": 28, "rankSpacing": 32, "padding": 10, "wrappingWidth": 300}}}%%
flowchart TB
  CU["<b>Customer</b><br/>chat page"]
  DESK["<b>NDR desk</b><br/>console /ops"]
  TW["<b>Twilio</b><br/>optional"]
  TMS["<b>Dellivery TMS</b>"]
  LLM["<b>Claude Sonnet 5.6</b><br/>optional"]

  subgraph APP[" "]
    HTTP["<b>Web routes</b><br/>src/http"]
    VOICE["<b>Phone calls</b><br/>src/voice"]
    ORCH["<b>Orchestrator</b><br/>polls, contacts, reminds"]
    ENG["<b>Conversation engine</b><br/>src/agent/engine.ts"]
    NLU["<b>Understanding</b><br/>src/nlu"]
    TPL["<b>Fixed replies</b><br/>templates.ts"]
    DB[("<b>SQLite</b>")]
    WB["<b>Safe write-back</b><br/>keys and outbox"]
    TC["<b>TMS client</b><br/>src/tms"]
  end

  CU <--> HTTP
  DESK <--> HTTP
  TW <--> VOICE
  HTTP --> ENG
  VOICE --> ENG
  ORCH --> ENG
  ORCH --> TC
  ENG --> NLU
  ENG --> TPL
  ENG --> DB
  ENG --> WB
  WB --> TC
  NLU -. "masked text" .-> LLM
  TC <--> TMS
```

| Part | Where |
|---|---|
| Start-up, and picking up unanswered messages after a crash | `src/server.ts` |
| Polling, outreach, reminders | `src/orchestrator.ts` |
| Conversation logic | `src/agent/engine.ts` |
| Every sentence the agent can say | `src/agent/templates.ts` |
| Idempotent write-back and outbox | `src/agent/writeback.ts` |
| Understanding: dates, addresses, intents, masking, LLM | `src/nlu/` |
| TMS client: retries, rate limit, pagination | `src/tms/` |
| Phone calls: steps, spoken lines, Twilio | `src/voice/` |
| HTTP, test hooks, console API, metrics | `src/http/` |
| Console and customer chat pages | `public/` |
| Tone, languages and allowed actions per brand | `config/brands.json` |
| Fake TMS and pretend phone | `mock/` |
| Tests, and scored conversations | `test/`, `eval/` |

What the database keeps:

```mermaid
erDiagram
  tenants ||--o{ shipments : "has failed parcels"
  tenants ||--o{ opt_outs : "must not contact"
  shipments ||--o{ conversations : "is discussed in"
  shipments ||--o{ events : "timeline"
  conversations ||--o{ messages : "contains"
  conversations ||--o{ calls : "is phoned about"
  conversations ||--o{ writes : "decides"
  tenants {
    text key_hash PK
    text key_enc "TMS key, encrypted"
  }
  shipments {
    text awb PK
    text reason "why it failed"
    text outreach "pending, contacted, skipped, suppressed"
  }
  conversations {
    text id PK
    text token "customer's link"
    text status
    text state "draft and last question"
    text needs_ops "why a person is needed"
  }
  messages {
    int id PK
    text role "customer, agent, ops"
    int handled "0 until answered"
  }
  writes {
    int id PK
    text action "slot, address, payment, return, opt-out"
    text idem_key "same for every retry"
    text status "pending, done, rejected, replaced"
    int told "0 until the chat knows"
  }
  calls {
    text id PK
    text step
    text result
  }
  events {
    int id PK
    text type
    text detail
  }
  opt_outs {
    text phone_hash PK
  }
```

Three more tables stand alone: `brand_config`, `sessions` and `settings`.

## Workflows

### From a failed delivery to a new one
```mermaid
sequenceDiagram
  autonumber
  participant T as TMS
  participant A as Agent
  participant C as Customer
  participant D as NDR desk
  T->>A: Failed delivery (read every 60 seconds, or webhook)
  A->>T: Read the shipment
  Note over A: Stop here if the customer opted out,<br/>or the parcel is booked or going back
  A->>C: What went wrong, and what would you like?
  C->>A: "kal shaam bhej do"
  A->>C: Friday, 25 Dec, evening. Is this correct?
  C->>A: "haan"
  A->>A: Save the decision and its key
  A->>T: Read the shipment again
  A->>T: Book the slot, with the key
  alt the TMS saves it
    T-->>A: Saved
    A->>C: Your delivery is booked
  else the TMS is slow or down
    A->>C: Noted, I will message you once it is confirmed
    A->>T: Try again from the outbox, same key
    T-->>A: Saved
    A->>C: Your delivery is booked
  end
  opt at any point, when a person is needed
    A->>D: The chat moves to "Needs you", with the reason
    D->>C: Takes over and writes, or books it directly
  end
```

A new slot takes four TMS calls: read the failure, read the shipment twice, and book.

### What happens to one customer message
```mermaid
%%{init: {"flowchart": {"nodeSpacing": 28, "rankSpacing": 32, "padding": 10, "wrappingWidth": 300}}}%%
flowchart TD
  M["Message saved as <i>not answered</i>"] --> S{{"Does it say STOP?"}}
  S -- yes --> OPT["Opt out in the TMS, no more messages"]
  S -- no --> H{{"Has the desk taken over?"}}
  H -- yes --> Q["Agent stays silent"]
  H -- no --> R["Local rules find the address, day,<br/>time, wish, yes or no"]
  R --> K{{"Are the rules sure?"}}
  K -- no --> L["Hide personal data,<br/>then Claude labels the rest"]
  K -- yes --> P{{"Is a person needed?"}}
  L --> P
  P -- yes --> OPS["To the desk, with the reason"]
  P -- no --> ADD["Answer questions, note what is new"]
  ADD --> Y{{"A yes to the summary, nothing changed?"}}
  Y -- yes --> W["Safe write-back to the TMS"]
  Y -- no --> F{{"Is something missing or impossible?"}}
  F -- yes --> ASK["Ask one question"]
  F -- no --> SUM["Show the summary, ask for a yes"]
```

The agent books, changes and returns nothing without a yes to a summary. Only STOP works at once.

### Saving safely in the TMS
```mermaid
%%{init: {"flowchart": {"nodeSpacing": 28, "rankSpacing": 32, "padding": 10, "wrappingWidth": 300}}}%%
flowchart TD
  A["Customer says yes,<br/>or the desk presses a button"] --> B["Save the decision and its key<br/>before anything is sent"]
  B --> C{{"Is there a newer decision?"}}
  C -- yes --> X["Drop this one"]
  C -- no --> E{{"Read the shipment:<br/>what does the TMS have?"}}
  E -- "exactly this" --> OK["Done, tell the customer"]
  E -- "not booked yet" --> G["Send it, always with the same key"]
  E -- "somebody else's<br/>booking or a return" --> DESK["To the desk,<br/>nothing overwritten"]
  G -- saved --> OK
  G -- refused --> DESK
  G -- "no answer" --> J{{"12 seconds over?"}}
  J -- "no" --> G
  J -- yes --> N["Tell the customer: noted.<br/>Outbox tries every 30 seconds"]
  N -- "next try" --> C
  N -- "6 hours over" --> DESK
```

### When the customer does not answer
```mermaid
%%{init: {"flowchart": {"nodeSpacing": 28, "rankSpacing": 32, "padding": 10, "wrappingWidth": 300}}}%%
flowchart TD
  F["First message"] -- "45 minutes" --> R["One reminder"]
  R -- "45 minutes" --> Q{{"Automatic calls on? (AUTO_CALLS)"}}
  Q -- "no, the default" --> D["NDR desk"]
  Q -- yes --> C["One phone call"]
  D -- "Call the customer" --> C
  C -- "3, or no answer" --> D
  C -- "1, then confirm" --> B["Delivery booked"]
  C -- "2, then confirm" --> RT["Order returned"]
  C -- "9" --> O["Opted out"]
```

Reminders and automatic calls wait during quiet hours. If the customer answers at any point, the chat simply goes on.

### The states of a chat
```mermaid
stateDiagram-v2
  state "With agent" as active
  state "Saving to TMS" as waiting
  state "Needs you" as needs
  state "With the desk" as human
  state "Resolved" as resolved
  state "Opted out" as out
  state "Closed" as closed
  [*] --> active: first message
  active --> waiting: TMS is slow
  waiting --> resolved: outbox saved it
  waiting --> needs: refused
  active --> resolved: saved in the TMS
  active --> needs: person needed
  needs --> resolved: agent books it after all
  needs --> human: Take over
  human --> active: Give back
  human --> resolved: Give back, if booked
  resolved --> needs: asks for a person
  active --> closed: abuse, or failed again
  closed --> active: useful reply
  active --> out: STOP
```

| In the console | In the code | Meaning |
|---|---|---|
| With agent | `active` | The agent is talking to the customer, or waiting for an answer |
| Saving to TMS | `waiting_tms` | Confirmed by the customer, the TMS has not answered yet. If the customer changes the plan now, the chat goes back to "With agent" |
| Needs you | `needs_ops` | A person is needed: the customer asked for one, never answered, or the TMS refused something or did not answer for 6 hours. The agent still helps until somebody takes over |
| With the desk | `human` | Somebody took over; the agent is silent |
| Resolved | `resolved` | A delivery or a return is saved. A customer who wants another slot stays here until the new one is confirmed |
| Opted out | `opted_out` | STOP. It works in every state, and nobody can write to this customer again |
| Closed | `closed` | Ended politely after abuse, or replaced by a new chat because the parcel failed again |

The desk can take over any chat except one that has opted out.

## Safety rules
**No double bookings.** The write and its idempotency key are saved the moment the customer confirms, before anything is sent. A lost response is retried with the same key. If the TMS stays down, the write waits in an outbox and the customer is told once it is saved. If the customer changes their mind meanwhile, only the last decision is sent, and the customer is told about that one only. A customer can change a booked slot four times, then a person takes over. A booking confirmed before STOP is still saved, without another message. After 6 hours without an answer the desk takes over and is told to check the TMS. A slot is not booked if its time has passed or the new address was refused. Before every write except an opt-out the agent reads the shipment, so it never overwrites the desk and never changes an order that is already going back. The desk itself can replace a booking, but only the exact one it was shown.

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
1. Start the pretend phone in a third terminal and leave it running:
   ```
   npm run mock-phone
   ```
2. It prints six lines. Put them in `.env` in place of the empty ones with the same names, and restart the app.
3. Open http://127.0.0.1:8091. This page is the phone.
4. In `/ops`, open a chat that is not finished, press **Call the customer**, then **Call now**.
5. On the phone page press **Pick up**, then the keys. The booking shows in the chat and in its timeline.

| It rings | The call, here in Hindi |
|---|---|
| <img src="docs/images/phone-ringing.png" width="250" alt="The pretend phone ringing, with Pick up and Do not answer"> | <img src="docs/images/phone-answered.png" width="250" alt="The pretend phone during a call, with the spoken words and the keypad"> |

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
4. Copy `OPS_PASSWORD` from the service's environment settings and sign in at `/ops`, as under [Log in](#log-in).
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

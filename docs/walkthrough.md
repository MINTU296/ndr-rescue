# Walkthrough prep

## Demo order (about 7 minutes)
1. `/ops`: open the chat that has waited longest under "Needs you". Take over, then use "Fix it yourself" to book a delivery.
2. "Not contacted": start a chat, then open its link on a phone. Book in Hinglish by typing or tapping, and change your mind before confirming.
3. In the console, show the timeline: understood, confirmed, TMS retry with the same key, saved.
4. Phone call: with `npm run mock-phone` running, press "Call the customer" in a chat, pick up in the browser, press 1, 2, 3 and then 1. The booking shows in the timeline and in the chat.
5. Take over a chat and type "10% off". It is blocked.
6. `npm run eval -- --faults`: every conversation still ends right with 30% of write responses lost.
7. "Performance": contact within 30 minutes, cost per rescue, freight avoided, and which reasons go to the desk. Say that rescued means booked, not delivered.

## Role-play: explaining a wrong reschedule to Ritu
Say what happened, the effect, the cause, the fix, in that order. Example:

> "Ritu, one customer was booked for Thursday and wanted Friday. The courier made a wasted trip. Fatima's team has called the customer, said sorry, and booked Friday evening; nobody offered money. If the courier charges us for the empty trip, that cost is ours, not the brand's, and I will bring you the amount. The timeline shows what happened: the customer wrote 'not Thursday, Friday', our agent read Thursday, asked 'Thursday evening, correct?', and the customer replied 'ok'. So we did confirm, but our reading was wrong and we relied on a quick 'ok'. I have fixed that rule and added the sentence to our tests. I am now checking every booking this week where the customer named two days, and you will have that count today."

Do not blame the customer for saying "ok". Do not say "the AI made a mistake". Open the timeline and show it. If she asks whether it can happen again: yes, about one new customer in ten is misread at first; the confirmation catches most of those, and 50 chats read by hand each day catch the rest.

**If she asks about the courier penalty:** it is for the *same parcel booked twice*. This was one booking on the wrong day, so check with Karan whether a penalty applies at all before promising an answer.

**If she asks "can it double-book?"** Every write has a key saved before it is sent, so a retry is recognised by the TMS. Before booking we read the shipment, so we do not book over the desk. A customer can change a confirmed slot once, and that replaces the date in the TMS; after that a person handles it.

## Likely questions
**Why not let the LLM run the whole chat?** Three rules here are absolute: no promises, no addresses to third parties, no double booking. Code can guarantee those. A prompt can only make them likely.

**Why rules first?** Most replies are "kal shaam" or "yes". Rules answer those free, instantly, and when the LLM is down.

**What did you leave out?** Real WhatsApp, calls that understand speech, and proving RTO reduction. WhatsApp needs business approval. Our phone call takes keys only, on purpose: speech in four languages is a second way to misread people. Proving fewer returns needs a delivered event and a control group.

**Does the phone call work on a real phone?** Not shown yet, unless you have set up Twilio before this meeting. It runs against our own stand-in, which signs its requests and refuses wrong ones as Twilio does. To show it: `npm run mock-phone`, open a chat in `/ops`, press "Call the customer", and pick up in the browser. It helps the customers who read no messages, and it costs about ₹4.50 a started minute, so it comes after the chat and the reminder, once.

**18% fail but 31% come back. How?** Those cannot share the same base. We ask Ritu before week 1 and measure both until then. See the discovery note.

**What does the accuracy number mean?** Look at the first run on chats the code had never seen, in the README, not at the 100% on chats we already fixed. Returns and opt-outs matter most, because those cannot be undone.

**What breaks at 10 times the volume?** The TMS limit first: 30 calls a minute, and each rescue uses about 3 to 5. Ask for a higher limit or a bulk endpoint. Then SQLite, which allows one server only; move to Postgres.

## Week 1 of a real rollout
| Measure | Why | Act when |
|---|---|---|
| Wrong write-backs, from 50 chats read by hand each day | Trust. One wrong booking costs more than ten missed ones | any pattern, or above 2% |
| Double bookings in TMS timelines | Courier penalties | any |
| Messages after STOP | Legal | any |
| Time from failure to first message | The 30-minute promise | median above 30 minutes |
| Reply rate by language and brand | Tells us if people trust the opening message | below the desk's 35% |
| Handed to the desk, by reason | Shows what to build next | one reason above 20% |
| Booked, then delivered | The real rescue rate | below 70% |
| Cost per rescue | Finance | above ₹10 |

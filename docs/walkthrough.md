# Walkthrough prep

## Demo order (about 7 minutes)
1. `/ops`: open the chat that has waited longest under "Needs you". Take over, then use "Fix it yourself" to book a delivery.
2. "Not contacted": start a chat, then open its link on a phone. Book in Hinglish by typing or tapping, and change your mind before confirming.
3. In the console, show the timeline: understood, confirmed, TMS retry with the same key, saved.
4. Take over a chat and type "10% off". It is blocked.
5. `npm run eval -- --faults`: every conversation still ends right with 30% of write responses lost.
6. "Performance": contact within 30 minutes, cost per rescue, freight avoided, and which reasons go to the desk. Say that rescued means booked, not delivered.

## Role-play: explaining a wrong reschedule to Ritu
Say what happened, the effect, the cause, the fix, in that order. Example:

> "Ritu, one customer was booked for Thursday and wanted Friday. The courier made a wasted trip, and I have already called the desk to rebook it. The timeline shows the customer wrote 'not Thursday, Friday', our agent read it as Thursday, showed 'Thursday evening, correct?', and the customer replied 'ok'. So the confirmation was there, but our reading was wrong and we relied on a quick 'ok'. I have added that sentence to our test set and fixed the rule, and I am checking every booking this week where the customer named two days. I will send you that count today."

Do not blame the customer for saying "ok". Do not say "the AI made a mistake". Open the timeline and show it.

**If she asks "can it double-book?"** Every write has a key saved before it is sent, so a retry is recognised by the TMS. Before booking we read the shipment, so we do not book over the desk. A customer can change a confirmed slot once, and that replaces the date in the TMS; after that a person handles it.

## Likely questions
**Why not let the LLM run the whole chat?** Three rules here are absolute: no promises, no addresses to third parties, no double booking. Code can guarantee those. A prompt can only make them likely.

**Why rules first?** Most replies are "kal shaam" or "yes". Rules answer those free, instantly, and when the LLM is down.

**What did you leave out?** Real WhatsApp, voice, and proving RTO reduction. The first two need approvals. The third needs a delivered event and a control group.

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

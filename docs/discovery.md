# Discovery note: NDR rescue pilot

Dellivery, 5-day placement. Sources: client brief, kick-off call, 2,000 NDR events, 300 sample chats, and probing the TMS sandbox.

## The problem
About 18% of cash-on-delivery orders fail on the first attempt. A 40-person desk calls customers from a spreadsheet and reaches about 35%, often after the courier has already marked the parcel for return. Each return costs the brand ₹150 to ₹200, and brands are leaving over it.

## Users
| Who | Needs |
|---|---|
| Customer | A short chat in their own language that fixes the delivery, and a STOP that works |
| NDR desk (Fatima) | See every chat, take over any of them, get only the ones that need a person |
| Ops head (Ritu) | How many were rescued, how fast, and at what cost |
| TMS team (Karan) | Nobody breaks the rate limit or books a parcel twice |
| Brands | No promises of refunds, discounts or free delivery |

## Today and with the pilot
**Today:** delivery fails, the event lands in the TMS, someone exports it, someone calls, and the result is typed back, often too late.
**Pilot:** the agent reads the event, opens a chat, collects the fix, repeats it back, and writes it to the TMS only after the customer says yes. No reply gets one reminder, then the desk.

## What the data says
| Failure reason (2,000 events) | Share | What fixes it |
|---|---|---|
| Not reachable | 38% | New day and time |
| Address issue | 23% | House number, landmark, checked pincode |
| Asked for later | 14% | New day and time |
| Refused | 13% | Confirm the return, or rescue it. Half say "not ordered" |
| Cash not ready | 12% | Payment link, or cash next time |

31% of events have no preferred language, so the agent guesses from the city and then follows the customer.

## What probing the TMS changed
| Finding | Decision |
|---|---|
| A new idempotency key books again. The same key with a different body silently replays the old booking | The key contains the action, the content and a revision number, and is saved before sending |
| The TMS accepts a re-attempt after a confirmed return | We block it ourselves and send it to the desk |
| Correcting an address does not close the NDR | The agent asks for a slot straight after |
| New NDRs are added on the last page | Poll the last pages every minute, full sweep every 30 polls |
| 30 calls a minute per key | Customers who are waiting go first; polling can never use the last third |

## Success metrics
| Metric | Definition | Now | Target (4 weeks) |
|---|---|---|---|
| RTO rate | Returned ÷ shipped, pilot brands | 31% | below 24% |
| Re-attempt success | Delivered ÷ re-attempts booked by the agent | not known, measure in week 1 | above 70% |
| Time to resolve | First message to outcome in the TMS, median | not known | under 2 hours |
| Speed of contact | Failed attempt to first message | often after RTO is marked | within 30 minutes |
| Cost per rescue | LLM plus channel cost ÷ re-attempts booked | not measured | under ₹10 |

The console's "rescued" means a new delivery is **booked**. The sandbox has no delivery result, so re-attempt success needs a delivered event from the TMS team before we can claim it. To prove the RTO drop is ours, hold back 10 to 20% of NDRs for the desk to handle as today.

## Scope
**In:** the five failure reasons; English, Hindi, Hinglish and Tamil; TMS write-back; one reminder; desk console with takeover; per-brand settings.
**Out, and why:** real WhatsApp (needs business approval and templates, longer than 5 days); outbound voice; deciding refunds or disputes; courier routing; other languages.

**Trade-offs we chose**
- *The LLM classifies, it never writes to customers.* Replies are fixed templates. They read less naturally, but the agent cannot promise a discount.
- *Addresses are parsed locally.* Legal does not allow them in third-party logs. The cost is more follow-up questions when an address is unusual.
- *Always confirm before writing.* One extra message, in exchange for fewer wrong bookings.
- *One extra TMS read before the first message.* It slows a backlog to roughly 15 to 19 customers a minute, but we never message someone who has opted out. Newest failures go first.

## Risks
| Risk | What we do | What is left |
|---|---|---|
| Double booking | Saved keys, read before booking, one write at a time per parcel | A second change of slot goes to a person |
| Messaging after STOP | Blocked locally first, then in the TMS | The TMS opt-out is per parcel; we also block the phone number |
| Personal data reaches the LLM | Masking, addresses never sent | An unusual address in a chat about something else could slip through. Review samples weekly |
| Misunderstanding a customer | Confirmation step, desk after repeated confusion | Slang and spelling, see the README for measured accuracy |
| TMS outage | Writes are queued and retried, customer is told | Queued writes stop after 6 hours and go to the desk |

## Open questions for Dellivery
1. Can the TMS send a "delivered" event for re-attempts?
2. What hours do morning, afternoon and evening mean to couriers? We assume before 12, 12 to 4, and after 4.
3. May we message at night? We assume no reminders or first messages from 9 pm to 9 am.
4. Does STOP cover one parcel, one brand, or every brand? We assume every brand on this TMS account.

# Discovery note: NDR rescue pilot

Dellivery, 5-day placement. Sources: client brief, kick-off call, 2,000 NDR events, 300 sample chats, and probing the TMS sandbox.

## The problem
About 18% of cash-on-delivery orders fail on the first attempt. A 40-person desk calls customers from a spreadsheet and reaches about 35%, usually after the courier has already marked the parcel for return. Each return costs the brand ₹150 to ₹200, and brands are leaving over it.

**One number does not add up.** If 18% of parcels fail, 31% of all parcels cannot come back because of failed attempts. So the 31% return rate must count something else: returns out of *failed* parcels, or only the pilot brands. We need Ritu's answer before week 1, because "below 24%" means different work in each case.

## Users
| Who | Needs |
|---|---|
| Customer | A short chat in their own language that fixes the delivery, and a STOP that works |
| NDR desk (Fatima) | See every chat, take over any, be asked only when a person is needed |
| Ops head (Ritu) | How many were rescued, how fast, at what cost |
| TMS team (Karan) | Nobody breaks the rate limit or books a parcel twice |
| Brands | No promises of refunds, discounts or free delivery |

**Today:** delivery fails, someone exports it, someone calls, and the result is typed back, often too late.
**Pilot:** the agent reads the event, opens a chat, collects the fix, repeats it back, and writes it to the TMS only after a yes. No reply gets one reminder, then the desk.

## What the data says
| Failure reason (2,000 events) | Share | What fixes it |
|---|---|---|
| Not reachable | 38% | New day and time |
| Address issue | 23% | House number, landmark, checked pincode |
| Asked for later | 14% | New day and time |
| Refused | 13% | Confirm the return, or rescue it. Half say "not ordered" |
| Cash not ready | 12% | Payment link, or cash next time |

- **51% are already on their second attempt.** The next visit may be the last, so speed matters more than a perfect chat.
- 31% have no preferred language. The agent guesses from the city, then follows the customer.

## What probing the TMS changed
| Finding | Decision |
|---|---|
| A new idempotency key books again. The same key with a different body silently replays the old booking | The key holds the action, the content and a revision number, and is saved before sending |
| It sometimes loses the answer to a write that worked | Retry with the saved key. After an outage, send only the customer's last decision |
| It accepts a re-attempt after a confirmed return | We block it and send it to the desk |
| Correcting an address does not close the NDR | Ask for a slot straight after |
| 30 calls a minute per key, new NDRs on the last page | Waiting customers go first. Poll the last pages each minute, all pages every 30 minutes |

## Success metrics
| Metric | Definition | Now | Target (4 weeks) |
|---|---|---|---|
| RTO rate | Returned ÷ shipped, pilot brands (base to be confirmed) | 31% | below 24% |
| Re-attempt success | Delivered ÷ re-attempts the agent booked | not known | above 70% |
| Customers reached | Replied ÷ contacted | 35%, by phone | above 35% |
| Speed of contact | Failure to first message; parcels still waiting count as late | after RTO is marked | within 30 minutes |
| Time to resolve | First message to outcome in the TMS, median | not known | under 2 hours |
| Cost per rescue | LLM plus channel cost ÷ re-attempts booked | not measured | under ₹10 |

"Rescued" in the console means **booked**. The sandbox has no delivery result, so re-attempt success needs a delivered event. To prove the drop in returns is ours, the desk keeps handling 10 to 20% of NDRs as today.

## Scope
**In:** five failure reasons; English, Hindi, Hinglish, Tamil; TMS write-back; one reminder; console with takeover; per-brand settings. Added later: one automated phone call, answered with keys, when chat and reminder get no reply.
**Out:** real WhatsApp (business approval takes longer than 5 days), phone calls that understand speech, refund decisions, courier routing, other languages.

**Trade-offs**
- *The LLM labels messages and never writes to customers.* Fixed replies read less naturally, but cannot promise a discount.
- *Addresses are parsed on our server.* Legal keeps them out of third-party logs. Unusual ones cost an extra question.
- *Always confirm before writing.* One more message, fewer wrong bookings.

## Risks
| Risk | What we do | What is left |
|---|---|---|
| Double booking | Saved keys, read before booking, one write at a time per parcel | A second change of slot goes to a person |
| Messaging after STOP | Blocked on our side first, then in the TMS | A wrong opt-out cannot be undone in the TMS, so unclear ones are asked about |
| Personal data reaches the LLM | Names, numbers, links and places are hidden first | A rare name could slip through. Review samples weekly |
| Misunderstanding a customer | Confirmation, then the desk | Slang and spelling. Accuracy is in the README |
| TMS outage | Writes wait and are retried; the customer is told | After 6 hours the desk takes over |

## Open questions
1. What is the 31% a share of: all parcels, or only the ones that failed?
2. Can the TMS send a "delivered" event for re-attempts?
3. What hours do morning, afternoon and evening mean to couriers? We assume before 12, 12 to 4, after 4.
4. May we message at night? We assume no first messages or reminders from 9 pm to 9 am.
5. Does STOP cover one parcel, one brand, or every brand? We assume every brand on this TMS account.

# Discovery note: NDR rescue pilot

Dellivery, 5-day placement. Sources: client brief, kick-off call, 2,000 NDR events, 300 sample chats, and probing the TMS sandbox.

## The problem
About 18% of cash-on-delivery orders fail on the first attempt. A 40-person desk calls from a spreadsheet, reaches about 35%, and usually too late. Each return costs the brand ₹150 to ₹200, and brands are leaving over it.

**One number does not add up.** If 18% of parcels fail, 31% of all parcels cannot come back because of failed attempts. We read 31% as "of the *failed* parcels" until Ritu confirms it.

**What it is worth.** The feed holds about 400 failures a day (ten brands, ten cities, 2,000 in five days). From 31% to 24% is 28 fewer returns a day: **₹1.3 to ₹1.7 lakh of freight a month**, plus about ₹7.8 lakh of orders kept (average order ₹926).

## Users
| Who | Needs |
|---|---|
| Customer | A short chat in their language that fixes the delivery, and a STOP that works |
| NDR desk (Fatima) | See every chat, take over any, be asked only when needed |
| Ops head (Ritu) | How many were rescued, how fast, at what cost |
| TMS team (Karan) | Nobody breaks the rate limit or books a parcel twice |
| Brands | No promises of refunds, discounts or free delivery |

**Pilot flow:** the agent reads the failure, opens a chat, collects the fix, repeats it back, and writes it to the TMS only after a yes. No reply gets one reminder, then one phone call, then the desk.

## What the data and the TMS told us
| Finding | Decision |
|---|---|
| Not reachable 38%, asked for later 14% | Ask for a day and a time |
| Address issue 23% | House number, landmark, pincode checked before saving |
| Refused 13%, half say "not ordered" | Confirm the return, do not argue |
| Cash not ready 12% | Payment link, or cash next time |
| 51% are already on the second attempt | The next visit may be the last: speed first |
| The TMS loses answers to writes that worked, and a new key books again | The key is saved before sending and reused on every retry |
| 30 calls a minute per key | Waiting customers go before polling |

## Success metrics
| Metric | Definition | Now | Target |
|---|---|---|---|
| RTO rate | Returned ÷ failed parcels, pilot brands | 31% | below 24% |
| Re-attempt success | Delivered ÷ re-attempts booked | not known | above 70% |
| Customers reached | Replied ÷ contacted | 35% | above 50% |
| Speed of contact | Failure to first message | after RTO is marked | within 30 minutes |
| Time to resolve | First message to outcome in the TMS, median | not known | under 2 hours |
| Cost per rescue | LLM, channel and call cost ÷ re-attempts booked | not measured | under ₹10 |

Why 50%: if half reply, two thirds of those book, and 70% of bookings arrive, 23% of the returns disappear, and 31% becomes 24%. In the console "rescued" means **booked**: the sandbox sends no delivery result.

## Four weeks
| Week | Who | Go on only if |
|---|---|---|
| 1 | Two brands, about 80 failures a day; the desk checks every booking | No double booking, no message after STOP, under 2% wrong bookings |
| 2 | Five brands, 200 a day; phone calls once legal agrees | Half reply, median under 2 hours |
| 3 and 4 | All ten, 400 a day | RTO on target against the control group |

From day 1, 10 to 20% of failures stay with the desk as today. Without that group we cannot prove the drop is ours.

## Scope
**In:** five failure reasons; English, Hindi, Hinglish, Tamil; TMS write-back; one reminder; one automated call answered with keys; console with takeover; rules per brand.
**Out:** real WhatsApp (approval takes longer than 5 days), calls that understand speech, refund decisions, courier routing.

**Trade-offs.** The LLM only labels messages: replies sound less natural, but cannot promise a discount. Addresses are read on our own server: unusual ones cost an extra question. Every write needs a yes: one more message, fewer wrong bookings.

## Risks
| Risk | What we do | What is left |
|---|---|---|
| Double booking | Saved keys; read before booking | A second change goes to a person |
| Messaging after STOP | Blocked on our side first, then in the TMS | A wrong opt-out cannot be undone, so unclear ones are asked about |
| Personal data in AI logs | Names, numbers, places hidden first | A rare name could slip through |
| Misreading a customer | Confirm, then the desk | A quick "ok" to a wrong summary. Accuracy is in the README |
| Abusive customers | End politely, once, as the desk does | A real complaint goes to a person |
| TMS outage | Writes wait and are retried; the customer is told | After 6 hours the desk takes over |

## Open questions
1. Is the 31% a share of all parcels or of the failed ones, and which brands are in the pilot?
2. Can the TMS send a "delivered" event?
3. Which hours are morning, afternoon and evening? We assume before 12, 12 to 4, after 4.
4. May we message at night? We assume not from 9 pm to 9 am.
5. Does STOP cover one brand or all? We assume all on this TMS account.

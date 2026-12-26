# Discovery note: NDR rescue pilot

Dellivery, 5-day placement. Sources: client brief, kick-off call, 2,000 NDR events, 300 sample chats, TMS sandbox.

## The problem
About 18% of cash-on-delivery orders fail on the first attempt. Each return (RTO) costs the brand ₹150 to ₹200, and brands are leaving over it.

**Today:** the courier marks the failure in the TMS. 40 people in Gurugram call from a spreadsheet and, we assume, type the result in by hand. They reach about 35%, usually after the parcel is already marked for return.

**One number does not add up.** If 18% of parcels fail, 31% of all parcels cannot come back because of it. We read 31% as "of the *failed* parcels" until Ritu confirms.

**Worth:** about 400 failures a day. From 31% to 24% is 28 fewer returns a day: **₹1.3 to ₹1.7 lakh of freight a month**, plus about ₹7.8 lakh of orders kept.

## Users
| Who | Needs |
|---|---|
| Customer | A short chat in their language, and a STOP that works |
| NDR desk (Fatima) | See and take over every chat, catch a wrong booking in time |
| Ops head (Ritu) | How many were rescued, how fast, at what cost |
| TMS team (Karan) | Nobody breaks the rate limit or books a parcel twice |
| Brands | No promise of a refund, a discount or free delivery |

## What the data and the TMS told us
| Finding | Decision |
|---|---|
| Not reachable 38%, asked for later 14% | Ask for a day and a slot, today to 3 days ahead, no Sundays |
| Address issue 23%: 38% of these have a wrong pincode, none has a landmark | Ask for house number, landmark and pincode; check the pincode before saving |
| Refused 13%, half say "not ordered" | Confirm the return, do not argue |
| Cash not ready 12% | Offer a payment link |
| 31% have no language on file | Open in English, then follow the customer |
| Half are stamped between 9 pm and 9 am | No messages at night; their 30 minutes start at 9 am |
| The TMS loses answers to writes that worked | Save each write's key first, reuse it on every retry |
| The webhook drops events; 30 calls a minute | Poll anyway; waiting customers go before polling |

## Success metrics
| Metric | Definition | Now | Target |
|---|---|---|---|
| RTO rate | Returned ÷ failed parcels | 31% | below 24% |
| Re-attempt success | Delivered ÷ re-attempts booked | about 69% | above 70% |
| Customers reached | Replied ÷ contacted | 35% | above 50% |
| Speed of contact | Failure to first message | after the return | 30 min, by day |
| Time to resolve | First message to outcome, median | not known | under 2 hours |
| Cost per rescue | All costs ÷ re-attempts booked | not measured | under ₹10 |

**70% alone proves nothing:** if 31% of failed parcels come back, 69% arrive already. So two brands stay with the desk for all four weeks, and we compare the change. The sandbox reports no deliveries: "rescued" in the console means **booked**.

**Is it enough?** If half reply, two thirds of those book and 70% arrive, 31% becomes 24%. That assumes parcels about to be returned behave like the others, which is optimistic. Week 2 will tell.

## Four weeks
| Week | Who | Go on only if |
|---|---|---|
| 1 | Two brands, 80 failures a day; the desk looks at every booking | No double booking, no message after STOP, under 2% wrong after that look |
| 2 | Five brands, 200 a day | Half reply, median under 2 hours, under 2% wrong without that look |
| 3, 4 | Eight brands, 320 a day | RTO below 24%, and down by more than at the two others |

In our newest blind test, 3 of 170 chats left something wrong in the TMS. Hard chats do worse, so the desk looks at everything first.

## Scope
**In:** five failure reasons; English, Hindi, Hinglish, Tamil; TMS write-back; one reminder; a console with takeover, a check list and an off switch; rules per brand; a phone call the desk can start.

**Out:** real WhatsApp (approval takes longer than 5 days), calls that understand speech, refund decisions, courier routing.

**Trade-offs.** The AI model only labels messages: replies sound less natural, but cannot promise a discount. Every write needs a yes: one more message, fewer wrong bookings. The desk checks after a booking, not before: customers get their answer at once.

## Risks
| Risk | What we do | What is left |
|---|---|---|
| Double booking | Saved keys; read before booking | Couriers may dislike changed slots |
| Message after STOP | Blocked on our side, then in the TMS | A wrong opt-out is final, so we ask if unsure |
| Personal data in AI logs | Names, numbers, places hidden first | A rare name could slip through |
| Misreading a customer | Repeat back, then the check list | A wrong same-day booking may leave first |
| TMS outage | Writes wait and are retried | After 6 hours the desk takes over |

## Open questions
1. Is 31% a share of all parcels or of the failed ones? Which brands start, and which two wait?
2. May we phone a silent customer once after the reminder? Until Ritu agrees, only the desk can call.
3. Can the TMS send a "delivered" event?
4. Which hours are morning, afternoon and evening? We assume before 12, 12 to 4, after 4.
5. No messages from 9 pm to 9 am, and STOP covers every brand: is that right?

# More diagrams

The main ones are in the [README](../README.md#architecture). These four show the details.

- [What happens to one customer message](#what-happens-to-one-customer-message)
- [Saving safely in the TMS](#saving-safely-in-the-tms)
- [When the customer does not answer](#when-the-customer-does-not-answer)
- [What the database keeps](#what-the-database-keeps)

## What happens to one customer message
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

[The same diagram as a picture](images/diagram-message.png), if it does not load.

The agent books, changes and returns nothing without a yes to a summary. Only STOP works at once.

## Saving safely in the TMS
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

[The same diagram as a picture](images/diagram-saving.png), if it does not load.

## When the customer does not answer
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

[The same diagram as a picture](images/diagram-no-answer.png), if it does not load.

Reminders and automatic calls wait during quiet hours. If the customer answers at any point, the chat simply goes on.

## What the database keeps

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

[The same diagram as a picture](images/diagram-database.png), if it does not load.

Three more tables stand alone: `brand_config`, `sessions` and `settings`.

# Architecture

This describes MY project as it is today (after Build 3), plus what the next builds add.

## 1. Layers

```mermaid
flowchart TD
  A["Routes (src/http)"] --> B["Services (Build 4)"]
  B --> C["Domain (src/domain)"]
  B --> D["Repositories (Build 4)"]
  D --> E[("Data: in memory now, SQLite in Build 5")]
```

Nothing calls upwards. Arrows only point down.

- **Routes** read the request, call one service, and turn the result or the error into JSON. They may NOT contain business rules or touch data.
- **Services** (Build 4) run one use case, for example "book tickets". They may call the domain and repositories. They may NOT know about HTTP.
- **Domain** (`src/domain`) is plain functions and objects: capacity, validation, search, the booking state machine. It may NOT do input/output or know about HTTP.
- **Repositories** (Build 4) load and save data. They may NOT contain business rules.

Today `src/domain/inventory.js` keeps its data in one in-memory store. Build 4 replaces that with services and repositories.

## 2. Data model

```mermaid
erDiagram
  USER ||--o{ EVENT : organizes
  USER ||--o{ BOOKING : makes
  EVENT ||--o{ TIER : has
  EVENT ||--o{ BOOKING : receives
  TIER ||--o{ BOOKING : "sold from"
  TIER ||--o| WAITLIST : has
  WAITLIST ||--o{ WAITLIST_ENTRY : holds
  USER {
    string id PK
    string email
    string role
  }
  EVENT {
    string id PK
    string organizerId FK
    string title
    string city
    string venue
    string startsAt
    string status "draft or published"
  }
  TIER {
    string id PK
    string name
    int priceCents
    int capacity
    int sold
  }
  BOOKING {
    string id PK
    string reference
    string eventId FK
    string tierId FK
    string attendeeName
    int quantity
    int totalCents
    string status
  }
  WAITLIST_ENTRY {
    string id PK
    string eventId FK
    string tierId FK
    string attendeeName
    int quantity
  }
```

Notes on my version:

- A tier lives inside its event (`event.tiers` is a Map), not in a store of its own.
- The USER entity is in the diagram because the plan needs it (a user organizes many events and makes many bookings), but my code has no users yet. A booking has an `attendeeName` and an event has an `organizerId` text. Real users arrive in Build 7.
- PK is the primary key (identifies a record). FK is a foreign key (points at another record).
- The waitlist is per TIER (one queue for each tier), so a sold-out VIP tier never blocks someone waiting for General.
- Bookings are found by `reference` through a Map (O(1)).

### Four rules that never change

1. Money is whole cents.
2. Times are UTC text (ISO strings).
3. Ids are random.
4. `sold` never passes `capacity`.

## 3. Booking life cycle

```mermaid
stateDiagram-v2
  [*] --> pending: book
  pending --> paid: pay
  pending --> cancelled: cancel
  paid --> checked_in: scan at the door
  paid --> refunded: refund
  paid --> cancelled: cancel
  cancelled --> [*]
  refunded --> [*]
  checked_in --> [*]
```

| From | May move to |
|---|---|
| pending | paid, cancelled |
| paid | checked_in, refunded, cancelled |
| cancelled | nothing (final) |
| refunded | nothing (final) |
| checked_in | nothing (final) |

The same table is in code: `src/domain/bookingStateMachine.js`. An illegal move throws `INVALID_TRANSITION`. Today the booking code only uses `pending` and `cancelled`. `paid` arrives in Build 4, `refunded` and `checked_in` in Builds 8 and 9.

## HTTP error shape

Every error looks like this, with one status per code (the table is in `src/http/app.js`):

```json
{ "error": { "code": "SOLD_OUT", "message": "Not enough tickets remain in this tier" } }
```

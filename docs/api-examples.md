# API examples (Build 4)

Every call below is one line for `curl.exe` in Windows PowerShell. Start the server first with `npm.cmd start`, and keep it running in its own terminal. Run these in a second terminal.

Words in CAPITAL LETTERS (like EVENT_ID) are placeholders. Replace them with the real value from the answer to the earlier call.

Until Build 7 there is no login. You say who you are with the `x-user-id` header. Searching is open to everyone and needs no header.

Money is always whole cents: `500000` means 5,000 naira.

## A note about quotes in PowerShell

PowerShell breaks JSON that is written straight after `-d`. So every call with a JSON body below uses the same safe pattern: the JSON comes first, in single quotes, then a pipe `|`, then `curl.exe ... -d "@-"`. The `-d "@-"` means: send what came through the pipe as the body.

## 1. Create an event (organizer)

```powershell
'{"title":"Lagos Tech Night","city":"Lagos","venue":"Yaba Hub","startsAt":"2026-12-05T17:00:00Z"}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "x-user-id: organiser-1" -d "@-" http://localhost:3000/api/events
```

Answer: `201 Created`. The event is a `draft`. Copy its `id`: that is EVENT_ID.

## 2. Add a ticket tier

```powershell
'{"name":"General","priceCents":500000,"capacity":3}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "x-user-id: organiser-1" -d "@-" http://localhost:3000/api/events/EVENT_ID/tiers
```

Answer: `201 Created`. Copy the tier `id`: that is TIER_ID.

## 3. Publish the event

```powershell
curl.exe -i -X POST -H "x-user-id: organiser-1" http://localhost:3000/api/events/EVENT_ID/publish
```

Answer: `200 OK`, with `"status":"published"`. Publishing an event with no tiers gives `409 INVALID_STATE`.

## 4. Search published events

```powershell
curl.exe -i "http://localhost:3000/api/events?q=lagos&city=Lagos&maxPriceCents=600000&onlyAvailable=true&sort=price"
```

Answer: `200 OK` and `{"events":[...]}`. Every query part is optional: `q`, `city`, `from`, `to`, `maxPriceCents`, `onlyAvailable` (true or false) and `sort` (`date`, `price` or `availability`). Drafts never appear.

## 5. Book tickets (attendee)

```powershell
'{"eventId":"EVENT_ID","tierId":"TIER_ID","quantity":2}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "x-user-id: ada" -d "@-" http://localhost:3000/api/bookings
```

Answer: `201 Created`, with `"status":"pending"`. Copy the `reference`: that is REFERENCE.

Booking a draft event gives `409 INVALID_STATE`. Asking for more seats than are left gives `409 SOLD_OUT`. A quantity of 0, a negative number, a decimal or more than 10 gives `400 VALIDATION`.

## 6. Pay, and the card is declined

```powershell
'{"decline":true}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "x-user-id: ada" -d "@-" http://localhost:3000/api/bookings/REFERENCE/pay
```

Answer: `402 PAYMENT_DECLINED`. The booking stays `pending`, so you can try again.

## 7. Pay

```powershell
curl.exe -i -X POST -H "x-user-id: ada" http://localhost:3000/api/bookings/REFERENCE/pay
```

Answer: `200 OK`, with `"status":"paid"`. Paying again gives `409 INVALID_TRANSITION` and the card is not charged a second time. Someone else paying for Ada's booking gets `404 NOT_FOUND`.

## 8. Cancel an unpaid booking

Book again (call 5), then cancel it:

```powershell
curl.exe -i -X POST -H "x-user-id: ada" http://localhost:3000/api/bookings/REFERENCE/cancel
```

Answer: `200 OK`, with `"status":"cancelled"`, and the seats go back. Cancelling twice gives `409 INVALID_TRANSITION`. A paid booking cannot be cancelled yet and gives `409 INVALID_STATE`.

## Errors always look the same

```json
{ "error": { "code": "SOLD_OUT", "message": "Not enough tickets remain in this tier" } }
```

| Status | Code | Means |
|---|---|---|
| 400 | VALIDATION, INVALID_JSON | Bad input |
| 402 | PAYMENT_DECLINED | Card refused |
| 403 | FORBIDDEN | The `x-user-id` header is missing |
| 404 | NOT_FOUND | No such thing, or not yours |
| 409 | CONFLICT, SOLD_OUT, INVALID_STATE, INVALID_TRANSITION | The request clashes with the current state |
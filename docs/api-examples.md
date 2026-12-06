# API examples (updated in Build 7)

Every call below is one line for `curl.exe` in Windows PowerShell. Start the server first with `npm.cmd start`, and keep it running in its own terminal. Run these in a second terminal.

Words in CAPITAL LETTERS (like EVENT_ID) are placeholders. Replace them with the real value from the answer to the earlier call.

**Build 7 change:** the `x-user-id` header is gone. You now sign up or log in, get a **token**, and send it on every protected call as `Authorization: Bearer TOKEN`. The server reads who you are from the token. Searching and reading a published event are open to everyone and need no token.

Money is always whole cents: `500000` means 5,000 naira.

## A note about quotes in PowerShell

PowerShell breaks JSON that is written straight after `-d`. So every call with a JSON body uses the same safe pattern: the JSON comes first, in single quotes, then a pipe `|`, then `curl.exe ... -d "@-"`. The `-d "@-"` means: send what came through the pipe as the body.

## 0. Sign up and log in

Sign up an organizer and keep the token in a PowerShell variable, so you do not have to copy it by hand:

```powershell
$org = '{"email":"organizer@example.com","password":"password123","role":"organizer"}' | curl.exe -s -X POST -H "Content-Type: application/json" -d "@-" http://localhost:3000/api/auth/signup | ConvertFrom-Json
$orgToken = $org.token
```

Answer: `201 Created`. `$org.user` shows the id, email and role. The password is never returned. The `role` is `attendee` (the default), `organizer` or `staff`. A password shorter than 8 characters gives `400 VALIDATION`. An email that is already used gives `409 EMAIL_TAKEN`.

Sign up an attendee the same way:

```powershell
$att = '{"email":"ada@example.com","password":"password123"}' | curl.exe -s -X POST -H "Content-Type: application/json" -d "@-" http://localhost:3000/api/auth/signup | ConvertFrom-Json
$attToken = $att.token
```

Log in again later:

```powershell
'{"email":"ada@example.com","password":"password123"}' | curl.exe -i -X POST -H "Content-Type: application/json" -d "@-" http://localhost:3000/api/auth/login
```

Answer: `200 OK` with a new token. A wrong password and an unknown email both give the same `401 INVALID_CREDENTIALS`, so nobody can use login to find out which emails exist.

Check who you are:

```powershell
curl.exe -i -H "Authorization: Bearer $attToken" http://localhost:3000/api/auth/me
```

Answer: `200 OK` with your user. A missing, edited or expired token gives `401 UNAUTHENTICATED`.

## 1. Create an event (organizer)

```powershell
'{"title":"Lagos Tech Night","city":"Lagos","venue":"Yaba Hub","startsAt":"2026-12-31T17:00:00Z"}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "Authorization: Bearer $orgToken" -d "@-" http://localhost:3000/api/events
```

Answer: `201 Created`. The event is a `draft`, and its `organizerId` is your user id (taken from the token, never from the body). Copy its `id`: that is EVENT_ID. An attendee token gives `403 FORBIDDEN`.

## 2. Add a ticket tier

```powershell
'{"name":"General","priceCents":500000,"capacity":3}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "Authorization: Bearer $orgToken" -d "@-" http://localhost:3000/api/events/EVENT_ID/tiers
```

Answer: `201 Created`. Copy the tier `id`: that is TIER_ID. Another organizer's token gives `403 FORBIDDEN`.

## 3. Publish the event

```powershell
curl.exe -i -X POST -H "Authorization: Bearer $orgToken" http://localhost:3000/api/events/EVENT_ID/publish
```

Answer: `200 OK`, with `"status":"published"`. Publishing an event with no tiers gives `409 INVALID_STATE`.

## 4. Search published events

```powershell
curl.exe -i "http://localhost:3000/api/events?q=lagos&city=Lagos&maxPriceCents=600000&onlyAvailable=true&sort=price"
```

Answer: `200 OK` and `{"events":[...]}`. Every query part is optional: `q`, `city`, `from`, `to`, `maxPriceCents`, `onlyAvailable` (true or false) and `sort` (`date`, `price` or `availability`). Drafts never appear.

## 5. Read one event, and your own events

```powershell
curl.exe -i http://localhost:3000/api/events/EVENT_ID
curl.exe -i -H "Authorization: Bearer $orgToken" http://localhost:3000/api/my/events
```

The first is open to everyone for a published event. A draft is only visible to the organizer who owns it, and anyone else gets `404 NOT_FOUND`. The second lists the organizer's own events, drafts included.

## 6. Book tickets (attendee)

```powershell
'{"eventId":"EVENT_ID","tierId":"TIER_ID","quantity":2}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "Authorization: Bearer $attToken" -d "@-" http://localhost:3000/api/bookings
```

Answer: `201 Created`, with `"status":"pending"`. The booking's `userId` is your user id. Copy the `reference`: that is REFERENCE. No token gives `401 UNAUTHENTICATED`.

Booking a draft event gives `409 INVALID_STATE`. Asking for more seats than are left gives `409 SOLD_OUT`. A quantity of 0, a negative number, a decimal or more than 10 gives `400 VALIDATION`.

## 7. See your bookings

```powershell
curl.exe -i -H "Authorization: Bearer $attToken" http://localhost:3000/api/bookings
curl.exe -i -H "Authorization: Bearer $attToken" http://localhost:3000/api/bookings/REFERENCE
```

The first returns only **your** bookings. The second returns one booking. Someone else's booking gives `403 FORBIDDEN`.

## 8. Pay, and the card is declined

```powershell
'{"decline":true}' | curl.exe -i -X POST -H "Content-Type: application/json" -H "Authorization: Bearer $attToken" -d "@-" http://localhost:3000/api/bookings/REFERENCE/pay
```

Answer: `402 PAYMENT_DECLINED`. The booking stays `pending`, so you can try again.

## 9. Pay

```powershell
curl.exe -i -X POST -H "Authorization: Bearer $attToken" http://localhost:3000/api/bookings/REFERENCE/pay
```

Answer: `200 OK`, with `"status":"paid"`. Paying again gives `409 INVALID_TRANSITION` and the card is not charged a second time. Someone else paying for Ada's booking gets `403 FORBIDDEN`.

## 10. Cancel an unpaid booking

Book again (call 6), then cancel it:

```powershell
curl.exe -i -X POST -H "Authorization: Bearer $attToken" http://localhost:3000/api/bookings/REFERENCE/cancel
```

Answer: `200 OK`, with `"status":"cancelled"`, and the seats go back. Cancelling twice gives `409 INVALID_TRANSITION`. A paid booking cannot be cancelled yet and gives `409 INVALID_STATE`. Someone else's booking gives `403 FORBIDDEN`.

## Errors always look the same

```json
{ "error": { "code": "SOLD_OUT", "message": "Not enough tickets remain in this tier" } }
```

| Status | Code | Means |
|---|---|---|
| 400 | VALIDATION, INVALID_JSON | Bad input |
| 401 | UNAUTHENTICATED | No token, or the token is edited, expired or unknown |
| 401 | INVALID_CREDENTIALS | Wrong email or password (the same answer for both) |
| 402 | PAYMENT_DECLINED | Card refused |
| 403 | FORBIDDEN | Logged in, but not allowed: the wrong role, or not your event or booking |
| 404 | NOT_FOUND | No such thing |
| 409 | EMAIL_TAKEN, CONFLICT, SOLD_OUT, INVALID_STATE, INVALID_TRANSITION | The request clashes with the current state |
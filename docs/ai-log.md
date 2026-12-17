# AI log

## Build 1


### Prompt 1: Build 1 prompt (docs/build-1.md)
- **What I asked:** I pasted the Build 1 prompt from docs/build-1.md into Copilot (Agent mode), with README.md and docs/build-1.md attached.
- **What came back:** 7 files: package.json, errors.js, ids.js, waitlistQueue.js, inventory.js, demo.js and benchmark-lookup.js. npm run demo and npm run benchmark both worked in Command Prompt.
- **What was wrong (or "nothing"):** Copilot first tried to run the demo in PowerShell, which Windows blocks for npm. It said it was not unsure about any rules, but it guessed three things: waitlists are per event, a waitlist request defaults to 1 ticket, and cancelling only frees seats without offering them to the next person in line.

## Build 2

### Prompt 1: Build 2 prompt (docs/build-2.md)
- **What I asked:** I gave Claude my Build 1 project files and asked it to start Build 2: a merge sort, search and filter, publish and unpublish, and tests.
- **What came back:** sorting.js, eventSearch.js, new publish and list functions in inventory.js, three test files, and a test script in package.json. 35 tests pass.
- **What was wrong (or "nothing"):** Claude first wrote the code for the course's reference project, not my Copilot code from Build 1. It used a different DomainError argument order, a different event shape and different booking status names, so I showed it my real files and it rewrote the code to fit. Its own tests also caught two date bugs: "2026-02-30" was accepted because JavaScript turns it into 2 March, and a missing date (null) became 1 January 1970. Both were fixed.

### Prompt 2: Testing the tests
- **What I asked:** I changed `<= 0` to `< 0` in the merge step of sorting.js to check the tests really protect the rules.
- **What came back:** The stability test failed (34 pass, 1 fail), and equal items came out in reverse order.
- **What was wrong (or "nothing"):** Nothing. I changed it back and all 35 passed. I learned that a tie has to take the left item for a merge sort to be stable.

## Build 3

### Prompt 1: Build 3 prompt (docs/build-3.md)
- **What I asked:** I gave Claude my zip and asked it to start Build 3 on top of MY code (not the course reference): architecture diagrams, the booking state machine, and a server with /health and static files.
- **What came back:** docs/architecture.md (3 Mermaid diagrams), bookingStateMachine.js, router.js, app.js, config.js, server.js, public/index.html, a start script, and 4 new test files. 86 tests pass.
-- **What I asked:** I gave Claude my project zip and asked it to start Build 3 on top of my own code, not the course reference: architecture diagrams, the booking state machine, and a server with /health and static files. Later I sent my instructor's Build 3 PDF and asked Claude to compare it with what it had built.
- **What came back:** docs/architecture.md with three diagrams, bookingStateMachine.js, a router, a node:http server, config, a start script, and new tests. After the PDF comparison Claude made four changes. 87 tests pass.
- **What was wrong (or "nothing"):** The first version used BAD_JSON for broken JSON, but my instructor's slide says INVALID_JSON, because the build-3 prompt never named the code and Claude guessed. It also called the logic layer "Rules" where the slides say "Domain", left the User entity out of the data model diagram, and had no test that specific routes win over :param routes. I also tested it myself: I removed 'cancelled' from the pending line in the state machine, and exactly 1 of 87 tests failed ("allowed: pending -> cancelled"), so the tests do catch a broken rule.

## Build 4

### Prompt 1: Fix waitlists to be per tier (found while starting Build 4)
- **What I asked:** I noticed my waitlist was one line for the whole event, but the course design is one line for each ticket type (tier). I asked Claude to change it.
- **What came back:** joinWaitlist now needs a tierId and keeps one queue for each tier. Claude also updated the demo and the architecture diagram, and added 5 tests. 92 tests pass.
- **What was wrong (or "nothing"):** The mistake started in Build 1, where Copilot guessed "per event" because the prompt did not say which one. I only noticed it in Build 4, after Build 3 had drawn it as per event in the diagram.

## Build 4

### Prompt 2: Build 4 prompt (docs/build-4.md), plus notes about my own code
- **What I asked:** I gave Claude the Build 4 task from my instructor and told it about my project: my DomainError(message, code), waitlists per tier, Windows PowerShell, 92 passing tests, and a strict scope. I asked it to explain how the new repository works with my existing store in inventory.js, and to ask me about the published check before it wrote any code.
- **What came back:** A plan where the repository owns the store from createStore() and calls my inventory.js functions, handing out copies. It gave me three choices for the published check (leave it, check it in the booking service, or change bookTickets). I chose to check it in the booking service. It built 7 new files and asked my permission before changing app.js (3 lines) and server.js. After that, 115 tests passed (my 92 plus 23 new API tests).
- **What was wrong (or "nothing"):** The curl examples in docs/api-examples.md put the JSON straight after -d, and PowerShell broke them (INVALID_JSON, "Could not resolve host"). We changed every example to pipe the JSON into curl.exe with -d "@-". The AI also made some choices the task did not specify: a missing x-user-id header gives 403 FORBIDDEN, the pay call asks for a decline with {"decline":true}, the user id is stored as attendeeName, and the routes live in src/http/apiRoutes.js. The story S07 says INVALID_TRANSITION for paying a cancelled booking, but the slide says INVALID_STATE. I will ask my Cohort Represntative(s) which one is right.


## Build 5

### Prompt 1: Move to SQLite and reproduce the problem (docs/build-5.md)
- **What I asked:** I gave Claude my own code and the Build 5 Prompt 1 task. I said to build on my code, not the course reference, to stay inside Prompt 1 only, and to discuss four decisions with me before writing any code.
- **What came back:** Claude moved the booking checks into src/domain/rules.js, and added src/db/schema.sql, src/db/connection.js, src/repositories/sqlite.js, scripts/seed.js and scripts/oversell-demo.js, a .gitignore, and small changes to inventory.js, server.js and package.json. All 115 tests still passed. The oversell demo booked 50 people into 1 seat.
- **What was wrong (or "nothing"):** 
  1. The course prompt assumes the course's reference code (a users table with ids, a different DomainError). My code is different, so I had to tell Claude to build on mine.
  2. node:sqlite runs one step at a time, so on its own 50 requests can never oversell. The demo only shows the problem because I agreed to one small await between "check seats" and "write". It stands in for a network delay.
  3. The CHECK (sold >= 0 AND sold <= capacity) did NOT stop the overselling. The tier's sold column says 1 while the bookings table holds 50 seats. The CHECK is a safety net, not the fix.
  4. Two small rules (requireRecord and the date check) now exist in both inventory.js and rules.js, because I only approved moving four items. I need to decide whether to move them later.



  ### Prompt 2: Fix the overselling (docs/build-5.md)
- **What I asked:** I asked Claude to do only Prompt 2: fix the last-ticket problem in the database with one atomic UPDATE, add test/oversell.test.js, and show the demo before and after. I told it not to change anything else without asking me first.
- **What came back:** createBooking now reserves seats with UPDATE ticket_tiers SET sold = sold + ? WHERE id = ? AND sold + ? <= capacity, and gives SOLD_OUT when no row changes. The new test and the demo both show 1 success and 49 SOLD_OUT. Before the fix it was 50 bookings for 1 seat. All 116 tests pass.
- **What was wrong (or "nothing"):** The code itself worked first time. The thing to watch is that the test only fails without the fix because I kept the small await gap from Prompt 1. Without the gap, SQLite never oversells and the test would pass even with no fix. I checked this by putting the old code back, and the test failed with expected 1, actual 50. I also have to remember the CHECK on sold was never what stopped the problem.

## Build 6

### Prompt 1: Build 6 prompt (docs/build-6.md)
- **What I asked:** I asked Claude to build the website on mock data: index.html, event.html, ui.js, mockData.js, api.js, home.js, event.js and styles.css. I told it to build on my own code, to stay inside the Build 6 scope, not to touch src/, test/ or scripts/, and to keep my 116 tests passing.
- **What came back:** 8 files, all in public/. The mock api.js has the same shapes and error codes as my real API. Pages never call fetch. The mock card 4000 0000 0000 0002 is always declined. Checkout has a 10 minute countdown. Claude also tested the mock API and price format in Node, and my 116 tests still pass.
- **What was wrong (or "nothing"):** Nothing broke when I tested it in the browser: search, filter, sold-out marks, decline and retry, and pay all worked. But I found three problems in the project and its docs:
  1. docs/api-examples.md does not list the fields of a search result or a booking. Claude had to read my src/ code to find them.
  2. My real API has no "get one event" route (GET /api/events/:id), so the mock getEvent copies the shape of the publish answer. Build 7 will need a real route.
  3. The mock search is a small copy of my search rules, because the browser cannot import src/domain. It will go away when api.js uses fetch in Build 7.
  I also noticed that one line in Claude's browser checklist gave a wrong number (it said "1 to 60" tickets, but the real limit shown is 10)

## Build 7

### Prompt 1: Build 7 prompt (docs/build-7.md), done one step at a time
- **What I asked:** I asked the AI to help me build login, signup, roles and ownership checks, and to connect the website to the real API. I made five decisions first: bookings store userId, the list of missing routes, the error code for someone else's booking, where the token secret lives, and how to test the pages.
- **What came back:** password.js (scrypt), token.js (HS256 with expiry), authService, guards, ownership checks, login, organizer and tickets pages, a menu, and 15 new tests (131 pass).
- **What was wrong (or "nothing"):**
  - build-7.md contradicts itself. The S13 criteria say FORBIDDEN, but the prompt says NOT_FOUND. I followed the criteria and asked my instructor.
  - The AI's first draft of the in-memory repository used the wrong field name for bookings. A test caught it as a 500 error, and it was fixed.
  - Changing the schema meant my old database no longer worked, so I had to delete data/ticketing.db.
  - Old tests used the x-user-id header and expected 404 for someone else's booking. I updated them to use tokens and FORBIDDEN.
  - The AI assumed a logged-out visitor pressing Book was already sent to the login page. In the browser it only showed "Login required". It was fixed in api.js.
  - Signup lets anyone pick the organizer or staff role. This is what the course prompt asks for, but a real product would not allow it.

 ## Build 8
 ### Prompt 1:: Build 8 prompt (docs/build-8.md)
- **What I asked:**: I asked AI to help me build refunds, unpaid bookings that expire, the waitlist with timed offers, and the tests.
- **What came back:** clock.js, refundPolicy.js, changes to the database tables, sqlite.js, memory.js and bookingService.js, new waitlistService.js, seatService.js and src/jobs/maintenance.js, the refund-preview route and 3 waitlist routes, and changes to the tickets and event pages. 45 new tests (176 pass, 131 before) also started the real server and clicked through the pages in a headless browser: the refund preview at 100%, 50% and 0%, joining the waitlist, an offer with a countdown, accepting it, and paying.
- **What was wrong (or "nothing"):**
  - The Build 8 propmt names src/services/seatService.js, but the stories do not need it. AI added a small one that hands freed seats to the waitlist, so the file from the prompt exists.
  - The AI made choices the prompt does not state: an unpaid booking holds its seats for 15 minutes, a waitlist offer for 10 minutes, the line is strictly in order, a held seat counts as sold, a paid booking cancelled with a 0% refund ends as "cancelled" (not "refunded"), and an expired booking is "cancelled" with cancel_reason "expired" because the state machine has no sixth state.
  - The in-memory repository (used by api.test.js) needed the new cancelPaidBooking method too. The waitlist exists only in the SQLite repository, so the waitlist routes are only registered when a waitlist service is given.
  - The old test "a paid booking cannot be cancelled yet (INVALID_STATE)" had to be replaced, because that rule no longer exists. The dates in the old tests are already in the past, so the new refund tests create events in the future
  - After accepting an offer, a person has an unpaid booking, but the old My tickets page had no way to pay. It  added a pay form there.
  - One of AI own tests failed at first: the same user was on two waitlists, so "my waitlist" had two entries. It now picks the entry by tier.
  - AI tested the tests: removing the "AND status = 'paid'" check made the two-cancels-at-once test fail, offering to the last person instead of the first failed 6 tests, and changing >= to > at exactly 7 days failed the boundary test. Each change was put back afterwards.

  Debugging exercise: not completed. docs/build-8.md says the instructor supplies this file;
it was not provided to us before the submission deadline. Flagging as outstanding.


## Build 9: QR Check-In, CI and Security

* **What I asked:** Asked for help implementing Build 9 on branch `build-9`—signed ticket codes, staff check-in (rejecting forged and duplicate scans), security headers, rate limiting, CI workflow, and security notes, then reviewed and tested the changes against the codebase.
* **What came back:** Initial Build 9 setup files (`build9-start.zip`) followed by check-in service/routes/UI/tests, repository/server/config updates, and `.env.example` (`build9-checkin.zip`), with all 159 tests passing via `node --test`.
* **What was wrong (or "nothing"):** Used a copyable/pasteable signed ticket code check-in flow (`build9-checkin.zip`) rather than an unverified external QR image library, and ran tests with `node --test` in PowerShell.
* **What I changed:** Applied `build9-start.zip` and `build9-checkin.zip` on `build-9`, verified all 159 tests pass with `node --test`, checked `git status --short` to ensure `.env` and secrets are excluded, and recorded this Build 9 log entry.

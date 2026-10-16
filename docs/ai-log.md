# AI log

## Build 1

### Prompt 1: Build 1 prompt (docs/build-1.md)
- **What I asked:** I pasted the Build 1 prompt from docs/build-1.md into Copilot (Agent mode), with README.md and docs/build-1.md attached.
- **What came back:** 7 files: package.json, errors.js, ids.js, waitlistQueue.js, inventory.js, demo.js and benchmark-lookup.js. npm run demo and npm run benchmark both worked in Command Prompt.
- **What was wrong (or "nothing"):** Copilot first tried to run the demo in PowerShell, which Windows blocks for npm. It said it was not unsure about any rules, but it guessed three things: waitlists are per event, a waitlist request defaults to 1 ticket, and cancelling only frees seats without offering them to the next person in line.
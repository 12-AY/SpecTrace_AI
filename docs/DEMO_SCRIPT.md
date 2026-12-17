# Demo script (about 8 minutes)

Not yet rehearsed or timed. Run it once with a stopwatch and adjust. Prepare: database and seed loaded (`npm run db:seed`), `npm run dev:api` and `npm run dev:web` running, http://localhost:5173 open. All demo accounts use the seed password (README). Record the version tag or commit hash you present.

| Time | Step | Say and show |
|---|---|---|
| 0:00 | Problem | Requirements and tests live apart; when a requirement changes nobody knows which tests are stale; AI drafts need a human. |
| 0:30 | Health | Open `http://localhost:3000/api/health`. Mention the stack: React, NestJS, PostgreSQL. |
| 1:00 | **J1** (`re@spectrace.test`) | Open the demo project. Search, filter by status and "has stale tests", change page. Open a requirement: criteria, history, linked tests. Narrow the window: table becomes cards. |
| 2:30 | **J2** (`re@`) | New requirement: submit empty (field errors). Fill title, statement, two criteria; save. It opens as a draft with AC-01 and AC-02. Edit it: codes stay, new version in History, linked tests flagged. |
| 4:00 | **J3** (`qa@`, then `reviewer@`) | QA creates a test case linked to the requirement. Sign out. Reviewer opens Reviews: reject without feedback is refused; approve; status changes everywhere and the dashboard count drops. |
| 6:00 | Negative cases | `qarev@` opens their own draft: no review form, and the server refuses it too. Show a direct 403 with `curl` (no `X-Requested-With`, or wrong role). |
| 7:00 | AI | On a requirement, run analysis with the mock model; show the job and the drafts it created (status draft). |
| 7:30 | Persistence | Stop the API, restart it (and the database), reload: the new requirement is still there. |
| 8:00 | Limits | Say what is open (see `evidence/quality/OPEN_DEFECTS.md`). |

**If a live step fails:** show the saved output in `evidence/` (http transcripts, test results) and say so.
**Every member** must be able to explain any step end to end: browser action, request, server checks, stored data, response, updated screen.

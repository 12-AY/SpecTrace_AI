# SpecTrace AI: P2 remaining work plan

**Outcome 2026-12-18:** R-0 (verification, by CI), R-2, R-3, R-4 and R-6 done; **R-1 (P2-4) cut** because of the deadline; R-5 open checks O-1, O-2, O-3 still need the team. See `docs/P2_EVIDENCE.md` and SDD section 24.

Status as of 2026-12-17, branch `p2-ai-features` at `bcd6b9a`. This plan covers everything in [P2_PLAN.md](P2_PLAN.md) that is not yet built or not yet verified. It does not change that plan's design; section numbers below refer to it.

## 1. What is left (summary)

| ID | Work | Size | State today |
|---|---|---|---|
| R-0 | Verification pass of P2-1..P2-3 against the definition of done (section 10) | S (0.5 d) | Never done as a whole; several DoD items unchecked |
| R-1 | P2-4: Redis, BullMQ runner, separate worker, sweep, Compose, CI | M (2-2.5 d) | Not started. `AI_RUNNER=bullmq` and `REDIS_URL` exist in `env.ts` only; no `bullmq` dependency, no `worker.ts`, no Redis service, no sweep |
| R-2 | P2-5a: README demo script J-AI-1..4 | S (0.25 d) | README demo stops at J3 and the `qarev@` step |
| R-3 | P2-5b: Playwright AI journey, axe and keyboard additions | S-M (1 d) | `apps/web/e2e/ai.spec.ts` has 2 of the 6 planned tests; `keyboard.spec.ts` has no AI path |
| R-4 | P2-5c: `docs/P2_EVIDENCE.md`, SDD "P2 outcomes", perf results | S (0.5 d) | None exists |
| R-5 | Open checks O-1, O-2, O-3, O-7 and closing TBD-2 | owner tasks | Open |
| R-6 | Close-out: update plan status, tidy untracked files, PR to `main` | S (0.25 d) | Not done |

Order: R-0, then R-2 and R-3 (they work on the in-process runner and do not depend on Redis), then R-1, then R-4 (evidence must describe what was really delivered), then R-5 and R-6. If time runs short, plan section 3.1 allows cutting from the end: wider Playwright first, then R-1 (stay on the in-process runner and record the deviation from SCOPE section 4).

## 2. R-0: verification pass (do first)

Goal: find out which definition-of-done items already hold, so the rest of the plan targets real gaps and not guesses.

Run, and record each result in a scratch table that later feeds R-4:

1. `npm run typecheck` and `npm run lint`: 0 errors (DoD 15).
2. `npm test` (shared, API against Postgres, web): all pass (DoD 16).
3. `npm run test:cov -w @spectrace/api`: line coverage at least 80 % with the AI files included (DoD 14, R-11).
4. OpenAPI: the freshness test passes; `npx @redocly/cli@1 lint docs/openapi.json` is valid; the file documents 43 operations, not 39 (DoD 3).
5. Permission matrix covers all 37 project routes, and the coverage test passes (DoD 2).
6. Race suites A1-A11 and the three lock-holder cases pass 20 of 20 rounds (DoD 11).
7. `npm run perf -w @spectrace/api`: row 41 p95 at most 300 ms, the 202 request p95 at most 500 ms (Performance DoD). Check that `apps/api/perf/scenarios.ts` has both scenarios; add them if not.
8. Document amendments D-8 (C-24..C-42) are applied in SRS, SDD, ERD, DEF and PERM (DoD 19). Grep each for a C-number marker or the changed wording.
9. Migration `0005`: `ai_job_guard` and `ai_job_terminal_state` are listed and tested in `integrity.spec.ts` (DoD 7). Seed matches the shared result schemas (DoD 9).

Output: a list of failures. Each failure becomes a fix task inside R-0 and must be closed before R-1 starts. Expected: small items (a missing perf scenario, stale OpenAPI count, a doc amendment not applied).

Done when: every DoD item 1-16 is either confirmed or fixed, except 13 (needs R-1).

## 3. R-1: P2-4 Redis and BullMQ runner

Design is already specified in P2_PLAN section 4 (P2-4) and sections 2.4, 2.5, 2.9. Work breakdown:

| Step | Task | Files |
|---|---|---|
| 1 | Install `bullmq` in `@spectrace/api`; add `redis:7` to Compose with a healthcheck and `--save '' --appendonly no` | `apps/api/package.json`, `docker-compose.yml` |
| 2 | `BullMqRunner` (producer): `queue.add('run', {jobId}, {jobId: "<id>:<attempt>", delay, attempts: 1, removeOnComplete, removeOnFail})`. Retries are scheduled by our processor so Postgres stays the record of attempts | `src/ai/runners/bullmq.runner.ts` |
| 3 | Select the runner from `AI_RUNNER` in the module; in `bullmq` mode the API only enqueues and never runs attempts or recovery | `src/ai/ai.module.ts`, `provider.factory.ts` neighbours |
| 4 | Worker process: Nest application context, no HTTP, `AiWorkerModule`; BullMQ `Worker` with `AI_CONCURRENCY` calling `JobProcessor.runAttempt`; re-add on `retry(delay)`; graceful close on SIGTERM | `src/worker.ts`, `src/ai/ai-worker.module.ts` |
| 5 | Recovery at worker start, plus a sweep every `AI_SWEEP_MS` (default 30 s, add to `env.ts`) that re-enqueues `queued` jobs missing from Redis and resets stale `processing` jobs | `src/ai/recovery.service.ts` |
| 6 | Scripts `worker` and `start:worker`; `.env.example` entries; README "Running the worker" | `apps/api/package.json`, `.env.example`, `README.md` |
| 7 | CI: `redis:7` service and `REDIS_URL` in the test job | `.github/workflows/ci.yml` |
| 8 | Tests with `describeIfRedis` (skip when `REDIS_URL` is unset): the 7 cases in P2_PLAN P2-4 (enqueue and complete; API never claims; 2 s and 4 s retry delays; kill worker mid-attempt then recover; FLUSHALL loses no job; Redis down at request time still returns 202; same job added twice runs one attempt) | `test/ai/bullmq.e2e.spec.ts` |
| 9 | Render: decide whether `render.yaml` stays in-process (recommended; the free tier has no Redis) and state it in the README | `render.yaml`, `README.md` |

Constraints:
- Docker is not available on the development machine (R-5 in the plan), so these suites only run in CI. Open a draft PR early so CI exercises step 8 while later steps are still in progress. Verifying Compose itself stays open item O-7.
- One job-running process is the supported deployment (R-7); the README must say so.
- No transaction is open during a provider call, and the fence and claim logic from P2-1e must be reused unchanged.

Done when: DoD 13 holds in CI, including the Redis-loss test, and `AI_RUNNER=in-process` still passes the whole suite.

## 4. R-2: demo script (P2-5a)

Add to the README demo section, matching the seed and the mock provider:

- J-AI-1: `qa@` generates 3 drafts on "Password reset", watches the job, opens a draft.
- J-AI-2: `reviewer@` approves an AI draft; `qarev@` gets `SELF_REVIEW` on seeded TC6.
- J-AI-3: `re@` analyses "Login lockout" v3 and reads the findings.
- J-AI-4: a failed job (statement containing `[[mock:error-500]]`) shows on the dashboard and the AI jobs page.
- A note: the demo runs on the mock unless the Groq variables are set; Render demo seed note for the hosted instance.

Walk each step in the running app (or Playwright) once so the script is true. Done when a person who has not seen the project can follow it without help.

## 5. R-3: Playwright, axe, keyboard (P2-5b)

Set the e2e env in CI: `LLM_PROVIDER=mock`, `LLM_MOCK_DELAY_MS=1500`, `AI_RUNNER=in-process`.

Add to `apps/web/e2e/ai.spec.ts` (two exist; four remain, and the existing one should be checked against the planned names):

1. generation: queued, then processing, then completed; drafts appear in the review queue (reseed first)
2. polling stops at a terminal state: no `ai-jobs` request for 6 s after completion
3. the requester gets `SELF_REVIEW` on their own AI draft; another reviewer approves it
4. analysis findings render as text, including the `[[mock:html]]` payload
5. a failed job shows its fixed message on the job page and in the dashboard failed list
6. AI controls are hidden for the Reviewer

Also:
- axe at 1280 and 375 px on the AI jobs list, the job page, and requirement detail with the panel open: 0 serious or critical issues (extend `axe.ts` callers).
- Keyboard path through the panel (count input, submit, link to the job) in `keyboard.spec.ts`.
- Keep UI work to spec only (project preference): no new styling, only fixes that axe or the tests demand.

Done when `npm run e2e -w @spectrace/web` passes locally at both widths and in CI.

## 6. R-4: evidence and documents (P2-5c)

1. `docs/P2_EVIDENCE.md`, modelled on `P1_EVIDENCE.md`: every FR-AI-001..019, IR-LLM-001..005, NFR-PERF-004, NFR-REL-004 and NFR-OBS-002 mapped to its test or inspection. Take results from R-0. If R-1 is cut, mark NFR-REL-004 as not delivered with the reason.
2. SDD: add "P2 outcomes" (what was built, deviations, perf numbers for row 41 and the 202 request, Groq smoke result of 2026-12-15, the P2-4 outcome note).
3. SRS section 5.3: close TBD-2 with the chosen model and provider.
4. Update the status line at the top of `P2_PLAN.md` and tick DoD items 1-20.

## 7. R-5: open checks that need the owner

| # | Check | Needed by | Action |
|---|---|---|---|
| O-1 | Groq free-tier rate limits for gpt-oss-20b | Before relying on Groq for the demo | Read the account's limits page and record them in the README; set `LLM_MAX_TOKENS` and `AI_CONCURRENCY=1` accordingly |
| O-2 | Groq prompt-logging and retention terms | Before any non-seed data goes to Groq | Read and record the outcome in SRS 3.2; until then only seed or public text is sent |
| O-3 | gpt-oss-20b at 4-bit on Kaggle (IR-LLM-004) | Evidence only | Run once, or record IR-LLM-004 as not verified |
| O-7 | Compose with Redis on a real Docker host | After R-1 | Run `docker compose up` once and record the result; CI covers the services meanwhile |

Claude cannot do these for the user; each must be recorded as done or open with an owner in R-4.

## 8. R-6: close-out

- The two untracked files (`SpecTrace_AI_Project_Proposal.docx`, `docs/SpecTrace AI The Complete Guide.pdf`): decide to commit under `docs/` or add to `.gitignore`; do not leave them untracked.
- Open a PR from `p2-ai-features` into `main` after R-0 and R-3 are green (do not wait for R-1 if it is long; P2-4 can ship as a second PR).
- Confirm the Render deployment still builds after the merge.

## 9. Risks specific to the remaining work

| Risk | Mitigation |
|---|---|
| BullMQ suites cannot run locally | Draft PR early, iterate against CI |
| R-0 finds many small failures and delays the rest | Time-box to half a day; defer cosmetic doc gaps into R-4 |
| Playwright flakiness from background jobs leaking between tests | Reseed before each journey; stop the runner before truncating (plan R-6) |
| Groq limits fail a live demo | Demo on the mock by default; Groq only when O-1 is known |

## 10. Definition of done for the remaining work

All of P2_PLAN section 10 holds, with DoD 13 either passing in CI or recorded as a cut with the deviation noted in the SDD, and R-5 items each marked done or open with an owner.

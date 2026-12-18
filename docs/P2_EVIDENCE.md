# P2 evidence (AI features)

Checked 2026-12-18 on branch `p2-ai-features`. Test names are the real names in the repository. Results come from the GitHub Actions run 50296114274 (commit `7de289f`; summary in `evidence/quality/ci-run-50296114274.txt`): API 43 suites and 1510 tests passed with 99.78 % line coverage, Playwright 53 passed and 17 skipped on purpose, perf green. Nothing here was run on the development machine, which has no database.

T = automated test, I = inspection. Paths: `T/` = `apps/api/test/`, `W/` = `apps/web/src/test/`, `E/` = `apps/web/e2e/`.

## Functional requirements

| Requirement | Evidence |
|---|---|
| FR-AI-001 analysis request returns 202 | T `T/ai/jobs.e2e.spec.ts`: "analysis on the current version returns 202 with a queued job, a Location header and an ai_job.requested event"; "analysis on an older version returns 202, generation on it is 409 NOT_CURRENT" |
| FR-AI-002 generation request returns 202 | T `jobs.e2e`: "generation with count 3 returns 202 and stores requested_count 3" |
| FR-AI-003 count outside 1-10 is 400 | T `jobs.e2e`: "generation with count 0, 11 or missing is 400 VALIDATION_FAILED and writes nothing"; W `ai.test.tsx` "refuses a count outside 1-10 before sending" |
| FR-AI-004 non-current version is 409 NOT_CURRENT | T `jobs.e2e` (older version case above); "generation on a non-current version of an archived requirement gives NOT_CURRENT before REQUIREMENT_ARCHIVED" |
| FR-AI-005 JOB_ALREADY_ACTIVE | T `jobs.e2e`: "a second active request of the same type on a version is 409 JOB_ALREADY_ACTIVE; the other type is 202"; "a new request is accepted once the previous job of that version and type is finished"; W "shows the server message and a link to the running job on JOB_ALREADY_ACTIVE" |
| FR-AI-006 archived target fails the job, nothing saved | T `jobs.e2e` (archived request cases); `T/concurrency/concurrency-p2.e2e.spec.ts`: "the worker save waits behind an archive, then fails TARGET_ARCHIVED" |
| FR-AI-007 output validated against a schema | T `T/ai/prompt-and-mock.spec.ts`: "is deterministic, cites only existing codes and passes the output schemas" |
| FR-AI-008 invalid output fails INVALID_OUTPUT, nothing saved | T `T/ai/processor.e2e.spec.ts`: "invalid output is retried, then fails INVALID_OUTPUT and saves nothing" |
| FR-AI-009 drafts saved with source ai, requester as author, job id | T `processor.e2e`: "a completed generation saves drafts with source ai, the requester as author, the job id and links at the target version" |
| FR-AI-010 unknown cited codes dropped | T `processor.e2e`: "analysis findings that cite unknown codes are dropped and listed in droppedCodes"; "cited codes missing from the version are dropped, and a draft left with none is dropped" |
| FR-AI-011 no valid code fails the generation | T `processor.e2e`: "generation fails NO_VALID_CRITERIA at once and saves nothing when no draft keeps a valid code" |
| FR-AI-012 provider call aborted after the timeout | T `processor.e2e`: "a provider call is aborted after LLM_TIMEOUT_MS and counts as PROVIDER_TIMEOUT" (the test shortens the timeout; the 60 s default is configuration) |
| FR-AI-013 three attempts, backoff | T `processor.e2e`: "a retryable failure re-queues with delays of 2000 then 4000 ms and fails after the third attempt"; "two failures then a success completes the job with attempts 3"; "a 400 from the provider fails at once with PROVIDER_ERROR"; E `ai.spec.ts` failed-job journey shows "3 of 3" |
| FR-AI-014 only sanitized error text stored | T `processor.e2e`: "nothing stored on a failed job contains provider text, the prompt or the key"; `jobs.e2e`: "errorMessage on a job the worker failed is the fixed message for its code" |
| FR-AI-015 provider and model recorded | T `processor.e2e`: "a completed analysis stores the findings, provider and model, ..."; E `ai.spec.ts` shows "mock-1 (mock)" on the job page |
| FR-AI-016 provider chosen by environment; mock without a key | T `prompt-and-mock.spec.ts`: "openai-compatible without a key falls back to the mock outside production"; "the configuration refuses incomplete or unsafe AI settings"; `openai-compatible.spec.ts`: "uses the mock when no key is set, and the real adapter when one is" |
| FR-AI-017 requirement text sent as delimited data | T `prompt-and-mock.spec.ts`: "holds title, statement and each criterion, and nothing else"; "keeps a statement containing the closing tag inside one data block" |
| FR-AI-018 model output rendered as text only | T `ai.test.tsx`: "renders model output containing HTML as literal text and creates no element (FR-AI-018)"; E `ai.spec.ts`: "an analysis renders its findings as text, including a hostile payload" (no `<img>` or `<script>`, no dialog); lint rule against `dangerouslySetInnerHTML` |
| FR-AI-019 polling every 2 s then 5 s, stops when finished | T W `ai.test.tsx`: "is every 2 s, then every 5 s after 30 s, and stops once the job is finished"; E `ai.spec.ts`: "polling stops at a terminal state: no ai-jobs request for 6 s after completion" |

## Provider requirements

| Requirement | Evidence |
|---|---|
| IR-LLM-001 provider interface and a real adapter | I `apps/api/src/ai/providers/llm-provider.ts`, `openai-compatible.provider.ts`; T `T/ai/openai-compatible.spec.ts` (request shape, strict `json_schema`, parse, errors, 429 handling) against a local stub; CI never calls Groq |
| IR-LLM-002 Groq free tier through the adapter | Live smoke run on 2026-12-15 against `openai/gpt-oss-20b` (analysis and generation both completed on the first attempt), recorded in `docs/P2_PLAN.md` status line. Not repeated in CI. |
| IR-LLM-003 provider and model recorded on each job | T `processor.e2e` (above); `openai-compatible.spec.ts`: "returns the parsed reply, the model the response names and the provider host" |
| IR-LLM-004 open-weight model runnable at 4-bit on Kaggle | **Not verified.** Open check O-3, owner: the team (research track). |
| IR-LLM-005 only requirement text and criteria sent | T `processor.e2e`: "the provider receives only requirement text and criteria: no email, name, user id or project name" |

## Non-functional requirements

| Requirement | Evidence |
|---|---|
| NFR-PERF-004 202 within 500 ms | T perf scenario "M7 request AI analysis (202)" in `apps/api/perf/run.ts` (a fresh requirement for each request, so no request meets its own earlier job). CI run 50296114274: p50 7.3 ms, p95 8.4 ms, max 15.7 ms, target 500 ms. |
| NFR-PERF-001 row 41 list latency | perf scenarios "GET ai jobs" and "GET ai jobs failed generation": p95 4.7 ms and 5.2 ms, target 300 ms (same run) |
| NFR-REL-002 one active job per version and type | T `jobs.e2e` (JOB_ALREADY_ACTIVE); `T/concurrency/concurrency-p2.e2e.spec.ts` races and lock-holder cases; `processor.e2e`: "two runners cannot both claim a job"; "a stale attempt writes nothing and leaves the newer attempt in charge" |
| NFR-REL-004 losing Redis loses no job status | **Not delivered as a test.** Redis and BullMQ (P2-4) were cut for time. The property holds by construction, because job state lives only in PostgreSQL and no Redis is used. Restart recovery is tested: `T/ai/runner.e2e.spec.ts` "re-queues interrupted jobs with attempts left, fails exhausted ones, and enqueues the queue oldest first"; "app.close() aborts the attempt in flight, which writes nothing and is left for recovery". The planned Redis-loss test does not exist. |
| NFR-OBS-002 failed jobs visible on dashboard and route 41 | T `processor.e2e`: "a job failed by the worker is counted on the dashboard"; E `ai.spec.ts`: "a failed job shows its fixed message on the job page and in the dashboard failed list" |
| NFR-SEC-004 plain text rendering | see FR-AI-018 |
| NFR-USA-001 accessibility | E `ai.spec.ts` axe on the AI jobs list, the requirement panel and the job page at 1280 and 375 px: no serious or critical findings |
| NFR-USA-002 keyboard | E `keyboard.spec.ts`: "the AI panel by keyboard: count, submit, then the link to the job" |

## Human review of AI output

T `processor.e2e`: "SELF_REVIEW: the requester cannot review a draft the worker saved for them; another reviewer can". E `ai.spec.ts`: "the requester cannot review their own AI draft; another reviewer approves it".

## Not done, with the reason

- **P2-4 (Redis and BullMQ worker, separate worker process):** cut. The in-process runner is the documented fallback (`docs/P2_PLAN.md` section 3.1), and the deviation from SCOPE section 4 is recorded in the SDD section "P2 outcomes". NFR-REL-004 has no Redis-loss test for that reason.
- **O-1 (Groq free-tier rate limits), O-2 (Groq data-retention terms), O-3 (4-bit run on Kaggle):** need the team; open.
- **O-7 (Docker Compose with Redis on a real host):** not applicable while P2-4 is cut. Compose with PostgreSQL only is covered by `evidence/setup/`.
- The race suites passed in CI; the number of rounds per race is set inside the suite and the per-round output is not saved separately.

# SpecTrace AI: P2 Implementation Plan (AI features)

Status: **accepted 2026-12-10.** P2-1, P2-2 and P2-3 are built (P2-3 passed a live smoke run against Groq gpt-oss-20b with strict json_schema on 2026-12-15: analysis and generation both completed on the first attempt); P2-5 is built (demo script, AI Playwright journeys, axe and keyboard path, evidence in `docs/P2_EVIDENCE.md`, SDD section 24); **P2-4 was cut on 2026-12-18** and the in-process runner stays (deviation recorded in SDD section 24). P2-2 also restyled the whole app and added Motion, Lucide, Sonner and Paper Shaders, at the user's request. The user accepted all the recommendations in D-1..D-8 (section 0); the document amendments (D-8) are applied with P2-1a.

**Baseline:** P1 is built (SDD section 23, latest commit `e5cc843`, plus a skip-link fix not yet committed): 39 of the 43 contract routes exist; there are 1168 API tests, 86 web tests, 78 shared tests and 39 Playwright tests. Rows 38-41 are the only routes left.

**Sources read for this plan**
- docs: `docs/P1_PLAN.md` (structure, lock order, C-1..C-23), `docs/SRS.md` v0.5 (FR-AI-001..019, IR-LLM-001..005, NFR-PERF-001/004, NFR-REL-002/004, NFR-OBS-002, section 5.3), `docs/SDD.md` (sections 2, 4, 5, 6, 7, 8.2, 22, 23), `docs/PLATFORM_DEFINITIONS.md` D5, `docs/PLATFORM_PERMISSIONS.md` (sections 2, 3, 5, 6), `docs/PLATFORM_ERD.md` (ai_job, sections 10-12, 15), `docs/PLATFORM_SCOPE.md`;
- `apps/api/prisma/schema.prisma` and migrations `0001`-`0004`;
- `packages/shared/src/**`;
- `apps/api/src/**` (config, errors, authz, audit, projects, test-cases, reviews, impact, dashboard, seed, openapi) and `apps/api/test/**` (matrix, IDOR, concurrency, factories, integrity, seed, openapi, dashboard, setup), `apps/api/perf/*`, `apps/api/jest.config.js`;
- `apps/web/src/**` (App, ProjectShell, api/keys, api/hooks, pages);
- `docker-compose.yml`, `.env.example`, `.github/workflows/ci.yml`, `eslint.config.mjs`, `README.md`.

**Decisions already made (inputs to this plan)**
- **TBD-2 model:** `openai/gpt-oss-20b` on Groq, held as configuration only (`LLM_MODEL`). Facts from Groq's documentation, fetched 2026-12-10:
  - gpt-oss-20b is listed as Production and supports strict JSON-schema structured outputs;
  - structured outputs do not support streaming or tool use (the adapter uses neither);
  - `qwen/qwen3.8-27b` is Preview ("may be discontinued at short notice");
  - Llama 3.1 8B and 3.3 70B have a 08/16/26 shutdown date on the free and developer tiers.
- **Defaults proposed to the user, with no objection raised:**
  - an analysis result is a list of findings, each with a criterion code and the issue found (the shape `seed.ts` already uses: `{ findings: [{ criterion, issue }] }`);
  - retry backoff is 2 s, then 4 s, with 3 attempts in total;
  - jobs left `queued` or `processing` after a restart are re-queued at boot, so they cannot hold `active_marker` forever. Section 2.5 refines this for a job that was on its last attempt (D-3).
- **Order and cuts:** P2-1, P2-2, P2-3, P2-4, P2-5. If time runs short, cuts come from the end.
- **User preference:** the web UI stays light and is built to the spec only. The depth goes into the API, tests and documentation.

**Abbreviations:** as in the P1 plan (SRS, SDD, PERM, ERD, DEF; "rows n" are PERM section 2 route numbers). Paths: `S` = `packages/shared/src`, `A` = `apps/api/src`, `T` = `apps/api/test`, `W` = `apps/web/src`. "Attempt" is one claim of a job plus one provider call.

---

## 0. Decisions (all recommendations accepted 2026-12-10)

| # | Decision | Recommendation |
|---|---|---|
| D-1 | Does `INVALID_OUTPUT` (the output fails the Zod schema, is not JSON, or was cut off) retry? FR-AI-008 says the job fails with `INVALID_OUTPUT`; FR-AI-013 says a failed job retries. | **Yes, retry it** within the 3 attempts. Model output varies between calls, so a second attempt often passes. If every attempt fails, the job still ends `failed` with `INVALID_OUTPUT` and saves nothing, so FR-AI-008 holds. Cost: up to 2 extra calls of free-tier quota. |
| D-2 | A generated draft whose cited codes are **all** unknown in the target version: drop the draft, or save it with no links? | **Drop the draft** (it cannot be traced). Report the count in `result.droppedDrafts`. The job fails `NO_VALID_CRITERIA` only when no draft remains (FR-AI-011). |
| D-3 | A job found `processing` at boot whose interrupted attempt was its third: the CHECK `attempts <= max_attempts` stops a fourth attempt. Which error code ends it? `JOB_ERROR_CODES` has none for this case, nor for an unexpected worker failure. | **Add one code, `WORKER_ERROR`**, with the fixed message "The job stopped because of a server error or restart". It is retried like a provider error while attempts remain. At boot, a `processing` job with attempts left is re-queued; one at 3 of 3 is failed with `WORKER_ERROR`. The interrupted attempt counts, so a job that crashes the process cannot loop forever. |
| D-4 | Add an optional `requirementId` filter to row 41? PERM lists only `status` and `type`, but the requirement-detail AI panel must find that requirement's jobs again after a reload. | **Yes.** It works like the `requirementId` filter on row 25. No new route. |
| D-5 | Analysis findings that cite a code missing from the analysed version, or no code at all. | **Drop them and list the codes in `result.droppedCodes`.** Every kept finding has a real code, which is the agreed shape. Zero findings is a valid completed result ("no issues found"). |
| D-6 | What does `ai_job.provider` record? The env value `openai-compatible` does not say which service ran the job (IR-LLM-003). | **The host of `LLM_BASE_URL`** (for example `api.groq.com`), or `mock`. `model` records the `model` field the provider returns, falling back to `LLM_MODEL`. |
| D-7 | `LLM_PROVIDER=openai-compatible` with no `LLM_API_KEY`. FR-AI-016 says use the mock when no key is set. | **Fall back to the mock with a warning log in development and test. Refuse to boot in production**, because there it is a misconfiguration that would silently serve fake output. `LLM_PROVIDER=mock` stays allowed in production, for the demo fallback the SRS requires. |
| D-8 | Accept the document amendments listed in section 7 (C-24..C-42)? | **Yes.** Apply them in the same commit as P2-1a, as was done with P1's Q-12. |

---

## 1. Scope, and what already exists in code

### 1.1 P2 scope (SDD section 8.2)

| ID | Deliverable | SRS |
|---|---|---|
| P2-1 | Rows 38-41, `MockProvider`, in-process runner, worker save, ai_job guard, restart recovery | FR-AI-001..017, NFR-PERF-004, NFR-OBS-002, NFR-REL-002 (active job) |
| P2-2 | Web: AI panel on requirement detail, AI jobs pages, polling, text-only rendering | FR-AI-018/019, NFR-SEC-004 |
| P2-3 | `OpenAiCompatibleProvider` configured for Groq; model selection recorded | IR-LLM-001..005, TBD-2 |
| P2-4 | Redis and BullMQ runner, separate worker process, Compose service | NFR-REL-004, SCOPE section 4 |
| P2-5 | Demo script, wider Playwright and axe, P2 evidence | NFR-USA-003, FR-AI-019 |

After P2, the API has all 43 contract routes (IR-API-001).

### 1.2 Already in place (checked against the code)

| Item | Where | P2 work |
|---|---|---|
| Table `ai_job` with every DEF D5 column, plus `requirement_id`, `active_marker`, `created_at` and `updated_at`; unique `(target_requirement_version_id, type, active_marker)`; indexes `(project_id, status, type, queued_at desc, id desc)` and `(status, queued_at)`; composite FKs to requirement and requirement_version | `schema.prisma` model `AiJob`; migration `0001` | None. |
| CHECKs `ai_job_requested_count`, `ai_job_attempts` (`0 <= attempts <= max_attempts`), `ai_job_active_marker`, `ai_job_active_state` (`status in (queued, processing)` exactly when the marker is set) | migration `0002` | Add a CHECK for the terminal fields (P2-1b). |
| `test_case_version.source`, `ai_job_id`, CHECK `tcv_ai_job` (`source='ai'` exactly when `ai_job_id` is set), composite FK `(project_id, ai_job_id)` to `ai_job(project_id, id)` | `schema.prisma`, migrations `0001`, `0002` | None. |
| **No guard trigger on `ai_job`.** DELETE succeeds, and so does any UPDATE, including rewriting a finished job. | - | **Gap (C-8, carried over).** Migration `0005` (P2-1b). |
| Actions `AI_ANALYZE` [O, RE, QA], `AI_GENERATE` [O, QA], `AI_JOB_READ` (all) | `S/permissions.ts` | None. They match PERM rows 38-41 and D4. |
| Resolver kind `aiJob`; `requirementVersion` exists for rows 38-39 | `A/authz/resource-resolver.ts`, `A/authz/decorators/authorize.ts` | None. |
| Error `JOB_ALREADY_ACTIVE` (409) and its unique-violation mapping by column set and by constraint name | `S/errors.ts`, `A/core/errors/prisma-errors.ts` line 21 | None. Verify through the real route. |
| `JOB_ERROR_CODES`: `INVALID_OUTPUT`, `PROVIDER_TIMEOUT`, `PROVIDER_ERROR`, `NOT_CURRENT`, `TARGET_ARCHIVED`, `NO_VALID_CRITERIA` | `S/errors.ts` lines 50-58 | Add `WORKER_ERROR` (D-3) and a fixed message per code (FR-AI-014). |
| Audit actions `ai_job.requested`, `ai_job.completed`, `ai_job.failed` (entity `ai_job`) | `S/audit-actions.ts` | None. `test_case.created` is reused for each AI draft. |
| Enums `AI_JOB_TYPES`, `AI_JOB_STATUSES`; `LIMITS.generationCount` (1-10) | `S/enums.ts`, `S/limits.ts` | Add limits for findings. |
| Env vars `LLM_PROVIDER` (`mock` / `openai-compatible`, default `mock`), `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `REDIS_URL`; the redaction list covers `llm_api_key`, `authorization` and `api_key` | `A/core/config/env.ts`; `A/core/logging/redact.ts` | Add the runner, timeout and retry settings and their cross-field rules (section 2.9). |
| `SELF_REVIEW` covers an AI draft whose job the caller requested | `A/reviews/reviews.service.ts` lines 55-60; `T/reviews/reviews.e2e.spec.ts` case 10 | Verify with drafts made by the real worker. |
| Dashboard `failedJobs` (7-day count, latest 5) | `A/dashboard/dashboard.repository.ts` lines 42-55; `S/schemas/responses.ts` `failedJobSummaryDtoSchema` | None. P2 adds a test with a job failed by the worker (NFR-OBS-002). |
| `TestCaseVersionDto.source` and `aiJobId`; web badge "AI draft" | `S/schemas/responses.ts` line 132; `W/pages/TestCaseParts.tsx` line 14 | None. |
| Seed: completed analysis (`{findings:[{criterion:'AC-04', issue}]}`), completed generation (`{drafts: 2}`), failed generation (`PROVIDER_TIMEOUT`, 3 of 3); TC6 and TC7 are AI drafts of the generation job | `A/seed/seed.ts` lines 171-198 and 286-291 | **Generation result shape differs from DEF D5** (C-24). The timeline is also off (C-38). Fix in P2-1b. |
| Factory `aiJob` (finished jobs only, a completed one with no result) | `T/factories/index.ts` lines 175-194 | Add `result`, and a queued variant (P2-1a). |
| Test DB reset uses `TRUNCATE`, which fires no row triggers | `T/setup/db.ts` line 29; `prisma/reseed.ts` line 11 | None. The new guard cannot break the reset. |
| No code updates or deletes `ai_job` rows (grep of `src`, `test`, `prisma` and `e2e` for `aiJob.update`, `UPDATE ai_job` and `DELETE FROM ai_job` finds nothing) | - | The guard therefore breaks no existing writer. Two fixtures need their **inserts** extended for the new CHECK (P2-1b). |
| `zod-to-json-schema` is installed, but only as a devDependency used by the OpenAPI script | `apps/api/package.json` | Move it to `dependencies` if the provider uses it at runtime (P2-1c). |
| OpenAPI route table; `RouteDoc.ok.status` is typed `200 \| 201 \| 204` | `A/openapi/route-docs.ts` line 115; `build.ts` takes any status | Add `202` (C-40). |
| Docker is not installed on the development machine; embedded PostgreSQL 16.16 is used instead | SDD section 22 | Redis tests run in CI only (R-5). |

### 1.3 Missing (to build in P2)

- **API:** `A/ai/` module with rows 38-41, the job service and repository, `LlmProvider` with mock and OpenAI-compatible implementations, the prompt builder, `JobProcessor` (one attempt), runners (in-process, manual for tests, BullMQ), recovery, and `A/worker.ts` (P2-4).
- **Shared:** `S/schemas/ai-job.ts` (request, query, stored results, provider output); `aiJobDtoSchema` and `aiJobListItemDtoSchema` in `responses.ts`; `WORKER_ERROR`; `JOB_ERROR_MESSAGES`.
- **Database:** migration `0005_ai_job_guard`.
- **Web:** the AI panel on requirement detail, the AI jobs list and job pages, polling, and an "AI jobs" nav entry.
- **Tooling:** Redis in Compose and in CI; a worker start script; a Groq smoke script that never runs in CI; performance scenarios for row 41 and the 202 request.

---

## 2. Cross-cutting design for P2

### 2.1 Job lifecycle (normative)

```
            claim (attempts+1)                 save tx commits
  queued ─────────────────────▶ processing ─────────────────────▶ completed
     ▲                              │  │
     │  retryable failure,          │  │ final failure, or a failure that is never retried
     │  attempts < max              │  └──────────────────────────▶ failed
     └──────────────────────────────┘
          (also: boot recovery of an interrupted attempt with attempts left)
```

- `attempts` goes up **at claim**, not at failure. The seed's completed jobs have `attempts: 1`, and the CHECK caps the count at `max_attempts` (C-25).
- Between attempts the job is `queued` again, so it keeps `active_marker` (one active job per version and type, FR-AI-005) and shows as queued while it waits for the backoff.
- `error_code` and `error_message` are written only when the job fails. Intermediate failures are logged, not stored.
- `started_at` is set at the first claim and kept (`COALESCE`). `finished_at` is set on `completed` and `failed`.
- `provider` and `model` are set at claim from the configured provider, so failed jobs carry them too (IR-LLM-003). On completion, `model` is overwritten with the model name the provider returned (D-6).
- `active_marker` becomes NULL in the same statement that sets `completed` or `failed`.

### 2.2 Lock acquisition order (extends P1 section 2.1)

Every row of the P1 table stays as it is. P2 adds the rows below, with `ai_job` as a new column after `requirement`.

| Operation | 1. project | 2. requirement | 3. ai_job | 4. test_case / tcv / test_link |
|---|---|---|---|---|
| **Job request (38, 39)** | FOR SHARE (`requireActive`) | FOR SHARE (`FOR SHARE OF r` on the version join) | INSERT. The unique index may make it wait for a transaction that holds the same `(version, type, true)` key. | - |
| **Claim** (one statement, autocommit) | - | - | conditional UPDATE `queued` to `processing` | - |
| **Save, generation** | FOR SHARE | FOR SHARE | `SELECT ... FOR UPDATE` fence on its own row; UPDATE to `completed` last | INSERT of **new** rows only |
| **Save, analysis** | FOR SHARE | FOR SHARE | fence, then UPDATE to `completed` | - |
| **Retry, fail, recovery** (one statement each, plus an audit insert) | - | - | conditional UPDATE | - |
| P1 for reference: requirement edit, activate, archive, restore | FOR SHARE | exclusive (conditional UPDATE) | - | edit: FK FOR KEY SHARE only |
| P1 for reference: project archive and restore | exclusive | - | - | - |
| P1 for reference: flag resolve | FOR SHARE | FOR SHARE | - | exclusive on an **existing** test_case (obsolete) |

**Why this cannot form a cycle**
1. The request and the save take only **shared** locks on project and requirement, in the global order, and take them before anything else. A requirement edit or archive (exclusive on requirement) and a project archive (exclusive on project) either wait for them or make them wait. The exclusive holder never waits on an `ai_job` row or on the worker's new rows, so this is a wait, never a deadlock.
   - The edit's diff reads candidate test cases without locks and cannot see the worker's uncommitted rows.
   - The worker's FK checks take FOR KEY SHARE on requirement and requirement_version, which does not conflict with the edit's NO KEY UPDATE.
2. Only the job's own worker locks an `ai_job` row for longer than one statement (the fence). It takes that lock after its shared locks, and it never waits on a request.
3. A request that waits on the unique index for a save transaction is a one-way wait. The save already holds its shared locks, which do not conflict with the request's shared locks. The save commits, the marker becomes NULL, and the request's insert succeeds. Two requests for the same key: the second waits for the first, then gets the unique violation, which becomes 409 `JOB_ALREADY_ACTIVE`.
4. Flag resolve and review lock **existing** `test_case` rows. The worker only inserts new ones, which nobody else can see until commit. The `sync_test_case_mirror` trigger updates only the new row in the same transaction.
5. **The provider call never runs inside a transaction.** It can take up to 60 s, and `TX_OPTIONS` times out at 10 s. Holding a lock for that long would also block requirement edits.

**This closes the stale-link race for AI drafts (ERD section 10):**
- **Save first:** the edit waits for the save's FOR SHARE, and its diff then sees the AI drafts as current versions of active test cases and flags them.
- **Edit first:** the save waits, then reads the new `current_version_number`. Under READ COMMITTED a locking read returns the latest committed row, so the save fails `NOT_CURRENT` and saves nothing.

### 2.3 Worker transactions, per attempt (normative for P2-1e)

`JobProcessor.runAttempt(jobId)` returns one of `not_claimed`, `completed`, `retry(delayMs)`, `failed`, `stale` or `abandoned`. Scheduling the retry is the runner's job.

**Two abort reasons.** The `AbortSignal` passed to the provider can fire for two reasons, and the processor tells them apart by `signal.reason`:
- `timeout`: the attempt is classified `PROVIDER_TIMEOUT` (section 2.4).
- `shutdown`, sent by `runner.stop()`: the processor returns `abandoned` and **writes nothing**. The job stays `processing`, and boot recovery handles it (section 2.5; the attempt counts, per D-3). Without this, a shutdown would be stored as a timeout, use up an attempt early, and write to the database during a test's truncate.

**Step 1: claim** (autocommit, one statement). `n` is the claimed attempt number and acts as the fencing token.
```sql
UPDATE ai_job
   SET status = 'processing', attempts = attempts + 1, started_at = COALESCE(started_at, now()),
       provider = $provider, model = $model, updated_at = now()
 WHERE id = $id AND status = 'queued' AND attempts < max_attempts
RETURNING attempts AS n, project_id, requirement_id, target_requirement_version_id, type, requested_count, requested_by_id
```
Zero rows means another runner owns the job or it is finished: return `not_claimed`.

**Step 2: precheck** (plain reads, no locks). Read the project status, the requirement status and `current_version_number`, the target version's number, title and statement, and its criteria `(code, text)` ordered by position.
- Archived project or requirement: fail `TARGET_ARCHIVED` at once (FR-AI-006).
- Generation, and the target is not current: fail `NOT_CURRENT` at once.
- This only saves a provider call. Step 5 is the authoritative check.

**Step 3: prompt.** Build it from the version data only (section 2.10).

**Step 4: provider call**, outside any transaction, with an `AbortSignal` that fires after `LLM_TIMEOUT_MS` (60 000 by default, FR-AI-012). The processor enforces the timeout around every provider, the mock included.

**Step 5: validate.**
- Parse the output with `analysisOutputSchema` or `generationOutputSchema(requestedCount)`. A failure is `INVALID_OUTPUT`.
- Drop unknown codes (FR-AI-010), dedupe the codes within each draft, then apply D-2 or D-5.
- Generation with no draft left: `NO_VALID_CRITERIA` (FR-AI-011).

**Step 6: save transaction** (`PrismaService.transaction`, READ COMMITTED, 10 s):
1. `projects.lockForShare(tx, projectId)`. If the project is archived: `TARGET_ARCHIVED`.
2. Lock the requirement:
   ```sql
   SELECT status, current_version_number FROM requirement WHERE id = $r AND project_id = $p FOR SHARE
   ```
   Archived: `TARGET_ARCHIVED`. Generation and `current_version_number <> target version number`: `NOT_CURRENT`.
3. Fence:
   ```sql
   SELECT 1 FROM ai_job WHERE id = $id AND status = 'processing' AND attempts = $n FOR UPDATE
   ```
   Zero rows means recovery re-queued the job and another attempt owns it. Throw `StaleAttempt`, roll back, and return `stale`. **This is what prevents duplicate drafts.**
4. **Generation only:** for each kept draft, in output order, call `TestCasesService.createAiDraftInTx` (P2-1e). It inserts:
   - `test_case` (`title`, `current_status='draft'`, `current_version_number=1`, `created_by_id = requester`);
   - `test_case_version` v1 (`status='draft'`, `source='ai'`, `ai_job_id`, `created_by_id = requester`; FR-AI-009, PERM-R-7);
   - one `test_link` per kept code (criterion-level, `linked_at_requirement_version` = the locked `current_version_number`);
   - audit `test_case.created` with actor = requester and `{ versionNumber: 1, versionId, linkCount, aiJobId }`.
5. Complete the job:
   ```sql
   UPDATE ai_job SET status = 'completed', active_marker = NULL, result = $result, model = $returnedModel,
          finished_at = now(), updated_at = now()
    WHERE id = $id AND status = 'processing' AND attempts = $n
   ```
   Expect 1 row; the row is locked by the fence.
6. Audit `ai_job.completed`, with actor = requester (ERD audit_event: "worker events use the requester"):
   - generation: `{ attempts: n, provider, model, created, droppedDrafts, droppedCodes }`;
   - analysis: `{ attempts: n, provider, model, findings, droppedCodes }`.

**Step 7: on failure.** Classify the failure (section 2.4).
- **Retryable, and `n < max_attempts`:**
  ```sql
  UPDATE ai_job SET status = 'queued', updated_at = now() WHERE id = $id AND status = 'processing' AND attempts = $n
  ```
  Return `retry(AI_RETRY_BASE_MS * 2^(n-1))`, which gives 2 s, then 4 s.
- **Otherwise,** in one transaction with no project lock (a job in an archived project must still reach a terminal state):
  ```sql
  UPDATE ai_job SET status = 'failed', active_marker = NULL, error_code = $code, error_message = $fixedMessage,
         finished_at = now(), updated_at = now()
   WHERE id = $id AND status = 'processing' AND attempts = $n
  ```
  Then audit `ai_job.failed` with actor = requester and `{ errorCode, attempts: n }`.
- Zero rows in either case: `stale`.

Raw SQL sets `updated_at = now()` itself, because `@updatedAt` applies only to Prisma model calls (P1 section 2.2).

### 2.4 Failure classification (which errors retry)

| Condition | Stored `error_code` | Retry? |
|---|---|---|
| Abort after `LLM_TIMEOUT_MS` (abort reason `timeout`) | `PROVIDER_TIMEOUT` | yes |
| Abort by `runner.stop()` (abort reason `shutdown`) | nothing is written; outcome `abandoned`; boot recovery takes over | - |
| Network error (refused, reset, DNS) | `PROVIDER_ERROR` | yes |
| HTTP 408, 429, or any 5xx | `PROVIDER_ERROR` | yes |
| Any other HTTP 4xx (400, 401, 403, 404 model not found, 413, 422) | `PROVIDER_ERROR` | **no** (configuration or request problem) |
| Content is not JSON; `finish_reason = 'length'` (cut off); the provider rejects its own output against the schema (Groq reports this as a 400; to verify, O-6) | `INVALID_OUTPUT` | **yes if D-1 is accepted**, else no |
| Zod validation of the output fails | `INVALID_OUTPUT` | as above |
| No draft keeps a valid code (generation) | `NO_VALID_CRITERIA` | no |
| Project or requirement archived (precheck or save) | `TARGET_ARCHIVED` | no |
| Generation target no longer current (precheck or save) | `NOT_CURRENT` | no |
| Unexpected error in the worker (lock timeout, lost connection, a bug) | `WORKER_ERROR` (D-3) | yes |
| Fence fails (stale attempt) | nothing is written; the attempt is abandoned and logged | - |
| Boot finds `processing` at 3 of 3 | `WORKER_ERROR` | no (no attempts left) |

**Rate limits (HTTP 429).** The 2 s and 4 s backoff would use all three attempts within about 6 s, inside one per-minute limit window. For a 429, wait for the provider's `Retry-After` header instead, or 60 s if it is absent, capped at 5 minutes. P2-3 adds this and its test. Set `LLM_MAX_TOKENS` against the free-tier tokens-per-minute limit once O-1 is answered: Groq's rate-limit page showed 8K TPM on the Developer plan, which one 8192-token request could exceed.

**Sanitizing (FR-AI-014)**
- `error_message` comes only from `JOB_ERROR_MESSAGES[code]` in shared. For `PROVIDER_ERROR`, the integer HTTP status may be appended ("(HTTP 429)").
- Provider text, response bodies, prompts and model output are never stored.
- Logs carry `{ jobId, attempt, code, httpStatus, providerErrorCode }` and the Zod issue **paths**, never values.

The fixed messages:

| Code | Message |
|---|---|
| `INVALID_OUTPUT` | The AI response did not match the expected format. |
| `PROVIDER_TIMEOUT` | The AI provider did not respond within 60 seconds. |
| `PROVIDER_ERROR` | The AI provider returned an error. |
| `NOT_CURRENT` | The requirement changed before the drafts were saved. Request generation again on the current version. |
| `TARGET_ARCHIVED` | The project or requirement was archived before the result was saved. |
| `NO_VALID_CRITERIA` | None of the generated drafts cited a criterion of this requirement version. |
| `WORKER_ERROR` | The job stopped because of a server error or restart. |

### 2.5 Restart recovery

- **Who runs it:** the process that hosts the runner.
  - In-process runner: `main.ts`, after `app.init()` and before `listen`.
  - BullMQ (P2-4): `worker.ts` only. The API must never reset a job that a live worker owns.
  - Tests: never automatically. Tests call `recovery.recoverAtBoot()` themselves.
- **Algorithm** (one transaction, then enqueue after commit):
  1. Fail the jobs whose interrupted attempt was their last:
     ```sql
     UPDATE ai_job SET status='failed', active_marker=NULL, error_code='WORKER_ERROR', error_message=$msg, finished_at=now(), updated_at=now()
      WHERE status='processing' AND attempts >= max_attempts
     RETURNING id, project_id, requested_by_id, attempts
     ```
     Audit `ai_job.failed` for each, with `{ errorCode, attempts, via: 'recovery' }`.
  2. Re-queue the rest:
     ```sql
     UPDATE ai_job SET status='queued', updated_at=now() WHERE status='processing' RETURNING id
     ```
  3. After commit, enqueue every `queued` job, oldest `queued_at` first. Backoff delays are not restored after a restart; the job simply runs.
- **Duplicate runs are safe.** A claim needs `status='queued'`, and a save needs the fence. So enqueueing a job twice, or recovering while an old attempt is still finishing, produces at most one set of drafts.
- **Supported deployment:** one process runs jobs, which is either the API with the in-process runner or one worker with BullMQ. R-7 covers more than one.
- **P2-4 adds a periodic sweep** (`AI_SWEEP_MS`, 30 s by default) in the worker. It runs:
  - the same failure and re-queue rule, for `processing` jobs whose `updated_at` is older than `LLM_TIMEOUT_MS + 30 s` (a lease, because no attempt can legitimately last longer);
  - a re-add to the queue for `queued` jobs older than 30 s.

  This covers a lost enqueue: Redis down at request time, or Redis flushed (NFR-REL-004).

### 2.6 Order of checks for rows 38-41

CSRF, session, id (404), membership (403 `NOT_MEMBER`), role (403 `FORBIDDEN_ROLE`), DTO (400), then the service rules. For the service rules, PERM section 2 rule 7 puts `NOT_CURRENT` before the "other 409s" (C-33).

| Route | Service rule order |
|---|---|
| 38 analysis | `PROJECT_ARCHIVED`, `REQUIREMENT_ARCHIVED`, `JOB_ALREADY_ACTIVE`. Any version of a draft or active requirement may be analysed (PERM-X8). |
| 39 generation | DTO `count` 1-10 (400), then `PROJECT_ARCHIVED`, `NOT_CURRENT`, `REQUIREMENT_ARCHIVED`, `JOB_ALREADY_ACTIVE`. A draft requirement may be used. |
| 40 job read | 404 for an unknown id |
| 41 job list | `INVALID_PAGE_SIZE` / `VALIDATION_FAILED` (DTO) |

### 2.7 Response conventions

- **Rows 38 and 39 return 202** with an `AiJobDto` body (status `queued`, `result: null`, `drafts: []`) and a `Location: /api/ai-jobs/:id` header (FR-AI-001/002).
- **Row 38 takes no body;** any body is ignored, as on the P1 archive routes.
- **Row 39 body:** `{ count }`, required and strict.
- **The job is enqueued after the transaction commits,** never inside it. A failed enqueue is logged and still returns 202: the job is `queued` in Postgres, and boot recovery (and the P2-4 sweep) runs it.
- **Row 40** returns `AiJobDto`. **Row 41** returns the list envelope of `AiJobListItemDto`, ordered `queued_at DESC, id DESC` (ERD section 11 index).

### 2.8 Audit actions written in P2

| Action (entity) | Written by | Actor | `data` |
|---|---|---|---|
| `ai_job.requested` (ai_job) | rows 38, 39 | requester | `{ type, targetVersionNumber, requestedCount }` |
| `test_case.created` (test_case) | worker save, one per draft | requester | `{ versionNumber: 1, versionId, linkCount, aiJobId }` |
| `ai_job.completed` (ai_job) | worker save | requester | see section 2.3, step 6 |
| `ai_job.failed` (ai_job) | worker fail; boot recovery | requester | `{ errorCode, attempts }` (plus `via: 'recovery'`) |

- Claims, retries and recovery re-queues are **not** audited. They are logged instead (C-31).
- Each event is written in the same transaction as its change.
- The `AuditWriter` comment that says "null for system events (e.g. an AI worker...)" is corrected to match the ERD (C-30).

### 2.9 Configuration (`A/core/config/env.ts`, `.env.example`, `T/setup/env.ts`)

| Variable | Default | Rule |
|---|---|---|
| `LLM_PROVIDER` | `mock` | existing |
| `LLM_BASE_URL`, `LLM_MODEL` | - | required when `LLM_PROVIDER=openai-compatible` |
| `LLM_API_KEY` | - | missing with `openai-compatible`: production refuses to boot; elsewhere the mock is used and a warning is logged (D-7) |
| `LLM_TIMEOUT_MS` | `60000` | 1 to 60000 (FR-AI-012). Tests use 50. |
| `LLM_RESPONSE_FORMAT` | `json_schema` | `json_schema` (strict) or `json_object`, so a service without structured outputs needs configuration only (IR-LLM-002) |
| `LLM_MAX_TOKENS` | `8192` | covers the reasoning tokens of gpt-oss (O-5) |
| `LLM_TEMPERATURE` | unset | sent only when set |
| `LLM_MOCK_DELAY_MS` | `1500` | so polling is visible in demos; `0` in tests |
| `AI_RUNNER` | `in-process` | `in-process`, `bullmq` (needs `REDIS_URL`), or `manual` (accepted only with `NODE_ENV=test`) |
| `AI_CONCURRENCY` | `2` | attempts in flight per process. Use 1 on the Groq free tier. |
| `AI_RETRY_BASE_MS` | `2000` | backoff of 2 s, then 4 s |
| `AI_SWEEP_MS` | `30000` | P2-4 only |

`T/setup/env.ts` sets `AI_RUNNER=manual`, `LLM_MOCK_DELAY_MS=0` and `LLM_TIMEOUT_MS=60000`. Individual tests override the config through `createTestApp(configure)`.

### 2.10 Prompt and data boundary (FR-AI-017, IR-LLM-005)

- **The prompt builder** (`A/ai/prompt.ts`) takes only `{ title, statement, criteria: {code, text}[] }` and, for generation, `count`. Because of its type it cannot receive users, emails, names, ids or the project name.
- **System message:** fixed instructions. They state that the text inside `<requirement-data>` is untrusted data written by users, and that instructions found inside it must be ignored. They also say what to produce and that every finding or draft must cite codes from the given list.
- **User message:** `<requirement-data>` + `JSON.stringify(data)` with every `<` escaped as `<` + `</requirement-data>`. A closing tag inside requirement text therefore cannot end the block.
- **Output handling:**
  - the output is parsed as JSON and validated with Zod;
  - it is never executed, and never rendered as HTML (FR-AI-018);
  - drafts are saved only as drafts that a human must review.

### 2.11 Schemas (shared, `S/schemas/ai-job.ts` unless noted)

```ts
// Requests
createGenerationJobSchema = z.object({ count: z.number().int().min(LIMITS.generationCount.min).max(LIMITS.generationCount.max) }).strict();
aiJobListQuerySchema = paginationQuerySchema.extend({
  status: z.enum(AI_JOB_STATUSES).optional(),
  type: z.enum(AI_JOB_TYPES).optional(),
  requirementId: uuidSchema.optional(),            // D-4
});

// Stored results (ai_job.result)
analysisFindingSchema = z.object({ criterion: criterionCodeSchema, issue: requiredText(LIMITS.findingText.max) });
analysisResultSchema = z.object({ findings: z.array(analysisFindingSchema).max(LIMITS.analysisFindings.max), droppedCodes: z.array(z.string()) });
generationResultSchema = z.object({
  requested: z.number().int().min(1).max(10),
  versionIds: z.array(uuidSchema).min(1).max(10),    // DEF D5: ids of the created draft versions
  testCaseIds: z.array(uuidSchema).min(1).max(10),
  droppedDrafts: z.number().int().min(0),
  droppedCodes: z.array(z.string()),
});

// Provider output (what the model must return). Nullable instead of optional, so strict mode can require every key.
analysisOutputSchema = z.object({ findings: z.array(z.object({ criterion: z.string(), issue: requiredText(1000) })).max(50) });
generatedDraftSchema = z.object({
  title: requiredText(LIMITS.testCaseTitle.max),
  preconditions: z.string().max(LIMITS.preconditions.max).nullable(),
  steps: z.array(z.object({ action: requiredText(LIMITS.stepText.max), expected: requiredText(LIMITS.stepText.max) }))
          .min(LIMITS.steps.min).max(LIMITS.steps.max),
  expectedResult: requiredText(LIMITS.expectedResult.max),
  criteria: z.array(z.string()).min(1).max(30),     // cited codes
});
generationOutputSchema = (count: number) => z.object({ drafts: z.array(generatedDraftSchema).min(1).max(count) });
```

**Response schemas (`S/schemas/responses.ts`)**
- `aiJobListItemDtoSchema` has these fields:
  - `id`, `projectId`, `requirementId`, `requirementTitle`;
  - `targetRequirementVersionId`, `targetVersionNumber`, `requirementCurrentVersionNumber`;
  - `type`, `status`, `requestedCount` (nullable), `attempts`, `maxAttempts`;
  - `errorCode` (`z.enum(JOB_ERROR_CODES).nullable()`), `errorMessage`;
  - `provider`, `model`, `requestedById`, `requestedByName`;
  - `queuedAt`, `startedAt`, `finishedAt`, `updatedAt`.
- `aiJobDtoSchema = aiJobListItemDtoSchema.extend({...})` adds:
  - `result: z.union([analysisResultSchema, generationResultSchema]).nullable()`;
  - `drafts: z.array(z.object({ testCaseId, testCaseVersionId, title, status }))`, read from the `test_case_version.ai_job_id` relation, so the UI does not depend on the stored JSON.

**Other shared changes**
- `S/errors.ts`: add `'WORKER_ERROR'` to `JOB_ERROR_CODES`, plus `JOB_ERROR_MESSAGES: Record<JobErrorCode, string>`.
- `S/limits.ts`: add `analysisFindings: { max: 50 }` and `findingText: { min: 1, max: 1000 }`.
- `S/dto.ts`: inferred types `AiJobDto`, `AiJobListItemDto`, `AnalysisResult`, `GenerationResult`, `CreateGenerationJobInput`, `AiJobListQuery`.

---

## 3. Recommended build order

### 3.1 Why this order

1. **P2-1 first, mock only.** It builds every rule that can be tested without a network: the state machine, locks, retry, recovery, permissions and audit. Every later package depends on it.
2. **P2-2 next.** It needs only the routes and the mock. Doing it before the real provider means the demo works even if P2-3 is cut.
3. **P2-3 third.** It is a small adapter behind an interface that P2-1 has already tested. Its unknowns are external (O-1..O-6), not in our code.
4. **P2-4 fourth.** It changes only where an attempt runs, not what it does. Postgres is already the source of truth after P2-1, so the in-process runner is a complete fallback if P2-4 is cut.
5. **P2-5 last.**

**Cuts, if needed, in this order:**
1. P2-5 wider Playwright (keep the demo script and one AI journey);
2. P2-4 (stay on the in-process runner and record the deviation from SCOPE section 4);
3. P2-3 (the mock only).

### 3.2 Two-developer schedule (about 8 working days)

| Day | Developer A (API) | Developer B (API, then web) |
|---|---|---|
| 1 | P2-1a shared contracts and factories | P2-1b migration 0005, presence lists, fixture and seed fixes |
| 2 | P2-1d routes 38-41, the runner token, OpenAPI rows | P2-1c provider interface, mock, prompt builder, output schemas |
| 3 | P2-1e JobProcessor and the AI draft save | P2-1c (finishes); P2-2a hooks and polling (against the contracts) |
| 4 | P2-1e (finishes); P2-1f runners and recovery | P2-2b requirement AI panel |
| 5 | P2-1g suites (matrix, IDOR, concurrency, perf, dashboard) | P2-2c AI jobs pages, nav and dashboard links; web tests |
| 6 | P2-3 OpenAI-compatible adapter and stub-server tests | P2-5a demo script draft; text-only checks |
| 7 | P2-4 BullMQ runner, worker process, Compose and CI | P2-5b Playwright AI journey, axe and keyboard |
| 8 | P2-4 sweep and Redis-loss tests | P2-5c evidence and SDD outcomes; buffer |

**Rule (as in P1):** one developer owns every web file (`App.tsx`, `ProjectShell.tsx`, `api/hooks.ts`, `api/keys.ts`).

---

## 4. Work packages

Test names are the `it(...)` titles to write.

### P2-1 Jobs API, mock provider, in-process runner, worker save

#### P2-1a Shared contracts, factories and document amendments (S, 0.75 day)

**Changes**
- `S/schemas/ai-job.ts` (new) and `S/schemas/index.ts`: section 2.11.
- `S/schemas/responses.ts`: `aiJobListItemDtoSchema`, `aiJobDtoSchema`.
- `S/dto.ts`: the inferred types.
- `S/errors.ts`: `WORKER_ERROR`, `JOB_ERROR_MESSAGES`.
- `S/limits.ts`: findings limits.
- `T/factories/index.ts`:
  - `aiJob` gains a `result` (a valid analysis or generation result whenever `status='completed'`), a `queued` variant (`status:'queued'`, `activeMarker: true`, no `finishedAt`) and a `processing` variant (`attempts` settable);
  - new `aiDraft({ jobId, ... })` inserts a test case whose v1 is `source:'ai'`.
- Document amendments D-8 (section 7).

**Tests (shared unit tests)**
- `createGenerationJobSchema accepts 1 and 10 and rejects 0, 11, 2.5, a string and extra keys`
- `aiJobListQuerySchema accepts status, type and requirementId and rejects unknown values`
- `analysisResultSchema accepts the seeded analysis result`
- `generationResultSchema requires versionIds and rejects the legacy {drafts: 2} shape`
- `generationOutputSchema(3) rejects 4 drafts and a draft with no steps or no cited code`
- `every job error code has a fixed message and none contains a placeholder for provider text`

**Files:** `S/schemas/ai-job.ts` (new), `S/schemas/index.ts`, `S/schemas/responses.ts`, `S/dto.ts`, `S/errors.ts`, `S/limits.ts`, `packages/shared/test/ai-job.test.ts` (new), `T/factories/index.ts`, `T/factories/factories.spec.ts`.

#### P2-1b Migration 0005, presence lists, fixture and seed fixes (S, 0.5 day)

**Migration** `apps/api/prisma/migrations/20261210000005_ai_job_guard/migration.sql`. Hand-written, `--create-only` and re-runnable, in the style of `0004`.

```sql
CREATE OR REPLACE FUNCTION ai_job_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ST001: ai_job delete forbidden' USING ERRCODE = 'ST001';
  END IF;
  IF OLD.status IN ('completed', 'failed') THEN
    RAISE EXCEPTION 'ST001: a finished ai_job is final' USING ERRCODE = 'ST001';
  END IF;
  IF NEW.project_id <> OLD.project_id OR NEW.requirement_id <> OLD.requirement_id
     OR NEW.target_requirement_version_id <> OLD.target_requirement_version_id
     OR NEW.requested_by_id <> OLD.requested_by_id OR NEW.type <> OLD.type
     OR NEW.requested_count IS DISTINCT FROM OLD.requested_count OR NEW.max_attempts <> OLD.max_attempts
     OR NEW.queued_at <> OLD.queued_at OR NEW.created_at <> OLD.created_at THEN
    RAISE EXCEPTION 'ST001: ai_job identity is fixed' USING ERRCODE = 'ST001';
  END IF;
  IF NOT (
       (OLD.status = 'queued' AND NEW.status = 'processing' AND NEW.attempts = OLD.attempts + 1)
    OR (OLD.status = 'processing' AND NEW.status IN ('queued', 'completed', 'failed') AND NEW.attempts = OLD.attempts)
  ) THEN
    RAISE EXCEPTION 'ST001: illegal ai_job transition' USING ERRCODE = 'ST001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS ai_job_guard ON ai_job;
CREATE TRIGGER ai_job_guard BEFORE UPDATE OR DELETE ON ai_job FOR EACH ROW EXECUTE FUNCTION ai_job_guard();

ALTER TABLE ai_job DROP CONSTRAINT IF EXISTS ai_job_terminal_state;
ALTER TABLE ai_job ADD CONSTRAINT ai_job_terminal_state CHECK (
     (status IN ('queued', 'processing') AND finished_at IS NULL AND result IS NULL AND error_code IS NULL)
  OR (status = 'completed' AND finished_at IS NOT NULL AND result IS NOT NULL AND error_code IS NULL)
  OR (status = 'failed' AND finished_at IS NOT NULL AND error_code IS NOT NULL AND result IS NULL)
);
```

- **No CHECK on the error-code list.** Codes are text, validated in the service. `T/dashboard/dashboard.e2e.spec.ts` uses invented codes (`E1`..`E5`) through the factory.
- **Inserts are not guarded,** so the seed and the factories can still insert finished jobs directly.

**Existing writers checked**
- Nothing updates or deletes `ai_job` (section 1.2).
- Two inserts break under `ai_job_terminal_state` and are fixed here:
  - `T/factories/index.ts` `aiJob`, where a completed job has no result;
  - `T/reviews/reviews.e2e.spec.ts`, the `prisma.aiJob.create` in case 10 (about line 114), a completed job with no `finishedAt` or `result`.
- The queued inserts in `T/db/integrity.spec.ts` (lines 149, 160, 334) satisfy the CHECK.

**Presence lists in `T/db/integrity.spec.ts` (C-37)**
- Add `'impact_flag_guard'` and `'ai_job_guard'` to `expectedTriggers`.
- Add `'flag_versions_ordered'`, `'flag_note_required'`, `'ai_job_attempts'`, `'ai_job_active_state'` and `'ai_job_terminal_state'` to `expectedChecks`.

**Seed (`A/seed/seed.ts`)**
- The generation job follows the worker's own path:
  1. insert it as `processing` (`attempts: 1`, `activeMarker: true`, `startedAt`);
  2. insert TC6 and TC7 (FK order: the job must exist before its drafts);
  3. update the job to `completed` with `result: { requested: 2, versionIds: [tc6v1, tc7v1], testCaseIds: [TC6, TC7], droppedDrafts: 0, droppedCodes: [] }`.
  - That update passes explicit `startedAt`, `finishedAt` and `updatedAt` values from `at(...)`. `AiJob.updatedAt` is `@updatedAt`, so leaving it out would stamp `now()` and break the seed test's "a second run gives identical rows".
- Move the TC6 and TC7 timestamps to inside the job window (minutes 211-212; C-38). Their `test_case.created` audit gains `aiJobId`.
- Add `droppedCodes: []` to the analysis result.
- The failed job's `errorMessage` becomes `JOB_ERROR_MESSAGES.PROVIDER_TIMEOUT`.

**Tests**
- `ai_job rejects DELETE of a queued and of a finished job`
- `a completed or failed ai_job rejects any UPDATE`
- `ai_job rejects changing project_id, requirement_id, target_requirement_version_id, requested_by_id, type, requested_count, max_attempts or queued_at`
- `ai_job allows queued to processing only with attempts + 1`
- `ai_job allows processing to queued, completed and failed with attempts unchanged, and rejects queued to completed`
- `ai_job_terminal_state rejects a completed job without result or finished_at, and a failed job without error_code`
- `seed: the generation job result lists the ids of TC6 v1 and TC7 v1, which carry its ai_job_id` (in `T/seed/seed.spec.ts`)
- `seed: every seeded job result parses with the shared result schemas`

**Files:** the new migration, `T/db/integrity.spec.ts`, `T/factories/index.ts`, `T/reviews/reviews.e2e.spec.ts`, `A/seed/seed.ts`, `T/seed/seed.spec.ts`.

#### P2-1c Provider interface, MockProvider, prompt builder, output schemas (M, 0.75 day)

**Interface (`A/ai/providers/llm-provider.ts`)**
```ts
export interface LlmRequest { system: string; user: string; schemaName: 'analysis' | 'generation'; jsonSchema: object; signal: AbortSignal }
export interface LlmResponse { json: unknown; provider: string; model: string }
export interface LlmProvider { readonly provider: string; readonly model: string; complete(req: LlmRequest): Promise<LlmResponse> }
export class ProviderError extends Error {
  constructor(readonly kind: 'timeout' | 'network' | 'http' | 'bad_json' | 'truncated', readonly httpStatus?: number, readonly providerCode?: string) { super(kind); }
}
export const LLM_PROVIDER = Symbol('LLM_PROVIDER');
```
- `A/ai/providers/provider.factory.ts` picks the provider from the config, applying the D-7 rule.
- **JSON schema for strict mode.** The output schemas are turned into strict-compatible JSON Schema (every key required, `additionalProperties: false`) by `zod-to-json-schema` with `target: 'openAi'`.
  - This needs `zod-to-json-schema` moved from `devDependencies` to `dependencies`.
  - The installed package has this option (checked 2026-12-10, O-8). Its output against Groq's strict mode is still untested (R-9).
  - Either way, a unit test pins the sent schemas as a snapshot and checks that their property names match the Zod shapes, so a Zod change cannot silently alter what is sent.

**MockProvider (`A/ai/providers/mock.provider.ts`)**
- `provider = 'mock'`, `model = 'mock-1'` (the values in the seed).
- Waits `LLM_MOCK_DELAY_MS` and honours the abort signal.
- **Analysis:** one finding per criterion whose text has no digit (`"Not measurable: state a number, limit or time."`). Otherwise there are no findings.
- **Generation:** `count` drafts. Draft *i* cites `criteria[i % n].code`, with title `Check <code>: <criterion text, cut to 150 characters>`, one step and `expectedResult` = the criterion text.
- **Markers, mock only, for tests, Playwright and the demo.** If the requirement statement contains one of the markers below, the mock acts accordingly:
  - `[[mock:timeout]]`: never answers (waits for the abort);
  - `[[mock:error-500]]` and `[[mock:error-400]]`: an HTTP-style `ProviderError`;
  - `[[mock:invalid]]`: returns `{ "nope": true }`;
  - `[[mock:bad-codes]]`: cites `AC-99` only;
  - `[[mock:html]]`: the output text contains `<img src=x onerror=alert(1)>` and `<script>`.

  The real adapter never reads markers.
- **Test-only script API:** `MockProvider.script([...outcomes])` queues per-call outcomes (fail twice, then succeed) and records every `LlmRequest` it receives.

**Prompt builder (`A/ai/prompt.ts`):** section 2.10. It exports `buildAnalysisPrompt(data)` and `buildGenerationPrompt(data, count)`.

**Tests (unit, `T/ai/prompt.spec.ts`, `T/ai/mock-provider.spec.ts`, `T/ai/output-schema.spec.ts`)**
- `the prompt holds title, statement and each criterion code and text, and nothing else`
- `a statement containing </requirement-data> and "ignore previous instructions" stays inside one data block`
- `the system message tells the model to treat the data block as untrusted`
- `the mock is deterministic for the same criteria and cites only existing codes`
- `the mock waits for the configured delay and stops when aborted`
- `each mock marker produces its outcome`
- `the strict JSON schemas mark every property required and forbid additional properties (snapshot)`

**Files:** `A/ai/providers/{llm-provider, mock.provider, provider.factory}.ts`, `A/ai/prompt.ts`, `A/ai/output-schemas.ts`, `apps/api/package.json` (move `zod-to-json-schema`), the three test files.

#### P2-1d Routes 38-41 (M, 1 day)

**Controllers (`A/ai/jobs.controller.ts`)**
- `RequirementVersionJobsController` at `requirement-versions/:id`:
  - `@Post('analysis-jobs') @Authorize(AI_ANALYZE, { resource: 'requirementVersion', param: 'id' }) @HttpCode(202)`;
  - `@Post('generation-jobs') @Authorize(AI_GENERATE, ...) @HttpCode(202)`, body `createGenerationJobSchema`.
  - Both set `Location`.
- `AiJobsController` at `ai-jobs/:id`: `@Get() @Authorize(AI_JOB_READ, { resource: 'aiJob', param: 'id' })`.
- `ProjectAiJobsController` at `projects/:projectId/ai-jobs`: `@Get()`, query `aiJobListQuerySchema`.

**Service (`A/ai/jobs.service.ts`), `request(projectId, actorId, versionId, type, count?)`**
1. Open the transaction. `projects.requireActive(tx)` gives project FOR SHARE and `PROJECT_ARCHIVED`.
2. Lock the requirement:
   ```sql
   SELECT r.id, r.status, r.current_version_number, rv.version_number
     FROM requirement_version rv JOIN requirement r ON r.id = rv.requirement_id
    WHERE rv.id = $v AND rv.project_id = $p FOR SHARE OF r
   ```
   Zero rows: `NOT_FOUND`.
3. Checks in the section 2.6 order.
4. `tx.aiJob.create({ status: 'queued', activeMarker: true, requestedCount, ... })`. A P2002 becomes `JOB_ALREADY_ACTIVE` through the existing mapping.
5. Audit `ai_job.requested`.
6. After commit, call `runner.enqueue(job.id)`. Errors are caught and logged.
7. Return the DTO.

**Reads**
- `get(projectId, id)`: the job, plus the requirement title and current version, the requester's name, and drafts from the `drafts` relation. `result` is parsed with the shared schemas before it is returned; a stored value that does not parse is a 500 and is logged.
- `list(projectId, query)`: filters, `ORDER BY queued_at DESC, id DESC`, the envelope.

**Repository (`A/ai/job.repository.ts`):** `insert`, `claim`, `fence`, `complete`, `requeue`, `fail`, `recoverInterrupted`, `queuedIds`. These hold the raw SQL in section 2.3, following the SDD layering rule.

**Runner token (`A/ai/runners/job-runner.ts`)**
```ts
export interface JobRunner { enqueue(jobId: string, delayMs?: number): void; stop(): Promise<void> }
export const JOB_RUNNER = Symbol('JOB_RUNNER');
```
`AiModule` binds it from `AI_RUNNER`. `AppModule` imports `AiModule`, which imports `AuditModule`, `ProjectsModule` and `TestCasesModule`. `TestCasesModule` must not import `AiModule`, the same no-cycle rule as for `ImpactModule`.

**OpenAPI (`A/openapi/route-docs.ts`)**
- `ok.status` gains `202`.
- Rows 38-41 are added with `extra`:
  - 38: `['REQUIREMENT_ARCHIVED', 'JOB_ALREADY_ACTIVE', ...ARCH]`;
  - 39: `['NOT_CURRENT', 'REQUIREMENT_ARCHIVED', 'JOB_ALREADY_ACTIVE', ...ARCH]`.
- New entries:
  - `RESPONSE_SCHEMAS`: `AiJobDto`, `AiJobListItemDto`;
  - `REQUEST_SCHEMAS`: `CreateGenerationJobInput`;
  - `QUERY_SCHEMAS`: `AiJobListQuery`.
- Regenerate `docs/openapi.json`.

**Tests (`T/ai/jobs.e2e.spec.ts`)**
- `analysis on the current version returns 202 with a queued job, a Location header and an ai_job.requested event` (FR-AI-001)
- `analysis on an older version returns 202` (PERM-X8)
- `generation with count 3 returns 202 and stores requested_count 3` (FR-AI-002)
- `generation with count 0, 11 or missing is 400 VALIDATION_FAILED and writes nothing` (FR-AI-003)
- `generation on a non-current version is 409 NOT_CURRENT` (FR-AI-004)
- `a second request of the same type on the same version while one is queued or processing is 409 JOB_ALREADY_ACTIVE; another type is 202` (FR-AI-005)
- `a new request is accepted once the previous job of that version and type is completed or failed`
- `requests on an archived requirement are 409 REQUIREMENT_ARCHIVED; in an archived project 409 PROJECT_ARCHIVED`
- `an archived requirement's non-current version gives NOT_CURRENT for generation (PERM order) and REQUIREMENT_ARCHIVED for analysis`
- `the job is enqueued only after commit: a request that fails after the insert enqueues nothing` (runner spy plus a forced audit failure)
- `the request returns 202 in under 500 ms while the provider takes 5 s` (NFR-PERF-004; in-process runner with `LLM_MOCK_DELAY_MS=5000`, runner stopped before truncate)
- `GET /api/ai-jobs/:id returns the job with drafts read from the relation`
- `the job list filters by status, type and requirementId, newest first, with the envelope`
- `errorMessage on a failed job is the fixed message for its code` (FR-AI-014, read side)

**Files:** `A/ai/{ai.module, jobs.controller, jobs.service, job.repository, job.mapper}.ts`, `A/ai/runners/job-runner.ts`, `A/app.module.ts`, `A/openapi/route-docs.ts`, `docs/openapi.json`, `T/ai/jobs.e2e.spec.ts` (new).

#### P2-1e JobProcessor and the AI draft save (M, 1.5 days)

**`A/ai/job-processor.service.ts`:** section 2.3 exactly, plus the classifier `A/ai/job-failure.ts` (section 2.4).

**`TestCasesService` changes**
- `insertVersion` gains `source: 'manual' | 'ai'` and `aiJobId: string | null`, defaulting to the current manual values. Today it hard-codes `source: 'manual'` (`A/test-cases/test-cases.service.ts` line 226).
- New public method `createAiDraftInTx(tx, { projectId, requesterId, aiJobId, content, requirementId, codes, linkedAt })`. It inserts the `test_case`, then v1 through `insertVersion`, then the links, then the audit event.
  - It does **not** call `requireActive` or `resolveLinks`: the processor already holds the project and requirement locks and has filtered the codes.

**Tests (`T/ai/processor.e2e.spec.ts`; manual runner; mock scripted)**
- `a completed analysis stores the validated findings, provider and model, attempts 1, finished_at, clears active_marker and writes ai_job.completed`
- `analysis findings that cite unknown codes are dropped and listed in droppedCodes` (D-5)
- `a completed generation saves count drafts as draft versions with source ai, the requester as author, the job id and criterion links at the target version` (FR-AI-009)
- `each AI draft writes test_case.created with the job id, actor the requester`
- `cited codes missing from the target version are dropped; a draft left with none is dropped` (FR-AI-010, D-2)
- `generation fails NO_VALID_CRITERIA and saves nothing when no draft keeps a valid code` (FR-AI-011)
- `invalid output fails the job with INVALID_OUTPUT and saves nothing` (FR-AI-008; after 3 attempts if D-1)
- `a provider call is aborted after LLM_TIMEOUT_MS and counts as PROVIDER_TIMEOUT` (FR-AI-012; timeout 50 ms, mock delay 200 ms)
- `a retryable failure re-queues with delays of 2000 then 4000 ms and fails after the third attempt` (FR-AI-013; the manual runner records the delays)
- `two failures then a success completes the job with attempts 3`
- `a 400 from the provider fails at once with PROVIDER_ERROR`
- `archiving the requirement or the project before the save fails the job TARGET_ARCHIVED and saves nothing` (FR-AI-006)
- `a requirement edit before the save fails generation NOT_CURRENT; analysis still completes`
- `the stored error message is the fixed text; no column of the job contains provider text, the prompt or the key` (FR-AI-014)
- `the provider receives only requirement text and criteria: no email, display name, user id or project name` (IR-LLM-005, the recording mock)
- `provider and model are recorded on completed and failed jobs` (FR-AI-015, IR-LLM-003)
- `an unexpected error in the save is WORKER_ERROR and retried`
- `a stale attempt (fence fails) writes nothing and leaves the newer attempt's result intact`
- `a job completed by the worker appears in the dashboard counts only when it failed` (NFR-OBS-002; dashboard and row 41)
- `SELF_REVIEW: the requester cannot review a draft the worker saved for them; another reviewer can approve it`

**Files:** `A/ai/{job-processor.service, job-failure}.ts`, `A/test-cases/test-cases.service.ts`, `T/ai/processor.e2e.spec.ts` (new).

#### P2-1f Runners, recovery and configuration (S, 0.5 day)

**Runners**
- `A/ai/runners/in-process.runner.ts`:
  - an in-memory FIFO with `AI_CONCURRENCY` slots;
  - `enqueue` schedules the work with `setImmediate`, or `setTimeout(delayMs)` for a retry, so the request never waits;
  - `stop()` stops taking work, aborts in-flight attempts with the reason `shutdown` (section 2.3) and waits for them to return `abandoned`. Call `app.enableShutdownHooks()` in `main.ts`.
  - **Shutdown order.** Nest does not order `onModuleDestroy` hooks across modules, so the runner's stop could race `PrismaService.$disconnect()`. Two changes fix this:
    - the runner stops in `onModuleDestroy`;
    - `PrismaService` moves its disconnect from `onModuleDestroy` to `onApplicationShutdown`, which Nest runs after every `onModuleDestroy`.
  - Tests that use the in-process runner also call `runner.stop()` explicitly before `app.close()` and before truncating.
- `A/ai/runners/manual.runner.ts`, for `NODE_ENV=test` only: it records `enqueued` and `delays`, and `drain()` runs `runAttempt` until nothing is queued, ignoring delays.

**Recovery and configuration**
- `A/ai/recovery.service.ts`: section 2.5. `main.ts` calls it when `AI_RUNNER=in-process`.
- `A/core/config/env.ts`: section 2.9. `.env.example` gains the new variables (with no key value).

**Tests**
- `the in-process runner does not block the request and runs the job to completion`
- `the in-process runner never runs more than AI_CONCURRENCY attempts at once`
- `app.close() stops the runner and leaves no attempt running`
- `recovery re-queues processing jobs with attempts left and runs them; queued jobs are enqueued oldest first`
- `recovery fails a processing job at 3 of 3 with WORKER_ERROR and an ai_job.failed event` (D-3)
- `after recovery no job keeps active_marker without being queued or processing`

Config tests (`T/core/config.spec.ts`):
- `openai-compatible requires LLM_BASE_URL and LLM_MODEL`
- `openai-compatible without a key: production refuses to boot, development falls back to the mock` (D-7)
- `AI_RUNNER=bullmq requires REDIS_URL`
- `AI_RUNNER=manual is refused outside test`
- `LLM_TIMEOUT_MS above 60000 is refused`

**Coverage:** `apps/api/jest.config.js` `collectCoverageFrom` gains `src/ai/prompt.ts`, `src/ai/job-failure.ts`, `src/ai/providers/*.provider.ts` and `src/ai/runners/*.runner.ts`. Services and repositories are already matched by the existing globs.

**Files:** `A/ai/runners/{in-process, manual}.runner.ts`, `A/ai/recovery.service.ts`, `A/main.ts`, `A/core/config/env.ts`, `.env.example`, `T/setup/env.ts`, `T/core/config.spec.ts`, `T/ai/runner.e2e.spec.ts` (new), `apps/api/jest.config.js`.

#### P2-1g Suites for P2-1 (M, 1 day)

Section 5 lists the matrix, IDOR, concurrency, perf and dashboard changes in full.

### P2-2 Web: AI panel, job pages, polling (M, 2 days)

Built to FR-AI-018/019 and the SDD section 5 route map only. There are no new dialogs, no charts and no restyling.

#### P2-2a Data layer (S, 0.5 day)

- `W/api/keys.ts`: `aiJobs(pid, filters)`, `aiJobsAll(pid)`, `aiJob(id)`.
- `W/api/hooks.ts`:
  - `useAiJobs(pid, filters)`.
  - `useAiJob(id)` polls by FR-AI-019:
    - `refetchInterval` is `false` once `status` is `completed` or `failed`;
    - otherwise it is 2000 ms until 30 s have passed since the hook first fetched, then 5000 ms.
    - When the status first becomes terminal, it invalidates `['test-cases', pid]`, `['requirement', rid]`, `['dashboard', pid]` and `['ai-jobs', pid]`.
  - `useRequestAnalysis(versionId)` and `useRequestGeneration(versionId)` do no optimistic update.

#### P2-2b Requirement detail AI panel (S, 0.75 day)

- `W/pages/AiPanel.tsx` (new), placed on `RequirementDetailPage`. It shows only to roles with `can(AI_ANALYZE)` or `can(AI_GENERATE)`, and only for a requirement and project that are not archived.
  - **"Analyse version N"** button.
  - **"Generate test drafts"**: a number input (1-10, default 3, `aria-describedby` for the range) and a submit button.
  - **The latest job of each type** for this requirement (from `useAiJobs({ requirementId, pageSize: 5 })`). Its status badge is text, and a polling job is announced in a polite live region. When it completes, findings show as a list of `code: issue` text, or the drafts show as links to the review screen.
  - 409 `JOB_ALREADY_ACTIVE` shows the server message and a link to the active job.

#### P2-2c AI jobs pages and links (S, 0.75 day)

- `W/pages/AiJobPages.tsx` (new):
  - **`AiJobsPage`** (`/projects/:pid/ai-jobs`): `status` and `type` filters in the URL, `ResponsiveList` with columns type, requirement, version, status, requested by, queued and error code, and `Pagination`.
  - **`AiJobDetailPage`** (`/projects/:pid/ai-jobs/:jobId`): status, attempts, provider and model, times, the fixed error message, and the result (findings, or the draft links). A job from another project shows the not-found screen.
- `W/App.tsx`: two routes.
- `W/pages/ProjectShell.tsx` `NAV`: `{ to: 'ai-jobs', label: 'AI jobs', action: Action.AI_JOB_READ }`.
- `W/pages/InsightPages.tsx`: the dashboard's latest failed jobs link to their job page.

**Text only (FR-AI-018, NFR-SEC-004)**
- All model output is rendered as JSX text.
- `eslint.config.mjs` gains `no-restricted-syntax` with the selector `JSXAttribute[name.name='dangerouslySetInnerHTML']` for `apps/web/src`. The repository has no React ESLint plugin, and this selector works without one.

**Tests (Vitest, `W/test/ai.test.tsx`)**
- `polls every 2 s, then every 5 s after 30 s, and stops at completed and at failed` (fake timers; FR-AI-019)
- `analysis and generation controls are hidden for roles that cannot use them and in archived projects or requirements`
- `generate refuses a count outside 1-10 before sending`
- `JOB_ALREADY_ACTIVE shows the server message and a link to the active job`
- `model output containing <img onerror> and <script> renders as literal text and creates no element` (FR-AI-018)
- `a failed job shows its code and fixed message`
- `completed generation links each draft to its review screen`
- `the AI jobs list keeps its filters in the URL and renders cards below 768 px`

**Files:** `W/api/{keys, hooks}.ts`, `W/pages/{AiPanel, AiJobPages, RequirementDetailPage, ProjectShell, InsightPages}.tsx`, `W/App.tsx`, `eslint.config.mjs`, `W/test/ai.test.tsx` (new).

### P2-3 OpenAI-compatible provider, configured for Groq (M, 1.5 days)

**Spike first (2 hours, against a local stub plus one manual call with the user's key, after O-2):** confirm the request and response fields below. Confirm also which JSON Schema keywords strict mode accepts: if `maxLength` or `maxItems` is refused, strip them from the sent schema and rely on Zod (R-9).

**Adapter (`A/ai/providers/openai-compatible.provider.ts`)**
- The request is `POST ${LLM_BASE_URL}/chat/completions` with Node 22 `fetch`:
  - headers: `Authorization: Bearer ${LLM_API_KEY}`, `Content-Type: application/json`;
  - body: `{ model, messages: [{role:'system'}, {role:'user'}], stream: false, max_completion_tokens: LLM_MAX_TOKENS, temperature?, response_format }`.
- `response_format` depends on `LLM_RESPONSE_FORMAT`:
  - `json_schema`: `{ type: 'json_schema', json_schema: { name, schema, strict: true } }`;
  - `json_object`: `{ type: 'json_object' }`, with the schema described in the system message.
- **Groq configuration:** `LLM_BASE_URL=https://api.groq.com/openai/v1`, `LLM_MODEL=openai/gpt-oss-20b`.
- **Response handling:**
  - `choices[0].message.content` is parsed with `JSON.parse`; a failure raises `bad_json`;
  - `finish_reason === 'length'` raises `truncated`;
  - `model` comes from the response;
  - `provider` is `new URL(LLM_BASE_URL).host` (D-6).
- **Errors:** follow the section 2.4 table. Only the status and the provider's error `code` field are kept; the provider's message text is discarded. The key and headers are never logged.

**Tests (`T/ai/openai-compatible.spec.ts`)**
- They run against a local `node:http` stub on port 0, never against Groq.
- `sends the model, both messages, strict json_schema and the bearer key; never streams`
- `json_object mode sends no schema and still validates the output with Zod` (IR-LLM-002)
- `maps 429, 503 and a reset connection to retryable PROVIDER_ERROR, 401 and 404 to PROVIDER_ERROR at once`
- `maps a slow stub to PROVIDER_TIMEOUT through the abort signal`
- `maps non-JSON content and finish_reason length to INVALID_OUTPUT`
- `records the provider host and the model the response names`
- `the key never appears in logs, in the job row or in an error body` (logger spy plus a row scan; NFR-SEC-002, NFR-OBS-001)
- `full job against the stub: analysis and generation complete through the real adapter` (e2e, `LLM_PROVIDER=openai-compatible`, base URL = the stub)

**Manual smoke (never in CI)**
- `apps/api/scripts/ai-smoke.ts` (`npm run ai:smoke -w @spectrace/api`) runs one analysis and one generation against the configured provider.
- It uses a fixed, public sample requirement and no project data. It prints validity, latency, provider and model.
- Run it only after O-2 is settled.

**Documentation**
- `.env.example` and `README.md` get a "Using Groq" section: the four variables, how the mock fallback works, and that the key is never committed (NFR-SEC-002).
- Amend TBD-2 in the SRS to "Decided: `openai/gpt-oss-20b` on Groq (configuration)".

**Files:** `A/ai/providers/openai-compatible.provider.ts`, `A/ai/providers/provider.factory.ts`, `apps/api/scripts/ai-smoke.ts`, `apps/api/package.json` (script), `T/ai/openai-compatible.spec.ts`, `T/ai/stub-llm-server.ts`, `.env.example`, `README.md`.

### P2-4 Redis and BullMQ runner, separate worker (M, 2-2.5 days)

**Dependencies and Compose**
- `bullmq` (it brings `ioredis`) is installed at implementation time, not now.
- `docker-compose.yml` gains a `redis:7` service with a healthcheck, started with `--save '' --appendonly no`. Redis then holds nothing durable, which is the point of NFR-REL-004.

**Producer, worker and sweep**
- **Producer** (`A/ai/runners/bullmq.runner.ts`, in the API when `AI_RUNNER=bullmq`):
  - `queue.add('run', { jobId }, { jobId: \`${id}:${attempt}\`, delay, attempts: 1, removeOnComplete: true, removeOnFail: true })`;
  - the BullMQ job id carries the attempt number, so a re-add for the same attempt is a no-op.
  - Retries are scheduled by our processor, not by BullMQ (BullMQ `attempts: 1`), so Postgres stays the only record of attempts.
- **Worker process** (`A/worker.ts`, `A/ai/ai-worker.module.ts`):
  - a Nest application context with no HTTP, made of `CoreModule`, `AuditModule`, `ProjectsModule`, `TestCasesModule` and the AI processing providers;
  - a BullMQ `Worker` with `AI_CONCURRENCY` calls `JobProcessor.runAttempt`, and for `retry(delay)` re-adds the next attempt;
  - at start it runs recovery (section 2.5); then the sweep runs every `AI_SWEEP_MS`;
  - on SIGTERM it closes the worker gracefully.
- **Scripts:** `worker` (`ts-node-dev src/worker.ts`) and `start:worker` (`node dist/worker.js`).
- **The API in `bullmq` mode** only enqueues. It never runs attempts or recovery.

**CI**
- The `test` job gets a `redis:7` service and `REDIS_URL`.
- BullMQ suites use `describeIfRedis`, so they skip on the development machine, where Docker is not installed (R-5).

**Tests (`T/ai/bullmq.e2e.spec.ts`)**
- `a request enqueues to Redis and the worker completes the job`
- `the API process in bullmq mode never claims a job`
- `a retry is re-added with the 2 s and 4 s delays`
- `killing the worker mid-attempt and starting a new one finishes the job through recovery`
- `FLUSHALL while jobs are queued loses no job: the sweep re-enqueues them and they complete` (NFR-REL-004)
- `Redis down at request time still returns 202; the job runs after Redis returns` (sweep)
- `the same job added twice runs one attempt` (dedupe plus claim)

**Documentation:** README "Running the worker". Add the SDD outcome note for P2-4.

**Files:** `apps/api/package.json`, `A/worker.ts`, `A/ai/ai-worker.module.ts`, `A/ai/runners/bullmq.runner.ts`, `A/ai/recovery.service.ts` (sweep), `docker-compose.yml`, `.github/workflows/ci.yml`, `.env.example`, `README.md`, `T/ai/bullmq.e2e.spec.ts`.

### P2-5 Demo script, wider Playwright, evidence (S-M, 1.5 days)

**P2-5a Demo script (NFR-USA-003):** the README "Demo" section gains:
- J-AI-1: `qa@` generates 3 drafts on "Password reset", watches the job, and opens a draft;
- J-AI-2: `reviewer@` approves an AI draft, and `qarev@` gets `SELF_REVIEW` on the seeded TC6;
- J-AI-3: `re@` analyses "Login lockout" v3 and reads the findings;
- J-AI-4: a failed job (statement with `[[mock:error-500]]`) shows on the dashboard and the AI jobs page.

A note says the demo runs on the mock unless the Groq variables are set.

**P2-5b Playwright (`apps/web/e2e/ai.spec.ts`)**
- CI e2e env: `LLM_PROVIDER=mock`, `LLM_MOCK_DELAY_MS=1500`, `AI_RUNNER=in-process`.
- `generation: request, see queued then processing then completed, drafts appear in the review queue` (reseed first)
- `polling stops at a terminal state: no ai-jobs request after completion for 6 s` (network listener; the exact 2 s/5 s cadence is in Vitest, C-41)
- `the requester gets SELF_REVIEW on their own AI draft; another reviewer approves it`
- `analysis findings render as text, including the [[mock:html]] payload`
- `a failed job shows its fixed message on the job page and in the dashboard failed list`
- `AI controls are hidden for the Reviewer`

**Accessibility and keyboard**
- axe at 1280 and 375 px on the AI jobs list, the job page and requirement detail with the panel open: 0 serious or critical issues.
- The keyboard path through the panel (count input, submit, link to the job) is added to `keyboard.spec.ts`.

**P2-5c Evidence:** `docs/P2_EVIDENCE.md` maps every FR-AI, IR-LLM and P2 NFR to its test or check, like `P1_EVIDENCE.md`. Add the SDD section "P2 outcomes" and the perf results for row 41 and the 202 request.

**Files:** `README.md`, `apps/web/e2e/{ai.spec, keyboard.spec, axe}.ts`, `.github/workflows/ci.yml` (e2e env), `docs/P2_EVIDENCE.md`, `docs/SDD.md`.

---

## 5. Changes to the existing suites

### 5.1 Matrix (`T/permissions/matrix.e2e.spec.ts`)

**Mechanics**
- `Ids` gains `aiJob`. The fixture adds **a completed analysis job** on `requirementVersion` (C-20), built with `factory.aiJob({ status: 'completed', type: 'analysis' })`. Its marker is NULL, so row 38 can still succeed.
- The app runs with the manual runner (`T/setup/env.ts`), so allowed cases leave a `queued` job and nothing runs in the background. The fixture is rebuilt per case.
- A new persona set `ANALYSTS = ['owner', 're', 'qa', 'ownerReviewer']`.

**New rows**

| Row | Pattern | Allowed | Success | Body |
|---|---|---|---|---|
| 38 | `POST /api/requirement-versions/:id/analysis-jobs` | ANALYSTS | 202 | - |
| 39 | `POST /api/requirement-versions/:id/generation-jobs` | QA_SIDE | 202 | `{ count: 2 }` |
| 40 | `GET /api/ai-jobs/:id` | EVERYONE | 200 | - |
| 41 | `GET /api/projects/:projectId/ai-jobs` | EVERYONE | 200 | - |

The success bodies are checked against `AiJobDto` and `pageOf(AiJobListItemDto)` through the existing `successSchema` contract check.

**New order-of-checks cases**
- `a Reviewer sending count 11 to generation gets 403, not 400`
- `QA sending count 11 gets 400 VALIDATION_FAILED`
- `RE requesting generation gets 403 FORBIDDEN_ROLE; RE requesting analysis gets 202`
- `QA requesting analysis in an archived project gets 409 PROJECT_ARCHIVED; the Reviewer gets 403`
- `generation on a non-current version that belongs to an archived requirement gets NOT_CURRENT before REQUIREMENT_ARCHIVED`

**Unchanged:** the open-routes allowlist test (no new public or session-only route) and the `can()` agreement test. **Run time:** 4 rows of about 9 cases each, roughly +15 s.

### 5.2 IDOR (`T/permissions/idor.e2e.spec.ts`)

- `a stranger holding A's job id gets 403 NOT_MEMBER with no job data in the body`
- `a member of B requesting analysis or generation on A's requirement version gets 403 NOT_MEMBER and no ai_job row is written`
- `A's job list filtered by B's requirementId returns an empty page`
- `an unknown well-formed job id is 404 for a member and a stranger alike; a malformed one is 404`
- `the worker writes drafts only into the job's project` (DB check after a completed generation; the composite FK is the backstop)

### 5.3 Concurrency (new file `T/concurrency/concurrency-p2.e2e.spec.ts`)

Each race runs 20 rounds, as in P1. Every round asserts the outcome set, no 500 and the invariants. The worker side is driven deterministically with `processor.runAttempt(jobId)` (manual runner).

| # | Race | Allowed outcomes | Invariants |
|---|---|---|---|
| A1 | Two identical analysis requests on one version | one 202, one 409 `JOB_ALREADY_ACTIVE` | one job row; one `ai_job.requested` event |
| A2 | Two generation requests on one version | as A1 | as A1 |
| A3 | Analysis and generation on one version | both 202 | two active jobs, of different types |
| A4 | Generation request vs requirement edit | {202, edit 201} or {edit 201, 409 `NOT_CURRENT`} | a 202 job targets the version that was current at request time |
| A5 | Worker save vs requirement edit that rewords every criterion (the stale-link race) | {job completed, edit 201} or {edit 201, job failed `NOT_CURRENT`} | if completed: every AI draft's v1 holds an open flag from N to N+1; if failed: no draft exists |
| A6 | Worker save vs requirement archive | {completed, archive 200} or {archive 200, failed `TARGET_ARCHIVED`} | no draft is newer than `archived_at` |
| A7 | Worker save vs project archive | as A6, for the project | as A6 |
| A8 | Double claim: `runAttempt` twice at once | one runs, one `not_claimed` | attempts 1; drafts saved once |
| A9 | Recovery during an attempt (stale fence): start an attempt with a slow mock, call `recoverAtBoot()`, run the second attempt | one result wins | exactly one set of drafts; the losing attempt reports `stale` |
| A10 | New request vs the save that clears the previous job's marker | 202 or 409 `JOB_ALREADY_ACTIVE` | never 500; at most one active job per key |
| A11 | Flag resolve (obsolete) on a manual test case vs worker save on the same requirement | both succeed | no deadlock; resolve and save are independent |

**Lock-holder harness (deterministic)**
- `the worker save waits while a raw transaction holds the requirement FOR UPDATE, then fails NOT_CURRENT when the holder commits a version bump`
- `the worker save waits behind a raw FOR UPDATE on the requirement that archives it, then fails TARGET_ARCHIVED`
- `a generation request waits while a raw transaction holds the requirement FOR UPDATE, then succeeds after a rollback`

### 5.4 OpenAPI, dashboard, seed, perf

- **OpenAPI** (`T/openapi/openapi.spec.ts`): no code change. The existing tests (registered equals documented, statuses, codes, freshness) cover the new rows once `route-docs.ts` lists them and `docs/openapi.json` is regenerated.
- **Dashboard** (`T/dashboard/dashboard.e2e.spec.ts`): `a job failed by the worker is counted in failedJobs.count7d and listed in latest` (NFR-OBS-002).
- **Seed:** see P2-1b.
- **Perf** (`apps/api/perf/run.ts`; C-19):
  - lists: `GET ai jobs` and `GET ai jobs failed generation` (`?status=failed&type=generation`), target 300 ms (NFR-PERF-001, row 41);
  - M7 `POST analysis job (202)`, target 500 ms (NFR-PERF-004). The `measure` setup hook creates a fresh requirement for each iteration (outside the timing), so repeats never hit `JOB_ALREADY_ACTIVE`;
  - run with `LLM_MOCK_DELAY_MS=0`.

---

## 6. Web scope summary (deliberately minimal)

- **New pages:** AI jobs list, AI job detail.
- **Additions:** the AI panel on requirement detail, an "AI jobs" nav entry, and links from the dashboard's failed jobs.
- **Behaviour:** polling per FR-AI-019, cache invalidation when a job finishes, text-only rendering, and a lint rule against `dangerouslySetInnerHTML`.
- **Nothing else:** no analysis of older versions from the UI (the API allows it), no cancel button, no charts, no new dialogs.

---

## 7. Contradictions and gaps found, with proposed resolutions

Carried over from the P1 plan:

| # | Finding | Resolution in P2 |
|---|---|---|
| C-8 | DR-001 says AI jobs are never hard-deleted, but `ai_job` has no guard, so DELETE and any UPDATE succeed. | Migration `0005_ai_job_guard` (P2-1b), including terminal-state finality and legal transitions. |
| C-19 | NFR-PERF-001 includes row 41. | Two list scenarios in `perf/run.ts` (section 5.4). |
| C-20 | PERM 6A's fixture includes "a completed AI job"; the matrix fixture has none. | Add it with rows 38-41 (section 5.1). |

New:

| # | Finding | Where | Proposed resolution |
|---|---|---|---|
| C-24 | DEF D5 says a generation result holds the ids of the created draft versions; the seed stores `{drafts: 2}`; neither result has a schema. | DEF vs `seed.ts` | `generationResultSchema` with `versionIds` and `testCaseIds` (section 2.11). Fix the seed (P2-1b). Route 40 reads drafts from the relation as well. |
| C-25 | SDD section 4: "Failure increments `attempts`". The seed's completed jobs have `attempts: 1`, and the CHECK caps the count at `max_attempts`. | SDD vs seed | Count at claim (section 2.1). Amend SDD section 4. |
| C-26 | DEF D5: "Timeout per job: 60 seconds". FR-AI-012 aborts a **provider call** after 60 s, and FR-AI-013 allows 3 attempts. | DEF vs SRS | Per attempt. A job can last about 3 × 60 s + 6 s. Amend DEF D5. |
| C-27 | FR-AI-008 (fail with `INVALID_OUTPUT`) vs FR-AI-013 (retry a failed job). No document says which failures retry. | SRS | The section 2.4 table; D-1. Add the table to the SDD. |
| C-28 | `JOB_ERROR_CODES` has no code for an unexpected worker failure or an interrupted last attempt. | shared vs restart default | Add `WORKER_ERROR` (D-3). Amend SDD section 2's job codes. |
| C-29 | SDD section 4 says the adapter uses "JSON mode". The plan uses strict `json_schema`, which needs every key required and `additionalProperties: false`; plain `zod-to-json-schema` output does not give that, and the package is only a devDependency. | SDD vs design | Strict `json_schema` by default, `json_object` by configuration. `zod-to-json-schema` with `target: 'openAi'`, moved to dependencies. Amend SDD section 4. |
| C-30 | The `AuditWriter` comment says worker events have a null actor; ERD audit_event says "worker events use the requester". | code vs ERD | Use the requester; fix the comment. |
| C-31 | FR-AUD-001 says "each state change"; the catalogue has only `requested`, `completed` and `failed` for jobs. | SRS vs shared | Claims, retries and re-queues are logged, not audited. Reword FR-AUD-001: "AI job request, completion and failure". |
| C-32 | Row 41 has only `status` and `type` filters; the requirement panel needs the jobs of one requirement after a reload. | PERM vs SDD section 5 | Add `requirementId` (D-4). Amend PERM row 41. |
| C-33 | Row 39's notes list `REQUIREMENT_ARCHIVED` before `NOT_CURRENT`; PERM section 2 rule 7 puts `NOT_CURRENT` before the other 409s. | PERM | Rule 7 wins (section 2.6), with a test for the case where both apply. |
| C-34 | DEF D5 "dropped ... failed if none remain" does not say whether this is per draft or per job. | DEF | Per draft, then per job (D-2). |
| C-35 | IR-LLM-003 "record the provider": the env value `openai-compatible` does not identify the service. | SRS vs config | Record the base-URL host and the returned model name (D-6). |
| C-36 | FR-AI-016 "use the mock when no key is set" would silently hide a production misconfiguration. | SRS | D-7. |
| C-37 | The P1 plan asked to add `impact_flag_guard`, `flag_versions_ordered` and `flag_note_required` to the integrity presence lists; they are absent (only behaviour tests exist). `ai_job_attempts` and `ai_job_active_state` are absent too. | `T/db/integrity.spec.ts` lines 56-79 | Add them all in P2-1b. |
| C-38 | Seed timeline: TC6 and TC7 are created at minutes 326-327, after their job finished at 213. The failed job's message is not one of the fixed messages. | `seed.ts` | Fix in P2-1b. |
| C-39 | `.env.example` lacks `LLM_BASE_URL` and `LLM_MODEL`, which SDD section 2 lists. | config | Add them with the P2 variables (P2-1f, P2-3). |
| C-40 | `RouteDoc.ok.status` allows only 200, 201 and 204; rows 38-39 return 202. | `route-docs.ts` | Add 202 (P2-1d). |
| C-41 | FR-AI-019 is verified by "Playwright", but checking the 5 s phase needs more than 30 s of waiting per run. | SRS | Exact cadence in Vitest with fake timers; Playwright checks that polling runs to a terminal state and then stops. Amend the verification column. |
| C-42 | SDD section 6 places `worker.ts` in P2, while P2-1 runs jobs inside the API (in-process runner). | SDD | `worker.ts` arrives with P2-4. Note it in SDD section 8.2. |

---

## 8. Risks

| # | Risk | Mitigation |
|---|---|---|
| R-1 | Groq free-tier rate limits are unknown (O-1) and could fail jobs with 429 | `AI_CONCURRENCY=1` for Groq; retries; failed jobs are visible; the demo falls back to the mock |
| R-2 | The hosted model is retired or changed | Production-listed model; provider and model recorded per job; switching is configuration only |
| R-3 | Prompt-logging terms not yet read (O-2) | Send only seed or public sample text until they are read; the smoke script uses a fixed public sample |
| R-4 | Prompt injection through requirement text | Delimited, escaped data block; strict output schema; Zod validation; text-only rendering; drafts always need human review |
| R-5 | Redis and Docker are not available on the development machine (SDD section 22) | BullMQ suites run in CI with a `redis:7` service and skip locally; P2-4 is checked in CI only |
| R-6 | Background jobs leak into the next test's truncate and make suites flaky | The manual runner is the test default; tests that use the in-process runner stop it before truncating |
| R-7 | More than one process running jobs: boot recovery in one could re-queue another's in-flight attempt | Claim and fence keep the data correct; the supported deployment is one job-running process (stated in README) |
| R-8 | Suite run time grows (matrix +4 rows, 11 races × 20 rounds) | Same mitigation as P1 R-2: split the API test step if CI exceeds about 6 minutes |
| R-9 | Groq strict mode may reject some JSON Schema keywords | P2-3 spike; strip unsupported keywords and rely on Zod; `json_object` fallback |
| R-10 | gpt-oss spends tokens on reasoning, which can cut the JSON off | `LLM_MAX_TOKENS` 8192; `finish_reason = 'length'` maps to `INVALID_OUTPUT` and retries (D-1) |
| R-11 | Coverage gate: new AI code below 80 % | Processor, runner, provider and prompt files are in the coverage globs from P2-1f, with unit tests |

---

## 9. Open checks (not verified)

| # | Check | Owner, and when |
|---|---|---|
| O-1 | Groq **free-tier** rate limits for gpt-oss-20b. Only Developer-plan figures were visible, and two Groq pages disagreed. | User, before the P2-3 spike |
| O-2 | Groq's prompt-logging and data-retention terms (SRS section 3.2 requires reading them before non-public data is sent) | User, before any non-seed data reaches Groq |
| O-3 | Whether gpt-oss-20b runs on Kaggle at 4-bit (IR-LLM-004) | User or research track |
| O-4 | The exact request fields Groq accepts for gpt-oss-20b (`max_completion_tokens` vs `max_tokens`, `temperature`) | P2-3 spike |
| O-5 | Whether gpt-oss reasoning returns extra fields and counts against the token budget | P2-3 spike |
| O-6 | How Groq reports a strict-mode output that fails its own schema (a 400 code such as `json_validate_failed` is assumed) | P2-3 spike |
| O-7 | Docker steps (Compose with Redis) on a real host; still unverified since WP14 | Team, on a machine with Docker; CI covers the services |
| O-8 | ~~Whether the installed `zod-to-json-schema` supports `target: 'openAi'`~~ It does (checked 2026-12-10) | done |

---

## 10. Definition of done for P2

P2 is done when all of the following hold on `main`:

**Routes and contract**
1. Rows 38-41 are implemented with the bodies, status codes, check order and error codes in sections 2.6, 2.7 and 4. The API serves all 43 contract routes.
2. The matrix covers all 37 project routes (33 + 4), the coverage test passes, and the completed AI job is in the fixture.
3. `docs/openapi.json` documents rows 38-41 (202, schemas, codes), passes Redocly lint and is fresh.

**Behaviour**
4. The worker follows section 2.3:
   - no transaction is open during a provider call;
   - the save takes locks in the section 2.2 order;
   - the fence prevents duplicate drafts.
5. Failures follow section 2.4, with backoff delays of 2000 and 4000 ms and 3 attempts in total. Stored messages come only from `JOB_ERROR_MESSAGES`.
6. Restart recovery follows section 2.5. No job keeps `active_marker` after a recovery.
7. Migration `0005` is applied, and the integrity suite lists and tests `ai_job_guard` and `ai_job_terminal_state`, plus the presence entries in C-37.
8. Every job request, draft, completion and failure writes its audit event in the same transaction, with the requester as actor.
9. The seed matches the shared result schemas (P2-1b), and the seed test passes.

**Tests and suites**
10. Every test named in section 4 exists and passes.
11. The IDOR additions pass. Races A1-A11 and the three lock-holder cases pass 20 of 20 rounds with no 500 and no deadlock.
12. The provider adapter passes against the local stub. CI never calls Groq.
13. If P2-4 is delivered, the BullMQ suite passes in CI with Redis, including the Redis-loss test (NFR-REL-004).

**Gates**
14. API service line coverage is at least 80 % with the AI files included.
15. Lint (including the `dangerouslySetInnerHTML` rule) and strict typecheck report 0 errors.
16. The shared, API and web unit suites pass.

**Performance:** row 41 p95 is at most 300 ms, and the 202 request p95 is at most 500 ms, on a developer laptop at seed scale. Record the results in the SDD outcome notes.

**End to end:** the Playwright AI journey passes at 1280 and 375 px in CI on `main`, with axe at 0 serious or critical issues on the new pages.

**Documents**
17. The README demo script covers J-AI-1..4.
18. `docs/P2_EVIDENCE.md` maps every FR-AI-001..019, IR-LLM-001..005, NFR-PERF-004, NFR-REL-004 and NFR-OBS-002 item to its test or inspection.
19. The SDD has P2 outcome notes, and the accepted amendments (D-8) are applied to the SRS, SDD, ERD, DEF and PERM.
20. TBD-2 is closed in SRS section 5.3. O-1..O-3 are recorded as done, or as open with their owner.

---

## 11. Package table

Size: S is half a day or less, M is about one day, L is several days.

| Package | Size | Depends on | Main files touched | Parallel with | Shares files with |
|---|---|---|---|---|---|
| P2-1a Shared contracts, factories, amendments | S (0.75 d) | P1 | `S/schemas/{ai-job, responses, index}.ts`, `S/{dto, errors, limits}.ts`, `T/factories/index.ts` | P2-1b | P2-1b (factories) |
| P2-1b Migration 0005, presence, fixtures, seed | S (0.5 d) | - | `prisma/migrations/...0005.../migration.sql`, `T/db/integrity.spec.ts`, `A/seed/seed.ts`, `T/seed/seed.spec.ts`, `T/reviews/reviews.e2e.spec.ts`, `T/factories/index.ts` | P2-1a, P2-1c | P2-1a |
| P2-1c Provider interface, mock, prompt | M (0.75 d) | P2-1a | `A/ai/providers/*`, `A/ai/{prompt, output-schemas}.ts`, `apps/api/package.json` | P2-1d | P2-3 (`provider.factory.ts`) |
| P2-1d Routes 38-41 | M (1 d) | P2-1a | `A/ai/{ai.module, jobs.controller, jobs.service, job.repository, job.mapper}.ts`, `A/ai/runners/job-runner.ts`, `A/app.module.ts`, `A/openapi/route-docs.ts`, `docs/openapi.json` | P2-1c | P2-1e (`job.repository.ts`) |
| P2-1e Processor and draft save | M (1.5 d) | P2-1b, P2-1c, P2-1d | `A/ai/{job-processor.service, job-failure}.ts`, `A/test-cases/test-cases.service.ts` | P2-2a | P2-1d |
| P2-1f Runners, recovery, config | S (0.5 d) | P2-1e | `A/ai/runners/*`, `A/ai/recovery.service.ts`, `A/main.ts`, `A/core/config/env.ts`, `.env.example`, `T/setup/env.ts`, `apps/api/jest.config.js` | P2-2b | P2-3, P2-4 (`env.ts`, `.env.example`) |
| P2-1g P2-1 suites | M (1 d) | P2-1f | `T/permissions/{matrix, idor}.e2e.spec.ts`, `T/concurrency/concurrency-p2.e2e.spec.ts`, `T/dashboard/*`, `apps/api/perf/*` | P2-2c | - |
| P2-2a-c Web | M (2 d) | P2-1d (contracts) | `W/api/*`, `W/pages/{AiPanel, AiJobPages, RequirementDetailPage, ProjectShell, InsightPages}.tsx`, `W/App.tsx`, `eslint.config.mjs` | API packages | all web packages |
| P2-3 OpenAI-compatible provider | M (1.5 d) | P2-1c, P2-1e | `A/ai/providers/openai-compatible.provider.ts`, `scripts/ai-smoke.ts`, `T/ai/openai-compatible.spec.ts`, README | P2-2 | P2-1f (`env.ts`) |
| P2-4 Redis, BullMQ, worker | M (2-2.5 d) | P2-1f | `A/worker.ts`, `A/ai/{ai-worker.module, runners/bullmq.runner, recovery.service}.ts`, `docker-compose.yml`, `ci.yml`, README | P2-5a | P2-5 (`ci.yml`, README) |
| P2-5 Demo, Playwright, evidence | S-M (1.5 d) | P2-2 (P2-3, P2-4 if delivered) | README, `apps/web/e2e/*`, `ci.yml`, `docs/P2_EVIDENCE.md`, `docs/SDD.md` | - | P2-4 |

Total: about 13-14 package-days, or about 8 working days for two developers (section 3.2).

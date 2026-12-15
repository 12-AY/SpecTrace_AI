# SpecTrace AI: Platform Definitions (v0.2)

Status: **Q1-Q11 decided on 2026-12-06** (see the table at the end). Q10 (LLM provider) is deferred until the AI module starts. Permission table, route scoping and final scope are still to come.

Covers audit items M1 (auth), M2 (test-case status), M3 (impact flag), M4 (link semantics), M8 (AI job model), plus C1 (separate review and flag workflows, already accepted).

---

## D1. Authentication (M1)

**Proposal**
- Email + password. Passwords hashed with argon2id (or bcrypt cost 12 if argon2 is awkward on Windows).
- Self-registration endpoint `POST /api/auth/register` (no email verification, since email is excluded from scope), plus seeded demo users per role.
- Login returns an access token in an **httpOnly, SameSite=Lax cookie** (not localStorage). Session lifetime 8 hours, no refresh token (keeps scope small).
- Because cookies are used, mutating requests need CSRF protection: SameSite=Lax plus a required custom header (e.g. `X-Requested-With`) is enough for a local course app.
- Endpoints: `POST /api/auth/register`, `POST /api/auth/login`, `POST /api/auth/logout`, `GET /api/auth/me`.
- Unauthenticated request returns **401**. Authenticated but not allowed returns **403**. Non-members get **403 `NOT_MEMBER`** if the resource exists and **404** if it does not; ids are UUIDs, so this does not allow enumeration. **[Resolved X1]**
- Roles are **per project**, never global. A user table has no role column.

**Open questions**
1. Cookie session vs Bearer JWT in header? (Recommended: cookie.)
2. Is self-registration acceptable, or only seeded users?

---

## D2. Test-case version status (M2)

Status lives on the **version**, not the test case.

```
draft ──approve──▶ approved
  │
  └────reject────▶ rejected
```

- `draft`: newly created (manual or AI) or newly edited version. Only state that accepts a review.
- `approved` / `rejected`: terminal for that version. Reviewing again returns 409.
- Editing any version, whatever its status, creates version N+1 as `draft`. Approval never carries over [Stated].
- A test case has a separate `lifecycle`: `active` or `archived`.
- **"Stale" / "needs review" is not a status.** It is derived: a test case is stale when it has at least one open impact flag (D3). This resolves audit C1 because flagged tests stay `approved` and are handled by flag resolution, not by the review endpoint.

**Review rule (final form):** `POST /api/test-case-versions/:id/reviews` is accepted only if the version exists, is the test case's current version, has status `draft`, the caller is a Reviewer in that project, and a rejection includes feedback. Otherwise 400 (bad input), 403 (role, or `SELF_REVIEW`), 409 (not current / already reviewed). Body of a 409 carries a code: `NOT_CURRENT` or `ALREADY_REVIEWED`. **[Resolved X7]** Check order: status first (`ALREADY_REVIEWED`), then currency (`NOT_CURRENT`).

**Open questions**
3. May a reviewer review a version they authored? (Recommended: no, return 403 `SELF_REVIEW`.)
4. Is feedback optional on approve? (Recommended: optional on approve, required on reject.)

---

## D3. Impact flag (M3) and the flag workflow (C1)

An **ImpactFlag** records "this test may no longer match its requirement."

| Field | Meaning |
|---|---|
| id | |
| testCaseVersionId | the (usually approved) version affected |
| requirementId | the requirement that changed |
| fromRequirementVersion / toRequirementVersion | what changed |
| changedCriteria | list of criterion codes added, removed, or reworded |
| status | `open` or `resolved` |
| decision | `still_valid`, `needs_update`, `obsolete` (null while open) |
| note | reviewer comment (required for `needs_update` and `obsolete`) |
| resolvedBy, resolvedAt | |

**Lifecycle**
1. Requirement edit saves version N+1, in the same transaction the diff runs and flags are created for affected linked tests, plus an audit event.
2. Reviewer resolves each flag with a decision:
   - `still_valid`: flag closes, test unchanged.
   - `needs_update`: flag closes; the test case is surfaced to QA in a "to update" list. QA edits it, producing a new `draft` version that goes through normal review.
   - `obsolete`: flag closes and the test case is archived (reversible by archive restore by Owner or QA). **[Resolved X6]** This archive is an approved side effect of flag resolution, done by the flag service even though a Reviewer cannot call the archive endpoint; it writes an audit event.
3. Endpoint: `POST /api/impact-flags/:id/resolve` with `{decision, note}`. Rules: Reviewer role, flag must be `open` (else 409 `ALREADY_RESOLVED`), note required unless `still_valid`.

**Dedup rule:** one open flag per (test case version, requirement). A further requirement edit before resolution updates the existing flag's `toRequirementVersion` and merges `changedCriteria` instead of adding a second flag.

**What triggers a flag (resolves audit C6):**
- A linked criterion was removed or its text changed: flag.
- A new criterion was added: no flag by default (no test is linked to it yet). It appears as an "uncovered criterion" count instead (a possible dashboard metric).
- Statement-only change with identical criteria: **no flag** (matches the proposal's "criteria differences only"). A warning is shown to the editor so the author knows.
- A test linked to the requirement as a whole (no criterion) is flagged on any criteria change.

**Open questions**
5. Confirm statement-only edits do not flag.
6. Confirm `obsolete` auto-archives the test case.
7. Confirm "uncovered new criterion" is a dashboard item, not a flag.

---

## D4. Link semantics (M4)

A **TestLink** belongs to a test-case version and points at a requirement, optionally narrowed to a criterion code.

| Field | Meaning |
|---|---|
| testCaseVersionId | |
| requirementId | |
| criterionCode | optional (e.g. `AC-02`); null means the requirement as a whole |
| linkedAtRequirementVersion | the requirement version the author had in view |

**Rules**
- Links are stored per test-case version, so history shows what the test covered at the time.
- A new test-case version **copies the previous version's links** by default, and the author may change them.
- Links record the requirement version they were made against. When the requirement later changes, the link is not rewritten. The diff (D3) decides whether a flag is needed.
- When a flag resolves as `still_valid`, `linkedAtRequirementVersion` is advanced to the current requirement version, so the test counts as up to date. **[Resolved X5]** This is the one column on an otherwise immutable version row that may change: the immutability trigger allows it, only the flag service writes it, and an audit event is recorded.
- Criterion codes are stable across versions: unchanged criteria keep their code (AC-01 stays AC-01). Removed codes are never reused.
- Archived requirements: linked tests are not auto-changed, and the UI shows a "requirement archived" badge.

**Open questions**
8. Confirm criterion codes are stable and never reused.
9. Is it acceptable that a test may link to a criterion code only (not a specific version), with the version stored for staleness checks only?

---

## D5. AI job model (M8)

AI work is asynchronous and tracked in PostgreSQL (so the dashboard can count failures even if Redis is wiped).

| Field | Meaning |
|---|---|
| id | |
| projectId, requestedBy | |
| type | `analysis` or `generation` |
| targetRequirementVersionId | what the AI reads |
| status | `queued`, `processing`, `completed`, `failed` |
| attempts / maxAttempts | default 3 with exponential backoff |
| errorCode, errorMessage | failure reason shown to the user (no raw provider output or secrets) |
| result | validated JSON for analysis, or ids of created draft test-case versions for generation |
| provider, model | recorded for traceability |
| queuedAt, startedAt, finishedAt | |

**Rules**
- Request endpoint returns **202** with the job id; the UI polls `GET /api/ai-jobs/:id`.
- The worker validates provider output against a Zod schema. Invalid output marks the job `failed` (`INVALID_OUTPUT`) and **saves nothing**.
- Generated test cases are saved as `draft` versions with `source = ai`, linked to the requirement version and criteria the model cited. Cited criterion codes that do not exist in that requirement version are dropped; a draft left with none is dropped, and the job is `failed` (`NO_VALID_CRITERIA`) if no draft remains (amended 2026-12-10, P2 plan C-34).
- **[Resolved X8]** Generation is allowed only on the requirement's **current** version (else 409 `NOT_CURRENT`); analysis may run on any version.
- Timeout per provider call: 60 seconds; a job has up to 3 attempts (amended 2026-12-10, P2 plan C-26). One active job per (requirement version, type) at a time (else 409).
- Requirement text is treated as untrusted in the prompt (prompt-injection mitigation), and model output is never executed or rendered as HTML.
- A `MockProvider` ships with the repo so tests and demos run without an API key. The real provider sits behind the same interface and is selected by an env var.
- Until BullMQ is added, jobs can run through an in-process runner behind the same interface (the proposal says Redis is added when the AI module is built).

**Open questions**
10. Which LLM provider for the real integration?
11. Limit on drafts per generation request? (Recommended: max 10.)

---

## Decisions (2026-12-06)

| # | Question | Decision |
|---|---|---|
| 1 | Session mechanism | **Decided:** httpOnly cookie |
| 2 | Self-registration | **Decided:** yes, plus seeded users |
| 3 | Reviewer reviews own version | **Decided:** no (403 `SELF_REVIEW`) |
| 4 | Feedback on approve | **Decided:** optional (required on reject) |
| 5 | Statement-only edit flags tests | **Decided:** no, warn only |
| 6 | `obsolete` resolution | **Decided:** auto-archives the test case |
| 7 | New uncovered criterion | **Decided:** dashboard item, not a flag |
| 8 | Criterion codes | **Decided:** stable, never reused |
| 9 | Link target | **Decided:** criterion code, requirement version kept for staleness |
| 10 | LLM provider | **Deferred:** decide when the AI module starts; mock provider ships first |
| 11 | Max drafts per generation | **Decided:** 10 |

Next in order: **permission table**, then **route scoping and endpoint inventory**, then scope finalization.

# SpecTrace AI: P1 Implementation Plan

Status: **accepted 2026-12-07** (all 12 recommended answers Q-1..Q-12 accepted; amendments C-1, C-2, C-3, C-10, C-13, C-15 and Q-5 applied to the SRS, SDD and ERD).

**Baseline:** all P0 work packages (WP0 to WP14) are done (commit `f6482dd`). There are 771 API tests and 77 web tests.

**Sources read for this plan:**
- docs: `docs/SDD.md` (sections 1-8 and the outcome notes in sections 10-22), `docs/SRS.md` v0.5, `docs/PLATFORM_PERMISSIONS.md` v0.2, `docs/PLATFORM_ERD.md` v1.0 and `docs/PLATFORM_DEFINITIONS.md` v0.2;
- the schema and migrations `0001` to `0003`;
- `packages/shared/src/**`;
- `apps/api/src/**` and `apps/api/test/**`;
- `apps/web/src/**`;
- `.github/workflows/ci.yml`.

**User preference applied:** the web work is kept to the screens the SRS and SDD require, with no extra polish. The depth of this plan goes into the API, data integrity, tests and documentation.

**Abbreviations used below**

| Abbreviation | Meaning |
|---|---|
| SRS, SDD, PERM, ERD, DEF | The documents above. |
| rows n | Route numbers from PERM section 2. |
| RE, QA | Requirements Engineer and QA Engineer. |
| tcv | Test-case version. |
| req | Requirement. |
| current | The version whose number equals the parent's `current_version_number`. |

---

## 1. Scope, and what already exists in code

### 1.1 P1 scope (SDD section 8.2)

| ID | Deliverable | SRS |
|---|---|---|
| P1-1 | Archive and restore: rows 9, 10, 23, 24, 31, 32 | FR-PRJ-015/016, FR-REQ-021..025, FR-TC-015/016, FR-X-011 |
| P1-2 | Impact diff, flags (rows 35-37), stale filters, a "Needs update" tab | FR-IMP-001..017, FR-REQ-014, FR-TC-007/008 |
| P1-3 | Dashboard: row 42 and its page | FR-DSH-001..008 |
| P1-4 | Audit read: row 43 and its page | FR-AUD-005/006 |
| P1-5 | Throttler, CORS, Secure cookie, NO_REVIEWER, prompt to make the creator a Reviewer | FR-AUTH-013/014, NFR-SEC-005/006, FR-PRJ-013/014 |
| P1-6 | OpenAPI completeness and spec lint; performance scripts; coverage gate | IR-API-004, NFR-PERF-001..003, NFR-MNT-005 |
| P1-7 | Accessibility and keyboard pass; final J1-J3 evidence run | IR-UI-005, NFR-USA-001/002, SRS section 4.2 |

P1 adds 11 routes (rows 9, 10, 23, 24, 31, 32, 35, 36, 37, 42 and 43). After P1 the API has 39 of the 43 contract routes. Rows 38-41 are P2.

### 1.2 Already in place (checked against the code)

The table lists what exists and where. "Verify/test only" means P1 must add a test through the new routes but must not rebuild the feature. Those items carry no build effort in the package table (section 12).

| Item | Where | P1 work |
|---|---|---|
| Tables `impact_flag` (with `test_case_id`, `open_marker`, `changed_criteria`), `audit_event`; columns `requirement.status_before_archive`, `requirement.archived_at`, `test_case.lifecycle`, `test_case.archived_at`, `project.archived_at` | `apps/api/prisma/schema.prisma` (models `ImpactFlag`, `AuditEvent`, `Requirement`, `TestCase`, `Project`) | None. No schema change is needed. |
| CHECKs `flag_versions_ordered`, `flag_note_required`, `flag_open_marker`, `flag_state`, `requirement_status_before_archive`, `requirement_archived_at`, `test_case_archived_at`, `project_archived_at` | `migrations/20261206000002_checks/migration.sql` | None. |
| Unique `(test_case_version_id, requirement_id, open_marker)` (one open flag per pair); indexes `impact_flag(project_id, status, created_at desc, id desc)`, `(requirement_id, status)`, `(test_case_id, status)`; `audit_event(project_id, created_at desc, id desc)`, `(project_id, entity_type, entity_id, created_at desc)` | `schema.prisma` | None. |
| Trigger `test_link_guard` (only `linked_at_requirement_version` may change, and only upward) | `migrations/20261206000003_integrity_triggers/migration.sql` | None. The still_valid update must respect it (section 4, P1-2e). |
| Trigger `sync_test_case_mirror` | same file | None. |
| **No guard trigger on `impact_flag`.** A `DELETE FROM impact_flag` succeeds today, because no table references it. | - | **Gap.** Add migration `0004` (P1-2a). |
| Action enum entries `PROJECT_ARCHIVE`, `PROJECT_RESTORE`, `REQUIREMENT_ARCHIVE`, `REQUIREMENT_RESTORE`, `TEST_CASE_ARCHIVE`, `TEST_CASE_RESTORE`, `FLAG_READ`, `FLAG_RESOLVE` (Reviewer only), `DASHBOARD_READ`, `AUDIT_READ` | `packages/shared/src/permissions.ts` | None. They match PERM rows 9, 10, 23, 24, 31, 32 and 35-37, 42, 43. |
| Error codes `ALREADY_ARCHIVED`, `NOT_ARCHIVED`, `ALREADY_RESOLVED`, `RATE_LIMITED` (429), `PROJECT_ARCHIVED`, `REQUIREMENT_ARCHIVED`, `TEST_CASE_ARCHIVED`, `STALE_EDIT`; warning `NO_CRITERIA_CHANGE`; default messages | `packages/shared/src/errors.ts`, `apps/api/src/core/errors/domain-error.ts` | None. |
| AUDIT_ACTIONS `project.archived/restored`, `requirement.archived/restored`, `test_case.archived/restored`, `impact_flag.opened/merged/resolved` | `packages/shared/src/audit-actions.ts` | **Missing:** an action for the still_valid link advance (PERM 5.7 requires an audit event for it). Add `test_link.advanced` (P1-0). |
| `LIMITS.flagNote` (1-2000) | `packages/shared/src/limits.ts` | None. |
| Resolver kind `impactFlag` | `apps/api/src/authz/resource-resolver.ts` | None. |
| `OPEN_FLAG_CONSTRAINT` and `isOpenFlagViolation()` | `apps/api/src/core/errors/prisma-errors.ts` | Change its role (section 3.4). |
| Criteria change sets (added, reworded, removed) are already computed inline in the requirement edit, and the result is already a stub `{flaggedCount: 0, warnings: []}` | `apps/api/src/requirements/requirements.service.ts` lines 229-245 | Move to `CriteriaDiff` and wire in flags (P1-2b/2c). |
| `REQUIREMENT_ARCHIVED` on requirement edit and activate (FR-REQ-020, FR-REQ-024 edit part) | `requirements.service.ts` lines 191-195 and 254-258 | Verify/test only, through the real archive route. |
| New link to an archived requirement gets `REQUIREMENT_ARCHIVED`; an existing pair is kept (FR-REQ-025, G-8) | `apps/api/src/test-cases/test-cases.service.ts` lines 245-249 | Verify/test only. |
| `TEST_CASE_ARCHIVED` on test-case edit (FR-TC-015) and on review (FR-REV-010) | `test-cases.service.ts` lines 142-146; `apps/api/src/reviews/reviews.service.ts` (check order SELF_REVIEW, ALREADY_REVIEWED, NOT_CURRENT, TEST_CASE_ARCHIVED) | Verify/test only. |
| Test-case list filters `lifecycle` (FR-TC-007) and `stale` (any open flag, FR-TC-008); shared query schema | `test-cases.service.ts` lines 43-50; `packages/shared/src/schemas/test-case.ts` | Verify/test only, with flags made by the real diff. |
| Requirement list filter `hasStaleTests` (FR-REQ-014) | `requirements.service.ts` lines 43-47 and 56 | **Defect:** it counts open flags on archived test cases. ERD section 12 says active test cases only. Fix in P1-2f. |
| Route 20 `stale` | `requirements.service.ts` line 122 | **Inconsistent:** this is "open flag for this test case and this requirement", while FR-IMP-017 says any open flag. Decide in P1-2f (section 9, C-4). |
| `NO_REVIEWER` warning on routes 13 and 14 (FR-PRJ-013), with tests | `apps/api/src/projects/members.service.ts` `warningsFor()`; `apps/api/test/projects/members.e2e.spec.ts` lines 136 and 206; web `apps/web/src/pages/MembersPage.tsx` line 31 | Verify only. The remaining P1 work is the creator prompt (FR-PRJ-014) and the dashboard flag. |
| CORS restricted to `WEB_ORIGIN` with credentials (NFR-SEC-005) | `apps/api/src/app.setup.ts` (`enableCors`) | Add tests (P1-5b). |
| `Secure` cookie through `COOKIE_SECURE` (NFR-SEC-006) | `apps/api/src/auth/auth.controller.ts` `cookieOptions()`; `apps/api/src/core/config/env.ts` | Add a production guard and a test (P1-5b). |
| Request id and JSON access log (NFR-OBS-001) | `apps/api/src/core/logging/*` | Verify only. |
| Role-filtered navigation (IR-UI-007) | `apps/web/src/pages/ProjectShell.tsx` `NAV` | Add 3 entries. |
| Seeded flags: TC1 open, TC4 resolved still_valid, TC5 resolved obsolete | `apps/api/src/seed/seed.ts` lines 232-279 | **Inconsistent with the diff rules.** Fix in P1-2i (section 9, C-9). |
| Matrix, IDOR and concurrency suites | `apps/api/test/permissions/matrix.e2e.spec.ts`, `apps/api/test/permissions/idor.e2e.spec.ts`, `apps/api/test/concurrency/concurrency.e2e.spec.ts` | Extend (section 5). |

### 1.3 Missing (to build in P1)

**API**
- Routes 9, 10, 23, 24, 31, 32, 35, 36, 37, 42 and 43.
- `ImpactDiffService` and the flag repository.
- Resolve with its side effects.
- Dashboard queries.
- The audit list.
- The rate limiter.

**Shared**
- Flag, audit and dashboard schemas and DTOs.
- `TestLinkDto.requirementStatus` (needed for the FR-TC-018 badge).

**Database:** migration `0004_impact_flag_guard`.

**Tooling**
- OpenAPI generator and lint.
- Coverage gate.
- Performance script.
- Playwright with axe, and a CI job for it.

**Web:** the Dashboard, Flags and Audit pages; archive and restore buttons; the creator prompt; the `NO_CRITERIA_CHANGE` message after an edit.

---

## 2. Cross-cutting design for P1

### 2.1 Lock acquisition order (global)

Every P1 mutation follows this table. Anything not listed stays as it is in P0.

| Operation | 1. project | 2. requirement | 3. impact_flag | 4. test_case |
|---|---|---|---|---|
| Requirement edit (21), with the diff | FOR SHARE | exclusive, through the conditional `UPDATE` | `SELECT ... FOR UPDATE` on the open flag, then UPDATE or INSERT | **never locked.** The INSERT's FK checks take FOR KEY SHARE on `test_case` and `test_case_version`. |
| Requirement activate, archive, restore (22, 23, 24) | FOR SHARE | exclusive (conditional UPDATE) | - | - |
| Test-case create and edit (26, 30), P0 | FOR SHARE | FOR SHARE, ordered by id (`resolveLinks`), **after** test_case on edit | - | exclusive on edit (conditional UPDATE, a NO KEY UPDATE lock) |
| Test-case archive and restore (31, 32) | FOR SHARE | - | - | exclusive (conditional UPDATE) |
| Review (33), P0 | FOR SHARE | - | - | `FOR UPDATE OF tc` |
| **Flag resolve (37)** | FOR SHARE | FOR SHARE (read the flag without a lock first to learn `requirement_id`) | `SELECT ... FOR UPDATE`, then a conditional UPDATE `WHERE status='open'` | exclusive, obsolete only (conditional UPDATE) |
| Project archive and restore (9, 10) | exclusive (conditional UPDATE) | - | - | - |

**Why this cannot form a cycle**
1. Only requirement mutations (21-24) take an exclusive lock on a requirement row. None of them waits on a `test_case` lock.
2. The only wait from a requirement edit to a test case is an FK check (FOR KEY SHARE) behind a review that holds `FOR UPDATE OF tc`. That review waits on nothing more, so this is a wait and never a deadlock.
3. Test-case edit holds `test_case` and then asks for the requirement FOR SHARE. That request conflicts only with a requirement mutation, and a requirement mutation never waits on that `test_case` row: the NO KEY UPDATE lock does not conflict with FOR KEY SHARE.
4. Resolve takes the requirement FOR SHARE before the flag. An edit takes the requirement before the flag too. The two therefore meet on the requirement row first, and never hold the flag and the requirement in opposite orders.

**Contradiction recorded (C-2).** SDD section 4 says resolve does "(1) conditional update where status='open'; (2) still_valid locks the requirement FOR SHARE".
- In that order, resolve holds the flag row and then waits for the requirement.
- A concurrent edit holds the requirement exclusively and then waits to merge into the same flag row.
- The result is a deadlock: Postgres reports `40P01`, and the API returns 500.
- The order above fixes it. Resolve locks the requirement FOR SHARE for **every** decision, not only still_valid, so the order is uniform.

### 2.2 Transactions

- Every mutation uses `PrismaService.transaction()` (READ COMMITTED, timeout 10 s, maxWait 5 s; `apps/api/src/core/prisma/prisma.service.ts`). Row locks and conditional `UPDATE ... RETURNING` statements live in repositories, following the SDD layering rule.
- Raw-SQL updates must set `updated_at = now()` themselves. `@updatedAt` only applies to Prisma model calls.
- The dashboard needs one consistent snapshot. Add `PrismaService.readSnapshot(fn)`:
  - it runs `$transaction(fn, { ...TX_OPTIONS, isolationLevel: RepeatableRead })`;
  - its first statement is `SET TRANSACTION READ ONLY`.
- Section 9, C-13 explains why READ COMMITTED is not enough here.

### 2.3 Order of checks for the new routes

The order follows PERM section 2: CSRF, session, id (404), membership (403 `NOT_MEMBER`), role (403 `FORBIDDEN_ROLE`), DTO (400), then the service rules below.

| Route | Service rule order |
|---|---|
| 9 project archive | `ALREADY_ARCHIVED`. There is no `PROJECT_ARCHIVED` check (C-1). |
| 10 project restore | `NOT_ARCHIVED`. This is the only mutation allowed in an archived project. |
| 23 requirement archive | `PROJECT_ARCHIVED`, then `ALREADY_ARCHIVED` |
| 24 requirement restore | `PROJECT_ARCHIVED`, then `NOT_ARCHIVED` |
| 31 / 32 test case archive / restore | `PROJECT_ARCHIVED`, then `ALREADY_ARCHIVED` / `NOT_ARCHIVED` |
| 37 flag resolve | `PROJECT_ARCHIVED`, then `ALREADY_RESOLVED`, then `STALE_EDIT` (only if Q-1 is accepted) |
| 35, 36, 42, 43 (reads) | `INVALID_PAGE_SIZE` / `VALIDATION_FAILED` (DTO); 404 for a flag id that is unknown in this project |

### 2.4 Response conventions for the new routes

- **Archive, restore and resolve return 200.** They are state transitions, like activate (row 22, `@HttpCode(200)`); nothing new is created. The 201 vs 200 choice is unstated in PERM (C-12).
- **Bodies returned:**
  - archive and restore of a requirement: `RequirementDetailDto`;
  - archive and restore of a test case: `TestCaseDetailDto`;
  - archive and restore of a project: `ProjectDto` (with `myRoles` from `ctx.roles`);
  - resolve: `ResolveImpactFlagResult`.
- Archive and restore routes take no body. Any body that is sent is ignored.
- Lists use the P0 envelope `{items, page, pageSize, total}` and `paginationQuerySchema`.

### 2.5 Audit actions written in P1

| Action (entity) | Written by | `data` |
|---|---|---|
| `project.archived` / `project.restored` (project) | rows 9, 10 | `{}` |
| `requirement.archived` (requirement) | row 23 | `{ statusBefore }` |
| `requirement.restored` (requirement) | row 24 | `{ status }` (the restored value) |
| `test_case.archived` (test_case) | row 31; obsolete resolve | `{ via: 'route' }` or `{ via: 'impact_flag', flagId }` |
| `test_case.restored` (test_case) | row 32 | `{}` |
| `impact_flag.opened` (impact_flag) | diff in row 21 | `{ requirementId, testCaseId, testCaseVersionId, from, to, changedCriteria }` |
| `impact_flag.merged` (impact_flag) | diff in row 21 | `{ to, previousTo, added: <this edit's relevant changes>, changedCriteria: <merged> }` |
| `impact_flag.resolved` (impact_flag) | row 37 | `{ decision, note, toRequirementVersion, linksAdvanced, testCaseArchived }` |
| **`test_link.advanced`** (test_link; **new**) | still_valid resolve, one event per advanced link | `{ flagId, from, to }` |
| `requirement.version_created` (existing) | row 21 | adds `flaggedCount` to the existing `{from, to, criteriaChanges}` |

`actorId` is always the caller. Every event is written in the same transaction as the change. The existing per-route audit assertions are extended to the new mutating routes (NFR-AUD-001).

---

## 3. Recommended build order

### 3.1 Should P1-1 come first?

**Recommendation:** P1-0 (contracts), then P1-1a (test-case archive), then P1-2 on the critical path. Run P1-1b, P1-1c, P1-4a and P1-5 in parallel on the second developer.

**Reasons for doing P1-1a before P1-2**
1. P1-2e (the obsolete resolution) archives a test case. It must reuse the exact conditional update, audit event and race behaviour of row 31. Building row 31 first means P1-2e calls one repository method that is already tested, instead of a second copy.
2. The archive races (archive vs edit, archive vs review) check the row-lock design in section 2.1 on small, low-risk routes before the flag code relies on it.
3. The hasStaleTests fix (P1-2f) and the dashboard's pending and stale counts depend on lifecycle and requirement status. Making them reachable through real routes lets the tests use the API instead of hand-written SQL.

**Reasons not to do all of P1-1 first**
1. P1-2 is the largest package (about 6.5 days) and feeds P1-3, P1-6 and P1-7. Delaying it delays the critical path.
2. Project and requirement archive (P1-1b, P1-1c) have no consumers inside P1-2, so they can run in parallel.
3. File clash to plan around: P1-1b and P1-2c/P1-2f both touch `requirements.service.ts`. Land P1-1b before P1-2c starts. P1-2c begins after P1-2a and P1-2b, which are pure code and a migration, so this happens naturally.

**Reason the dashboard can start early.** P1-3a depends on P1-2 only for the definition of "stale" and for real flags. It can be built against flags made by the factory as soon as P1-0 is in. The SDD lists P1-3 as depending on P1-2; the real dependency is the test data and the stale decision (Q-5), not the code.

### 3.2 Two-developer schedule (about 10 working days)

| Day | Developer A (API, critical path) | Developer B (API breadth, then web) |
|---|---|---|
| 1 | P1-0 shared contracts and factories (B reviews) | P1-1a test-case archive and restore |
| 2 | P1-2a migration 0004; P1-2b CriteriaDiff | P1-1b requirement archive and restore; P1-1c project archive and restore |
| 3 | P1-2c diff inside the edit | P1-4a audit route; P1-5a rate limit |
| 4 | P1-2e resolve | P1-5b CORS and cookie; P1-3a dashboard API (starts) |
| 5 | P1-2d flag reads; P1-2f stale alignment | P1-3a dashboard API (finishes); P1-6b coverage report (report only) |
| 6 | P1-2g suites (matrix, IDOR, concurrency); P1-2i seed fix | P1-1d web archive; P1-4b web audit; P1-5c creator prompt |
| 7 | P1-6a response schemas (shared) | P1-2h web flags; P1-3b web dashboard |
| 8 | P1-6c OpenAPI generator and lint | P1-7a Playwright harness and CI job |
| 9 | P1-6d performance script and recorded run | P1-7b J1 and keyboard |
| 10 | P1-6b coverage gate enforced; fixes | P1-7c J2 and J3; P1-7d P1 screens, axe sweep, evidence |

**Rule:** web packages touch the same few files (`App.tsx`, `ProjectShell.tsx` `NAV`, `api/hooks.ts`, `api/keys.ts`). One developer does all of them, in sequence.

---

## 4. Work packages

Each package lists its routes, shapes, logic, migrations, audit, errors, files, web work and tests. Test names are the `it(...)` titles to write. "Files" uses these paths:
- `S` = `packages/shared/src`
- `A` = `apps/api/src`
- `T` = `apps/api/test`
- `W` = `apps/web/src`

### P1-0 Shared contracts and test scaffolding (S, 1 day)

**Shared enums and audit actions**
- Add `CRITERION_CHANGE_KINDS = ['added', 'removed', 'reworded']` to `S/enums.ts`.
- Add `'test_link.advanced': 'test_link'` to `AUDIT_ACTION_ENTITY` in `S/audit-actions.ts`.

**Shared schemas (new file `S/schemas/flag.ts`)**
- `changedCriterionSchema = z.object({ code: criterionCodeSchema, change: z.enum(CRITERION_CHANGE_KINDS) })`.
- `impactFlagListQuerySchema = paginationQuerySchema.extend({...})` with these fields:
  - `status: z.enum(IMPACT_FLAG_STATUSES).optional()`
  - `decision: z.enum(IMPACT_FLAG_DECISIONS).optional()`
  - `requirementId: uuidSchema.optional()`
  - `testCaseId: uuidSchema.optional()`
- A refine on that schema: `decision` together with `status=open` returns 400 `VALIDATION_FAILED` ("decision applies only to resolved flags"). `decision` alone implies `status=resolved`.
- `resolveImpactFlagSchema`, a discriminated union on `decision`:
  - `still_valid`: `note: optionalText(LIMITS.flagNote.max)`; a blank note is stored as null;
  - `needs_update` and `obsolete`: `note: requiredText(LIMITS.flagNote.max)`;
  - all three also take `expectedToVersion: z.number().int().min(2)` (only if Q-1 is accepted).
  - A missing or blank note on `needs_update` or `obsolete` returns 400 `VALIDATION_FAILED` (FR-IMP-010).

**Shared schemas (new file `S/schemas/audit.ts`)**
- `auditEventListQuerySchema = paginationQuerySchema.extend({ entityType: z.enum(AUDIT_ENTITY_TYPES).optional(), entityId: uuidSchema.optional() })`.

**Shared DTOs (`S/dto.ts`)**
- `ChangedCriterionDto { code, change }`.
- `ImpactFlagDto` with these fields:
  - ids and status: `id, status, decision, note`;
  - test case: `testCaseId, testCaseTitle, testCaseLifecycle, testCaseVersionId, testCaseVersionNumber, testCaseCurrentVersionNumber`;
  - requirement: `requirementId, requirementTitle, requirementStatus, fromRequirementVersion, toRequirementVersion, requirementCurrentVersionNumber`;
  - changes and resolution: `changedCriteria: ChangedCriterionDto[], resolvedById, resolvedByName, resolvedAt, createdAt, updatedAt`.
  - With `testCaseVersionNumber < testCaseCurrentVersionNumber` the "Needs update" tab can show that QA already made a new version (C-11).
- `ImpactFlagDetailDto extends ImpactFlagDto` with:
  - `criteria: { code, change, before: string | null, after: string | null }[]`. `before` is the text at `fromRequirementVersion`. `after` is the text at `toRequirementVersion`. Either is null when the code is absent from that version.
  - `links: { criterionCode: string | null; linkedAtRequirementVersion: number }[]`: the links of the flagged tcv to this requirement.
- `ResolveImpactFlagResult { flag: ImpactFlagDto; linksAdvanced: number; linksNotAdvanced: string[]; testCaseArchived: boolean }`.
- `DashboardDto` with these fields:
  - `requirementsByStatus: { draft: number; active: number; archived: number }`;
  - `pendingReviews: number`, `staleTests: number`;
  - `failedJobs: { count7d: number; latest: FailedJobSummaryDto[] }`;
  - `uncoveredCriteria: number`, `noEligibleReviewer: boolean`, `draftsWithoutEligibleReviewer: number`, `generatedAt: string`.
- `FailedJobSummaryDto { id, type, errorCode, finishedAt, requirementId, requirementTitle }`.
- `AuditEventDto { id, entityType, entityId, action, actorId, actorName: string | null, data: unknown, createdAt }`.
- `TestLinkDto` gains `requirementStatus: RequirementStatus`. The API mapper `A/test-cases/test-case.mapper.ts` then selects `requirement.status` as well as the title.

**Test factories (`T/factories/index.ts`)**
- `requirementVersion({requirementId, versionNumber, criteria: {code, number, text}[]})`: also bumps `current_version_number` and `next_criterion_number`.
- `link({tcvId, requirementId, code, linkedAt})`.
- `approve(tcvId, reviewerId)`: inserts the review first, then the status change, in the G2 order.
- `flag({...})` and `resolvedFlag({...})`.
- `archiveTestCase(id)`, `archiveRequirement(id)`, `archiveProject(id)`.
- `aiJob({status:'failed', errorCode, finishedAt})`.

**Tests (shared unit tests)**
- `impactFlagListQuerySchema accepts each filter and rejects decision with status=open`
- `resolveImpactFlagSchema requires a non-blank note for needs_update and obsolete`
- `resolveImpactFlagSchema accepts still_valid without a note and trims a blank note to undefined`
- `resolveImpactFlagSchema rejects a note longer than 2000 characters and an unknown decision`
- `auditEventListQuerySchema rejects an unknown entityType and a malformed entityId`
- `AUDIT_ACTION_ENTITY maps test_link.advanced to test_link`

Also update `T/core/audit-writer.spec.ts` with: `accepts test_link.advanced against test_link only`.

**Files:** `S/enums.ts`, `S/audit-actions.ts`, `S/schemas/flag.ts` (new), `S/schemas/audit.ts` (new), `S/schemas/index.ts`, `S/dto.ts`, `A/test-cases/test-case.mapper.ts`, `T/factories/index.ts`, `T/core/audit-writer.spec.ts`, and the shared test folder.

### P1-1 Archive and restore

#### P1-1a Test-case archive and restore: rows 31, 32 (S, 0.5 day)

**Routes**
- `POST /api/test-cases/:id/archive`: `@Authorize(TEST_CASE_ARCHIVE, testCase)`, `@HttpCode(200)`. Returns 200 `TestCaseDetailDto`.
- `POST /api/test-cases/:id/restore`: `@Authorize(TEST_CASE_RESTORE, testCase)`, `@HttpCode(200)`. Returns 200.
- Errors: 401; 403 `NOT_MEMBER` / `FORBIDDEN_ROLE` (Reviewer, RE); 404; 409 `PROJECT_ARCHIVED`, `ALREADY_ARCHIVED`, `NOT_ARCHIVED`.

**Repository (new file `A/test-cases/test-case.repository.ts`)**
```
archive(tx, projectId, id, ): count
  UPDATE test_case SET lifecycle='archived', archived_at=now(), updated_at=now()
   WHERE id=$id AND project_id=$p AND lifecycle='active'
restore(tx, projectId, id): count
  UPDATE test_case SET lifecycle='active', archived_at=NULL, updated_at=now()
   WHERE id=$id AND project_id=$p AND lifecycle='archived'
```
Use Prisma `updateMany` (typed; it sets `updatedAt`).

**Service (`TestCasesService.archive` / `restore`)**
1. `projects.requireActive(tx)`, which takes the project FOR SHARE and checks `PROJECT_ARCHIVED`.
2. Run the conditional update. If 0 rows: re-read. Missing means `NOT_FOUND`; otherwise `ALREADY_ARCHIVED` or `NOT_ARCHIVED`.
3. Audit `test_case.archived {via:'route'}` or `test_case.restored`.
4. Return `detail(tx)`.

Export `archiveInTx(tx, projectId, id, audit)` so P1-2e can reuse it. Its "0 rows" result is a silent no-op for the obsolete path.

**Effects**
- Nothing else changes. Versions, links and open flags stay. Open flags stay resolvable (FR-IMP-015).
- A draft current version stays `draft`. It drops out of the dashboard pending count, because that count requires an active test case.
- Restore does not recompute flags that were missed while archived. Section 10, R-4 records this.

**Migration:** none.

**Files:** `A/test-cases/test-cases.controller.ts`, `A/test-cases/test-cases.service.ts`, `A/test-cases/test-case.repository.ts` (new), `A/test-cases/test-cases.module.ts`, `T/test-cases/archive.e2e.spec.ts` (new).

**Tests**
- `archive sets lifecycle archived and archived_at, writes test_case.archived, returns 200 with the detail`
- `archiving an archived test case is 409 ALREADY_ARCHIVED and writes nothing`
- `restore returns the test case to active, clears archived_at, writes test_case.restored`
- `restoring an active test case is 409 NOT_ARCHIVED`
- `archive in an archived project is 409 PROJECT_ARCHIVED`
- `editing an archived test case is 409 TEST_CASE_ARCHIVED` (FR-TC-015; verifies P0 code)
- `reviewing a draft of an archived test case is 409 TEST_CASE_ARCHIVED after SELF_REVIEW, ALREADY_REVIEWED and NOT_CURRENT` (FR-REV-010)
- `archive keeps versions, links, reviews and open flags unchanged`
- `an open flag on an archived test case can still be resolved` (also in P1-2e)
- `the test-case list lifecycle filter returns only archived or only active rows` (FR-TC-007)

**Matrix rows:** 31 (QA_SIDE, 200) and 32 (QA_SIDE, 200; setup: archive the test case). Both land in this package, so the coverage test stays green.

#### P1-1b Requirement archive and restore: rows 23, 24 (S, 0.5 day)

**Routes**
- `POST /api/requirements/:id/archive` and `POST /api/requirements/:id/restore`: `@Authorize(REQUIREMENT_ARCHIVE | REQUIREMENT_RESTORE, requirement)`, `@HttpCode(200)`. Both return `RequirementDetailDto`.
- Errors: 401, 403, 404; 409 `PROJECT_ARCHIVED`, `ALREADY_ARCHIVED`, `NOT_ARCHIVED`.

**Repository (new file `A/requirements/requirement.repository.ts`)**
```
archive: UPDATE requirement
   SET status_before_archive = status, status = 'archived', archived_at = now(), updated_at = now()
 WHERE id=$id AND project_id=$p AND status <> 'archived'
 RETURNING status_before_archive AS "statusBefore"
restore: UPDATE requirement
   SET status = status_before_archive, status_before_archive = NULL, archived_at = NULL, updated_at = now()
 WHERE id=$id AND project_id=$p AND status = 'archived'
 RETURNING status
```
- This must be raw SQL, because a column is set from another column. Postgres evaluates the right-hand side against the old row, so `status_before_archive = status` stores the old status.
- The CHECK `requirement_status_before_archive` backs this up.

**Service**
1. `requireActive` (`PROJECT_ARCHIVED`).
2. Run the conditional update. If 0 rows: re-read. Missing means `NOT_FOUND`; otherwise `ALREADY_ARCHIVED` or `NOT_ARCHIVED`.
3. Audit.
4. Return `detail(tx)`.

**Effects**
- The title key is kept, so a restore can never clash with another title (ERD section 6).
- Linked test cases, links and open flags are untouched. Flags stay resolvable (PERM 5.5).
- Restore returns `draft` or `active`, whichever was stored (FR-REQ-022).

**Also in this package:** add `requirementStatus` to the link select in `TestCasesService.loadVersion` and `detail`, so the FR-TC-018 badge has data.

**Files:** `A/requirements/requirements.controller.ts`, `A/requirements/requirements.service.ts`, `A/requirements/requirement.repository.ts` (new), `A/requirements/requirements.module.ts`, `A/test-cases/test-cases.service.ts` (link select), `T/requirements/archive.e2e.spec.ts` (new).

**Tests**
- `archive stores status_before_archive (draft and active cases) and returns 200`
- `archiving an archived requirement is 409 ALREADY_ARCHIVED`
- `restore returns the requirement to its prior status, draft or active` (FR-REQ-022)
- `restoring a non-archived requirement is 409 NOT_ARCHIVED` (FR-REQ-023)
- `edit and activate of an archived requirement are 409 REQUIREMENT_ARCHIVED` (FR-REQ-024, FR-REQ-020)
- `a new link to an archived requirement is 409 REQUIREMENT_ARCHIVED; an existing pair is copied on edit` (FR-REQ-025)
- `archive and restore in an archived project are 409 PROJECT_ARCHIVED`
- `a restored requirement keeps its title and can be edited with the same expectedVersion as before archiving`
- `a test-case version linked to an archived requirement reports requirementStatus archived` (FR-TC-018)
- `archive leaves open flags open and resolvable`

**Matrix rows:** 23 (RE_SIDE, 200) and 24 (RE_SIDE, 200; setup: archive the requirement).

#### P1-1c Project archive and restore: rows 9, 10 (S, 0.5 day)

**Routes**
- `POST /api/projects/:projectId/archive` and `POST /api/projects/:projectId/restore`: Owner only, `@HttpCode(200)`, return `ProjectDto`.
- Errors: 401, 403, 404; 409 `ALREADY_ARCHIVED` / `NOT_ARCHIVED`.

**Service**
- Archive does **not** call `requireActive` (C-1). It runs a conditional `updateMany({ where: { id, status: 'active' }, data: { status: 'archived', archivedAt: now } })`.
  - This takes the row exclusively, so it waits for every in-flight mutation that holds the project FOR SHARE.
  - Mutations that arrive later read `archived` and get `PROJECT_ARCHIVED`.
- If 0 rows: `ALREADY_ARCHIVED`. Restore mirrors this with `NOT_ARCHIVED`.
- Audit `project.archived` or `project.restored`.

**Effects**
- Everything becomes read-only. Reads keep working, including the audit list, the dashboard and flags.
- The dashboard pending count becomes 0 (ERD section 12 needs `p.status = 'active'`).
- Members cannot leave or change roles while the project is archived (P0 behaviour, `PROJECT_ARCHIVED`). Document this in the OpenAPI description.

**Files:** `A/projects/projects.controller.ts`, `A/projects/projects.service.ts`, `A/projects/project.repository.ts`, `T/projects/archive.e2e.spec.ts` (new).

**Tests**
- `the Owner archives an active project: 200, status archived, archived_at set, project.archived written`
- `archiving an archived project is 409 ALREADY_ARCHIVED, not PROJECT_ARCHIVED` (FR-PRJ-015)
- `restoring an active project is 409 NOT_ARCHIVED` (FR-PRJ-016)
- `restore is the only mutation allowed in an archived project: every other mutating route returns 409 PROJECT_ARCHIVED`. This is table-driven over all P0 and P1 mutating routes (FR-X-011).
- `reads (project, lists, dashboard, audit, flags) still work in an archived project`
- `a non-Owner restoring an archived project gets 403 FORBIDDEN_ROLE, not 409`

**Matrix rows:** 9 (OWNERS, 200) and 10 (OWNERS, 200; setup: archive the project).

#### P1-1d Web: archive and restore controls (S, 0.5 day)

Only the screens required by FR-REQ-021..024, FR-TC-016, FR-PRJ-015/016 and FR-TC-018.

**Controls**
- Requirement detail: an "Archive" button (and "Restore" when archived) for `can(REQUIREMENT_ARCHIVE)` in an active project.
- Test-case detail: the same, for `can(TEST_CASE_ARCHIVE)`.
- Project header: Archive and Restore for the Owner.

**Behaviour**
- Each control has a confirmation step (a native `<dialog>` or a two-step button). No other dialogs.
- On success, invalidate:
  - `['requirement', rid]`, `['requirements', pid]`, `['test-cases', pid]`, `['dashboard', pid]`;
  - `['project', pid]` and `['projects']` for the project buttons.
- On error, show the server `message` in `ErrorSummary`.
- Test-case links to an archived requirement show the text badge "Requirement archived" (FR-TC-018).

**Files:** `W/pages/RequirementDetailPage.tsx`, `W/pages/TestCaseDetailPage.tsx`, `W/pages/TestCaseParts.tsx`, `W/pages/ProjectShell.tsx`, `W/api/hooks.ts`, `W/api/keys.ts` (add `dashboard`), `W/test/*.test.tsx`.

**Tests (Vitest)**
- `archive button hidden for roles that cannot archive`
- `archive confirms, calls the route and shows the archived badge`
- `server 409 message shown`
- `link to archived requirement shows the badge`

### P1-2 Impact diff, flags and stale filters

#### The diff algorithm (normative for P1-2b and P1-2c)

**1. Input.** The criteria of version N (`expectedVersion`) and of the new version N+1, each as `{code, text}`. N+1 is built by the existing edit code: codes are kept by number, and new codes come from the counter.

**2. CriteriaDiff (pure function)**
- `added`: a code in N+1 that is not in N.
- `removed`: a code in N that is not in N+1.
- `reworded`: a code in both, where `old.text !== new.text`. Both texts were trimmed at write time by the shared schema, so this is "exact inequality after trim" (SDD section 4).
- A change of case or of inner whitespace **is** a rewording.
- A position change (reordering) is **not** a change.
- A title or statement change is not a criteria change.
- The output is sorted by criterion number: `ChangedCriterion[]`.

**3. No change.** If the diff is empty, the edit creates no flags, changes no existing open flag, and returns `warnings: ['NO_CRITERIA_CHANGE']` with `flaggedCount: 0` (FR-IMP-005/006). This holds whether or not tests are linked.

**4. Candidates.** One plain read, with no row locks (section 2.1):
```sql
SELECT tc.id AS "testCaseId", v.id AS "tcvId", l.criterion_code AS code
  FROM test_case tc
  JOIN test_case_version v ON v.test_case_id = tc.id AND v.version_number = tc.current_version_number
  JOIN test_link l ON l.test_case_version_id = v.id
 WHERE tc.project_id = $p AND tc.lifecycle = 'active' AND l.requirement_id = $r
 ORDER BY v.id
```
- Only the **current version of active test cases** is considered (FR-IMP-002, ERD section 12).
- The status of the version does not matter: draft, approved and rejected current versions are all flagged (C-15).
- Older versions are never flagged.

**5. Relevant changes per tcv**
- If any of its links to this requirement has `criterion_code IS NULL` (a whole-requirement link): every diff entry, including `added` (FR-IMP-003).
- Otherwise: only the entries whose code is one of its linked codes **and** whose change is `removed` or `reworded`. An `added` entry is never relevant to a criterion-level link (FR-IMP-004).
- If the result is empty, the tcv is skipped.
- When a tcv has both a whole and a criterion link to the same requirement, the whole-link rule wins.

**6. Upsert per tcv, in `tcvId` order**
- a. `SELECT id, to_requirement_version, changed_criteria FROM impact_flag WHERE test_case_version_id=$tcv AND requirement_id=$r AND status='open' FOR UPDATE`.
- b. **If an open flag exists (merge):**
  - `merged = mergeChanges(existing, relevant)`;
  - `UPDATE impact_flag SET to_requirement_version=N+1, changed_criteria=merged, updated_at=now() WHERE id=$id AND status='open'`;
  - expect 1 row. 0 rows is impossible under the lock order, so it is an `Error` and a 500;
  - audit `impact_flag.merged`.
  - **`from_requirement_version` is kept** (FR-IMP-008, ERD G4). `CHECK (to > from)` holds because N+1 is greater than any earlier `to`.
- c. **Otherwise (open):** INSERT with:
  - `project_id`, `test_case_id`, `test_case_version_id`, `requirement_id`;
  - `from_requirement_version = N` (the diff base version, not the link's `linked_at`), `to_requirement_version = N+1`;
  - `changed_criteria = relevant`, and the defaults `status='open'`, `open_marker=true`.
  - Then audit `impact_flag.opened`.

**7. Result**
- `flaggedCount` = the number of tcvs opened or merged (one per test case, because only current versions are candidates).
- `warnings = []`.
- The edit's `requirement.version_created` audit gains `flaggedCount`.

**8. Ordering inside the edit transaction** (it extends `RequirementsService.edit`):
1. project FOR SHARE;
2. the conditional requirement UPDATE (the exclusive lock);
3. load version N with its criteria; `INVALID_REFERENCE` checks;
4. build N+1;
5. insert version N+1 and its criteria. This must come before step 6, because the composite FK `(requirement_id, to_requirement_version)` needs the row;
6. `ImpactDiffService.apply(tx, {projectId, actorId, requirementId, from: N, to: N+1, oldCriteria, newCriteria})`;
7. audit `requirement.version_created`;
8. return `{version, flaggedCount, warnings}`.

#### mergeChanges (per code; the result is sorted by number)

| Existing \ new | added | reworded | removed |
|---|---|---|---|
| (none) | added | reworded | removed |
| added | (impossible) | **added** (still new relative to `from`) | **dropped** (added, then removed) |
| reworded | (impossible) | reworded | removed |
| removed | (impossible: codes are never reused) | (impossible) | removed |

"Impossible" cells throw a plain `Error`, which signals a bug.

- **Empty merge result.** For example, a whole-requirement link flagged for `AC-05 added`, and the next edit removes AC-05. The flag **stays open with `changedCriteria: []`**, because only a Reviewer may close a flag. This is Q-6.
- **ERD wording.** ERD G4 says "latest change wins, except a code added and then removed is dropped". The table differs in one cell: added followed by reworded stays `added`. The reason is that the reviewer compares against `from`, where the code did not exist. This is C-10.

#### Existing open flags and later edits

- **A later edit that changes relevant criteria** merges into the open flag: `to` moves, the changes merge, and `from` is kept.
- **A later statement-only or reorder-only edit** leaves the open flag exactly as it is (`to` does not move). The response warns `NO_CRITERIA_CHANGE`.
- **A later edit that changes only criteria that are irrelevant to this tcv's links** leaves the flag alone.
- **After the test case is edited (the new current tcv is v2),** the open flag stays on v1, and the test case stays stale (ERD section 12: "any version").
  - The next relevant requirement edit flags v2. That creates a **second** open flag for the test case, which is legal because the unique key is per tcv.
  - The flag on v1 is resolved separately.

#### Review and flags are independent

- Approving or rejecting a flagged draft does not close or change the flag. The flag stays open, and the test case stays stale until a Reviewer resolves it.
- Resolving never changes a version's status (FR-IMP-016, DEF-D2).
- An open flag does not block a review (C-16; Q-8 decides whether the review screen shows a warning).
- `linked_at_requirement_version` is set only in these cases:
  - at link time, from the locked requirement read (P0, FR-TC-005);
  - on a test-case edit, for copied links (P0, FR-TC-011);
  - on still_valid resolution.
- The diff never reads `linked_at`. It compares N with N+1.
- The race in which a test case links at N while the edit to N+1 runs is closed by the existing FOR SHARE on the requirement (ERD section 10, stale-link rule). P1-2g adds tests for it.

#### Resolve decisions (normative for P1-2e)

**still_valid**
- Advance the links of the flagged tcv that point at the flagged requirement, and only those:
```sql
UPDATE test_link SET linked_at_requirement_version = $current
 WHERE test_case_version_id = $tcv AND requirement_id = $r
   AND linked_at_requirement_version < $current
   AND (criterion_code IS NULL OR criterion_code = ANY($codesInCurrentVersion))
RETURNING id, criterion_code
```
- `$current` is the requirement's `current_version_number`, read under FOR SHARE. It can be greater than the flag's `to` after an irrelevant edit; advancing to `current` is still correct (FR-IMP-012).
- The `< $current` guard is mandatory. Without it, `test_link_guard` rejects a no-op update (it requires strictly upward changes), raises ST001, and the API returns 500.
- Links whose code no longer exists in the current version are **not** advanced. They are reported in `linksNotAdvanced`. Advancing them would point a link at a version that lacks its criterion (Q-2). The next test-case edit that copies them gets the existing 400 `INVALID_LINK_TARGET` naming the code, which makes QA re-link.
- Write one `test_link.advanced` audit event per returned row.

**needs_update**
- The flag closes. No other write happens.
- The test case appears in `GET .../impact-flags?status=resolved&decision=needs_update` (PERM S1).
- QA edits it. The new draft goes through the normal review (PERM 6C case 16).

**obsolete**
- The flag closes, and `TestCasesService.archiveInTx` archives the test case (FR-IMP-013, PERM 5.7).
- If the test case is already archived, the archive step changes 0 rows. That is a silent no-op: there is no error and no `test_case.archived` event.
- Other open flags on the same test case stay open (Q-3).

**Every decision**
- `UPDATE impact_flag SET status='resolved', open_marker=NULL, decision, note, resolved_by_id, resolved_at=now(), updated_at=now() WHERE id=$id AND status='open'`. Expect 1 row; the flag was locked before the check.
- Audit `impact_flag.resolved`.
- No version status is changed (FR-IMP-016).
- Resolving is allowed when the requirement or the test case is archived (FR-IMP-015). It is refused when the project is archived (FR-X-011).

#### P1-2a Migration 0004 and the integrity backstop (S, 0.5 day)

**Migration** `apps/api/prisma/migrations/20261207000004_impact_flag_guard/migration.sql`. Create it with `--create-only`, hand-written, re-runnable.

```sql
CREATE OR REPLACE FUNCTION impact_flag_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    RAISE EXCEPTION 'ST001: impact_flag delete forbidden' USING ERRCODE = 'ST001';
  END IF;
  IF OLD.status = 'resolved' THEN
    RAISE EXCEPTION 'ST001: a resolved impact_flag is final' USING ERRCODE = 'ST001';
  END IF;
  IF NEW.project_id <> OLD.project_id OR NEW.test_case_id <> OLD.test_case_id
     OR NEW.test_case_version_id <> OLD.test_case_version_id OR NEW.requirement_id <> OLD.requirement_id
     OR NEW.from_requirement_version <> OLD.from_requirement_version OR NEW.created_at <> OLD.created_at
     OR NEW.to_requirement_version < OLD.to_requirement_version THEN
    RAISE EXCEPTION 'ST001: impact_flag identity is fixed and to_requirement_version only moves up' USING ERRCODE = 'ST001';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS impact_flag_guard ON impact_flag;
CREATE TRIGGER impact_flag_guard BEFORE UPDATE OR DELETE ON impact_flag
  FOR EACH ROW EXECUTE FUNCTION impact_flag_guard();
```

This closes the DR-001 gap: flags must never be hard-deleted (C-8). `ai_job` has the same gap, which belongs to P2.

**Existing writers checked (grep for flag UPDATE and DELETE in `apps/api/src` and `apps/api/test`):** none breaks under the guard.
- `T/db/integrity.spec.ts` lines 262 and 269 update an **open** flag to resolved, which the guard allows. The note CHECK still fires on line 262, because the BEFORE trigger passes and the CHECK runs after it.
- `A/seed/seed.ts` line 239 (`resolveFlag`) updates an open flag. Allowed.
- Nothing deletes flags.

**Tests (`T/db/integrity.spec.ts`)**
- Add `'impact_flag_guard'` to `expectedTriggers` (the array near lines 55-66). Also add the existing `'flag_versions_ordered'` and `'flag_note_required'` to `expectedChecks` (lines 67-79), which currently omits them.
- New cases:
  - `impact_flag rejects DELETE`
  - `a resolved impact_flag rejects any UPDATE`
  - `impact_flag rejects changing test_case_version_id, requirement_id or from_requirement_version`
  - `impact_flag rejects lowering to_requirement_version`
  - `an open impact_flag accepts a merge (to up, changed_criteria) and a resolve`

**Files:** the new migration, `T/db/integrity.spec.ts`.

#### P1-2b CriteriaDiff and mergeChanges (S, 0.5 day)

- New file `A/impact/criteria-diff.ts` with these pure functions:
  - `diffCriteria(old, next): ChangedCriterion[]`
  - `relevantChanges(diff, links: (string | null)[]): ChangedCriterion[]`
  - `mergeChanges(existing, next): ChangedCriterion[]`
- `RequirementsService.edit` replaces its inline `criteriaChanges` (lines 229-234) with `diffCriteria`, so the audit `criteriaChanges` stays identical. Keep the `{added, reworded, removed}` audit shape by grouping.

**Files:** `A/impact/criteria-diff.ts` (new), `T/impact/criteria-diff.spec.ts` (new).

**Tests (unit)**
- `no change when codes and texts are equal`
- `reordering is not a change`
- `case-only text change is reworded`
- `new code is added, missing code is removed`
- `output sorted by criterion number`
- `whole-requirement link gets every change including added`
- `criterion link gets only its removed or reworded codes`
- `criterion link ignores added`
- `both link kinds: whole wins`
- `merge: added + reworded = added`
- `merge: added + removed = dropped`
- `merge: reworded + removed = removed`
- `merge: reworded + reworded = reworded`
- `merge: union keeps untouched codes`
- `merge: impossible pair throws`

#### P1-2c Diff inside the requirement edit (M, 1 day)

**Route:** unchanged, row 21. Response `RequirementVersionResult {version, flaggedCount, warnings}` (already shared). Errors are unchanged.

**New files**
- `A/impact/flag.repository.ts`, with:
  - `findCandidates(tx, projectId, requirementId)` (the step 4 SQL);
  - `lockOpenFlag(tx, tcvId, requirementId)`;
  - `insertFlag(tx, row)`;
  - `mergeFlag(tx, id, to, changes): count`.
- `A/impact/impact-diff.service.ts` with `apply(tx, input): Promise<{flaggedCount, warnings}>`.
- `A/impact/impact.module.ts`, which exports `ImpactDiffService` and `FlagRepository`.

**Wiring:** `RequirementsModule` imports `ImpactModule`. `RequirementsService.edit` calls `apply` after inserting the criteria.

**`isOpenFlagViolation`**
- The ERD's "retry once on P2002" is dropped (C-3). A failed statement aborts the whole Postgres transaction, so an in-transaction retry cannot run. The requirement row lock serializes every writer of a given (tcv, requirement) flag, so a collision means a bug.
- `isOpenFlagViolation` stays as a classifier. The global filter logs it at error level as "open-flag invariant violated" and returns 500 `INTERNAL_ERROR`.
- The unit test in `T/core/db-errors.spec.ts` asserts that mapping.

**Files:** `A/impact/*` (new), `A/requirements/requirements.service.ts`, `A/requirements/requirements.module.ts`, `A/app.module.ts`, `A/core/errors/all-exceptions.filter.ts` (log line), `T/impact/impact-diff.e2e.spec.ts` (new), `T/core/db-errors.spec.ts`.

**Tests (Supertest, against the real database)**
- `statement-only edit: flaggedCount 0, warnings NO_CRITERIA_CHANGE, no impact_flag rows, no flag audit` (FR-IMP-005/006/007)
- `reorder-only edit warns NO_CRITERIA_CHANGE`
- `rewording a linked criterion flags the criterion-level link with [{code, reworded}], from N to N+1` (FR-IMP-002)
- `removing a linked criterion flags it`
- `adding a criterion does not flag criterion-level links` (FR-IMP-004)
- `adding a criterion flags a whole-requirement link with [{code, added}]` (FR-IMP-003)
- `rewording an unlinked criterion flags whole links only`
- `a version with both a whole and a criterion link gets one flag listing every change`
- `only current versions of active test cases are flagged: an older version and an archived test case are not`
- `draft, approved and rejected current versions are all flagged, and their status is unchanged` (FR-IMP-016)
- `second relevant edit merges: one open flag, from kept, to moved, changes merged, impact_flag.merged written` (FR-IMP-008)
- `merge rules end to end: added then removed drops the code; reworded then removed shows removed`
- `a later statement-only edit leaves an open flag untouched`
- `after a resolve, the next relevant edit opens a new flag (two rows, one resolved)`
- `flaggedCount counts opened and merged flags, one per test case`
- `requirement.version_created audit carries flaggedCount; each flag has its own audit event with the editor as actor`
- `a failure after the diff rolls back the version, criteria, flags and audit` (fault injection: an `AuditWriter` override throws on `requirement.version_created`; NFR-REL-001)
- `STALE_EDIT, REQUIREMENT_ARCHIVED and INVALID_REFERENCE create no flags`
- `an open-flag unique violation surfaces as 500 INTERNAL_ERROR` (unit, mapper)

#### P1-2d Flag reads: rows 35, 36 (M, 1 day)

**Routes**
- `GET /api/projects/:projectId/impact-flags?status&decision&requirementId&testCaseId&page&pageSize`: `@Authorize(FLAG_READ, inProject)`.
  - Returns 200 `Page<ImpactFlagDto>`.
  - Sort `created_at desc, id desc` (the existing index).
  - Filters are combined with AND and always scoped by `ctx.projectId`.
  - A foreign or unknown `requirementId` or `testCaseId` returns an empty page, not 400. This matches the P0 `requirementId` filter on route 25.
  - Errors: 400 `INVALID_PAGE_SIZE` / `VALIDATION_FAILED`; 401; 403; 404 for an unknown project.
- `GET /api/impact-flags/:id`: `@Authorize(FLAG_READ, { resource: 'impactFlag', param: 'id' })`. Returns 200 `ImpactFlagDetailDto`; 404 unknown or malformed; 403 `NOT_MEMBER`.

**Logic**
- One Prisma `findMany` with includes: test case (title, lifecycle, `currentVersionNumber`), version number, requirement (title, status, `currentVersionNumber`), and the resolver's display name.
- `count` runs in the same `$transaction([...])`, as in P0 lists.
- The detail loads the criteria of `from` and `to` (two version reads) and the tcv's links to the requirement.
- `changedCriteria` is parsed with `changedCriterionSchema`. A malformed row is a 500 and is logged.

**Files:** `A/impact/flags.controller.ts` (new; two controllers, `ProjectImpactFlagsController` and `ImpactFlagsController`), `A/impact/flags.service.ts` (new), `A/impact/flag.mapper.ts` (new), `T/impact/flags.e2e.spec.ts` (new).

**Tests**
- `lists newest first with the envelope`
- `filters by status, decision, requirementId, testCaseId and combinations` (FR-IMP-014)
- `decision with status=open is 400`
- `decision alone returns resolved flags`
- `pageSize 101 is 400 INVALID_PAGE_SIZE`
- `another project's requirementId filter returns an empty page`
- `detail shows criteria before and after and the flagged links`
- `testCaseVersionNumber and testCaseCurrentVersionNumber show whether QA already made a new version`
- `unknown flag id 404, malformed 404`

**Matrix rows:** 35 and 36 (EVERYONE, 200; the fixture holds an open flag).

#### P1-2e Flag resolve: row 37 (M, 1 day)

**Route:** `POST /api/impact-flags/:id/resolve`, `@Authorize(FLAG_RESOLVE, impactFlag)`, `@HttpCode(200)`.
- Body: `resolveImpactFlagSchema`.
- Response: 200 `ResolveImpactFlagResult`.
- Errors: 400 `VALIDATION_FAILED` (note); 401; 403 `NOT_MEMBER` / `FORBIDDEN_ROLE` (Owner alone, RE, QA; FR-IMP-009); 404; 409 `PROJECT_ARCHIVED`, `ALREADY_RESOLVED` (FR-IMP-011), and `STALE_EDIT` if Q-1 is accepted.

**Service steps (one transaction; lock order from section 2.1)**
1. Read `SELECT requirement_id, test_case_id, test_case_version_id FROM impact_flag WHERE id=$id AND project_id=$p` with no lock. A missing row is `NOT_FOUND`. These columns are fixed by migration 0004, so the unlocked read is safe.
2. `projects.requireActive(tx)`, which gives `PROJECT_ARCHIVED`.
3. `SELECT current_version_number, status FROM requirement WHERE id=$r FOR SHARE`.
4. `SELECT status, to_requirement_version FROM impact_flag WHERE id=$id FOR UPDATE`. If the status is not `open`: `ALREADY_RESOLVED`.
5. Only if Q-1 is accepted: `input.expectedToVersion !== to_requirement_version` gives `STALE_EDIT`.
6. Side effects by decision, as in the normative text above. Obsolete calls `TestCasesService.archiveInTx` last, because the test_case lock comes last.
7. The conditional resolve UPDATE (`WHERE status='open'`; expect 1 row).
8. Audit `impact_flag.resolved` (plus the `test_link.advanced` and `test_case.archived` events written in step 6).
9. Return the result with the mapped flag.

**Module design (checked):** `ImpactModule` imports `TestCasesModule` to use `TestCasesService.archiveInTx`.
- There is no cycle: `TestCasesModule` imports only `AuditModule` and `ProjectsModule` (`A/test-cases/test-cases.module.ts`). `RequirementsModule` imports `ImpactModule`, and nothing imports `RequirementsModule` back.
- Rule: `TestCasesModule` must never import `ImpactModule` or `RequirementsModule`. If that ever becomes necessary, move `archiveInTx` into `TestCaseRepository` and use it with `AuditWriter` directly.

**Files:** `A/impact/flags.controller.ts`, `A/impact/flags.service.ts`, `A/impact/flag.repository.ts`, `A/impact/impact.module.ts`, `A/test-cases/test-cases.module.ts` (no change needed; it already exports `TestCasesService`), `T/impact/resolve.e2e.spec.ts` (new).

**Tests**
- `still_valid: 200, flag resolved with decision, resolver and time, open_marker null`
- `still_valid advances only this version's links to this requirement to the current version; other links unchanged; one test_link.advanced per link` (FR-IMP-012)
- `still_valid advances to current when an irrelevant edit happened after the flag`
- `still_valid leaves links whose code was removed and reports them in linksNotAdvanced`
- `still_valid with a link already at current does not raise ST001` (the guard)
- `the test case is no longer stale after its last open flag is resolved` (FR-IMP-017)
- `needs_update and obsolete without a note are 400 and change nothing`; `blank note is 400` (FR-IMP-010)
- `needs_update: no link or test case change; listed under status=resolved&decision=needs_update; QA edit makes a reviewable draft` (PERM 6C case 16)
- `obsolete archives the test case and writes test_case.archived {via: impact_flag}` (FR-IMP-013)
- `obsolete on an already archived test case resolves the flag without a second archive event`
- `obsolete leaves the test case's other open flags open`
- `resolving an already resolved flag is 409 ALREADY_RESOLVED`
- `resolving in an archived project is 409 PROJECT_ARCHIVED`
- `resolving is allowed on an archived requirement and on an archived test case` (FR-IMP-015)
- `no decision changes any test_case_version status` (FR-IMP-016)
- `expectedToVersion mismatch is 409 STALE_EDIT and changes nothing` (only if Q-1 is accepted)
- `a failing audit write rolls back the resolve and its side effects` (fault injection)

**Matrix row:** 37. Allowed: REVIEWERS (reviewer and ownerReviewer), 200. Body `{decision:'still_valid', expectedToVersion: 2}`. The fixture rebuilds the open flag for every case.

#### P1-2f Stale predicates and list filters (S, 0.5 day)

**Requirement list (FR-REQ-014, ERD section 12)**
- `hasStaleTests` becomes `impactFlags: { some: { status: 'open', testCase: { lifecycle: 'active' } } }`; the same for `none` and for the `include` that computes the item field (`requirements.service.ts` lines 43-47 and 56).

**Route 20 `stale`** (`requirements.service.ts` line 122)
- Align it with FR-IMP-017: any open flag on any version of the test case.
- Add `openFlagsForThisRequirement: number` to `LinkedTestCaseDto`, so the per-requirement information is not lost (C-4).

**Test-case list and detail:** already "any open flag", which matches ERD section 12. Unchanged.

**Files:** `A/requirements/requirements.service.ts`, `S/dto.ts` (`LinkedTestCaseDto`), `T/impact/stale.e2e.spec.ts` (new), and any existing requirement or test-case assertion that relied on the old route 20 meaning.

**Tests**
- `hasStaleTests=true lists a requirement with an open flag on an active test case`
- `an open flag on an archived test case does not make hasStaleTests true`
- `hasStaleTests=false is the complement`
- `test-case stale=true includes a test case whose old version holds the only open flag` (FR-IMP-017, FR-TC-008)
- `route 20 stale is true for any open flag; openFlagsForThisRequirement counts this requirement's flags`
- `resolving the last flag clears stale in all three places`

#### P1-2g Suites for P1-2 (M, 1 day)

Section 5 lists the matrix, IDOR and concurrency additions for all P1 packages. The P1-2 part is done here; each other package adds its own rows.

#### P1-2h Web: flags page, flag detail and edit warnings (M, 1 day)

Required screens only: SDD section 5 route map `/flags`, PERM S1 "Needs update" tab, FR-IMP-006 warning.

**Routes**
- `/projects/:pid/flags`: tabs "Open" (`status=open`), "Needs update" (`status=resolved&decision=needs_update`) and "All".
  - Filters for requirement and test case come from URL params (links from the requirement and test-case detail pages set them).
  - The list uses `ResponsiveList` and `Pagination`.
  - In the Needs update tab, a row shows "New version v{n} exists" when `testCaseVersionNumber < testCaseCurrentVersionNumber`.
- `/projects/:pid/flags/:flagId`: detail with the changed criteria (before and after text), the links, and the resolution if resolved.
  - For `can(FLAG_RESOLVE)` on an open flag in an active project: a radio group (still valid, needs update, obsolete) and a note textarea, required unless still valid. It is validated by `resolveImpactFlagSchema`, and the server's 400 and 409 messages are shown in `ErrorSummary`.
  - On success, invalidate `['flags', pid]`, `['flag', id]`, `['test-cases', pid]`, `['test-case', tcid]`, `['requirements', pid]`, `['requirement', rid]` and `['dashboard', pid]`. No optimistic update.

**Other changes**
- After a requirement edit, the existing "Saved as version N" message also shows the text for `NO_CRITERIA_CHANGE`: "Only the statement or title changed, so no linked test was flagged." (`W/pages/RequirementFormPage.tsx` near line 69).
- The requirement and test-case detail pages get a "View flags" link when stale.
- `NAV` gains `flags` (`FLAG_READ`).

**Files:** `W/pages/FlagsPage.tsx` (new), `W/pages/FlagDetailPage.tsx` (new), `W/App.tsx`, `W/pages/ProjectShell.tsx`, `W/api/hooks.ts`, `W/api/keys.ts`, `W/pages/RequirementFormPage.tsx`, `W/test/flags.test.tsx` (new).

**Tests (Vitest)**
- `tabs set status and decision in the URL`
- `resolve form requires a note unless still valid`
- `resolve form hidden without FLAG_RESOLVE`
- `server ALREADY_RESOLVED shown`
- `NO_CRITERIA_CHANGE message after edit`

#### P1-2i Seed consistency fix (S, 0.25 day)

The seeded flags (`A/seed/seed.ts` lines 243-279) contradict the algorithm (C-9).

**TC1**
- It has a criterion link to AC-02, but its flag lists `AC-04 added`.
- Under FR-IMP-004 an added code is never relevant to a criterion link.
- Fix: change it to `[{code:'AC-02', change:'removed'}]`.

**TC4**
- It links AC-01 at v1, which never changed, yet it carries a 1→3 flag listing `AC-02 removed`. Under FR-IMP-002 this test would never be flagged.
- Fix:
  - make TC4's link a whole-requirement link (`criterion_code` null) at v1;
  - set `changedCriteria` to the merge of v1→v2 (`AC-02 reworded`) and v2→v3 (`AC-02 removed`, `AC-04 added`), which is `[{AC-02, removed}, {AC-04, added}]`;
  - keep the still_valid resolution and the link advanced to 3;
  - add the `test_link.advanced` audit event for it.

**Flag audit events**
- Give the seeded `impact_flag.opened` events the editor (re@) as actor instead of null, to match what the API writes.

**Files:** `A/seed/seed.ts`, `T/seed/seed.spec.ts` (the audit count goes up by 1; assert TC4's link kind and the TC1 changes).

### P1-3 Dashboard

#### P1-3a Route 42 (M, 1 day)

**Route:** `GET /api/projects/:projectId/dashboard`, `@Authorize(DASHBOARD_READ, inProject)`. Returns 200 `DashboardDto`; 401, 403, 404.

**Service:** `DashboardService.get(projectId)` runs in `prisma.readSnapshot()` (REPEATABLE READ, READ ONLY; section 2.2). It runs seven raw-SQL statements in sequence on the snapshot's single connection. Each is the ERD section 12 query, rewritten as `count(*)`:

| Field | Query (ERD section 12) | Note |
|---|---|---|
| `requirementsByStatus` | `SELECT status, count(*) FROM requirement WHERE project_id=$p GROUP BY status` | Missing statuses are filled with 0 (FR-DSH-001) |
| `pendingReviews` | the "Pending reviews" query | Excludes drafts whose links **all** point at archived requirements; a draft with no links counts; an archived project gives 0 (FR-DSH-002, G-14) |
| `staleTests` | `count(DISTINCT f.test_case_id)` over open flags, **joined to active test cases** | Q-5 (FR-DSH-003) |
| `failedJobs` | `status='failed' AND finished_at > now() - interval '7 days'` count, plus the latest 5 by `finished_at desc, id desc`, with `error_code` and the requirement title | There are no P2 routes yet; rows come from the seed and factories (FR-DSH-004) |
| `uncoveredCriteria` | the "Uncovered criteria" query as a count | Whole-requirement links and rejected versions do not cover (FR-DSH-005) |
| `noEligibleReviewer` | `NOT EXISTS (membership with 'reviewer' = ANY(roles))` | Owner alone does not count (FR-DSH-006) |
| `draftsWithoutEligibleReviewer` | pending reviews with no reviewer other than the author | AI drafts use `created_by_id`, the requester (FR-DSH-007) |

Responses are not cached, so FR-DSH-008 holds by construction. The web invalidates `['dashboard', pid]` after every mutation.

**Files:** `A/dashboard/dashboard.controller.ts`, `A/dashboard/dashboard.service.ts`, `A/dashboard/dashboard.repository.ts`, `A/dashboard/dashboard.module.ts` (all new), `A/app.module.ts`, `A/core/prisma/prisma.service.ts` (`readSnapshot`), `T/dashboard/dashboard.e2e.spec.ts` (new).

**Tests**
- `requirementsByStatus counts each status and reports 0 for missing ones`
- `pendingReviews counts current drafts of active test cases only`
- `pendingReviews excludes a non-current draft, an archived test case and an archived project`
- `pendingReviews excludes a draft whose links all point at archived requirements, keeps one with a mixed link set, and keeps one with no links`
- `staleTests counts active test cases with any open flag once each, excludes archived ones`
- `failedJobs counts failures in the last 7 days, excludes older ones, lists the latest 5 newest first with errorCode`
- `uncoveredCriteria: a criterion-level link from a current approved or draft version covers; a whole-requirement link, a rejected version, an older version and an archived test case do not; archived requirements are ignored`
- `noEligibleReviewer is true with only an Owner, false with an Owner+Reviewer`
- `draftsWithoutEligibleReviewer counts drafts whose only reviewer is their author (including an AI draft requested by that reviewer); an author who left makes any reviewer eligible`
- `a committed review is reflected in the next response` (FR-DSH-008)
- `another project's rows are never counted`

**Matrix row:** 42 (EVERYONE, 200).

#### P1-3b Web dashboard page (S, 0.5 day)

**Page `/projects/:pid/dashboard`**
- Seven labelled figures in a definition list.
- The text "Pending reviews excludes drafts whose links all point at archived requirements" (G-14).
- A failed-jobs list (type, error code and time; rendered as text only).
- An alert banner when `noEligibleReviewer` is true, with a link to Members for Owners.
- `DataView` loading, empty and error states.

**Navigation:** add `dashboard` to `NAV` (`DASHBOARD_READ`). Make the project index redirect target the dashboard? No; keep requirements (Q-9).

**Invalidation:** add `['dashboard', pid]` to the review, edit, archive and resolve mutations in `W/api/hooks.ts` (SDD section 5 table).

**Files:** `W/pages/DashboardPage.tsx` (new), `W/App.tsx`, `W/pages/ProjectShell.tsx`, `W/api/hooks.ts`, `W/api/keys.ts`, `W/test/dashboard.test.tsx` (new).

**Tests**
- `renders each figure with its label`
- `shows the no-reviewer banner`
- `review mutation invalidates the dashboard key`

### P1-4 Audit read

#### P1-4a Route 43 (S, 0.5 day)

**Route:** `GET /api/projects/:projectId/audit-events?entityType&entityId&page&pageSize`, `@Authorize(AUDIT_READ, inProject)`.
- Returns 200 `Page<AuditEventDto>`, newest first: `created_at desc, id desc` (FR-AUD-005).
- `entityType` and `entityId` are optional and independent. Membership events use `entityId = userId` (ERD G1).
- Errors: 400 `INVALID_PAGE_SIZE` / `VALIDATION_FAILED`; 401; 403; 404.

**Logic:** `findMany` with `include: { actor: { select: { displayName: true } } }` and `count` in one `$transaction`. `actorName` is null for system events (null actor).

**Files:** `A/audit/audit.controller.ts` (new), `A/audit/audit.service.ts` (new), `A/audit/audit.module.ts`, `T/audit/audit.e2e.spec.ts` (new).

**Tests**
- `lists the project's events newest first with the envelope`
- `filters by entityType, by entityId, and by both`
- `membership events are found by entityType=membership&entityId=<userId>`
- `an unknown entityType or malformed entityId is 400`
- `pageSize 101 is 400`
- `another project's entityId returns an empty page`
- `actorName is null for a system event`
- `there is no write route under audit-events` (route discovery; FR-AUD-004)

**Matrix row:** 43 (EVERYONE, 200).

#### P1-4b Web audit page (S, 0.5 day)

- `/projects/:pid/audit`: a read-only `ResponsiveList` with time, actor, action, entity type and a short id. `data` is shown as preformatted JSON text, never as HTML.
- Filters: an entity-type select and `entityId` from the URL. A "History" link on the requirement and test-case detail pages opens `/audit?entityType=...&entityId=...`.
- Add `audit` to `NAV` (`AUDIT_READ`).

**Files:** `W/pages/AuditPage.tsx` (new), `W/App.tsx`, `W/pages/ProjectShell.tsx`, `W/api/hooks.ts`, `W/api/keys.ts`, `W/test/audit.test.tsx` (new).

**Tests**
- `renders rows read-only with no edit controls`
- `filters live in the URL`

### P1-5 Security hardening and reviewer prompts

#### P1-5a Rate limiting on rows 1-2 (S, 0.5-1 day)

**Design**
- Add `@nestjs/throttler` v6 (peer-compatible with Nest 10). Spike it first for 1 hour. If its header behaviour does not fit, the fallback is a hand-written in-memory fixed-window guard of about 50 lines with the same interface.
- Register `ThrottlerModule.forRoot([{ name: 'default', ttl: env.AUTH_RATE_LIMIT_TTL_MS, limit: env.AUTH_RATE_LIMIT }])` in `AuthModule`.
- **Do not** add it as an `APP_GUARD`. Apply `@UseGuards(AuthThrottlerGuard)` to `register` and `login` only.
- Controller guards run after the global guards (CSRF, session, project access). So:
  - a request with no CSRF header is rejected first and is **not** counted;
  - an invalid body **is** counted, because pipes run after guards. Brute force with junk bodies is therefore throttled too.

**Numbers**
- 10 requests per 60 s per IP for each route. Register and login have separate buckets, because the default tracker key includes the handler (FR-AUTH-013/014).
- New env variables in `A/core/config/env.ts`:
  - `AUTH_RATE_LIMIT` (default 10, min 1);
  - `AUTH_RATE_LIMIT_TTL_MS` (default 60000);
  - `TRUST_PROXY` (default false). When true, `app.set('trust proxy', 1)` in `app.setup.ts`, so `req.ip` is the client address behind one proxy.

**Response**
- `AuthThrottlerGuard extends ThrottlerGuard` and overrides `throwThrottlingException(context, detail)`.
- It sets `Retry-After: ceil(detail.timeToBlockExpire / 1000)` seconds and throws `DomainError('RATE_LIMITED')`, so the body is the standard `{statusCode: 429, code: 'RATE_LIMITED', message}` (TBD-8).
- The guard sets the header itself. Named throttlers in v6 would suffix the header (`Retry-After-<name>`), which breaks the plain `Retry-After` that TBD-8 decided (C-17).
- The store is in memory. One instance is enough (SDD section 2).

**Effect on existing tests**
- `T/auth/auth.e2e.spec.ts` alone makes 27 register or login calls from 127.0.0.1 within seconds.
- `T/setup/env.ts` therefore sets `AUTH_RATE_LIMIT=1000`.
- The new spec builds its app with `AUTH_RATE_LIMIT=10` and `AUTH_RATE_LIMIT_TTL_MS=1000` (C-18).

**Files:** `A/auth/auth.module.ts`, `A/auth/auth.controller.ts`, `A/auth/auth-throttler.guard.ts` (new), `A/core/config/env.ts`, `A/app.setup.ts`, `.env.example`, `T/setup/env.ts`, `T/auth/rate-limit.e2e.spec.ts` (new), `T/core/config.spec.ts`.

**Tests**
- `the 11th login within the window is 429 RATE_LIMITED with a Retry-After between 1 and the window length in seconds, and the first 10 are not` (the 10 calls use a wrong password, so they are 401). The spike confirms the unit of `timeToBlockExpire` in the installed throttler version (milliseconds or seconds) before the guard converts it.
- `register has its own bucket of 10`
- `a different client IP has its own bucket` (with `TRUST_PROXY=true` and `X-Forwarded-For`)
- `the limit resets after the window`
- `other routes are not limited (30 GET /auth/me calls succeed)`
- `a request without the CSRF header is rejected 403 and not counted`
- `config rejects AUTH_RATE_LIMIT=0`

#### P1-5b CORS and cookie hardening (S, 0.5 day)

**CORS** (already configured in `app.setup.ts`)
- Make the options explicit:
  - `origin: WEB_ORIGIN` (a single origin; no wildcard);
  - `credentials: true`;
  - `methods: GET,POST,PATCH,DELETE`;
  - `allowedHeaders: Content-Type, X-Requested-With`;
  - `maxAge: 600`.
- Note in the README: CORS is a browser-side control. The real CSRF defence is the required `X-Requested-With` header, which also forces a preflight on cross-origin mutations.

**Cookie**
- Keep `httpOnly`, `sameSite: 'lax'`, `path: '/'`, and `secure: COOKIE_SECURE`.
- In `envSchema`, refine: `NODE_ENV=production` requires `COOKIE_SECURE=true` (fail fast). This is how "Secure when served over HTTPS" (NFR-SEC-006) is enforced.

**Files:** `A/app.setup.ts`, `A/core/config/env.ts`, `T/core/cors-cookie.e2e.spec.ts` (new), `T/core/config.spec.ts`, `README.md` (one paragraph).

**Tests**
- `preflight from WEB_ORIGIN returns that origin, credentials true and X-Requested-With allowed`
- `preflight from another origin gets no Access-Control-Allow-Origin`
- `login sets HttpOnly and SameSite=Lax`
- `with COOKIE_SECURE=true the cookie and the logout clear-cookie carry Secure`
- `production config without COOKIE_SECURE=true fails to load`

#### P1-5c NO_REVIEWER check and the creator prompt (S, 0.5 day)

**NO_REVIEWER (FR-PRJ-013):** already done (section 1.2). Add only these API tests to `T/projects/members.e2e.spec.ts`:
- `removing a non-reviewer when another reviewer remains returns warnings []`
- `adding a member never returns NO_REVIEWER`

**Creator prompt (FR-PRJ-014, verified by demonstration)**
- After `POST /api/projects` succeeds, the projects page shows an inline prompt on the new project's first screen: "This project has no Reviewer. Add yourself as Reviewer?" with "Add me as Reviewer" and "Not now".
- "Add me as Reviewer" calls the existing route 13: `PATCH members/:me {roles: ['owner', 'reviewer']}`.
- No API change: the prompt is driven by the creation response, and the dashboard's `noEligibleReviewer` keeps showing the state afterwards.

**Files:** `W/pages/ProjectsPage.tsx`, `W/test/app.test.tsx`, `T/projects/members.e2e.spec.ts`.

**Tests (Vitest)**
- `after creating a project the prompt appears`
- `accepting sends roles owner+reviewer`
- `"Not now" dismisses it`

### P1-6 OpenAPI, coverage gate and performance

#### P1-6a Response schemas in shared (M, 1 day)

**Recommendation (Q-4):** IR-API-004 needs response schemas, but the DTOs are TypeScript interfaces (`S/dto.ts`).
- Move every DTO to a Zod schema in `S/schemas/responses.ts`, and turn each interface into `export type X = z.infer<typeof xSchema>`. The names stay the same, so no consumer changes.
- This gives one source of truth for OpenAPI. It also enables a cheap **response-contract assertion**: a test helper `expectShape(schema, res.body)` used in one test per route.

**Files:** `S/schemas/responses.ts` (new), `S/dto.ts` (becomes type aliases), `T/setup/contract.ts` (new helper), and one assertion per route added to the existing e2e specs.

**Tests**
- `every route's success body parses with its response schema` (37 + 2 auth routes; table-driven in `T/openapi/contract.e2e.spec.ts`)

#### P1-6b Coverage gate (S, 0.5 day; report-only from day 5, enforced at the end)

**`apps/api/jest.config.js`**
- `collectCoverageFrom: ['src/**/*.service.ts', 'src/**/*.repository.ts', 'src/impact/criteria-diff.ts', 'src/audit/audit.writer.ts']`. Controllers, modules, `main.ts`, the seed and generated code are excluded (NFR-MNT-005, TBD-13).
- `coverageReporters: ['text-summary', 'lcov']`.
- `coverageThreshold: { global: { lines: 80 } }` is set in P1-6b's final step, after the baseline has been measured.

**Scripts and CI**
- Script `test:cov` = `jest --runInBand --coverage`.
- CI: replace the API test step with `npm run test:cov -w @spectrace/api`, and upload `apps/api/coverage/lcov.info` as an artifact.

**Files:** `apps/api/jest.config.js`, `apps/api/package.json`, `.github/workflows/ci.yml`, `.gitignore` (`coverage/`).

#### P1-6c OpenAPI generator and lint (M, 1 day)

**Approach**
- A static, generated `docs/openapi.json`. **No served docs route:** a new route would break the open-routes allowlist test in `matrix.e2e.spec.ts` and the 43-route contract.
- Route metadata lives in `A/openapi/route-docs.ts`. It is one entry per route: `{ row, method, path, operationId, summary, marker, action?, params, query?: ZodSchema, body?: ZodSchema, success: { status, schema }, errors: ErrorCode[] }`.
- `errors` is hand-written per route from PERM section 2 and section 2.3 of this plan, plus the guard codes added by marker.
- The generator script `A/openapi/generate.ts` (`npm run openapi -w @spectrace/api`) uses `zod-to-json-schema` (Zod 3, target `openApi3`). It writes OpenAPI 3.0.3 with:
  - `components.schemas` for every request and response schema;
  - the `ApiErrorBody` schema;
  - per operation, error responses grouped by HTTP status, with an `x-error-codes` array;
  - the cookie security scheme `st_session` and the `X-Requested-With` header parameter on mutations;
  - descriptions for the NO_REVIEWER and NO_CRITERIA_CHANGE warnings and the G-14 note.
- Spec lint: `@redocly/cli lint docs/openapi.json` with `redocly.yaml` (the `recommended` ruleset; `operation-operationId` required). Run it in CI.

**Files:** `A/openapi/route-docs.ts`, `A/openapi/generate.ts` (new), `apps/api/package.json`, `docs/openapi.json` (generated), `redocly.yaml` (new), `T/openapi/openapi.spec.ts` (new), `.github/workflows/ci.yml`.

**Tests (`T/openapi/openapi.spec.ts`)**
- `the committed docs/openapi.json equals a fresh generation` (it fails when the file is stale)
- `every route discovered by listRoutes except GET /api/health is documented, and nothing else is`
- `every POST and PATCH with a body schema has a requestBody`
- `every operation has a success response with a schema`
- `every operation lists 401 unless public, 403 and 404 for project routes, and 403 CSRF_HEADER_MISSING on mutations`
- `every x-error-codes entry is a known ErrorCode with the matching HTTP status`
- `route-docs rows match the matrix table rows and actions`

#### P1-6d Performance script (M, 1 day)

**Targets:** NFR-PERF-001 lists p95 at or below 300 ms for rows 15, 25, 35 and 43. Row 41 is P2 and is added then (C-19). NFR-PERF-002 sets the dashboard at or below 500 ms. NFR-PERF-003 sets mutations at or below 500 ms. All are measured at seed scale on a developer laptop with local Postgres.

**Script** `apps/api/perf/run.ts` (`npm run perf -w @spectrace/api`, ts-node)
- **Precondition:** `npm run db:reset` then a running API.
- **Login:** once per persona needed (owner@, qa@, reviewer@; 3 of the 10-per-minute budget). It reads `SEED_DEMO_PASSWORD`.
- **Per scenario:** 20 warm-up requests (discarded), then 200 measured requests, sequential (concurrency 1: latency, not throughput). The timer is `performance.now()` around `fetch`.
- **p95:** the value at `ceil(0.95 * n) - 1` of the sorted samples. p50 and max are also reported.
- **List scenarios (target 300 ms)**
  - requirements: page 1, `search=login&status=active`, `hasStaleTests=true`, page 2 with `pageSize=10`;
  - test cases: `status=draft&lifecycle=active`, `stale=true`;
  - impact flags: `status=open`, `status=resolved&decision=needs_update`;
  - audit events: page 1, and `entityType=requirement`.
- **Dashboard (target 500 ms):** project A.
- **Mutation scenarios (target 500 ms)**
  - M1 create a requirement (unique titles);
  - M2 edit one requirement that 3 active test cases link to, rewording AC-01 each time. This exercises the diff and merge path. `expectedVersion` is tracked from each response;
  - M3 create a test case with 2 links;
  - M4 edit that test case;
  - M5 review: setup makes 200 drafts by qa@, then reviewer@ approves them; only the review is timed;
  - M6 resolve still_valid on flags created in M2 setup (one per test case per edit, as needed).
- **Output:** a table on stdout and JSON in `apps/api/perf/results/<date>.json` (gitignored). The exit code is 1 if any p95 misses its target.

**CI:** a `perf` job on `workflow_dispatch` only, non-gating (shared runners are noisy). The laptop run is the evidence, recorded in the SDD outcome notes.

**Files:** `apps/api/perf/run.ts`, `apps/api/perf/scenarios.ts` (new), `apps/api/package.json`, `.gitignore`, `.github/workflows/ci.yml`.

### P1-7 Accessibility, keyboard and the final J1-J3 evidence

#### P1-7a Playwright and axe harness, plus the CI job (M, 1 day)

**Dependencies:** add `@playwright/test` and `@axe-core/playwright` (devDependencies of `apps/web`).

**`apps/web/playwright.config.ts`**
- `testDir: 'e2e'`, `workers: 1`, `fullyParallel: false`, `retries: 1` in CI.
- `use.baseURL: http://localhost:4173`.
- Projects:
  - `desktop`: Chromium, 1280x800;
  - `mobile`: Chromium, 375x812.
  - Chromium only in CI. Firefox can be run locally; the TBD-5 browser list is a support statement, not a test matrix.
- `webServer`:
  - `npm run build -w @spectrace/web && npx vite preview --port 4173`. `vite preview` inherits `server.proxy` from `vite.config.ts`, so `/api` is proxied to `:3000` and all requests are same-origin.
  - The API is started by `globalSetup` or by the CI step, not by Playwright.

**Database**
- `prisma migrate deploy` runs once against `DATABASE_URL=.../spectrace_e2e`, **before** the API starts (CI step, or a local script).
- **Never run `db:reset` while the API is running.** `migrate reset` drops and recreates the schema, including the enum types, and the API's pooled connections can then fail on stale types or cached plans.
- `e2e/reseed.ts` exports `reseed()`:
  1. truncate every table except `_prisma_migrations` (the `truncateAll` pattern from `T/setup/db.ts`);
  2. call the existing `runSeed(prisma)` from `A/seed/seed.ts` with a short-lived `PrismaClient`.
  - This takes a second or two, so it can run before every mutating spec file.
- `e2e/global-setup.ts` calls `reseed()`. It then logs in each persona once through `POST /api/auth/login` (with `X-Requested-With`) and saves `e2e/.auth/<persona>.json` storage states for owner, re, qa, reviewer, qarev and outsider. That is 6 logins.
- A reseed keeps the users' fixed ids, so the stateless session cookies stay valid.
- One UI login test covers the login form itself.
- **Reseeding:** spec files that change seeded rows (J3 approves TC2 v2; flags resolves TC1's flag) call `reseed()` in `test.beforeAll`. Other specs create their own data through `page.request`, with unique titles.

**Rate limit:** the E2E API runs with `AUTH_RATE_LIMIT=1000` (C-18). Rate limiting is proved in Supertest, not in Playwright.

**axe helper** `e2e/axe.ts`
- `await checkA11y(page)` = `new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze()`.
- It fails on any violation with impact `serious` or `critical` (NFR-USA-001) and prints moderate ones as a warning list.

**CI job `e2e`**
- Runs on push to `main` and on `workflow_dispatch` (SDD section 7 gate: "Playwright on the main branch").
- Needs a `postgres:16` service (database `spectrace_e2e`).
- Steps:
  1. `npm ci`; build shared; `prisma generate`; build the api; `prisma migrate deploy` on `spectrace_e2e`.
  2. Start the API with `NODE_ENV=test`, a 40-character dev-only `SESSION_SECRET`, `WEB_ORIGIN=http://localhost:4173`, `AUTH_RATE_LIMIT=1000` and `SEED_DEMO_PASSWORD` (a dev value, not a secret): `node apps/api/dist/main.js &`.
  3. Wait on `GET /api/health`.
  4. `npx playwright install --with-deps chromium`.
  5. `npx playwright test -c apps/web`.
  6. Upload `playwright-report/` and traces as artifacts.

**Files:** `apps/web/package.json`, `apps/web/playwright.config.ts`, `apps/web/e2e/global-setup.ts`, `apps/web/e2e/fixtures.ts`, `apps/web/e2e/axe.ts` (new), `.github/workflows/ci.yml`, `.gitignore` (`e2e/.auth`, `playwright-report`, `test-results`).

#### P1-7b J1 and the keyboard script (M, 1 day)

**File `e2e/j1.spec.ts` (both projects)**
- `list shows a loading state then 20 rows; total matches the API` (IR-UI-002)
- `search, status and hasStaleTests filters return only matching rows; rendered titles equal GET /requirements with the same query` (FR-REQ-012..014; the "rendered rows equal database rows" criterion)
- `paging moves between pages and keeps filters in the URL`
- `desktop renders a table, mobile renders cards, never both` (IR-UI-001)
- `a filter with no results shows the empty state with Clear filters` (IR-UI-003)
- `a server error shows the error state with the server message`. `page.route` returns 500 with a JSON body for one call (IR-UI-004).
- `detail shows statement, criteria with codes, history and linked tests with stale and archived badges` (FR-REQ-015)
- `outsider sees the 403 page; an unknown id shows Not found; logged out redirects to /login?next=`
- `axe: list, detail (each tab) and empty state have no serious or critical issues`

**File `e2e/keyboard.spec.ts` (desktop; IR-UI-005, NFR-USA-002)**
- It uses only `page.keyboard`; a guard throws if `page.mouse` or `click` is used.
- Steps:
  1. Tab once: the skip link is focused and visible. Enter: focus moves to `main`.
  2. Tab to search and type "login". The live region announces the result count.
  3. Tab to the status select; ArrowDown chooses "active". Tab to "Has stale tests"; Space toggles it.
  4. Tab to "Next page"; Enter: page 2. Shift+Tab back to the first row link; Enter: the detail page, with focus on the `h1`.
  5. ArrowRight and ArrowLeft move between the Criteria, History and Linked tests tabs. Enter on a linked test opens it.
  6. **J2 by keyboard:** go to "New requirement" and fill title, statement and criteria. "Add criterion" is activated with Enter. Submit with Enter on the button. A blank title submission moves focus to the error summary (`role=alert`).
  7. **J3 by keyboard:** on the review screen, arrow keys choose Reject in the radio group, then type feedback and submit.
- At each focused stop, assert that `getComputedStyle(document.activeElement)` has a non-`none` outline or box-shadow (a visible focus ring; NFR-USA-002).

#### P1-7c J2 and J3, including the dashboard update (M, 1 day)

**File `e2e/j2.spec.ts`**
- `re@ creates a requirement: 201, the list shows it, detail shows AC-01..AC-n`
- `blank title, blank statement and zero criteria show field errors in the browser`
- `the same bad body sent with page.request gets 400 VALIDATION_FAILED with errors[]` (UC-J2 E1, client bypassed)
- `duplicate title shows 409 DUPLICATE_TITLE on the title field`
- `qa@ and reviewer@ do not see New requirement, and a direct POST gets 403 FORBIDDEN_ROLE`
- `the new requirement is still there after reload`
- `axe on the form with errors visible`

**File `e2e/j3.spec.ts`** (desktop mutations; `reseed` in `beforeAll`)
- `reviewer@ approves TC2 v2: status shows only after the server responds`. The POST is delayed with `page.route`, and the test asserts that no status change happens before the response (FR-REV-013).
- `the approval survives reload`
- `reject requires feedback in the browser, and page.request without feedback gets 400`
- `owner@ on TC3 sees the SELF_REVIEW message; qa@ has no review control and a direct POST gets 403`
- `a QA edit after approval creates a draft v2 and the approval does not carry over`
- `the dashboard pending count drops by one after a review` (FR-DSH-008; the dashboard is read before and after)
- `axe on the queue and the review screen`
- Mobile project: `queue and review screen render as cards and pass axe` (read-only).

#### P1-7d P1 screens, axe sweep and the evidence document (M, 1 day)

**File `e2e/p1-screens.spec.ts`**
- `reviewer resolves TC1's open flag as still valid: the flag leaves the Open tab and TC1 is no longer stale`
- `needs update tab lists resolved needs_update flags`
- `re@ archives and restores a requirement; qa@ archives a test case`
- `dashboard shows the seeded figures and the no-reviewer banner in a project without a Reviewer`
- `audit page lists events newest first and filters by entity`
- `creator prompt adds the Reviewer role`
- `axe on dashboard, flags, flag detail, audit and members at both viewports`

**Fix loop:** fix serious and critical axe findings in the shared UI kit first (`W/ui/*`).

**Evidence:** write `docs/P1_EVIDENCE.md` (later; not part of this plan's output). It maps each J1, J2 and J3 acceptance criterion (SRS section 4.2) and each P1 FR to the test that proves it, and links:
- the Playwright report artifact;
- the coverage summary;
- the performance results table.

---

## 5. Changes to the existing suites

### 5.1 Matrix (`T/permissions/matrix.e2e.spec.ts`)

**Mechanics**
- `Ids` gains `flag`. The fixture adds a **second** test case, so row 33's draft stays untouched:
  - the second test case's version 1 links the fixture requirement's AC-01 at v1;
  - `factory.requirementVersion` adds requirement v2, which rewords AC-01;
  - `factory.flag` adds an open flag on that version from v1 to v2.
  - Row 21 (requirement edit) then uses `expectedVersion: 2`.
- `Route` gains an optional `setup?: (ids, prisma) => Promise<void>`, run after the fixture and before the snapshot:
  - row 10: archive the project;
  - row 24: archive the requirement;
  - row 32: archive the test case.
- Each new row lands in the package that adds its route, because the coverage test (`found == listed`) fails otherwise.

**New rows**

| Row | Pattern | Allowed | Success | Body or setup |
|---|---|---|---|---|
| 9 | `POST /api/projects/:projectId/archive` | OWNERS | 200 | - |
| 10 | `POST /api/projects/:projectId/restore` | OWNERS | 200 | setup: archive the project |
| 23 | `POST /api/requirements/:id/archive` | RE_SIDE | 200 | - |
| 24 | `POST /api/requirements/:id/restore` | RE_SIDE | 200 | setup: archive the requirement |
| 31 | `POST /api/test-cases/:id/archive` | QA_SIDE | 200 | - |
| 32 | `POST /api/test-cases/:id/restore` | QA_SIDE | 200 | setup: archive the test case |
| 35 | `GET /api/projects/:projectId/impact-flags` | EVERYONE | 200 | - |
| 36 | `GET /api/impact-flags/:id` | EVERYONE | 200 | - |
| 37 | `POST /api/impact-flags/:id/resolve` | REVIEWERS | 200 | `{decision:'still_valid', expectedToVersion: 2}` |
| 42 | `GET /api/projects/:projectId/dashboard` | EVERYONE | 200 | - |
| 43 | `GET /api/projects/:projectId/audit-events` | EVERYONE | 200 | - |

**New order-of-checks cases**
- `a non-Owner restoring an archived project gets 403 FORBIDDEN_ROLE, not 409`
- `QA resolving a flag in an archived project gets 403, not 409`
- `a Reviewer resolving a flag in an archived project gets 409 PROJECT_ARCHIVED`
- `needs_update without a note on an already resolved flag gets 400, before ALREADY_RESOLVED`
- `RE archiving a requirement in an archived project gets 409 PROJECT_ARCHIVED`
- `archiving an archived project gets 409 ALREADY_ARCHIVED, not PROJECT_ARCHIVED`
- `the Owner alone resolving a flag gets 403 FORBIDDEN_ROLE` (PERM-R-5)

**Unchanged:** the open-routes allowlist test (no new public or authenticated-only route) and the `can()` agreement test.

**Run time:** the suite is about 110 s today. 11 new rows × 7 cases add roughly 80 more fixture rebuilds, about 40 s. That is acceptable.

### 5.2 IDOR (`T/permissions/idor.e2e.spec.ts`)

Add these cases (project A is the victim, B is the attacker's project):
- `a stranger holding A's flag id gets 403 NOT_MEMBER on GET and resolve, with no flag data in the body`
- `a member of B gets 403 NOT_MEMBER on A's flag, A's dashboard and A's audit events`
- `archive and restore of A's project, requirement and test case by a member of B are 403 and change nothing`
- `A's flag list filtered by B's requirementId or testCaseId returns an empty page`
- `A's audit list filtered by an entityId from B returns an empty page`
- `an unknown well-formed flag id is 404 for a member and a stranger alike; a malformed one is 404`
- `B's dashboard never counts A's rows` (cross-project counting)
- `resolve never advances links or archives test cases outside the flag's own version and test case` (DB check after a resolve)

### 5.3 Concurrency (`T/concurrency/concurrency.e2e.spec.ts`)

Each race runs for 20 rounds with `Promise.all`, as in P0. Every round asserts:
- exactly the stated outcomes;
- **no 500**;
- **no `40P01`** (the filter logs it as `INTERNAL_ERROR`, so asserting "no 500" covers it);
- the database invariants listed.

| # | Race | Allowed outcomes | Invariants asserted |
|---|---|---|---|
| C1 | Double resolve: two reviewers, same flag, different decisions (still_valid vs obsolete) | one 200, one 409 `ALREADY_RESOLVED` | flag decision equals the winner's; only the winner's side effects exist: links advanced **xor** test case archived; one `impact_flag.resolved` event |
| C2 | One reviewer resolving three times (same body) | one 200, two 409 | as C1 |
| C3 | Resolve vs a requirement edit that would merge into the same flag | (a) resolve 200, then edit 201 opens a **new** flag; or (b) edit 201 merges, then resolve 409 `STALE_EDIT` (if Q-1) or 200 | at most one open flag per (tcv, requirement); `to > from`; no 500 |
| C4 | Requirement edit (N to N+1, rewording the linked code) vs test-case edit (v1 to v2) linking the same requirement (the stale-link race) | both 201 | **Test-case edit commits first:** v2 is current when the diff reads candidates, so **v2** is flagged, and it is linked at N. **Requirement edit commits first:** the diff still sees v1 as current (the version bump is uncommitted), so **v1** is flagged; the test-case edit then waits on FOR SHARE and links v2 at N+1. Invariant after both commit: the current version either links the requirement at its current version or holds an open flag for it. |
| C5 | Requirement archive vs requirement edit | {archive 200, edit 409 `REQUIREMENT_ARCHIVED`} or {edit 201, archive 200} | no version row created after `archived_at` |
| C6 | Test-case archive vs test-case edit | {archive 200, edit 409 `TEST_CASE_ARCHIVED`} or {edit 201, archive 200} | versions contiguous; lifecycle archived |
| C7 | Test-case archive vs review | {archive 200, review 409 `TEST_CASE_ARCHIVED`} or {review 201, archive 200} | review row count matches the status |
| C8 | Project archive vs requirement create | {create 201, archive 200} or {archive 200, create 409 `PROJECT_ARCHIVED`} | no requirement with `created_at > project.archived_at` |
| C9 | Double archive and double restore (each of the three entities) | one 200, one 409 `ALREADY_ARCHIVED` / `NOT_ARCHIVED` | one audit event |
| C10 | Obsolete resolve vs test-case edit | {edit 201, then archive by resolve} or {resolve 200, edit 409 `TEST_CASE_ARCHIVED`} | lifecycle archived; at most one new version |
| C11 | **Three-way:** requirement edit (merge), test-case edit, obsolete resolve on the same pair | any combination of the outcomes above | no 500 and no deadlock; at most one open flag per (tcv, requirement); `CHECK`s hold; every 2xx has its audit event |
| C12 | Requirement restore vs requirement archive (alternating) | the one that runs second gets its 409, or both succeed in sequence | `status_before_archive` is null exactly when not archived |

**Lock-holder harness (deterministic)**
- `resolve waits while a raw transaction holds the requirement FOR UPDATE, then succeeds after it commits`
- `resolve waits while a raw transaction holds the flag FOR UPDATE and resolves it, then gets ALREADY_RESOLVED`
- `a requirement edit waits behind a review that holds FOR UPDATE OF tc while inserting a flag, then commits` (this documents the FK-check wait from section 2.1)

---

## 6. P1-5 and P1-6 in brief

All details are in sections 4 (P1-5a..c and P1-6a..d). The essentials:

**Rate limit**
- 10 requests per 60 s per IP, separately for register and login.
- 429 `RATE_LIMITED` with `Retry-After` in seconds.
- The limit is configurable through `AUTH_RATE_LIMIT`, `AUTH_RATE_LIMIT_TTL_MS` and `TRUST_PROXY`. Tests and Playwright run with a high limit; one spec runs with the production numbers.

**CORS:** a single `WEB_ORIGIN`, credentials on, `X-Requested-With` allowed. Tests cover allowed and denied preflights.

**Cookie:** HttpOnly, SameSite=Lax, and Secure from `COOKIE_SECURE`. Production config refuses `COOKIE_SECURE=false`.

**NO_REVIEWER:** already built in P0. P1 adds two tests, the creator prompt (using route 13) and the dashboard banner.

**Coverage**
- Jest coverage on `*.service.ts`, `*.repository.ts`, `criteria-diff.ts` and `audit.writer.ts`.
- Global line threshold 80 %, enforced in CI through `test:cov`, with lcov uploaded.

**OpenAPI**
- A generated static `docs/openapi.json` from shared Zod request and response schemas plus a per-route metadata table.
- Checked by Redocly lint, a freshness test and a route-coverage test. No served route.

**Performance:** `apps/api/perf/run.ts` on a freshly seeded database. Each scenario has 20 warm-up and 200 measured sequential requests, checked for p95 against 300 ms (lists 15, 25, 35, 43), 500 ms (dashboard) and 500 ms (mutations M1-M6). The laptop run is recorded as evidence; the CI job is manual and non-gating.

---

## 7. P1-7 in brief

Details are in section 4 (P1-7a..d).

| Aspect | Decision |
|---|---|
| Tooling | Playwright and `@axe-core/playwright` in `apps/web/e2e` |
| Browser and viewports | Chromium at 1280x800 and at 375x812 |
| Server | `vite preview` proxied to the API on `:3000` |
| Data | A seeded `spectrace_e2e` database: `migrate deploy` once before the API starts; `reseed()` (truncate, then `runSeed`) in global setup and before spec files that change seeded rows; never `db:reset` while the API runs |
| Logins | One per persona, into storage state |
| Journeys | J1 (filters, paging, table vs cards, states, 403/404/401, rows equal to the API), J2 (create, client-side and server-side 400, 409, 403, reload), J3 (approve and reject, no optimistic update, reload, SELF_REVIEW, no carry-over, dashboard count), plus P1 screens (flags resolve, needs update, archive, dashboard, audit, creator prompt) |
| Keyboard | A Tab, Enter, Space and arrow-key script through J1 search, filters, paging, detail tabs, a J2 form submission and a J3 decision, checking a visible focus ring at each stop |
| axe | WCAG 2.0 and 2.1 A and AA; 0 serious or critical issues on every journey page at both viewports |
| CI | Job `e2e` on push to `main` and on manual dispatch, with a postgres:16 service; reports uploaded |

---

## 8. Web scope summary (deliberately minimal)

**New pages:** Dashboard, Flags (Open / Needs update / All), Flag detail with the resolve form, and Audit.

**Additions to existing pages**
- Archive and Restore buttons: requirement detail, test-case detail, project header.
- The "Requirement archived" link badge.
- The `NO_CRITERIA_CHANGE` message after an edit.
- The creator Reviewer prompt.
- Three `NAV` entries.
- Dashboard invalidation on mutations.

Nothing else: no charts, no extra dialogs, no restyling.

---

## 9. Contradictions and gaps found, with proposed resolutions

| # | Finding | Where | Proposed resolution |
|---|---|---|---|
| C-1 | FR-X-011 says every mutation in an archived project returns `PROJECT_ARCHIVED` except restore. PERM row 9 and FR-PRJ-015 say archiving an archived project returns `ALREADY_ARCHIVED`. | SRS, PERM | `ALREADY_ARCHIVED` wins (more specific). Amend FR-X-011: "...except project restore, and project archive, which returns `ALREADY_ARCHIVED`." |
| C-2 | SDD section 4's resolve order (flag conditional update first, then requirement FOR SHARE) deadlocks against an edit that merges into the same flag. | SDD section 4 | Use the lock order in section 2.1: requirement FOR SHARE, then the flag, for every decision. Amend SDD section 4. |
| C-3 | ERD section 10 and section 14 G4 say a flag insert retries once on P2002. In Postgres a failed statement aborts the transaction, so no retry can run inside it. | ERD | Drop the retry. The requirement row lock serializes writers, so a collision is a bug and returns 500 (logged). `isOpenFlagViolation` is kept for logging. Amend ERD section 14 G4. |
| C-4 | Route 20 `stale` is per (test case, requirement) in code. FR-IMP-017 and ERD section 12 define stale as any open flag on any version. | code vs SRS | Align `stale` with FR-IMP-017; add `openFlagsForThisRequirement` (P1-2f). |
| C-5 | `hasStaleTests` in code counts flags on archived test cases. ERD section 12 requires `tc.lifecycle='active'`. | code vs ERD | Fix in P1-2f. |
| C-6 | Several P1-tagged requirements already exist in P0 code: FR-REQ-025, FR-TC-015, FR-REV-010, the edit part of FR-REQ-024, FR-TC-007/008, the FR-REQ-014 filter, FR-PRJ-013, NFR-SEC-005, IR-UI-007, NFR-OBS-001. | SRS tiers | Retag them as "P0 (built), P1 (tested through archive routes)". P1 adds tests only. |
| C-7 | PERM 5.7 requires an audit event for the still_valid link advance, but AUDIT_ACTIONS has no such action. | PERM vs shared | Add `test_link.advanced` (entity `test_link`) in P1-0. |
| C-8 | DR-001 says flags are never hard-deleted ("T: trigger and RESTRICT tests"), but `impact_flag` has no delete trigger and nothing references it, so DELETE succeeds. The same holds for `ai_job` with no drafts. | SRS vs migrations | Migration 0004 `impact_flag_guard` (P1-2a). Add the `ai_job` guard in P2. |
| C-9 | The seeded TC1 flag lists a change that is irrelevant to its criterion link (`AC-04 added`). TC4 is flagged although its linked AC-01 never changed. | `seed.ts` vs FR-IMP-002/004 | P1-2i fixes the seed (TC4 becomes a whole-requirement link; TC1 lists only `AC-02 removed`). |
| C-10 | ERD G4 "latest change wins" makes added followed by reworded become `reworded`, although the code did not exist at `from`. | ERD | Use `added` (merge table in section 4). Amend ERD G4. |
| C-11 | PERM S1's "needs update" list (resolved flags) never empties after QA has acted. | PERM | Add `testCaseVersionNumber` and `testCaseCurrentVersionNumber` to `ImpactFlagDto`; the tab marks rows already handled. No new route or filter. |
| C-12 | Status codes for archive, restore and resolve are unstated. | PERM | 200 with the entity body, matching activate (row 22). |
| C-13 | SDD section 4 says the dashboard queries run "in a single read transaction". At READ COMMITTED each statement has its own snapshot, so the figures could disagree. | SDD | Use REPEATABLE READ READ ONLY (`readSnapshot`). |
| C-14 | SDD section 7 says Playwright runs "against the seeded database", but J3 approves seeded TC2 once, so reruns and the second viewport fail. | SDD | Reseed before mutating spec files; run J3 mutations at desktop only; other specs create their own data. |
| C-15 | DEF D3 says the "(usually approved) version" is flagged; FR-IMP-002 and ERD section 12 say the current version of active test cases, with no status filter. | DEF vs SRS | Flag the current version whatever its status (drafts and rejected included). State this in FR-IMP-002. |
| C-16 | No document says whether an open flag blocks a review. | all | It does not; the two workflows are independent (DEF-D2, AUD C1). The review screen may show a stale notice (Q-8). |
| C-17 | `@nestjs/throttler` v6 suffixes `Retry-After` for named throttlers; TBD-8 requires a plain `Retry-After`. | library vs SRS | Custom guard sets the header (P1-5a). |
| C-18 | A 10-per-minute limit breaks the existing auth suite (27 register or login calls in `auth.e2e.spec.ts`) and the Playwright logins. | SRS vs tests | The limit is configurable by env; tests use 1000; one spec uses 10. |
| C-19 | NFR-PERF-001 includes row 41, which is P2. | SRS | Measure rows 15, 25, 35 and 43 in P1; add 41 in P2. |
| C-20 | PERM 6A's fixture includes "an open flag, a completed AI job"; the matrix fixture has neither. | PERM vs tests | Add the flag in P1; add the AI job with P2 rows 38-41. |
| C-21 | IR-API-004 needs response schemas, but responses are TypeScript interfaces only. | SRS vs shared | Move DTOs to Zod in shared (Q-4). |
| C-22 | FR-TC-018 (archived-requirement badge) needs the link's requirement status, which `TestLinkDto` lacks. | SRS vs shared | Add `requirementStatus` (P1-0, P1-1b). |
| C-23 | FR-IMP-012 says to advance "the link", but a version can hold several links to one requirement, and a linked code may have been removed. | SRS | Advance every link of the flagged version to that requirement whose code still exists (or is null). Report the rest (Q-2). |

---

## 10. Risks

| # | Risk | Mitigation |
|---|---|---|
| R-1 | Deadlocks or long waits from the new lock paths (resolve, diff, archive) under parallel tests | The section 2.1 order; the three-way race (C11); `lock_timeout=10s` in the test DB; lock-holder tests |
| R-2 | Matrix and concurrency run time grows (about 110 s today) and the CI job gets slow | Keep 20 rounds only for the P1 races in section 5.3. If CI exceeds about 6 minutes, split the API test step into two Jest projects run in sequence on the same database. |
| R-3 | `@nestjs/throttler` or `zod-to-json-schema` behaves differently than expected on Nest 10 / Zod 3 | A 1-hour spike at the start of P1-5a and P1-6c; fallbacks are a hand-written limiter and a hand-written schema walker for the few Zod types in use |
| R-4 | A test case archived during a requirement change is never flagged; after restore it can be silently out of date | Accepted for P1 (archived tests are out of play). The UI shows `linkedAt` against the current version; Q-7 asks whether restore should recompute. |
| R-5 | Moving the DTOs to Zod (P1-6a) touches every consumer type | `z.infer` keeps the names and shapes; typecheck and both test suites guard it; do it in one commit |
| R-6 | Coverage below 80 % on first measurement | Measure the baseline on day 5 (report only); the P1 packages add service tests; seed and mappers are excluded by definition |
| R-7 | Playwright flakiness from a shared database | `workers: 1`, reseed per mutating file, tests create their own data, no fixed sleeps (wait on network responses) |
| R-8 | Performance targets missed on slower laptops | Indexes already match the queries (ERD section 11). If one is missed, inspect `EXPLAIN ANALYZE` for that query before changing targets. |
| R-9 | Docker steps still unverified (SDD section 22) and E2E needs another database | CI uses the postgres:16 service; the README gains the `spectrace_e2e` creation line |
| R-10 | Two developers editing the same web files | One developer owns all web packages in sequence (section 3.2) |

---

## 11. Open questions for the team (each with a recommended answer)

| # | Question | Recommendation |
|---|---|---|
| Q-1 | Should resolve carry `expectedToVersion`, and return 409 `STALE_EDIT` if the flag was merged after the reviewer opened it? Without it, a reviewer can resolve still_valid on changes they never saw. | **Yes.** Make it a required field; this reuses the existing `STALE_EDIT` code. |
| Q-2 | still_valid when a linked criterion code was removed: advance that link anyway, refuse the decision, or skip that link? | **Skip it:** advance the other links, report `linksNotAdvanced`, resolve the flag. The next test-case edit then forces a re-link through the existing `INVALID_LINK_TARGET`. |
| Q-3 | Should an obsolete resolution also close the test case's other open flags? | **No.** Each flag is resolved on its own (fewer side effects). They stay resolvable while the test case is archived. |
| Q-4 | How should OpenAPI get response schemas? (a) move DTOs to Zod in shared; (b) generate them from TypeScript interfaces with `ts-json-schema-generator`. | **(a).** One source of truth, and it enables response-contract tests. It costs about 1 day. |
| Q-5 | Does the dashboard `staleTests` count archived test cases? | **No, active only.** This matches `hasStaleTests` (ERD section 12). Amend FR-DSH-003. |
| Q-6 | A merge can leave `changedCriteria` empty (a code added and then removed). Keep the flag open? | **Yes.** It stays open; only a Reviewer closes flags. The UI shows "No net criteria change since v{from}". |
| Q-7 | Should restoring a test case recompute flags missed while it was archived? | **No, not in P1.** Record it as a known limitation (R-4). |
| Q-8 | Should the review screen warn when the version has an open flag? | **Yes, text only** ("This version is flagged: the requirement changed"). Reviews are not blocked. |
| Q-9 | Should the project index route go to the dashboard instead of requirements? | **No.** Keep requirements (SDD section 5 route map); the dashboard is a nav entry. |
| Q-10 | May a QA+Reviewer resolve a flag on a test case they wrote? (`SELF_REVIEW` applies to reviews only.) | **Yes.** A flag concerns a requirement change, not authorship. Document it. |
| Q-11 | Should the E2E job run on every pull request? | **No:** run it on `main` and on manual dispatch (SDD section 7). Revisit if `main` breaks often. |
| Q-12 | Accept the document amendments C-1, C-2, C-3, C-10, C-13 and C-15 into the SRS, SDD and ERD? | **Yes.** Apply them in the same commit as P1-0 so the code and docs agree. |

---

## 12. Definition of done for P1

P1 is done when all of the following hold on `main`:

**Routes and contract**
1. Routes 9, 10, 23, 24, 31, 32, 35, 36, 37, 42 and 43 are implemented with the bodies, status codes and error codes in section 4.
2. The matrix test covers all 33 implemented project routes (22 P0 + 11 P1), and the coverage test passes.
3. `docs/openapi.json` documents every implemented route, passes Redocly lint, and is up to date (freshness test).

**Behaviour**
4. The impact diff runs inside the edit transaction exactly as specified in section 4: open, merge, `NO_CRITERIA_CHANGE`, `flaggedCount`.
5. Resolve applies the three decisions with their side effects and audit events.
6. Migration 0004 is applied, and the integrity suite lists and tests the guard.
7. Every new mutating route writes its audit event in the same transaction (per-route assertion), including `test_link.advanced` and `test_case.archived {via: impact_flag}`.
8. The seed is consistent with the diff rules (P1-2i), and the seed test passes.

**Tests and suites**
9. Every test named in section 4 exists and passes.
10. The IDOR additions (section 5.2) and the races C1-C12 with the three lock-holder cases (section 5.3) pass 20 out of 20 rounds, with no 500 and no deadlock.

**Gates**
11. API service line coverage is at least 80 %, enforced in CI.
12. Lint and strict typecheck report 0 errors.
13. The shared, API and web unit suites pass.

**Performance:** the script passes all targets on a developer laptop against a freshly seeded database, and the results table is recorded in the SDD outcome notes.

**End to end and accessibility**
14. The Playwright J1, J2, J3, keyboard and P1-screen specs pass in CI on `main` at 1280 and 375 px.
15. axe reports 0 serious or critical issues on every journey page.

**Security:** rate limiting returns 429 `RATE_LIMITED` with `Retry-After` at the 11th request per minute. CORS and cookie tests pass. Production config refuses an insecure cookie.

**Documents**
16. `docs/P1_EVIDENCE.md` maps every SRS section 4.2 criterion and every P1 FR to its test.
17. SDD outcome notes for P1 are added.
18. The accepted amendments (Q-12) are applied to the SRS, SDD and ERD.

**Open questions:** Q-1 to Q-12 are answered, and the plan is updated where an answer differs from the recommendation.

---

## 13. Package table

Size: S is half a day or less, M is about one day. Paths use the abbreviations from section 4.

| Package | Size | Depends on | Main files touched | Parallel with | Shares files with |
|---|---|---|---|---|---|
| P1-0 Shared contracts, factories | S (1 d) | - | `S/enums.ts`, `S/audit-actions.ts`, `S/schemas/flag.ts`, `S/schemas/audit.ts`, `S/dto.ts`, `A/test-cases/test-case.mapper.ts`, `T/factories/index.ts` | none (do first) | P1-2f, P1-6a (`S/dto.ts`) |
| P1-1a Test-case archive (31, 32) | S | P1-0 | `A/test-cases/{controller, service, repository, module}`, `T/test-cases/archive.e2e.spec.ts`, matrix | P1-2a, P1-2b | P1-1b (`test-cases.service.ts`), P1-2e (uses `archiveInTx`) |
| P1-1b Requirement archive (23, 24) | S | P1-0 | `A/requirements/{controller, service, repository, module}`, `A/test-cases/test-cases.service.ts`, matrix | P1-2a, P1-2b, P1-1c | **P1-2c, P1-2f** (`requirements.service.ts`): land P1-1b first |
| P1-1c Project archive (9, 10) | S | P1-0 | `A/projects/{controller, service, repository}`, matrix | P1-1b, P1-2 | matrix file (all route packages) |
| P1-1d Web archive controls | S | P1-1a..c | `W/pages/{RequirementDetail, TestCaseDetail, TestCaseParts, ProjectShell}`, `W/api/{hooks, keys}` | API packages | all web packages (`hooks.ts`, `keys.ts`, `ProjectShell.tsx`) |
| P1-2a Migration 0004 | S | P1-0 | `prisma/migrations/...0004.../migration.sql`, `T/db/integrity.spec.ts` | P1-1a..c, P1-2b | - |
| P1-2b CriteriaDiff | S | P1-0 | `A/impact/criteria-diff.ts`, `T/impact/criteria-diff.spec.ts`, `A/requirements/requirements.service.ts` (small) | P1-1, P1-2a | P1-1b, P1-2c |
| P1-2c Diff in edit | M | P1-2a, P1-2b, P1-1b | `A/impact/{flag.repository, impact-diff.service, impact.module}`, `A/requirements/{service, module}`, `A/app.module.ts`, filter | P1-1c, P1-4a, P1-5 | P1-2f (`requirements.service.ts`), P1-3a and P1-4a (`app.module.ts`) |
| P1-2d Flag reads (35, 36) | M | P1-2c | `A/impact/{flags.controller, flags.service, flag.mapper}`, `T/impact/flags.e2e.spec.ts`, matrix | P1-3a, P1-4a | P1-2e (`flags.*`) |
| P1-2e Resolve (37) | M | P1-2c, P1-1a | `A/impact/*`, `A/test-cases/test-cases.module.ts`, `T/impact/resolve.e2e.spec.ts`, matrix | P1-3a, P1-5 | P1-2d |
| P1-2f Stale alignment | S | P1-2c | `A/requirements/requirements.service.ts`, `S/dto.ts`, `T/impact/stale.e2e.spec.ts` | P1-2d | P1-1b, P1-2c, P1-6a |
| P1-2g P1-2 suites | M | P1-2d, P1-2e | `T/permissions/{matrix, idor}`, `T/concurrency/concurrency.e2e.spec.ts` | web packages | every route package (matrix) |
| P1-2h Web flags | M | P1-2d, P1-2e | `W/pages/{FlagsPage, FlagDetailPage, RequirementFormPage}`, `W/App.tsx`, `W/pages/ProjectShell.tsx`, `W/api/*` | API packages | all web packages |
| P1-2i Seed fix | S | P1-2c | `A/seed/seed.ts`, `T/seed/seed.spec.ts` | anything | - |
| P1-3a Dashboard API (42) | M | P1-0 (P1-2f for the stale definition) | `A/dashboard/*`, `A/app.module.ts`, `A/core/prisma/prisma.service.ts`, `T/dashboard/dashboard.e2e.spec.ts`, matrix | P1-2c..e | `app.module.ts` |
| P1-3b Web dashboard | S | P1-3a | `W/pages/DashboardPage.tsx`, `W/App.tsx`, `W/pages/ProjectShell.tsx`, `W/api/*` | API packages | all web packages |
| P1-4a Audit API (43) | S | P1-0 | `A/audit/{audit.controller, audit.service, audit.module}`, `T/audit/audit.e2e.spec.ts`, matrix | P1-2 | `app.module.ts` (if the module import changes) |
| P1-4b Web audit | S | P1-4a | `W/pages/AuditPage.tsx`, `W/App.tsx`, `W/pages/ProjectShell.tsx`, `W/api/*` | API packages | all web packages |
| P1-5a Rate limit | S | P0 | `A/auth/*`, `A/core/config/env.ts`, `A/app.setup.ts`, `T/setup/env.ts`, `T/auth/rate-limit.e2e.spec.ts`, `.env.example` | P1-1, P1-2 | P1-5b (`env.ts`, `app.setup.ts`) |
| P1-5b CORS and cookie | S | P1-5a | `A/app.setup.ts`, `A/core/config/env.ts`, `T/core/cors-cookie.e2e.spec.ts`, README | P1-2 | P1-5a |
| P1-5c NO_REVIEWER and prompt | S | P0 | `W/pages/ProjectsPage.tsx`, `T/projects/members.e2e.spec.ts` | anything | web packages (light) |
| P1-6a Response schemas | M | P1-2d, P1-3a, P1-4a | `S/schemas/responses.ts`, `S/dto.ts`, `T/setup/contract.ts`, e2e specs | web packages | P1-0, P1-2f (`S/dto.ts`) |
| P1-6b Coverage gate | S | P0 (enforced after all API work) | `apps/api/jest.config.js`, `apps/api/package.json`, `ci.yml` | anything | P1-6c, P1-6d, P1-7a (`ci.yml`) |
| P1-6c OpenAPI and lint | M | P1-6a, all API routes | `A/openapi/*`, `docs/openapi.json`, `redocly.yaml`, `T/openapi/openapi.spec.ts`, `ci.yml` | P1-7 | `ci.yml` |
| P1-6d Performance script | M | P1-2, P1-3a, P1-4a | `apps/api/perf/*`, `apps/api/package.json`, `ci.yml` | P1-7 | `ci.yml`, `package.json` |
| P1-7a Playwright harness and CI | M | web packages done | `apps/web/{package.json, playwright.config.ts, e2e/*}`, `ci.yml` | P1-6c, P1-6d | `ci.yml` |
| P1-7b J1 and keyboard | M | P1-7a | `apps/web/e2e/{j1, keyboard}.spec.ts` (+ UI fixes in `W/ui/*`) | P1-7c | P1-7c, P1-7d (`W/ui/*` fixes) |
| P1-7c J2 and J3 | M | P1-7a, P1-3b | `apps/web/e2e/{j2, j3}.spec.ts` | P1-7b | P1-7b |
| P1-7d P1 screens, axe, evidence | M | P1-7b, P1-7c | `apps/web/e2e/p1-screens.spec.ts`, `W/ui/*`, `docs/P1_EVIDENCE.md` | - | P1-7b |

Total: about 20 package-days, or about 10 working days for two developers, following the schedule in section 3.2. Items marked "verify/test only" in section 1.2 are inside the packages above and are not counted again.

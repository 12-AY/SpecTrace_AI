# SpecTrace AI: Platform Permission Table (v0.2)

Status: **the 7 decisions in section 8 were approved on 2026-12-06.** Planned by an Opus agent. It builds on `PLATFORM_AUDIT.md` (C2, C3, M5, M6) and `PLATFORM_DEFINITIONS.md` (v0.2 decisions). Section 8 lists the decisions the team must confirm and the edits other docs would need.

---

## 1. Role model

| # | Decision | Rationale |
|---|---|---|
| R-1 | A member may hold **several roles** in one project: `Membership(userId, projectId, roles[])`, unique per (user, project), at least one role. Permissions are the union of the roles. | The team is two people. With one role each, a project could never approve anything, because J3 says the Owner alone cannot review. "Owner + Reviewer" is legal and still matches J3 ("role in that project is Reviewer"). |
| R-2 | Roles exist only per project. No role column on User. Roles are **not** stored in the cookie; they are read from the database on every request. | A role change applies on the next request. |
| R-3 | Any logged-in user may create a project and becomes its Owner. | Self-registration is decided, so there is no other way to get a first Owner. |
| R-4 | Only the Owner manages members: adds an existing registered user by email with roles. No invitations or email. Unknown email returns 404 `USER_NOT_FOUND`. | No invite/email flow in scope. |
| R-5 | The Owner can do everything a Requirements Engineer or QA Engineer can, plus member and project management. **Owner alone cannot review or resolve flags.** | J2 says "requirements engineer or owner"; J3 says only Reviewer. |
| R-6 | Non-owners cannot change any roles, including their own. An Owner may change anyone's roles (subject to the last-owner rule). Any member may leave (delete own membership), subject to the last-owner rule. | |
| R-7 | **No self-review.** The author is `TestCaseVersion.createdById`. For AI drafts the author is the user who requested the job. Reviewer = author returns 403 `SELF_REVIEW`. | Decided in Q3. Covering AI drafts closes the QA+Reviewer loophole. |
| R-8 | Non-member: **403 `NOT_MEMBER`** if the resource exists, **404** if it does not. Unauthenticated: 401 everywhere except register and login. IDs are UUIDs, so this does not allow enumeration. | Matches J1. |

---

## 2. Permission matrix

**Legend:** A = allowed. 403 = role denied (`FORBIDDEN_ROLE`). N = non-member (403 `NOT_MEMBER` if the resource exists, else 404). 401 = not logged in. "all" = any logged-in user. A member is allowed if **any** of their roles is allowed. Scope: **path** = `:projectId` in the route, **res** = project looked up from the resource id.

Mutations in an archived project return 409 `PROJECT_ARCHIVED` (except project restore). Edits carry `expectedVersion`; a mismatch returns 409 `STALE_EDIT`.

| # | Route | Scope | Owner | ReqEng | QA | Reviewer | Non-member | Unauth | Conditions (after the role check) |
|---|---|---|---|---|---|---|---|---|---|
| 1 | POST /api/auth/register | - | public | | | | public | A | 409 `EMAIL_TAKEN` |
| 2 | POST /api/auth/login | - | public | | | | public | A | 401 `BAD_CREDENTIALS` |
| 3 | POST /api/auth/logout | - | all | | | | all | 204 | Idempotent |
| 4 | GET /api/auth/me | - | all | | | | all | 401 | |
| 5 | POST /api/projects | - | all | | | | all | 401 | Creator becomes Owner; same transaction writes an audit event |
| 6 | GET /api/projects | - | all | | | | all (empty) | 401 | Caller's memberships only |
| 7 | GET /api/projects/:projectId | path | A | A | A | A | N | 401 | |
| 8 | PATCH /api/projects/:projectId | path | A | 403 | 403 | 403 | N | 401 | Project not archived |
| 9 | POST /api/projects/:projectId/archive | path | A | 403 | 403 | 403 | N | 401 | 409 `ALREADY_ARCHIVED` |
| 10 | POST /api/projects/:projectId/restore | path | A | 403 | 403 | 403 | N | 401 | 409 `NOT_ARCHIVED` |
| 11 | GET /api/projects/:projectId/members | path | A | A | A | A | N | 401 | |
| 12 | POST /api/projects/:projectId/members | path | A | 403 | 403 | 403 | N | 401 | 404 `USER_NOT_FOUND`; 409 `ALREADY_MEMBER`; empty roles 400 |
| 13 | PATCH /api/projects/:projectId/members/:userId | path | A | 403 | 403 | 403 | N | 401 | 409 `LAST_OWNER`; 400 if roles empty; `warning: NO_REVIEWER` if no Reviewer left |
| 14 | DELETE /api/projects/:projectId/members/:userId | path | A | own only | own only | own only | N | 401 | Returns **200** with `{warnings}` (not 204) so `NO_REVIEWER` can be carried [SDD G-3]; 409 `LAST_OWNER` |
| 15 | GET /api/projects/:projectId/requirements?search&status&hasStaleTests&page&pageSize | path | A | A | A | A | N | 401 | J1 |
| 16 | POST /api/projects/:projectId/requirements | path | A | A | 403 | 403 | N | 401 | J2. 400 bad input or duplicate criterion IDs; 409 `DUPLICATE_TITLE` |
| 17 | GET /api/requirements/:id | res | A | A | A | A | N | 401 | J1. 404 if missing |
| 18 | GET /api/requirements/:id/versions | res | A | A | A | A | N | 401 | |
| 19 | GET /api/requirement-versions/:id | res | A | A | A | A | N | 401 | Includes criteria |
| 20 | GET /api/requirements/:id/test-cases | res | A | A | A | A | N | 401 | Linked tests for the J1 detail view |
| 21 | POST /api/requirements/:id/versions (edit) | res | A | A | 403 | 403 | N | 401 | 409 `REQUIREMENT_ARCHIVED`, `STALE_EDIT`; impact diff runs in the same transaction |
| 22 | POST /api/requirements/:id/activate | res | A | A | 403 | 403 | N | 401 | Only from `draft`, else 409 `INVALID_TRANSITION` |
| 23 | POST /api/requirements/:id/archive | res | A | A | 403 | 403 | N | 401 | 409 `ALREADY_ARCHIVED` |
| 24 | POST /api/requirements/:id/restore | res | A | A | 403 | 403 | N | 401 | Returns to prior status; 409 `NOT_ARCHIVED` |
| 25 | GET /api/projects/:projectId/test-cases?status&lifecycle&stale&requirementId&search&page | path | A | A | A | A | N | 401 | **Replaces J3's unscoped `GET /api/test-cases`** |
| 26 | POST /api/projects/:projectId/test-cases | path | A | 403 | A | 403 | N | 401 | Creates v1 as draft with links; link targets must be in the project (400 `INVALID_LINK_TARGET`) |
| 27 | GET /api/test-cases/:id | res | A | A | A | A | N | 401 | |
| 28 | GET /api/test-cases/:id/versions | res | A | A | A | A | N | 401 | |
| 29 | GET /api/test-case-versions/:id | res | A | A | A | A | N | 401 | |
| 30 | POST /api/test-cases/:id/versions (edit and link changes) | res | A | 403 | A | 403 | N | 401 | 409 `TEST_CASE_ARCHIVED`, `STALE_EDIT`; new version is draft |
| 31 | POST /api/test-cases/:id/archive | res | A | 403 | A | 403 | N | 401 | 409 `ALREADY_ARCHIVED` |
| 32 | POST /api/test-cases/:id/restore | res | A | 403 | A | 403 | N | 401 | 409 `NOT_ARCHIVED` |
| 33 | **POST /api/test-case-versions/:id/reviews** | res | **403** | 403 | 403 | **A** | N | 401 | J3. 400 reject without feedback; 403 `SELF_REVIEW`; 409 `ALREADY_REVIEWED`, `NOT_CURRENT`, `TEST_CASE_ARCHIVED` |
| 34 | GET /api/test-case-versions/:id/reviews | res | A | A | A | A | N | 401 | |
| 35 | GET /api/projects/:projectId/impact-flags?status&requirementId&testCaseId | path | A | A | A | A | N | 401 | |
| 36 | GET /api/impact-flags/:id | res | A | A | A | A | N | 401 | |
| 37 | **POST /api/impact-flags/:id/resolve** | res | **403** | 403 | 403 | **A** | N | 401 | 409 `ALREADY_RESOLVED`; 400 note required unless `still_valid`; side effects in 5.7 |
| 38 | POST /api/requirement-versions/:id/analysis-jobs | res | A | A | A | 403 | N | 401 | 202. 409 `REQUIREMENT_ARCHIVED`, `JOB_ALREADY_ACTIVE`. Any version may be analysed |
| 39 | POST /api/requirement-versions/:id/generation-jobs | res | A | 403 | A | 403 | N | 401 | 202. `count` 1-10 (400); current version only (409 `NOT_CURRENT`); 409 `REQUIREMENT_ARCHIVED`, `JOB_ALREADY_ACTIVE`. `NOT_CURRENT` is checked before the other 409s (rule 7) |
| 40 | GET /api/ai-jobs/:id | res | A | A | A | A | N | 401 | Any member; error text is sanitized |
| 41 | GET /api/projects/:projectId/ai-jobs?status&type&requirementId | path | A | A | A | A | N | 401 | Failed jobs visible to all members |
| 42 | GET /api/projects/:projectId/dashboard | path | A | A | A | A | N | 401 | Includes `noEligibleReviewer` |
| 43 | GET /api/projects/:projectId/audit-events?entityType&entityId&page | path | A | A | A | A | N | 401 | Read-only; no write endpoint exists |

Only rows 15, 16, 17, 25 (as a scoped version of J3's read) and 33 are written in the course proposal. The rest are proposed.

**Resolved open points**

| Question | Decision |
|---|---|
| Who sees audit log, dashboard, flags, AI jobs? | All members |
| Who requests AI analysis? | Owner, Requirements Engineer, QA Engineer |
| Who requests AI generation? | Owner and QA Engineer |
| How are test links managed? | Links belong to versions, so a link change creates a new version (row 30). No separate link endpoints, which keeps version rows immutable |

**Order of checks (fixed, tests assert exact codes)**
1. Missing CSRF header on a mutation: 403 `CSRF_HEADER_MISSING`.
2. No session: 401.
3. Malformed or unknown id: 404.
4. Not a member: 403 `NOT_MEMBER`.
5. Role not allowed: 403 `FORBIDDEN_ROLE`.
6. DTO validation fails: 400.
7. Service rules in this order: `PROJECT_ARCHIVED` (409), `SELF_REVIEW` (403), `ALREADY_REVIEWED` (409), `NOT_CURRENT` (409), other 409s.

Consequences: a QA engineer posting into an archived project gets 403, not 409. A self-reviewer sending a reject without feedback gets 400. An approved version that is no longer current returns `ALREADY_REVIEWED`.

---

## 3. Object-level rules (audit C3)

1. Every list endpoint lives under `/api/projects/:projectId/...`. Queries always filter by the `projectId` from the guard context, never from the client.
2. By-id endpoints resolve the project on the server through a resolver registry: requirement, requirement version, test case, test case version, impact flag, AI job, project. Add a **denormalised `projectId` column** to every version, flag and job table so each resolver is a single-row lookup.
3. A malformed UUID returns 404 (check the format before Prisma, to avoid a 500).
4. IDs in request bodies (link requirement ids, criterion codes, member user ids) must belong to the same project. A foreign or unknown id returns 400 `INVALID_LINK_TARGET` / `INVALID_REFERENCE`, without revealing whether it exists.
5. Nested routes: `:userId` must be a member of `:projectId`, else 404. Any future nested route must check the resource's project equals the path project.
6. The AI worker re-checks that project and requirement are not archived before saving; otherwise the job fails. Drafts get `createdById = job.requestedBy` and `projectId = job.projectId`.

---

## 4. Enforcement in NestJS

- **Matrix as data** in `packages/shared/src/permissions.ts`: `Role`, `Action` (one per matrix row), `PERMISSIONS: Record<Action, Role[]>`, `can(roles, action)`. The web app uses it only to hide buttons. The server is the only enforcement point.
- **One decorator:** `@Authorize(Action.X, { resource, param })`, plus `@Public()`.
- **Global guards in order:** `CsrfGuard` (mutations need `X-Requested-With`), `SessionGuard` (httpOnly cookie, else 401), `ProjectAccessGuard` (resolve project, 404 if missing, 403 `NOT_MEMBER`, `can()` check, attach `req.ctx = {userId, projectId, roles}`). A non-public route with no metadata is denied by default.
- **State-dependent rules** (self-review, current version, draft status, archived, last owner, job limits) live in domain services and throw typed `DomainError(code, status)`; one filter returns `{statusCode, code, message}`.
- **Forgotten-route protection:** a unit test uses `DiscoveryService` and `Reflector` to fail if any handler lacks `@Authorize`/`@Public`, or any `Action` has no route.
- **No UI-only security:** every deny cell is proved by Supertest calling the API directly.

---

## 5. Edge cases and invariants

1. **Last owner:** a project always has at least one Owner. Removing, demoting or leaving as the last Owner returns 409 `LAST_OWNER`. Use a transaction with `SELECT ... FOR UPDATE` on the project's memberships to stop two owners demoting each other at once.
2. **No eligible reviewer:** allowed but made visible. Dashboard shows `noEligibleReviewer: true`, member changes that remove the last Reviewer return `warning: NO_REVIEWER`, and project creation suggests adding yourself as Reviewer. A one-person project can never approve its own drafts, by design.
3. **Role changes in flight:** roles are re-read every request, and a review is one atomic POST. Races are handled with a conditional update (`WHERE status = 'draft'` and the version is current); zero rows changed returns 409. The review row and audit event are written in the same transaction. Flag resolve uses `WHERE status = 'open'`. An AI job keeps running if its requester loses a role; the requester stays the author for the self-review check.
4. **Archived project:** read-only. Every mutation except Owner restore returns 409 `PROJECT_ARCHIVED`.
5. **Archived requirement:** cannot be edited, activated, analysed or used for generation (409 `REQUIREMENT_ARCHIVED`); new links rejected; existing links and open flags stay and flags can still be resolved. Restore returns the earlier status.
6. **Archived test case:** cannot be edited or reviewed (409 `TEST_CASE_ARCHIVED`); open flags can still be resolved.
7. **Side effects outside the matrix:** resolving a flag as `obsolete` archives the test case (a Reviewer could not call row 31 directly; restore is Owner/QA). Resolving as `still_valid` advances `TestLink.linkedAtRequirementVersion`. Both happen in the flag service, write audit events, and the immutability trigger must allow that one column.
8. **Membership removal** never changes authored versions, reviews or audit events. Audit actor references never cascade-delete.

---

## 6. Test plan

**A. Table-driven matrix test** (`apps/api/test/permissions.e2e-spec.ts`, Jest and Supertest against a real test Postgres)
- Fixture: project P with users `owner`, `re`, `qa`, `reviewer`, `ownerReviewer`; `outsider` (Reviewer in project Q only); anonymous. In P: an active requirement (v1, AC-01, AC-02), a draft test-case version by `qa`, an open flag, a completed AI job. Rebuild before each allowed case.
- `ROUTES` table: one entry per matrix row. A hand-written `EXPECTED[routeId][persona]` table (not derived from `PERMISSIONS`), plus a snapshot test of `PERMISSIONS` so matrix changes show in review.
- Loop over every route and persona: assert exact status and error `code`; for deny cells assert affected table row counts did not change; for allowed cells assert the success status.
- Coverage checks: every discovered route is in `ROUTES`; every `Action` is used.

**B. Object-level / IDOR:** outsider with an id from P gives 403 `NOT_MEMBER`; member of P with an id from Q gives 403; unknown UUID gives 404; malformed id gives 404 not 500; a body with a requirement id from Q gives 400 `INVALID_LINK_TARGET` with no rows written.

**C. J3 evidence cases**

| # | Case | Expected |
|---|---|---|
| 1 | `reviewer` approves current draft by `qa` | 201; version `approved`; one Review row and one audit event; page shows approved |
| 2 | Reject without feedback | 400, nothing changes |
| 3 | Reject with feedback | 201; `rejected`; feedback stored |
| 4 | Same request from `qa` | 403 `FORBIDDEN_ROLE`, no rows written |
| 5 | Same request from `outsider` | 403 `NOT_MEMBER` |
| 6 | Not logged in | 401 |
| 7 | Review the same version again | 409 `ALREADY_REVIEWED` |
| 8 | Approve v1, QA edits (v2 draft), review v1 | 409; v1 stays approved; approval did not carry to v2 |
| 9 | Draft v2 exists, review draft v1 | 409 `NOT_CURRENT` |
| 10 | QA+Reviewer reviews own version, and an AI draft they requested | 403 `SELF_REVIEW` |
| 11 | Owner-only reviews / `ownerReviewer` reviews | 403 / 201 |
| 12 | Reviewer role removed, retry with same cookie | 403 |
| 13 | Two reviewers in parallel | One 201, one 409, one Review row |
| 14 | Review draft of an archived test case | 409 `TEST_CASE_ARCHIVED` |
| 15 | `GET /api/projects/:P/test-cases` as `reviewer` / `outsider` | 200 / 403 |
| 16 | Flag resolved `needs_update`, QA edits | New draft is reviewable |

**D. Other:** J1 `GET /requirements/:id` is 200 member, 403 outsider, 404 missing. J2 POST requirement is 201 for `re` and `owner`, 403 for `qa` and `reviewer`, and a bad body from `qa` returns 403 not 400. Last-owner 409 for PATCH, DELETE and leave, and a concurrent double demotion leaves one Owner. A mutation without the CSRF header returns 403 `CSRF_HEADER_MISSING`.

---

## 7. Contradictions found in the existing docs and proposed fixes

| # | Where | Contradiction | Fix |
|---|---|---|---|
| X1 | Definitions D1 | Recommends 404 for non-members, then says keep 403 | Use "403 `NOT_MEMBER` if the resource exists, 404 if not; UUID ids" |
| X2 | Audit sections 5 and 6.2 | Assumes one role per member | Change to several roles per member (`UNIQUE(user, project)`); Owner alone may not review, Owner+Reviewer may |
| X3 | Proposal J3 vs C3 | J3 uses unscoped `GET /api/test-cases` | Use `GET /api/projects/:projectId/test-cases` and note the change in J3 evidence |
| X4 | Proposal J3 vs D2 | "Flagged needs review" tests cannot be reviewed because only drafts can | Reword J3: review applies to a draft, including a new draft after a flag is resolved `needs_update`; flag decisions use row 37 |
| X5 | D4 vs audit R5 | `still_valid` changes a column on an "immutable" version row | Allow that one column in the immutability trigger, flag service only, with an audit event |
| X6 | D3 vs matrix | `obsolete` archives a test case a Reviewer cannot archive directly | Document as an approved side effect of resolving a flag (5.7) |
| X7 | D2 | Order of `ALREADY_REVIEWED` vs `NOT_CURRENT` undefined | Status first, then currency |
| X8 | D5 | Generating from a non-current requirement version | Current version only (409 `NOT_CURRENT`); analysis allowed on any version |
| X9 | Audit C4 / 6.1 | Nobody moves a requirement draft to active | Owner or Requirements Engineer (row 22) |
| X10 | Proposal section 2 | "Owner creates projects", but no Owner exists before a project | Any logged-in user creates a project and becomes Owner |

---

## 8. Decisions (2026-12-06)

| # | Decision | Result |
|---|---|---|
| D1 | Several roles per member (R-1) | **Decided:** yes |
| D2 | Owner alone may review (R-5) | **Decided:** no; only the Reviewer role reviews |
| D3 | Reword J3 and scope its list route (X3, X4) | **Decided:** yes |
| D4 | AI access (rows 38-39) | **Decided:** analysis Owner/RE/QA; generation Owner/QA |
| D5 | Visibility of audit log, dashboard, flags, AI jobs | **Decided:** all members |
| D6 | `expectedVersion` on edits (409 `STALE_EDIT`) | **Decided:** yes (closes audit M15) |
| D7 | Archive and restore for projects, requirements, test cases | **Decided:** yes, as in sections 2 and 5 |

**Pending housekeeping:** apply X1-X10 (section 7) to `PLATFORM_AUDIT.md` and `PLATFORM_DEFINITIONS.md`. **Next:** route scoping and the endpoint inventory (largely covered by section 2), then scope finalization.

---

## 9. Route scoping review (2026-12-06)

Result: **scoping is consistent.** Every list route is under `/api/projects/:projectId/...`, and every by-id route resolves its project server-side (section 3). No route accepts a project id from the body. Gaps found and the fix for each:

| # | Finding | Fix |
|---|---|---|
| S1 | D3 says `needs_update` surfaces tests in a "to update" list for QA, but no route returns it. | Reuse row 35: `GET /api/projects/:projectId/impact-flags?status=resolved&decision=needs_update` (add the `decision` filter), plus a "needs update" tab in the UI. No new route. |
| S2 | Row 21 (requirement edit) must return the "statement-only edit flagged nothing" warning decided in Q5. | Response body includes `{ flaggedCount, warnings: ["NO_CRITERIA_CHANGE"] }`. |
| S3 | D4 says removed criterion codes are never reused, but nothing stores retired codes. | Keep a per-requirement counter (`nextCriterionNumber`) so codes are never reissued; codes are server-assigned. |
| S4 | Row 24 restores "the prior status", but the requirement has only one `status` field. | Add `statusBeforeArchive`. For naming consistency use `status` on requirements (`draft`/`active`/`archived`) and `lifecycle` on test cases (`active`/`archived`); document both in the OpenAPI spec. |
| S5 | Row 25 has both `status` and `lifecycle` filters; `status` is ambiguous. | `status` filters the **current version's** status (`draft`/`approved`/`rejected`); `lifecycle` filters active/archived; `stale` is derived from open flags. |
| S6 | Row 12 adds members by email, so an Owner can probe which emails are registered (404 vs success). | Acceptable for a course app, but return the same 404 body for unknown and unavailable users and document it. |
| S7 | Pagination envelope is still undefined (audit M12). | Decide with the scope: `{ items, page, pageSize, total }`, default `pageSize` 20, max 100, stable sort. **[Decided, SDD G-9]** Requirements sort by `updatedAt desc, id desc` (matches the ERD indexes); other lists by `createdAt` or `updatedAt` desc then `id desc`; versions by `versionNumber desc`. |
| S8 | No rate limit on login/register. | Add a simple per-IP limit on rows 1-2 (e.g. 10 per minute) in scope as a "should". |

None of these change the matrix or the approved decisions.

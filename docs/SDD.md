# SpecTrace AI: Detailed Design Plan (SDD) v0.1

Status: **gap fixes G-1 to G-18 accepted on 2026-12-06 and applied to the SRS (now v0.5), PERM and ERD.** The plan itself is otherwise awaiting team review. Drafted by an Opus agent on 2026-12-06 from SRS v0.4, PERM v0.2, ERD v1.0, DEF v0.2 and SCOPE v0.2, and the scaffold at commit `922f05f` (Prisma schema, migrations 0001-0003, `packages/shared`, a health controller, an empty web app). This is a plan, not code. Library names (for example `nestjs-zod`, `@node-rs/argon2`) are proposals that have not been tried yet; the risk table in 8.3 lists the ones to spike first.

---

## 1. Architecture overview

```mermaid
flowchart LR
  subgraph Browser
    WEB[apps/web SPA<br/>React+Vite+TanStack Query+RHF]
  end
  subgraph Shared[packages/shared]
    PERM[permissions / can()]
    ZOD[Zod schemas + limits]
    CODES[error codes, audit actions, enums]
    TK[titleKey / escapeLike]
  end
  subgraph API[apps/api NestJS]
    CORE[CoreModule: config, Prisma, logger, request-id, error filter]
    AUTHN[AuthModule]
    AUTHZ[AuthorizationModule: guards, resolver registry]
    PRJ[ProjectsModule]
    REQ[RequirementsModule]
    TC[TestCasesModule]
    REV[ReviewsModule]
    AUD[AuditModule]
    IMP[ImpactModule P1]
    DSH[DashboardModule P1]
    AI[AiModule P2]
  end
  WORKER[Worker process P2<br/>same codebase, no HTTP]
  PG[(PostgreSQL 16<br/>triggers + CHECKs)]
  REDIS[(Redis P2b)]
  LLM[[LLM provider: Mock / OpenAI-compatible Groq]]
  WEB -- JSON + cookie + X-Requested-With --> API
  WEB -.imports.-> Shared
  API -.imports.-> Shared
  API --> PG
  WORKER --> PG
  AI -- enqueue --> REDIS --> WORKER
  WORKER --> LLM
```

| Module | Responsibility | Tier | Depends on |
|---|---|---|---|
| CoreModule | Env config (Zod), PrismaService, JSON logger, request id, global exception filter, Zod pipe, pagination helpers | P0 | shared |
| AuthModule | Register, login, logout, me; password hashing; session cookie | P0 | Core |
| AuthorizationModule | CsrfGuard, SessionGuard, ProjectAccessGuard, decorators, resolver registry, `@Ctx()` | P0 | Core, shared |
| AuditModule | `AuditWriter` (in-transaction insert, action validated against the shared list); read route 43 (P1) | write P0, read P1 | Core |
| ProjectsModule | Projects (rows 5-10) and members (11-14), last-owner transaction | P0 (archive/restore P1) | Authz, Audit |
| RequirementsModule | Rows 15-24, criterion-code allocation, title key | P0 (archive/restore P1) | Audit, Impact (P1) |
| TestCasesModule | Rows 25-32, link validation and copying | P0 (archive/restore P1) | Requirements (read repository), Audit |
| ReviewsModule | Rows 33-34 | P0 | TestCases (repository), Audit |
| ImpactModule | Criteria diff engine; flag create, merge and resolve (rows 35-37) | P1 | TestCases, Audit |
| DashboardModule | Row 42; the ERD §12 queries | P1 | Core |
| AiModule | Rows 38-41, job service, `LlmProvider`, runner | P2 | Requirements, TestCases, Audit |
| HealthModule | `GET /api/health` (`@Public`; excluded from the 43-route contract) | P0 | - |

**Layering rule (strict)**
- **Controller:** HTTP only. Decorators, DTO pipe, `@Ctx()`, calls one service method, maps the result to a response DTO. It never touches Prisma.
- **Service:** owns the use case. It opens the interactive transaction (ERD §13 settings), applies domain rules in PERM §2 step-7 order, throws `DomainError`, and calls `AuditWriter` inside the same transaction. **Transactions start only in services.**
- **Repository (data access):** functions that take a transaction client. They hold all row-lock reads (`lockProjectForShare`, `lockMembershipsForUpdate`, `lockTestCaseForUpdate`, `lockRequirementsForShare`), conditional updates that return counts, and raw `UPDATE ... RETURNING` statements. **Row locks live only in repositories,** and only a service-owned transaction may call them. Repositories return null or counts and never throw domain errors.

---

## 2. Cross-cutting design

**Authentication, session, CSRF (FR-AUTH-004/006/008/012, DEF-D1)**
- Passwords are hashed with argon2id through a prebuilt binding (`@node-rs/argon2`), which avoids node-gyp on Windows.
- The session is a stateless HS256-signed token in the httpOnly, SameSite=Lax cookie `st_session`. It carries `sub` and `exp` (8 h absolute) and no roles (FR-X-007). `Secure` is set when `COOKIE_SECURE=true` (P1, NFR-SEC-006).
- Logout clears the cookie. There is no server-side revocation, because the ERD has no session table (gap G-6).
- `CsrfGuard` requires `X-Requested-With` on POST, PATCH, PUT and DELETE, including the public login, register and logout routes. The web client sends the header on every request.

**Authorization pipeline (FR-X-002/003/004/007/008/009, PERM §4)**
- Global guards are registered as APP_GUARDs in this order: `CsrfGuard`, `SessionGuard`, `ProjectAccessGuard`. NestJS runs pipes after guards, so DTO validation (step 6) follows the role check (step 5).
- Three metadata markers: `@Public()` (routes 1-3 and health), `@Authenticated()` (session only, routes 4-6; gap G-4), and `@Authorize(action, { resource, param })` (every project route). A handler with none of the three is denied with 403 `FORBIDDEN_ROLE` and logged.
- `ProjectAccessGuard` steps:
  1. Read the metadata.
  2. **Check the UUID format of the param here.** A malformed id returns 404 `NOT_FOUND` before any Prisma call (a ParseUUIDPipe would run too late).
  3. Call the resolver registry to get the `projectId`, or 404.
  4. Load the membership row (one query per request) or return 403 `NOT_MEMBER`.
  5. Resolve the action. Route 14 uses an action selector: self means MEMBER_LEAVE, anyone else means MEMBER_REMOVE.
  6. Call `can(roles, action)` or return 403 `FORBIDDEN_ROLE`.
  7. Attach `req.ctx = { userId, projectId, roles }`.
- **Resolver registry:** a map from resource kind (project, requirement, requirementVersion, testCase, testCaseVersion, impactFlag, aiJob) to a single-row select of `project_id` (PERM §3.2). Each module registers its own resolver at bootstrap.
- Every list query takes `projectId` from `ctx`, never from the client (FR-X-008). A nested `:userId` that is not a member returns 404 (PERM §3.5).

**Error model (IR-API-002, NFR-SEC-003)**
- `DomainError(code, status, message)` uses codes from a shared `ERROR_CODES` constant. One global filter produces `{ statusCode, code, message, errors? }`. The optional `errors: [{ path, message }]` carries field errors (gap G-1).
- Mapping rules:
  - A Zod failure maps to 400 `VALIDATION_FAILED` with `errors`.
  - Prisma P2002 maps by the violated column set, using a per-constraint table that is unit-tested, because `meta.target` varies.
  - SQLSTATE `ST001` is a trigger backstop. Whether it surfaces through a model call or through `$queryRaw`, it maps to 500 `INTERNAL_ERROR` and logs at error level. A test proves both paths.
  - Unknown errors map to 500 with a generic message.

| Code | HTTP | Raised where |
|---|---|---|
| CSRF_HEADER_MISSING | 403 | CsrfGuard |
| UNAUTHENTICATED | 401 | SessionGuard |
| NOT_FOUND | 404 | ProjectAccessGuard (malformed or unknown id), nested member, unknown route |
| NOT_MEMBER | 403 | ProjectAccessGuard |
| FORBIDDEN_ROLE | 403 | ProjectAccessGuard, default-deny |
| VALIDATION_FAILED | 400 | Zod pipe (blank fields, empty roles, duplicate criteria, reject without feedback, count range) |
| INVALID_PAGE_SIZE | 400 | Pagination schema (TBD-4) |
| WEAK_PASSWORD | 400 | Register schema refinement |
| INVALID_LINK_TARGET | 400 | TestCase services (unknown or foreign requirement, missing code) |
| INVALID_REFERENCE | 400 | Requirement edit (unknown criterion code), other body ids |
| BAD_CREDENTIALS | 401 | AuthService |
| EMAIL_TAKEN | 409 | AuthService (`users.email` unique) |
| USER_NOT_FOUND | 404 | MembersService |
| ALREADY_MEMBER | 409 | MembersService (membership PK) |
| LAST_OWNER | 409 | MembersService |
| PROJECT_ARCHIVED | 409 | Every mutating service (shared helper) |
| DUPLICATE_TITLE | 409 | RequirementsService ((project_id, title_key)) |
| STALE_EDIT | 409 | Requirement and test-case edit |
| INVALID_TRANSITION | 409 | Requirement activate |
| REQUIREMENT_ARCHIVED | 409 | Requirement edit, activate, link, AI (P1/P2) |
| TEST_CASE_ARCHIVED | 409 | Test-case edit, review (P1) |
| SELF_REVIEW | 403 | ReviewsService |
| ALREADY_REVIEWED | 409 | ReviewsService (status, or the review unique on test_case_version_id) |
| NOT_CURRENT | 409 | ReviewsService, AI generation |
| ALREADY_ARCHIVED / NOT_ARCHIVED | 409 | Archive and restore services (P1) |
| ALREADY_RESOLVED | 409 | FlagService (P1) |
| JOB_ALREADY_ACTIVE | 409 | AiJobService (active_marker unique) (P2) |
| RATE_LIMITED | 429 | Throttler on rows 1-2 (P1) |
| INTERNAL_ERROR | 500 | Filter fallback, ST001 |

Job-level codes are stored on `ai_job` and never sent as HTTP statuses: `INVALID_OUTPUT`, `PROVIDER_TIMEOUT`, `PROVIDER_ERROR`, `NOT_CURRENT`, `TARGET_ARCHIVED`, `NO_VALID_CRITERIA`, `WORKER_ERROR` (an unexpected worker failure, or a restart during the last attempt). Warnings are carried in the response body: `NO_REVIEWER`, `NO_CRITERIA_CHANGE`.

**Validation**
- One set of Zod schemas lives in `packages/shared/schemas`, with the SRS §3.4.1 field limits as shared constants. The API uses them through a `ZodValidationPipe` and derives OpenAPI from them with a Zod-to-OpenAPI bridge (`nestjs-zod`, still to be verified on Nest 10). The web uses the same schemas in React Hook Form.
- Strings are trimmed before length checks. "Blank" means empty after trim.

**Pagination (FR-X-012)**
- Shared query schema: `page` >= 1 (default 1), `pageSize` 1-100 (default 20). A value above 100 returns `INVALID_PAGE_SIZE`.
- Envelope `{ items, page, pageSize, total }`, with `total` and `items` computed in one transaction.
- Sorts: requirements `updatedAt desc, id desc` (ERD §11); test cases, flags and audit `createdAt` or `updatedAt` desc then id desc; versions `versionNumber desc`.
- Search terms go through `titleKey`, then `escapeLike`.

**Audit (FR-AUD-001/002, NFR-AUD-001)**
- `AuditWriter.record(tx, {projectId, actorId, entityType, entityId, action, data})` is called by services inside their transaction.
- `action` is validated against the shared `AUDIT_ACTIONS`, for example `project.created`, `membership.added`, `membership.roles_changed`, `membership.removed`, `requirement.created`, `requirement.version_created`, `requirement.activated`, `test_case.created`, `test_case.version_created`, `test_case_version.reviewed`, `impact_flag.opened`, `impact_flag.resolved`.
- Membership events use `entityId = userId` (ERD §14 G1).
- A per-route Supertest assertion checks that the audit row count increases. Auth routes are exempt (gap G-10).

**Logging and request id (NFR-OBS-001):** middleware assigns or echoes `x-request-id`. Logs are JSON lines with method, route, status, duration, request id and user id. A redaction list drops password, cookie, authorization and LLM key fields. Wired in P0 because it costs little.

**Rate limiting (FR-AUTH-013/014):** `@nestjs/throttler` with an in-memory store, scoped per IP to rows 1-2 at 10 per minute. A custom exception returns 429 `RATE_LIMITED` with `Retry-After`. One instance, so in-memory is sufficient.

**Config:** a Zod-validated env schema loads at boot and fails fast. Variables: `DATABASE_URL`, `SESSION_SECRET` (at least 32 characters outside dev), `WEB_ORIGIN` (CORS with credentials, NFR-SEC-005), `COOKIE_SECURE`, `PORT`, `LLM_PROVIDER`, `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`, `REDIS_URL` (P2).

---

## 3. P0 module design

### 3.1 Endpoints

| # | Method, path | Who | Success |
|---|---|---|---|
| 1 | POST /api/auth/register | public | 201 user, cookie set (TBD-3) |
| 2 | POST /api/auth/login | public | 200 user, cookie set |
| 3 | POST /api/auth/logout | public (CSRF required) | 204 |
| 4 | GET /api/auth/me | authenticated | 200 |
| 5 | POST /api/projects | authenticated | 201 |
| 6 | GET /api/projects | authenticated | 200 envelope |
| 7 | GET /api/projects/:projectId | member | 200 (includes the caller's roles) |
| 8 | PATCH /api/projects/:projectId | Owner | 200 |
| 11 | GET /api/projects/:projectId/members | member | 200 envelope |
| 12 | POST /api/projects/:projectId/members | Owner | 201 |
| 13 | PATCH /api/projects/:projectId/members/:userId | Owner | 200 `{member, warnings}` |
| 14 | DELETE /api/projects/:projectId/members/:userId | Owner, or self | **200** `{warnings}` (gap G-3) |
| 15 | GET /api/projects/:projectId/requirements | member | 200 envelope |
| 16 | POST /api/projects/:projectId/requirements | Owner, RE | 201 detail |
| 17 | GET /api/requirements/:id | member | 200 detail |
| 18 | GET /api/requirements/:id/versions | member | 200 envelope |
| 19 | GET /api/requirement-versions/:id | member | 200 |
| 20 | GET /api/requirements/:id/test-cases | member | 200 envelope |
| 21 | POST /api/requirements/:id/versions | Owner, RE | 201 `{version, flaggedCount, warnings}` |
| 22 | POST /api/requirements/:id/activate | Owner, RE | 200 |
| 25 | GET /api/projects/:projectId/test-cases | member | 200 envelope |
| 26 | POST /api/projects/:projectId/test-cases | Owner, QA | 201 |
| 27-29 | GET test case, its versions, a version (includes links) | member | 200 |
| 30 | POST /api/test-cases/:id/versions | Owner, QA | 201 |
| 33 | POST /api/test-case-versions/:id/reviews | Reviewer | 201 `{review, versionStatus}` |
| 34 | GET /api/test-case-versions/:id/reviews | member | 200 envelope |

Rows 9, 10, 23, 24, 31, 32 and 35-43 are P1 or P2 (section 4).

### 3.2 Auth and projects

- **Register:** email trimmed and lowercased (FR-AUTH-002); password policy as `WEAK_PASSWORD` (pulled into P0, gap G-12); display name 1-100. Hash, insert; a unique violation on email returns `EMAIL_TAKEN`. Set the cookie and return 201.
- **Login:** look up by normalized email. For an unknown email, run a dummy hash verify (timing parity), then return `BAD_CREDENTIALS`. On success, issue the cookie.
- **Me:** load the user from `sub`; a missing user returns 401.
- **Create project (FR-PRJ-001/002):** one transaction inserts the project, the Owner membership (`addedById` null) and `project.created`.
- **List projects:** joins the caller's memberships (FR-PRJ-004).
- **Add member (FR-PRJ-005..009):** (1) roles are a non-empty, deduplicated subset of the 4 roles; (2) lock the project FOR SHARE, which gives `PROJECT_ARCHIVED`; (3) find the user by normalized email, else `USER_NOT_FOUND` with an identical body for every miss; (4) insert, where a PK violation returns `ALREADY_MEMBER`; (5) write the audit event.
- **Change or remove a member (FR-PRJ-010..012):** follow the ERD §10 last-owner transaction, locking all project memberships in `user_id` order. The service computes `LAST_OWNER` and the `NO_REVIEWER` warning in memory.

### 3.3 Requirements

**Create schema:** title 1-200 and non-blank; statement 1-5000 and non-blank; criteria 1-30 items `{text}`, each 1-1000. **Duplicate criterion entries** mean two items whose text is equal after trim, whitespace collapse and lowercasing, and return `VALIDATION_FAILED` with the path of the second item. On create, clients send no codes (FR-REQ-008); a `code` field present on create is rejected.

**Edit schema:** `expectedVersion` (integer >= 1, required in P0), title, statement, optional `changeNote`, and `criteria[]` items `{ code?, text }`:
- `code` present means keep or reword an existing criterion.
- `code` absent means a new criterion.
- A current code that is not sent means the criterion is removed.
- Duplicate codes or duplicate texts in one request return `VALIDATION_FAILED`.
- A code that is not in version `expectedVersion` returns 400 `INVALID_REFERENCE`.

**UC J2: create (route 16)**
1. Guards: CSRF, then session, then project `REQUIREMENT_CREATE`.
2. The Zod pipe applies the create schema.
3. The service computes `titleKey(title)` and opens a transaction.
4. Repository: lock the project FOR SHARE. If archived, return `PROJECT_ARCHIVED` (pulled into P0, because seeded project C and UC-J2 E6 need it).
5. Insert the requirement: `status draft`, `currentVersionNumber 1`, `nextCriterionNumber n+1`, `title`, `titleKey`.
6. Insert version 1, then criteria AC-01..AC-nn with number = position index + 1.
7. Write the `requirement.created` audit event with `{versionNumber:1, codes}`.
8. Commit, then return 201 with the detail. A unique violation on (project_id, title_key), including a concurrent create, returns `DUPLICATE_TITLE` (FR-REQ-007).

**UC requirement edit (route 21; FR-REQ-009/010/016/017)**
1. Guards and the edit schema.
2. Transaction: lock the project FOR SHARE (`PROJECT_ARCHIVED`).
3. Repository: run a conditional `UPDATE ... RETURNING` that bumps `current_version_number`, adds the count of new criteria to `next_criterion_number`, sets the title and titleKey, and returns the **old** counter. Guards are `id`, `current_version_number = expectedVersion` and `status <> archived`.
4. Zero rows: re-read the requirement. Archived returns `REQUIREMENT_ARCHIVED`; otherwise `STALE_EDIT`. (`STALE_EDIT` is pulled into P0 because the mechanism is required anyway.)
5. Load the criteria of version `expectedVersion`. The row is now locked by us, so the read is consistent. Validate the supplied codes (`INVALID_REFERENCE`).
6. Build the new criteria: kept codes reuse their number; new items get numbers starting from the returned old counter, in array order; position follows array order.
7. Insert version N+1 and its criteria.
8. (P1) `ImpactDiffService.apply(tx, old, new)` returns `flaggedCount` and `warnings`. In P0 it returns `{0, []}`.
9. Write the `requirement.version_created` audit event with `{from, to, criteriaChanges}`.
10. Commit and return 201. A title clash returns `DUPLICATE_TITLE`.

**Activate (row 22, FR-REQ-020):** conditional update where `status = 'draft'`. Zero rows: archived returns `REQUIREMENT_ARCHIVED`, active returns `INVALID_TRANSITION` (gap G-2). Write the audit event.

**UC J1: list (row 15):** filters `search` (title key ILIKE), `status`, `hasStaleTests` (P1). Each row returns id, title, status, currentVersionNumber, criteriaCount, hasStaleTests (P1) and updatedAt.

**Detail (row 17):** the requirement with its current version, criteria ordered by position, a version-history summary (latest 20; full history through row 18) and a linked-test count. Linked tests come from route 20 (gap G-13): test cases whose **current** version links the requirement, each with criterion codes, `linkedAtRequirementVersion`, current status, lifecycle and stale flag.

### 3.4 Test cases

**Validation:** title 1-200; `preconditions` optional; `steps` 1-50 items `{action, expected}`, each 1-1000; `expectedResult` 1-2000; `links[]` items `{requirementId (uuid), criterionCode (AC-\d{2,} or null)}`. Duplicate (requirementId, code) pairs return `VALIDATION_FAILED` (FR-TC-004). Zero links are allowed.

**Create (row 26; FR-TC-001..005)**
1. Guards and schema.
2. Transaction: lock the project FOR SHARE.
3. Lock the linked requirements FOR SHARE, filtered by `project_id = ctx.projectId`. Missing ones return `INVALID_LINK_TARGET` (FR-X-005). Archived ones return `REQUIREMENT_ARCHIVED` (P1).
4. Load the criterion codes of each requirement's current version. A missing code returns `INVALID_LINK_TARGET`.
5. Insert the test case with mirror columns `title` and `currentStatus = draft`, and `currentVersionNumber 1`.
6. Insert version 1: `draft`, `manual`, `createdBy` = caller.
7. Insert the links with `linkedAt` = the locked current version number (ERD §10 stale-link rule).
8. Write the audit event, then return 201.

**Edit (row 30; FR-TC-010/011/014)**
1. Guards and schema (adds `expectedVersion`; `links` optional).
2. Transaction: lock the project FOR SHARE.
3. Conditional update of the test case: bump `current_version_number` where it equals `expectedVersion` and `lifecycle = 'active'`. Zero rows means re-read, then `TEST_CASE_ARCHIVED` or `STALE_EDIT`. **Bump the parent before inserting the version,** so `sync_test_case_mirror` matches.
4. Choose the link set: if `links` is absent, copy the links of version `expectedVersion`.
5. Lock and validate the requirements as in create. Copy rules:
   - **Copied links take `linkedAt` from the locked read,** which is the current requirement version (ERD §10). Open flags on older versions keep the test stale until a Reviewer resolves them.
   - **A copied criterion code that no longer exists** in the requirement's current version returns 400 `INVALID_LINK_TARGET` naming the code. The UI asks the author to re-select links. Nothing is silently dropped.
   - **A link to an archived requirement** is allowed when the same (requirementId, code) pair already exists in the previous version. Only newly added pairs get `REQUIREMENT_ARCHIVED` (gap G-8).
6. Insert version N+1 as `draft`, insert the links, write `test_case.version_created`, return 201.

**List (row 25):** filters `status` (the mirror `current_status`, PERM-S5), `requirementId` (EXISTS on a current-version link), `search` (mirror title ILIKE), and `lifecycle` and `stale` (P1). With no filter every test case is returned; the web passes `lifecycle=active`.

### 3.5 Reviews (row 33; FR-REV-001..014)

**Schema:** a discriminated union on `decision`. Approve takes optional feedback. Reject requires feedback of 1-2000 non-blank characters, else 400 `VALIDATION_FAILED` (FR-REV-004). This runs before the service rules, so a self-reviewer who rejects without feedback gets 400 (PERM §2).

**Steps** (follow the ERD §10 review transaction):
1. Lock the project FOR SHARE (`PROJECT_ARCHIVED`).
2. Lock the test case FOR UPDATE through the version.
3. Check in order: `SELF_REVIEW` (createdById = caller), `ALREADY_REVIEWED` (status not draft), `NOT_CURRENT`, `TEST_CASE_ARCHIVED`.
4. **Insert the review first.**
5. Run the conditional status update `WHERE status = draft`. Zero rows returns `ALREADY_REVIEWED`.
6. Write the `test_case_version.reviewed` audit event.
7. Commit (the deferred trigger checks run here).
8. Unique violations on `test_case_version_id` (field-level, and the composite with project) both return `ALREADY_REVIEWED`.
9. Return 201.

In a parallel race the loser blocks on the FOR UPDATE lock, then sees `approved` and gets `ALREADY_REVIEWED` (FR-REV-011).

### 3.6 Audit (P0 write)
There is no write route (FR-AUD-004). `AuditWriter` is the only insert path; its unit test rejects unknown actions.

### 3.7 Sequence diagrams

```mermaid
sequenceDiagram
  autonumber
  participant W as Web
  participant C as CsrfGuard
  participant S as SessionGuard
  participant A as AuthController/Service
  participant DB as Postgres
  W->>C: POST /api/auth/register (X-Requested-With)
  C->>S: header ok
  S->>A: @Public, skip
  A->>A: Zod: email normalize, WEAK_PASSWORD, displayName
  A->>DB: insert users (argon2id hash)
  alt email unique violation
    A-->>W: 409 EMAIL_TAKEN
  else ok
    A-->>W: 201 user + Set-Cookie st_session (8h, httpOnly, Lax)
  end
  W->>A: POST /api/auth/login
  A->>DB: find user by normalized email
  alt unknown or bad password
    A-->>W: 401 BAD_CREDENTIALS
  else
    A-->>W: 200 user + Set-Cookie
  end
  W->>S: GET /api/auth/me (cookie)
  S->>S: verify signature + exp, else 401
  S->>A: ctx.userId
  A-->>W: 200 me
```

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (J2 form)
  participant G as Guards (CSRF, Session, ProjectAccess)
  participant P as ZodPipe
  participant R as RequirementsService
  participant Repo as Repositories
  participant AW as AuditWriter
  participant DB as Postgres
  W->>W: RHF + shared createRequirementSchema
  W->>G: POST /projects/:pid/requirements
  G->>DB: UUID check, resolve project, membership, can(REQUIREMENT_CREATE)
  G-->>W: 401 / 403 NOT_MEMBER / 403 FORBIDDEN_ROLE / 404
  G->>P: ctx attached
  P-->>W: 400 VALIDATION_FAILED + errors[]
  P->>R: create(ctx, dto)
  R->>R: titleKey, codes AC-01..n
  R->>DB: BEGIN
  R->>Repo: lockProjectForShare
  Repo-->>R: archived? -> 409 PROJECT_ARCHIVED
  R->>Repo: insert requirement, version 1, criteria
  R->>AW: record requirement.created
  R->>DB: COMMIT
  alt (project_id,title_key) unique violation
    R-->>W: 409 DUPLICATE_TITLE
  else
    R-->>W: 201 detail
    W->>W: invalidate ['requirements', pid], navigate to detail
  end
```

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (J1 list)
  participant G as Guards
  participant Q as RequirementsQueryService
  participant DB as Postgres
  W->>W: read filters from URL (search, status, hasStaleTests, page)
  W->>G: GET /projects/:pid/requirements?...
  G->>DB: resolve project, membership, can(REQUIREMENT_READ)
  G-->>W: 401 / 403 NOT_MEMBER / 404
  G->>Q: ctx.projectId + validated query
  Q-->>W: 400 INVALID_PAGE_SIZE if pageSize>100
  Q->>Q: titleKey + escapeLike(search)
  Q->>DB: count + page select scoped by ctx.projectId, ORDER BY updated_at desc, id desc
  Q-->>W: 200 {items, page, pageSize, total}
  W->>W: render table (>=768px) or cards; empty state if total=0
```

```mermaid
sequenceDiagram
  autonumber
  participant W as Web (J3 review panel)
  participant G as Guards
  participant V as ReviewsService
  participant DB as Postgres
  W->>G: POST /test-case-versions/:id/reviews {decision: approved}
  G->>DB: resolve project via version, membership, can(REVIEW_CREATE)
  G-->>W: 403 FORBIDDEN_ROLE (QA, Owner-only) / NOT_MEMBER / 401
  G->>V: validated body
  V->>DB: BEGIN; project FOR SHARE (PROJECT_ARCHIVED)
  V->>DB: test_case FOR UPDATE via version
  V->>V: SELF_REVIEW -> ALREADY_REVIEWED -> NOT_CURRENT -> TEST_CASE_ARCHIVED
  V->>DB: INSERT review
  V->>DB: UPDATE version SET status WHERE status=draft (0 rows -> ALREADY_REVIEWED)
  V->>DB: INSERT audit_event
  V->>DB: COMMIT (deferred review_status_consistent)
  V-->>W: 201 {review, versionStatus}
  W->>W: show status only now; invalidate version, testCase, testCases, reviews, dashboard
```

---

## 4. P1 and P2 modules

**Impact diff and flags (P1; FR-IMP-001..017)**
- **`CriteriaDiff` (pure):** compares old and new criteria by code. Result per criterion is `added`, `removed`, or `reworded` (exact text inequality after trim).
- **`ImpactDiffService.apply`** runs inside the edit transaction. It selects the current versions of active test cases that link the requirement. Criterion-level links flag when the link's code was removed or reworded. Whole-requirement links flag on any change. If nothing changed it returns `NO_CRITERIA_CHANGE`. It merges into an existing open flag with the conditional update and one P2002 retry (ERD §14 G4), writes `impact_flag.opened` or `.merged`, and returns `flaggedCount`.
- **Resolve (row 37):** (1) lock the project FOR SHARE, then the requirement FOR SHARE (for every decision, so the lock order matches a requirement edit that merges into the same flag; the earlier order, flag first, deadlocks against it; amended 2026-12-07, P1 plan C-2); (2) conditional update where `status = 'open'`, else `ALREADY_RESOLVED`; (3) `still_valid` advances the `linkedAt` of the flagged version's links to that requirement; (4) `obsolete` archives the test case; (4) every side effect writes an audit event. Version statuses never change (FR-IMP-016).
- The list (row 35) adds the `decision` filter (PERM-S1). The ERD §12 stale predicates back `hasStaleTests` and `stale`.

**Dashboard (P1; FR-DSH-001..008):** one service method runs the ERD §12 queries in parallel inside one `REPEATABLE READ`, read-only transaction (so all figures come from one snapshot; at `READ COMMITTED` each statement would see its own; amended 2026-12-07, P1 plan C-13), with no cache. Response: `{requirementsByStatus, pendingReviews, staleTests, failedJobs: {count7d, latest[5]}, uncoveredCriteria, noEligibleReviewer, draftsWithoutEligibleReviewer}`.

**Archive and restore (P1):** conditional updates on status or lifecycle, plus `statusBeforeArchive`. The archived-state checks in the services already exist from P0.

**AI jobs (P2; FR-AI-*)**
- **Lifecycle:** `queued`, then `processing`, then `completed` or `failed`. `active_marker` is cleared on any terminal state. A unique violation returns `JOB_ALREADY_ACTIVE`.
- **Request (rows 38-39):** validate and check the version (generation needs the current version, else `NOT_CURRENT`); insert the job and its audit event in one transaction; enqueue; return 202 within 500 ms.
- **`LlmProvider`** takes a prompt and a JSON schema and returns validated JSON or a typed error. Implementations: `MockProvider` (deterministic from the criteria, with injectable delay and failure for tests) and `OpenAiCompatibleProvider` (`/chat/completions` with a strict JSON schema, or plain JSON mode by configuration, 60 s abort, configured for Groq from `LLM_BASE_URL`, `LLM_MODEL`, `LLM_API_KEY`). `LLM_PROVIDER` selects the provider; with no key the mock is used (FR-AI-016).
- Requirement text is wrapped in delimited untrusted-data blocks. Only requirement text and criteria are sent (IR-LLM-005).
- **Runner abstraction `JobRunner.enqueue(jobId)`:** an in-process runner first (P2a), then a BullMQ runner (P2b). Postgres stays the source of truth (NFR-REL-004).

**Worker:** a separate entry point (`worker.ts`) boots a Nest application context with no HTTP. Per attempt: (1) mark the job `processing`; (2) call the provider; (3) validate with Zod (`INVALID_OUTPUT`) and drop unknown codes; (4) open a transaction that re-checks the project and requirement are not archived (`TARGET_ARCHIVED`), locks the requirement FOR SHARE and fails with `NOT_CURRENT` if the target is no longer current, inserts the drafts (`source ai`, `createdBy = requester`, `aiJobId`) with links, and completes the job with its audit event. Claiming a job increments `attempts`; a retryable failure re-queues it with delays of 2 s then 4 s, up to 3 attempts. Retried: timeouts, network errors, HTTP 408, 429 and 5xx, invalid output and unexpected worker errors. Not retried: other HTTP 4xx, `NO_VALID_CRITERIA`, `TARGET_ARCHIVED`, `NOT_CURRENT`. After a restart, interrupted jobs are re-queued, or failed if that was their last attempt; the final failure stores a sanitized `errorMessage` and writes the audit event. The web polls every 2 s, then every 5 s after 30 s, and renders output as text only.

---

## 5. Web app design

**Stack additions (flagged, G-18):** React Router v6 for routing and Vitest with Testing Library for unit tests. Everything else follows SRS §2.5.

**Route map**

| Path | Page | Tier |
|---|---|---|
| /login, /register | Auth pages | P0 |
| /projects | Project list and create dialog | P0 |
| /projects/:pid | Redirect to requirements | P0 |
| /projects/:pid/requirements | **J1 list** | P0 |
| /projects/:pid/requirements/new | **J2 form** | P0 |
| /projects/:pid/requirements/:rid | **J1 detail** (tabs: Criteria, History, Linked tests) | P0 |
| /projects/:pid/requirements/:rid/edit | Edit form | P0 |
| /projects/:pid/test-cases | Test-case list | P0 |
| /projects/:pid/test-cases/new, /:tcid, /:tcid/edit | Form, detail with version picker | P0 |
| /projects/:pid/reviews | **J3 queue** (`status=draft`, `lifecycle=active`) | P0 |
| /projects/:pid/test-cases/:tcid/versions/:vid/review | **J3 review screen** | P0 |
| /projects/:pid/members | Members | P0 |
| /projects/:pid/dashboard, /flags, /audit | Dashboard, flags (with a "Needs update" tab), audit | P1 |
| /projects/:pid/ai-jobs, plus panels on requirement detail | AI | P2 |

By-id pages check that the fetched entity's `projectId` matches `:pid`; on a mismatch the page shows a not-found screen.

**Navigation by role:** the project shell loads `['project', pid]`, which includes `myRoles`. A sidebar (bottom tab bar on narrow screens) is filtered by `can(myRoles, action)` (IR-UI-007). "New requirement" needs REQUIREMENT_CREATE; "New test case" needs TEST_CASE_CREATE; the Reviews nav item and review panel need REVIEW_CREATE; member management needs MEMBER_ADD. These checks are cosmetic; the server decides.

**Component hierarchy**
- **J1 list:** `ProjectLayout`, `RequirementsPage`, `RequirementFilters` (debounced SearchInput 300 ms, StatusSelect, StaleToggle, all in URL params), `DataView` (loading, empty, error), `ResponsiveList` (`RequirementTable` at 768 px and above, `RequirementCardList` below), `Pagination`.
- **J1 detail:** `RequirementDetailPage`, `RequirementHeader` (title, StatusBadge, version, actions), `CriteriaList` (code and text), `VersionHistory` (paged), `LinkedTestCases` (`ResponsiveList` with stale and archived badges).
- **J2 form:** `RequirementFormPage`, `RequirementForm` with `TextField` title, `TextArea` statement, `CriteriaFieldArray` (rows with add and remove; edit mode shows a read-only code chip), `FormErrorSummary`, `SubmitButton`.
- **J3:** `ReviewQueuePage` (the `TestCaseList` filtered to drafts), `ReviewPage`, `TestCaseVersionView` (steps, expected result, links, source and author badges), `ReviewPanel` (approve or reject radio group, Feedback text area required when reject is selected, submit), `ReviewHistory`.

**Data fetching (TanStack Query)**
- One `apiClient` uses fetch with `credentials: 'include'`, always sends `X-Requested-With`, and sends JSON. It throws `ApiError {status, code, message, errors}`. On 401 it clears `['me']` and redirects to `/login?next=`.
- A key factory lives in `api/keys.ts`. Lists use `placeholderData: keepPreviousData`.

| Mutation | Invalidate |
|---|---|
| create or edit requirement | `['requirements', pid]`, `['requirement', rid]` (and children), `['testCases', pid]` (P1 flags), `['dashboard', pid]` |
| activate | `['requirements', pid]`, `['requirement', rid]` |
| create or edit test case | `['testCases', pid]`, `['testCase', tcid]`, `['requirement', *, 'testCases']`, `['dashboard', pid]` |
| review | `['testCaseVersion', vid]`, `['reviews', vid]`, `['testCase', tcid]`, `['testCases', pid]`, `['dashboard', pid]` |
| member change | `['members', pid]`, `['project', pid]`, `['projects']` |

**No optimistic updates anywhere** (FR-REV-013). Submit buttons show a pending state and stay disabled until the response arrives.

**Forms:** React Hook Form with `zodResolver(sharedSchema)`. Every field has a `<label htmlFor>`, and errors are linked with `aria-describedby` plus `aria-invalid`. On a server 400, map `errors[].path` to `setError` for each field. Other codes go to `FormErrorSummary` with the server `message` (IR-UI-004); the summary has `role="alert"` and takes focus. 409 `STALE_EDIT` offers a reload action; 409 `DUPLICATE_TITLE` attaches to the title field.

**Responsive:** `ResponsiveList` takes column definitions and renders a `<table>` at 768 px and above or a `<ul>` of cards below, using a `useMediaQuery` hook so only one view is in the DOM. That keeps Playwright and screen readers unambiguous.

**States:** `DataView` renders a skeleton with `aria-busy` while loading; `EmptyState` gives a message and an optional role-gated create button; `ErrorState` shows the server message and a Retry button; 403 `NOT_MEMBER` and 404 have dedicated full-page states.

**Accessibility (IR-UI-005/006, NFR-USA-001/002):** semantic landmarks, a skip link, a visible `focus-visible` ring, native controls first, a live region announcing list result counts, focus moves to the page heading on route change and to the error summary on a failed submit, badges carry text and never colour alone, and axe runs in Playwright.

**Shared package usage:** schemas (forms), `can()` and `Action` (navigation), `ERROR_CODES` (UI branching), limits (maxLength and counters), enums and labels, `titleKey` (duplicate-title hint).

---

## 6. Folder layout

```
apps/api/src/
  main.ts  worker.ts(P2)  app.module.ts
  core/        config/ prisma/ logging/ errors/ validation/ pagination/ transaction/
  authz/       decorators/ guards/ resolvers/ request-context/
  auth/        auth.controller auth.service password.service session.service
  audit/       audit.writer audit.controller(P1) audit.repository
  projects/    projects.* members.* membership.repository
  requirements/ requirements.controller requirements.service requirements.query
               requirement.repository criteria-codes
  test-cases/  test-cases.controller test-cases.service test-case.repository link.service
  reviews/     reviews.controller reviews.service review.repository
  impact/(P1)  criteria-diff flag.service flags.controller flag.repository
  dashboard/(P1)
  ai/(P2)      jobs.controller jobs.service providers/{mock,openai-compatible} runners/{in-process,bullmq}
  health/
apps/api/test/  setup/ factories/ e2e/ db/ concurrency/ permissions.e2e-spec.ts
apps/api/prisma/ schema.prisma migrations/ seed.ts

apps/web/src/
  main.tsx  app/{router,providers,layouts}
  api/{client,keys,hooks/{auth,projects,requirements,testCases,reviews,...}}
  features/{auth,projects,members,requirements,test-cases,reviews,dashboard,flags,audit,ai}/
           {pages,components}
  components/ui/{DataView,ResponsiveList,Pagination,FormField,ErrorSummary,Badge,...}
  hooks/  lib/{can,format}  styles/
apps/web/e2e/   j1.spec j2.spec j3.spec auth.spec fixtures/

packages/shared/src/
  index.ts permissions.ts title-key.ts
  enums.ts errors.ts audit-actions.ts limits.ts pagination.ts
  schemas/{auth,project,member,requirement,test-case,review,flag,ai-job,common}.ts
  types/  (z.infer response and request types)
```

**Naming:** files are kebab-case with a role suffix (`*.controller.ts`, `*.service.ts`, `*.repository.ts`, `*.e2e-spec.ts`). React components are PascalCase files; hooks are `useX`. Schemas are `createRequirementSchema` and so on; types are `CreateRequirementInput`. Error codes are UPPER_SNAKE; audit actions are `entity.verb_past`; query keys are arrays starting with the entity name.

---

## 7. Testing plan

| Layer | Tool | Scope | Share |
|---|---|---|---|
| Unit | Jest (shared, api), Vitest (web) | titleKey, schemas, CriteriaDiff, code allocation, flag merge, P2002 and ST001 mapping, `can` snapshot (NFR-MNT-003) | about 30 % |
| Integration | Jest + Supertest on `spectrace_test` | every route and error code; transactions verified by DB queries | about 55 % |
| DB | Jest + raw SQL | triggers, CHECKs, `pg_trigger` and `pg_constraint` presence (ERD §13) | about 5 % |
| E2E | Playwright + axe | J1-J3, login, viewports 375 and 1280 | about 10 % |

- **DB setup:** `globalSetup` runs `prisma migrate deploy` on `TEST_DATABASE_URL`. `beforeEach` runs TRUNCATE (ERD §13). Tests run with `--runInBand`. Factories build data, never the demo seed. No Prisma mocks (NFR-MNT-004).
- **Permission matrix (FR-X-001/010):** `ROUTES` holds 43 entries; a hand-written `EXPECTED[route][persona]` table covers the PERM §6A personas; the fixture is rebuilt per allowed case; deny cells snapshot the row counts of all tables before and after; a discovery test fails on any route that is neither in `ROUTES` nor `health`, or on any unused `Action` (FR-X-009); rows are tagged by tier so P1 and P2 rows are skipped until implemented.
- **IDOR suite:** PERM §6B, plus the J3 cases 1-16 from PERM §6C.
- **Concurrency (NFR-REL-002):** parallel `Promise.all` scenarios, each repeated 20 times with a pool of at least 5: double review, double owner demotion, concurrent identical-title creates, double edit with the same `expectedVersion`. P1 adds double resolve; P2 adds the active job. Each run asserts exactly one winner plus the database invariants. A deterministic **lock-holder harness** opens a raw transaction holding `FOR UPDATE`, fires the request, and asserts it waits and then loses.
- **Trigger tests:** a forbidden UPDATE or DELETE on each guarded table, a lone review insert, a lone status update, and the last-owner backstop. They run in CI on `postgres:16`, which closes TBD-15.
- **Playwright:** runs against the seeded database (`migrate reset` plus seed before the suite). J1: filters, paging, cards at 375 px, keyboard-only, outsider 403 page, rendered rows compared with an API fetch. J2: create, server-side 400 shown with the client bypassed via `page.request`, 409. J3: approve and reject, reload persistence, no carry-over, dashboard count (P1). Axe must report 0 serious or critical issues.
- **Gates (CI on GitHub Actions with a postgres:16 service):** lint and strict `tsc` with 0 errors; all unit, integration and DB suites green; service line coverage of at least 80 % (P1 gate, reported in P0); Playwright on the main branch.

---

## 8. Implementation plan

### 8.1 P0 work packages

| ID | Deliverable | SRS IDs | Depends | Size | Definition of done |
|---|---|---|---|---|---|
| WP0 | Tooling: ESLint, Jest configs, CI with postgres:16, trigger test suite | NFR-MNT-001, NFR-INT-001, TBD-15 | - | M | CI green; trigger suite passes on PG16 |
| WP1 | Shared: enums, ERROR_CODES, AUDIT_ACTIONS, limits, pagination, all P0 Zod schemas | NFR-MNT-002, FR-X-012, §3.4.1 | - | M | Unit tests for every schema edge case; PERMISSIONS snapshot |
| WP2 | API core: config, PrismaService, error filter (P2002 and ST001 maps), Zod pipe, request id and logger, AuditWriter, test harness and factories | IR-API-002/005, NFR-SEC-003, FR-AUD-001/002 | WP0, WP1 | M | Filter tests per mapping; harness truncates between tests |
| WP3 | Auth routes 1-4, CSRF and session guards, argon2id, cookie | FR-AUTH-001..012, 005 | WP2 | M | Supertest for all codes; clock-mocked expiry |
| WP4 | Authorization: decorators, resolver registry, ProjectAccessGuard, UUID-404, discovery test | FR-X-002..009 | WP3 | M | Order-of-checks tests; default-deny test |
| WP5 | Projects and members (5-8, 11-14), last-owner transaction | FR-PRJ-001..012, 017 | WP4 | M | Parallel demotion test; audit per route |
| WP6 | Seed | DR-004/005 | WP5 | M | Seed test asserts counts and fixed ids; refuses in production |
| WP7 | Requirements 15-22 incl. edit with codes, expectedVersion, PROJECT_ARCHIVED | FR-REQ-001..013, 015..020, FR-X-012 | WP5 | L | J2 transaction asserted by DB query; code-never-reused test |
| WP8 | Test cases 25-30 with link validation and copy | FR-TC-001..006, 009..013, 017, FR-X-005 | WP7 | L | Copy, stale-code and foreign-link tests |
| WP9 | Reviews 33-34 | FR-REV-001..009, 011..014 | WP8 | M | PERM §6C cases 1-13 pass |
| WP10 | Web foundation: router, apiClient, auth pages, shell, role nav, UI kit (DataView, ResponsiveList, FormField, ErrorSummary, Pagination), projects and members pages | IR-UI-001..004, 006 | WP3 | L | Component tests; 375 and 1280 px renders |
| WP11 | Web J1 + J2 (list, detail, form, edit) | FR-REQ-012/015, IR-UI-* | WP7, WP10 | L | Playwright J1 (P0 subset), J2 |
| WP12 | Web test cases + J3 queue and review | FR-REV-013, FR-TC-* | WP9, WP10 | L | Playwright J3 (P0 subset) |
| WP13 | Matrix, IDOR and concurrency suites (P0 rows) | FR-X-001, 010, NFR-REL-001/002 | WP9 | M | All P0 cells green; row counts unchanged |
| WP14 | README clean-checkout steps, restart persistence demo | NFR-POR-001/002, NFR-REL-003, IR-OPS-001 | WP11, WP12 | S | Fresh clone works on Windows and one Unix host |

The two developers can work in parallel: the API track is WP2 through WP9; the web track starts with WP10 after WP3, with contract types coming from shared.

### 8.2 P1 and P2

| ID | Deliverable | SRS | Depends | Size |
|---|---|---|---|---|
| P1-1 | Archive and restore (9, 10, 23, 24, 31, 32) | FR-PRJ-015/016, FR-REQ-021..025, FR-TC-015/016, FR-X-011 | P0 | M |
| P1-2 | Impact diff, flags 35-37, stale filters, needs-update tab | FR-IMP-*, FR-REQ-014, FR-TC-007/008 | P0 | L |
| P1-3 | Dashboard 42 and page | FR-DSH-* | P1-2 | M |
| P1-4 | Audit read 43 and page | FR-AUD-005/006 | P0 | S |
| P1-5 | Throttler, CORS, Secure cookie, NO_REVIEWER, creator-Reviewer prompt | FR-AUTH-013/014, NFR-SEC-005/006, FR-PRJ-013/014 | P0 | S |
| P1-6 | OpenAPI completeness and spec lint; perf scripts; coverage gate | IR-API-004, NFR-PERF-*, NFR-MNT-005 | P1-2 | M |
| P1-7 | Accessibility and keyboard pass; **final J1-J3 evidence run** | IR-UI-005, NFR-USA-*, §4.2 | P1-2, P1-3 | M |
| P2-1 | ai_job routes 38-41, MockProvider, in-process runner, worker save (the separate `worker.ts` process arrives with P2-4) | FR-AI-001..016 | P1 | L |
| P2-2 | Web job UI and polling, text-only rendering | FR-AI-018/019 | P2-1 | M |
| P2-3 | OpenAiCompatibleProvider (Groq), model selection | IR-LLM-001..005, TBD-2 | P2-1 | M |
| P2-4 | Redis and BullMQ runner, compose service (**cut**, see section 24) | NFR-REL-004 | P2-1 | M |
| P2-5 | Demo script, wider Playwright | NFR-USA-003 | all | S |

### 8.3 Risks

| Risk | Mitigation |
|---|---|
| Prisma interactive transactions with raw locks (timeouts, pool exhaustion in parallel tests) | Lock helpers in one repository file; pool >= 5 in tests; lock-holder harness |
| Trigger drift, or `db push` used by mistake | Presence test (ERD §13); npm guard already in the scaffold |
| PG16 vs PG19-beta behaviour (TBD-15) | WP0 runs the trigger suite on postgres:16 first |
| argon2 native build on Windows | `@node-rs/argon2` (prebuilt) |
| nestjs-zod or OpenAPI compatibility with Nest 10 and the Zod version | **WP2 outcome:** skipped `nestjs-zod`. A hand-written `ZodValidationPipe` (about 15 lines) is in use with Zod 3. OpenAPI generation is revisited in P1-6 with `zod-to-json-schema`. |
| Flaky concurrency tests | Assert invariants rather than timing; deterministic harness for key races |
| Groq free-tier limits or model retirement | Mock fallback; provider and model recorded per job |
| Two-person capacity | Strict tier gate; cut P2, then project archive |

### 8.4 Contradictions and gaps found in the approved docs (recommended fixes)

| # | Finding | Fix |
|---|---|---|
| G-1 | IR-API-002 body has no field-error slot, but UC-J2 E1 needs "400 with field errors" | Add an optional `errors[{path,message}]` and the generic code `VALIDATION_FAILED` to IR-API-002 |
| G-2 | Activating an archived requirement: FR-REQ-020 says `INVALID_TRANSITION`; PERM §5.5 says `REQUIREMENT_ARCHIVED` | Archived returns `REQUIREMENT_ARCHIVED`; active returns `INVALID_TRANSITION`; amend FR-REQ-020 |
| G-3 | Route 14 must carry `warning: NO_REVIEWER`, but the DELETE success status is unstated and a 204 has no body | 200 with `{warnings}`; note in PERM row 14 |
| G-4 | Routes 3-6 have no `Action`; PERM §4 defines only `@Authorize`/`@Public`; FR-X-009 and NFR-MNT-003 need full mapping | Add an `@Authenticated()` marker; logout is `@Public` but CSRF-checked; the discovery test accepts all three markers |
| G-5 | The health route is a 44th route versus IR-API-001 "exactly 43" | Exclude `/api/health` explicitly in IR-API-001 and the discovery test |
| G-6 | DEF-D1 "access token in cookie" with no session table, so logout cannot revoke | Accept a stateless signed cookie with an 8 h absolute expiry; document the limitation |
| G-7 | FR-REQ-008 says "clients never supply codes", but an edit must identify kept or reworded criteria; "duplicate criterion entries" is undefined | Clients reference existing codes on edit only; unknown code returns `INVALID_REFERENCE`; duplicate means normalized-text equality or a repeated code |
| G-8 | Link copying on edit (DEF-D4) is silent on `linkedAt`, codes removed since, and archived requirements (FR-REQ-025 "new link") | `linkedAt` comes from the locked read (ERD §10); a removed code returns `INVALID_LINK_TARGET`; "new" means a pair absent from the previous version |
| G-9 | Requirement-list sort: PERM-S7 says `createdAt desc, id`; ERD §11 and the schema indexes say `updated_at desc, id desc` | ERD wins; update PERM-S7 |
| G-10 | NFR-AUD-001 says "every state-changing route", but auth routes cannot be audited (`audit_event.project_id` is NOT NULL; no user entity type) | Exempt routes 1-3 in NFR-AUD-001 |
| G-11 | J1 and J3 acceptance (P0 journeys) include P1 items: `hasStaleTests`, keyboard operation (IR-UI-005), dashboard update (FR-DSH-008) | P0 demos use those subsets; the final evidence run is P1-7 |
| G-12 | P0 depends on P1-tagged items: `PROJECT_ARCHIVED` (seeded project C, UC-J2 E6), `STALE_EDIT` (inherent in version allocation), `WEAK_PASSWORD` (register needs a policy) | Implement all three in P0; retag them in the SRS |
| G-13 | Route 20 semantics (which test-case versions count as "linked") are unspecified | Current version of each test case, all lifecycles, with badges |
| G-14 | The pending-review queue (route 25 `status=draft`) differs from the dashboard `pendingReviews` (ERD §12 excludes drafts whose links all point at archived requirements) | Document the difference in the UI tooltip and OpenAPI |
| G-15 | ERD header still says "Part 2 (not yet written)"; SRS §1.4 places the proposal in `docs/`, but it is in the repo root | Editorial fixes |
| G-16 | The review composite unique `(project_id, test_case_version_id)` duplicates the field-level unique on `test_case_version_id` | Harmless; map both to `ALREADY_REVIEWED`; optionally drop the composite later |
| G-17 | Members and projects lists (routes 6, 11) are "list responses" under FR-X-012 | Use the envelope everywhere, including routes 6, 11, 18, 20 and 34 |
| G-18 | A router and a web unit-test runner are not in the approved stack; the SRS lists Jest only | React Router v6 and Vitest; needs team acknowledgement |

---

## 9. Decisions needed from the team

1. Approve the layering rule and the module list (section 1).
2. Accept gap fixes G-1 to G-18 as amendments to the SRS, PERM and ERD (section 8.4). G-2, G-3, G-4, G-5, G-10 and G-12 change documented behaviour, so they matter most.
3. Acknowledge the stack additions (React Router v6, Vitest) (G-18).
4. Approve the P0 work-package order (section 8.1), starting with WP0 (CI plus the PG16 trigger suite).
5. Confirm library choices after the WP2 spike: `@node-rs/argon2`, `nestjs-zod`, `@nestjs/throttler`.


---

## 10. WP2 outcomes (2026-12-06)

Built: config validation, JSON logger with redaction, request id and access log (in `CoreModule`), `DomainError`, the global exception filter and its pure `toErrorResponse` mapper, `ZodValidationPipe`, `PrismaService` with the shared transaction settings, `AuditWriter`, test app helpers and data factories. 107 API tests pass on PostgreSQL 16.16.

Decisions forced by what Prisma and Postgres actually report (verified against a real database):
1. **Raw-query unique violations carry no constraint name.** Prisma reports only `Key (col_a, col_b)=(values) already exists.` The mapper reads the column list from that text and never forwards the values.
2. **A failure at COMMIT arrives without its SQLSTATE** (an unknown-request error with only the message). Every trigger message therefore starts with `ST001:`, and the backstop detector checks the code or that prefix. Migration `0003` was edited in place for this.
3. **Request-id and access-log middleware live in `CoreModule`,** so any app composed from core gets them.
4. **Unmapped unique violations are server faults,** not 409s, so a new constraint cannot silently return the wrong status.

## 11. WP3 outcomes (2026-12-06)

Built: auth routes 1-4, argon2id password hashing (`@node-rs/argon2`), a stateless signed session cookie (`v1.<payload>.<signature>`, HMAC-SHA256, 8 h absolute expiry, user id only), global `CsrfGuard` then `SessionGuard`, and the `@Public` and `@Authenticated` markers. 161 API tests pass on PostgreSQL 16.16.

Behaviour worth knowing:
1. **Guard order is CSRF, then session.** A forged mutating request with no header gets 403, not 401. Public mutating routes (register, login, logout) still require the header.
2. **Unknown email and wrong password are indistinguishable** in body and in time: an unknown email still runs a dummy argon2 verify.
3. **Duplicate registration is mapped by the global filter,** not by service code: the unique violation on `users.email` becomes 409 `EMAIL_TAKEN`, and two parallel registrations produce exactly one 201.
4. **Logout cannot revoke a copied token** (SDD gap G-6). A test documents this limitation so a future change to it is deliberate.
5. **`SessionGuard` does not query the database;** only `GET /me` and the project guard (WP4) load the user or membership.
6. **The clock is an injectable provider (`CLOCK`),** so expiry is tested at exactly 8 hours without waiting.

## 12. WP4 outcomes (2026-12-07)

Built: the `@Authorize(action, {resource, param})` decorator (action may be a selector function), `ResourceResolver` (one indexed select per resource kind), `ProjectAccessGuard` as the third global guard, the `@Ctx()` decorator, and a route-discovery helper for tests. 268 API tests pass on PostgreSQL 16.16.

Behaviour worth knowing:
1. **Check order in the guard:** public or authenticated marker, else the authorize metadata (a route with none is denied 403 `FORBIDDEN_ROLE` and logged), then UUID format (404 before any query), then project lookup (404), then membership (403 `NOT_MEMBER`), then `can(roles, action)` (403 `FORBIDDEN_ROLE`).
2. **Roles come from the database on every request.** Tests prove that losing or gaining a role, or being removed from the project, takes effect on the next request with the same cookie.
3. **Route 14's action selector works:** removing yourself is `MEMBER_LEAVE` (any member), removing someone else is `MEMBER_REMOVE` (Owner only).
4. **Persona matrix (103 tests):** 12 probe routes covering every resource kind, each tried as Owner, Requirements Engineer, QA, Reviewer, Owner+Reviewer, an outsider and an anonymous caller. Expectations are hand-written and independent of the shared `PERMISSIONS`. The real P0 routes will be added to this style of test in WP13.
5. **Route classification test:** every route must carry exactly one marker, and the set of public routes is a reviewed allowlist (health, register, login, logout).
6. **Test harness hardening:** the test database connection sets `lock_timeout = 10s`, so a leaked lock fails in seconds with a clear message instead of a silent 30-second hook timeout. A killed local test run can leave a stray embedded Postgres process; stop it before rerunning.

## 13. WP5 outcomes (projects and members)

- Routes 5-8 and 11-14 implemented in `apps/api/src/projects/`. Project creation writes the project, the Owner membership and the `project.created` audit event in one transaction; a failing audit write leaves nothing behind (tested).
- Last-owner rule: role changes and removals take `SELECT ... FOR UPDATE` on all memberships of the project (ordered by `user_id`), check that an Owner remains (`LAST_OWNER`), then write. The `membership_has_owner` trigger remains the backstop. Two Owners demoting each other or leaving at once yield one 200 and one 409 (8 rounds each, tested).
- Archived projects reject every write here with `PROJECT_ARCHIVED` (409); the project row is locked `FOR SHARE` so archiving cannot race a write.
- A target who is not a member of the project is 404; a malformed id in the path is 404 (`UuidParamPipe`).
- Self-leave uses the `MEMBER_LEAVE` action; removing others needs `MEMBER_REMOVE` (Owner). Removed members keep their authored rows and audit events.
- Result: 14 suites, 320 tests passing on PostgreSQL 16.16.

## 14. WP6 outcomes (seed)

- `apps/api/src/seed/seed.ts` exports `runSeed(prisma, opts)`; `apps/api/prisma/seed.ts` is the thin runner. Scripts: `npm run db:seed`, `npm run db:reset` (migrate reset, then seed).
- Dataset follows ERD section 15: 6 users (`*@spectrace.test`), projects A, B, C (C archived), 27 requirements (A: 18 active, 5 draft, 2 archived; B: 2), TC1 to TC7 in the states listed there, 3 AI jobs (one failed with `PROVIDER_TIMEOUT`), and 40+ audit events. Ids are `00000000-0000-4000-8000-…`; timestamps are a fixed base plus minutes, so a second run on a clean database gives identical rows (tested).
- The whole seed runs in one transaction and follows the trigger order: draft version, then review, then status change. It refuses `NODE_ENV=production` before touching the database (DR-005). Password comes from `SEED_DEMO_PASSWORD`, falling back to a dev-only constant; hashes are argon2id.
- Result: 15 suites, 329 tests passing on PostgreSQL 16.16.

## 15. WP7 outcomes (requirements)

- Routes 15-22 in `apps/api/src/requirements/` (three controllers, one service). Create writes requirement, v1, criteria `AC-01..` and audit in one transaction; edit claims the version with a conditional `UPDATE ... RETURNING` (stale expectedVersion gives `STALE_EDIT`, archived gives `REQUIREMENT_ARCHIVED`), allocates new criterion numbers from the returned counter so codes are never reused, and rolls everything back on `INVALID_REFERENCE` or `DUPLICATE_TITLE`.
- Parallel edits from the same version: one 201, one 409, counters stay consistent (5 rounds tested). Parallel creates of one title: one 201, one 409.
- Found by test: Prisma's `contains` does not escape `%` and `_`, so list search now passes the term through the shared `escapeLike`.
- Impact flagging is a P1 stub: `flaggedCount` is 0 and `warnings` empty. `hasStaleTests` already reads open flags.
- Result: 16 suites, 356 tests passing on PostgreSQL 16.16.

## 16. WP8 outcomes (test cases)

- Routes 25-30 in `apps/api/src/test-cases/`. Create and edit lock the linked requirements FOR SHARE, scoped to the project (another project's id is `INVALID_LINK_TARGET`, FR-X-005), check each code against the requirement's current version, and stamp `linkedAtRequirementVersion` with the locked current version.
- Edit bumps the parent `test_case` row first (conditional on `expectedVersion` and active lifecycle), then inserts the draft version, so the mirror trigger matches. Omitted `links` are copied from the previous version; a copied code that no longer exists returns 400 naming it; an existing pair to an archived requirement is kept, a new one is `REQUIREMENT_ARCHIVED`.
- Parallel edits from the same version: one 201, one 409, versions stay contiguous (5 rounds tested).
- Result: 17 suites, 379 tests passing on PostgreSQL 16.16.

## 17. WP9 outcomes (reviews)

- Routes 33-34 in `apps/api/src/reviews/`. The review transaction locks the project FOR SHARE and the test case row FOR UPDATE, checks in the fixed order (`SELF_REVIEW`, `ALREADY_REVIEWED`, `NOT_CURRENT`, `TEST_CASE_ARCHIVED`), inserts the review, then runs the conditional status update, then audits.
- `SELF_REVIEW` also covers an AI draft whose generation job was requested by the caller, not only versions they authored.
- Reject without feedback is 400 before any service rule, including for a would-be self-reviewer.
- Two reviewers at once: one 201, one 409 `ALREADY_REVIEWED`, one review row (8 rounds tested). PERM section 6C cases 1-14 and 16 are covered; case 15 belongs to the test-case list tests.
- Result: 18 suites, 395 tests passing on PostgreSQL 16.16.

## 18. WP10 outcomes (web foundation)

- `apps/web` now has React Router v6, TanStack Query, React Hook Form with the shared Zod schemas, and Vitest with Testing Library (`npm run test -w @spectrace/web`, also run in CI). Vite and Vitest alias `@spectrace/shared` to its TypeScript source, because the package builds to CommonJS.
- `api/client.ts` sends credentials and `X-Requested-With` on every call, throws `ApiError {status, code, message, errors}`, and a 401 refetches `/auth/me` so `RequireAuth` sends the user to `/login?next=` (only same-origin paths are honoured after login).
- UI kit: `DataView` (loading, error with Retry, empty), `ResponsiveList` (table from 768 px, cards below, one view in the DOM), `Pagination`, `TextField`/`TextArea` (label, `aria-invalid`, `aria-describedby`), `ErrorSummary` (alert, takes focus), `StatusBadge`, server-error mapper.
- Pages: login, register, projects (list and create), project shell with role-filtered navigation and dedicated 403/404 pages, members (list, add, edit roles, remove or leave, `NO_REVIEWER` warning). Requirements, test cases and reviews are placeholders for WP11 and WP12.
- Result: 28 web tests passing; production build succeeds. Not yet verified: rendering at 375 px and 1280 px in a real browser against a running API (the component tests cover the table and card switch).

## 19. WP11 outcomes (web requirements: J1 and J2)

- Routes: `requirements` (list), `requirements/new`, `requirements/:requirementId` (detail) and `requirements/:requirementId/edit`, in `apps/web/src/pages/Requirement*.tsx`.
- **List:** search (sent 300 ms after the last keystroke), status and "Has stale tests" live in the URL, so a filtered view survives reload and the back button; changing a filter resets the page. A filtered empty result offers "Clear filters". "New requirement" shows only to roles that can create, in an active project.
- **Detail:** header with status and version, Edit and Activate (hidden for roles that cannot, for archived requirements and archived projects), tabs Criteria, History and Linked tests (arrow keys move between tabs), each tab paged from its own route. Stale and archived test cases carry text badges.
- **Form:** one component for create and edit, validated by the shared Zod schemas (create sends criteria without codes; edit sends `code` for kept criteria and none for new ones, plus `expectedVersion` from the loaded detail). Existing codes show as read-only chips. Duplicate criteria are caught before sending. `DUPLICATE_TITLE` lands on the title field, other field errors map by path, and `STALE_EDIT` shows a message with "Load the latest version", which refetches and resets the form.
- After an edit the detail page shows "Saved as version N" and how many linked test cases were flagged; `useEditRequirement` also drops the test-case caches.
- Result: 48 web tests passing (20 new), lint, typecheck and production build clean. Not verified: a real browser against a running API at 375 and 1280 px, and the Playwright J1/J2 runs (those are P1-7).

## 20. WP12 outcomes (web test cases and the J3 review queue)

- Routes: `test-cases` (list), `test-cases/new`, `test-cases/:id` (detail), `test-cases/:id/edit`, `test-cases/:id/review` (redirect), `test-cases/:id/versions/:vid/review` (review screen) and `reviews` (queue), in `apps/web/src/pages/`. The placeholder page is gone.
- **List:** search, status, lifecycle and "Stale only" filters in the URL, same behaviour as the requirements list. The list DTO has no current-version id, so queue rows link to `test-cases/:id/review`, which fetches the test case and redirects to its current version's review screen (no API change).
- **Detail:** steps, expected result, links to the requirement and criterion (with the requirement version they were linked at), a version picker (older versions are read-only and show their own review feedback), and Edit and "Review this version" shown only when the role, the project, the lifecycle and the version state allow it.
- **Form:** steps and requirement links as field arrays. Each link row has a requirement select and a criterion select (whole requirement or one `AC-nn` of its current version). Both selects are controlled, because their options load after the saved value is set; the first version of the edit form lost the saved link for that reason and a test now covers it. A saved criterion code that no longer exists stays visible as "(no longer exists)" so the server's 400 can be understood. `STALE_EDIT` and `DUPLICATE_TITLE` behave as in the requirement form.
- **Review screen (J3):** shows the version and its review history, then a decision radio group and a feedback box (required text when rejecting, checked in the browser first). The screen explains instead of showing the form when the project or test case is archived, the version is not the latest, it was already decided, or the viewer wrote it. Server refusals (`SELF_REVIEW`, `ALREADY_REVIEWED`, `NOT_CURRENT`) are shown as the server's message on the same page, which covers the cases the browser cannot know, such as an AI draft the viewer requested. A version id that belongs to another test case is Not found. After a decision the user returns to the queue with a notice, and the test-case, queue and requirement caches are refreshed.
- Result: 77 web tests passing (29 new), lint, typecheck and production build clean. Not verified: a real browser against a running API at 375 and 1280 px; the Playwright J3 run (P1-7).

## 21. WP13 outcomes (matrix, IDOR and concurrency suites)

- `apps/api/test/permissions/matrix.e2e.spec.ts`: 22 real P0 routes (PERM section 2 rows 7, 8, 11-22, 25-30, 33, 34) against six personas (Owner, Requirements Engineer, QA, Reviewer, Owner+Reviewer, an outsider who is a Reviewer in another project) and an anonymous caller. The expected table is written by hand; one test also checks it against `can()` from `packages/shared`, so a change to either side fails until both agree. The fixture is rebuilt before every case. Every deny cell asserts the exact code (`FORBIDDEN_ROLE` or `NOT_MEMBER`) and that the row count of every table is unchanged; anonymous gets 401 and writes nothing; each mutation without the CSRF header gets `CSRF_HEADER_MISSING`. A coverage test fails if a route with an `@Authorize` marker is missing from the table, and a second one lists the routes that need only a session. Order-of-checks cases from PERM section 2 are included (QA posting an invalid body gets 403 not 400, QA into an archived project gets 403 not 409, a self-reviewer rejecting without feedback gets 400).
- `apps/api/test/permissions/idor.e2e.spec.ts` (PERM 6B): a stranger and a member of another project get 403 `NOT_MEMBER` on every by-id and project route, with no data in the body; writes with another project's ids are refused and change nothing; a role held in one project gives nothing in another; lists are scoped by the path project (including the `requirementId` filter); links to another project's requirement, to a missing one and to a missing criterion code are `INVALID_LINK_TARGET` with identical bodies for the first two and no rows written; malformed ids are 404 on every by-id route; a cookie for a deleted user and a tampered cookie are 401.
- `apps/api/test/concurrency/concurrency.e2e.spec.ts` (NFR-REL-002): 20 rounds each of double review (two reviewers, and one reviewer clicking three times), two owners demoting each other, two owners removing each other, identical requirement titles (different case and spacing), two edits from the same requirement version (codes never reused), two edits from the same test-case version, and a review racing an edit (an approval never lands on the new draft). Every round asserts exactly one winner and the database invariants. Two lock-holder tests hold `FOR UPDATE` on the test-case row in a raw transaction: the review request is shown to wait, then loses with `ALREADY_REVIEWED` when the holder commits a review, and succeeds when the holder rolls back.
- Finding recorded, not a defect: test-case titles are not unique (only requirement titles are), so two concurrent creates with the same title both succeed; a test now states that.
- Result: 21 suites, 771 API tests passing on PostgreSQL 16.16 (395 before WP13). The new suites take about 110 s of the 148 s run; the 20-round concurrency scenarios dominate.
- Local-run note: the embedded server used on the development machine writes its error log to a pipe. A runner that waits for the tests synchronously cannot drain that pipe, and once enough expected constraint errors have been logged the server blocks on the full pipe and looks like a deadlock. The runner must read the output while the tests run. This does not apply to a Docker or CI database.

## 22. WP14 outcomes (README and restart demo)

- `README.md` now has the clean-checkout steps for Windows (PowerShell) and macOS/Linux, the start commands for the API and web app, the six demo accounts with their roles, a four-step demo script for J1-J3, the restart persistence demo (stop the API, `docker compose restart postgres`, restart, the data is still there), the test commands and how to create the test database.
- Not verified: the Docker steps themselves were not run, because Docker is not installed on the development machine. The same migrations, seed and API suites were run against an embedded PostgreSQL 16.16 instead. A fresh-clone run on one Windows and one Unix host (the WP14 acceptance check) is still to do.

## 23. P1 outcomes

Delivered per `docs/P1_PLAN.md`; the evidence and its gaps are in `docs/P1_EVIDENCE.md`.

- **Routes:** 11 added (rows 9, 10, 23, 24, 31, 32, 35, 36, 37, 42, 43), so 39 of the 43 contract routes exist. Rows 38-41 are P2.
- **Archive and restore** for projects, requirements and test cases return 200 with the entity. Project archive does not require an active project, so it answers `ALREADY_ARCHIVED`. Requirement archive keeps the previous status in the row and restore puts it back.
- **Impact diff:** an edit that changes criteria flags the current version of each active test case that links to a changed criterion (a whole-requirement link sees every change). An open flag for the same test case and requirement is merged, not duplicated. A statement-only or reorder edit returns the `NO_CRITERIA_CHANGE` warning. Migration 0004 makes a resolved flag final, forbids deleting flags and lets `to_requirement_version` only move up.
- **Resolve:** `still_valid` advances links, `needs_update` closes the flag only, `obsolete` archives the test case. `expectedToVersion` is required and a mismatch is `STALE_EDIT`. Lock order is project, requirement, flag, test case.
- **Dashboard** reads one REPEATABLE READ, read-only snapshot. **Audit read** lists events newest first with entity filters.
- **Security:** register and login are limited to 10 per minute per client address (in-memory, written by hand, 429 `RATE_LIMITED`); CORS is explicit; the cookie must be Secure in production.
- **Contracts:** every response type is inferred from a Zod schema in `packages/shared/src/schemas/responses.ts`. `docs/openapi.json` is generated from `apps/api/src/openapi/route-docs.ts` and checked for staleness by a test.
- **Quality gates:** coverage gate at 80% of lines on services, repositories and the criteria diff (measured 99.8%); Playwright and axe suite at 1280 and 375 px; a perf script.
- **Web:** flags list and detail with the resolve form, dashboard, audit page, archive and restore buttons, and the creator "Add me as Reviewer" prompt, kept to the spec. The browser run found one real defect: the resolve result vanished when the flag refetched; it is fixed.
- **Result on the development machine:** 36 API suites with 1168 tests, 84 web tests, 78 shared tests, 39 Playwright tests (7 skipped by design). Latency p95 is at most 28 ms at seed scale.
- **Not verified:** GitHub CI (the Redocly lint passed locally with one warning), Docker, other browsers, large data volumes. Known test gaps are listed in the evidence file.

## 24. P2 outcomes

Delivered per `docs/P2_PLAN.md` and `docs/P2_REMAINING_PLAN.md`; the requirement-by-requirement evidence is in `docs/P2_EVIDENCE.md`. Results below come from GitHub Actions run 50296114274 (commit `7de289f`, 2026-12-18); nothing was run on the development machine, which has no database.

- **Routes:** rows 38-41 are implemented, so all 43 contract routes exist. `docs/openapi.json` has 43 operations and passes the staleness test and the Redocly lint.
- **Jobs:** an AI request returns 202 and stores a queued `ai_job`; an in-process runner takes it through `processing` to `completed` or `failed`, with at most three attempts, backoff of 2 s and 4 s, a 60 s provider timeout and a unique active-job marker per version and type. Restart recovery re-queues interrupted jobs. Migration 0005 adds the `ai_job_guard` trigger and the `ai_job_terminal_state` CHECK.
- **Providers:** a mock provider (deterministic, with markers such as `[[mock:error-500]]`) and an OpenAI-compatible adapter. The adapter ran live against Groq (`openai/gpt-oss-20b`, strict `json_schema`) on 2026-12-15; CI uses a local stub and never calls Groq. The provider host and model are stored on every job.
- **Safety:** requirement text goes to the model as delimited data; output is validated with Zod; unknown criterion codes are dropped; generated tests are saved only as drafts with `source = ai`, and the requester cannot review them (`SELF_REVIEW`). The web renders model output as text only.
- **Web:** an AI panel on the requirement page, an AI jobs list and a job page with polling (2 s, then 5 s after 30 s, stopping at a terminal state), shown only to the roles that may use them.
- **Tests:** API 43 suites and 1510 tests with 99.78 % line coverage; Playwright 53 passed and 17 skipped by design, including seven AI journeys, axe on the AI pages at 1280 and 375 px and an AI keyboard path.
- **Performance:** "M7 request AI analysis (202)" p95 8.4 ms against a 500 ms target; the AI list scenarios p95 4.7 ms and 5.2 ms against 300 ms.
- **Deviation, P2-4 cut:** the Redis and BullMQ runner, the separate `worker.ts` process, the Redis Compose service and the sweep were not built. Jobs run in the API process (`AI_RUNNER=in-process`), and PostgreSQL is the only store of job state. This departs from SCOPE section 4, which names Redis. NFR-REL-004 therefore holds by construction (nothing lives in Redis) but has no Redis-loss test. The env schema still accepts `AI_RUNNER=bullmq`, and the app then stops at start with "not built yet". Supported deployment: one job-running process.
- **Open checks:** O-1 (Groq free-tier limits), O-2 (Groq data-retention terms) and O-3 (4-bit run on Kaggle) need the team; until O-2 is read, only invented demo data is sent to Groq.

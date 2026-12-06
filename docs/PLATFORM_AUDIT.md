# SpecTrace AI: Platform (Course Project) Audit

- **Audit date:** 2026-12-06
- **Course:** CSE362c / CSE5531, Fall 2026 (ServiceHub web application)
- **Team:** Hagar Ibrahim Elserwi (238749), Ahmed Yasser Masry (234743)
- **Repository:** https://github.com/12-AY/SpecTrace_AI
- **Source audited:** `SpecTrace_AI_Project_Proposal.docx` (the only source for the platform layer). `SpecTrace_AI_Graduation_Proposal.docx` is cross-referenced only where it affects platform design.
- **Scope of this audit:** the platform (requirements and test-case management plus AI drafting), not the research layer (trust score, benchmark, calibration).

Legend: **[Stated]** is written in the proposal. **[Inferred]** is my deduction from the proposal. **[Missing]** is not defined anywhere and needs a decision.

---

## 0. Decision log (after initial review)

| Topic | Decision |
|---|---|
| C1 review vs flagged tests | Accepted: version review and impact-flag resolution become two separate workflows |
| Permissions (C2) | A permission table will be written next |
| Route scoping (C3) | Defined after the permission table |
| Missing definitions (M1-M4, M8) | Highest priority; worked first, see `PLATFORM_DEFINITIONS.md` |
| Domain and stack approval (R1) | Approved |
| Endpoint inventory, NFRs | Deferred |

---

## 1. Current state of the repository

| Item | Status |
|---|---|
| Source code | None |
| Tracked files | `README.md` (one line) |
| Untracked | Both `.docx` proposals |
| Commits | 2 (`dbfe326` initial, `ddc0116` README refresh) |
| `.gitignore`, `.env.example`, Docker Compose, CI | None |
| Package manifests / monorepo layout | None |
| Tests | None |

**Verdict:** the project is at the proposal stage with zero implementation. Everything below is a design audit, not a code audit.

**Immediate hygiene items**
1. Add a `.gitignore` before the first install (`node_modules`, `.env`, build output, Prisma and Docker volumes). The proposal requires the LLM API key never be committed, so `.env` must be ignored from commit one.
2. Decide whether the `.docx` files live in the repo (suggest a `docs/` folder) or stay out.
3. The README says only "Project repository for SpecTrace AI." It needs the run instructions the course will expect (locally runnable).

---

## 2. Scope summary [Stated]

**Problem:** requirements and test cases are written separately. When a requirement changes, nobody knows which tests are outdated. AI drafts of tests are unreliable until checked.

**Included**
1. Login, project membership, four roles, server-enforced permissions.
2. Requirements: create, view, search, filter, edit (each edit creates an immutable version), archive. Acceptance criteria with IDs (AC-01, AC-02, ...).
3. Test cases: create, view, edit (each edit creates a version), archive. Linked to requirement versions and acceptance criteria.
4. AI: requirement analysis (ambiguity, missing conditions) and draft test-case generation (positive, negative, boundary, exception). Output validated server-side, saved only as drafts.
5. Review: approve or reject a specific test-case version with feedback.
6. Impact analysis: compare old and new requirement versions, flag linked tests "needs review", reviewer records a decision per flag.
7. Audit history and a dashboard (requirement counts, pending reviews, stale tests, failed AI jobs).

**Excluded:** automatic test execution or executable test code, model training, multi-agent, microservices, embeddings/pgvector, Jira/GitHub integration, email notifications.

---

## 3. Findings

Severity: **High** blocks correct implementation or grading evidence. **Medium** causes rework or ambiguity. **Low** polish.

### 3.1 Contradictions and inconsistencies

| # | Sev | Finding | Why it matters | Suggested resolution |
|---|---|---|---|---|
| C1 | High | J3 says a reviewer can act on a test case "flagged needs review", but the validation rule says a review is accepted only if the version is the **current version and in draft status**. A flagged test is usually an *approved* version whose requirement changed. | As written, the reviewer can never resolve the most important case (stale approved tests). The two rules cannot both hold. | Separate two workflows. (a) **Version review** (approve or reject a draft version). (b) **Impact-flag resolution** (a decision on a flag, which does not require a draft). Give each its own endpoint and rule. |
| C2 | High | Roles for J2: "requirements engineer **or owner**" may create requirements. For J3: "**only** Reviewer". The Owner is allowed in one place and not the other, with no permission table anywhere. | Role checks will be implemented ad hoc and differ between endpoints. Graders will probe 403 behaviour. | Write one permission matrix (proposed in section 5) and enforce it in a single guard. |
| C3 | Med | API route shapes are inconsistent. J1 and J2 are project-scoped (`/api/projects/:projectId/requirements`). J3 uses unscoped `GET /api/test-cases` and `/api/test-case-versions/:id/reviews`. | Unscoped list endpoints are the classic cross-project data leak. The "user from another project is rejected" evidence needs a project to check against. | List endpoints always project-scoped. For by-id endpoints, resolve the resource's project server-side and check membership (return 404 vs 403 consistently). |
| C4 | Med | "Requirement has status draft / active / archived" (J1) but nothing defines who changes status, or when a requirement moves draft to active. | The "status" filter and dashboard counts need real transitions. | Define the state machine (section 6.1). |
| C5 | Low | The Excluded list ends with a dangling comma ("...multiple AI agents, microservices,") and the closing note says excluded items "could be added to the final product if it was achievable." | Reads as unfinished and signals open-ended scope to a reviewer. | Fix the sentence. Move "could be added" items to a clearly labelled *stretch / future work* list that is not part of any milestone. |
| C6 | Low | The proposal says flagging uses "explicit links and acceptance-criteria differences only," but also says "the system compares the old and new versions." Comparing what (title, statement, criteria)? | Determines whether editing only the statement flags anything. | Define it (section 6.4). |

### 3.2 Missing definitions (needed before coding)

| # | Sev | Gap |
|---|---|---|
| M1 | High | **Authentication.** Not specified: registration or seeded users, password hashing, session vs JWT, token storage (httpOnly cookie vs localStorage), logout, expiry. "Login" is in J1/J2 but there is no auth design. If cookies are used, CSRF protection is also needed. |
| M2 | High | **Test-case status model.** Statuses mentioned or implied: draft, approved, rejected, "needs review." Not defined as a state machine, and it is unclear whether "needs review" is a status of the version or a separate flag object (see C1). |
| M3 | High | **Impact-flag object.** Fields, lifecycle, and the allowed decisions are not defined (for example: *still valid*, *needs update*, *obsolete*). "A reviewer records a decision for each flag" has no endpoint, no status codes, and no stored data listed. |
| M4 | High | **Link semantics.** Tests link to "requirement versions and acceptance criteria." When a requirement gets v2, does an existing link stay on v1, move to v2, or both? The flagging logic depends entirely on this. |
| M5 | Med | **Membership model.** Can one user hold several roles in one project? Can the same person be QA engineer and reviewer? How are members invited or added (no invite flow is scoped, no email)? Who creates users? |
| M6 | Med | **Separation of duties.** May a reviewer approve a test case they created or generated? The proposal is silent. |
| M7 | Med | **AI analysis output.** "Analysis of a requirement version for ambiguity and missing conditions" has no data model, endpoint, UI, or journey. Generation has a JSON schema requirement but no schema. |
| M8 | Med | **AI job model.** The dashboard needs "failed AI jobs," so jobs must be persisted (in PostgreSQL, not only in Redis). Fields, retry policy, timeout, and what the user sees while queued/processing are undefined. |
| M9 | Med | **LLM provider** is unnamed (only "a provider interface"). Cost, rate limits, and how it is tested are undefined. A mock provider is needed for tests and for demos without a key. |
| M10 | Med | **Audit event catalogue.** "Important changes" is not enumerated, nor are actor, entity, before/after payload, and immutability. |
| M11 | Med | **Dashboard metric definitions.** "Stale tests", "pending reviews", "requirement counts" (by status? total?) need precise definitions and the endpoint. |
| M12 | Low | **Pagination and error contract.** Page/limit parameters, max page size, sort order, response envelope, and a uniform error body are not defined. |
| M13 | Low | **Archive semantics.** Does archiving a requirement hide linked tests, flag them, or block while approved tests exist? Can archived items be restored? |
| M14 | Low | **Search definition.** Keyword search across title only, or statement and criteria too? Case-insensitive? Postgres `ILIKE` vs full-text? (Embeddings are excluded.) |
| M15 | Low | **Concurrency.** Two people editing the same requirement: the proposal covers a stale review (409) but not stale edits. |

### 3.3 Risks

| # | Sev | Risk | Mitigation |
|---|---|---|---|
| R1 | High | **Two approvals are pending and gate the design:** the service domain ("subject to approval") and the stack (React/NestJS/Prisma instead of the HTML/JS/Node baseline). Building before approval risks a forced rewrite. | Confirm both approvals in writing before scaffolding. Keep the proposal's own fallback in mind: "locally runnable, modular JS/TS." |
| R2 | High | **Scope vs. team size.** Two students, a full-stack framework stack, a background job system, an LLM integration, impact analysis, and a Playwright suite, plus a parallel graduation project that depends on this platform. | Build the three journeys first (J1, J2, J3) end to end. AI, impact analysis and BullMQ come after. Treat the dashboard as the last item. |
| R3 | Med | **Prompt injection through requirement text.** Requirement statements go into the LLM prompt, and generated output is stored and rendered. | Treat model output as untrusted: schema-validate (Zod), length-limit, escape on render, never let output choose actions. |
| R4 | Med | **Rendering stored text (XSS).** "Sanitized" input is mentioned for J2, but the rendering side is not. | Escape by default (React does), no `dangerouslySetInnerHTML`, sanitize at input and encode at output. |
| R5 | Med | **Immutability is only an application convention.** Nothing stops an `UPDATE` on a version row. | Never expose update paths for version tables. Consider a DB trigger or revoking UPDATE on those tables, and add a test that proves it. |
| R6 | Med | **Evidence depends on being able to restart the server and inspect the DB.** J2 requires showing persistence after restart and DB queries. | Docker Compose with a named volume. Keep seed data and a short script of verification queries. |
| R7 | Low | **Secrets.** LLM key is env-only. Risk is an accidental commit. | `.gitignore` first, `.env.example` with placeholders, optional secret-scanning pre-commit hook. |

---

## 4. Journey-by-journey audit

### J1 Browse / discover: fairly complete
- **Stated:** list with search, status filter, "has stale tests" filter, paging; detail with text, criteria, version history, linked tests; table on wide screens and cards on narrow; loading, empty, error states; keyboard-only use.
- **Endpoints:** `GET /api/projects/:projectId/requirements?search&status&page` (200), `GET /api/requirements/:id` (200, 403 non-member, 404 missing).
- **Gaps:** the "has stale tests" query param is not in the stated URL; response envelope and page size undefined (M12); search scope undefined (M14); detail endpoint is unscoped (C3); where linked tests and version history come from (same response or separate endpoints) is undefined; "has stale tests" depends on the unresolved flag model (M3).
- **Evidence check:** rendered rows vs DB rows. Needs seed data large enough to show paging.

### J2 Create / submit: well specified
- **Stated checks:** authenticated, role is requirements engineer or owner, title and statement present within limits, at least one criterion, unique criterion IDs, title unique per project, sanitization. One transaction writes requirement, version 1, criteria, audit event. Returns 201.
- **Endpoint:** `POST /api/projects/:projectId/requirements` (201, 400, 409, 403).
- **Gaps:**
  - The numeric length limits are not given.
  - The 400 vs 409 split is not stated explicitly (suggest 400 for validation failures including duplicate criterion IDs, 409 for duplicate title).
  - Case/whitespace rules for title uniqueness are undefined (is "Login" the same as " login "?). Enforce with a DB unique constraint, not only a pre-check, to avoid a race.
  - Criterion ID generation is unspecified: client-supplied or server-assigned (AC-01...)? Server assignment is safer.
  - Initial status of a new requirement is unstated.
  - 401 for an unauthenticated request is not listed.
- **Evidence check:** direct request bypassing browser validation, restart persistence, DB rows for version, criteria and audit.

### J3 Review / update: needs rework before building
- **Stated:** reviewer approves or rejects a version, rejection needs feedback, decision tied to the version, a later edit creates a new draft and the approval does not carry over, UI shows status only after the server confirms.
- **Endpoints:** `GET /api/test-cases` and `POST /api/test-case-versions/:id/reviews` (201, 403, 400, 409). **[Resolved X3/X4: the list route becomes `GET /api/projects/:projectId/test-cases`; review applies to a draft version only, including a new draft created after a flag is resolved `needs_update`; flag decisions use `POST /api/impact-flags/:id/resolve`. See `PLATFORM_PERMISSIONS.md`.]**
- **Gaps:** C1 (contradiction with flagged tests), C3 (unscoped routes), M2 and M3 (status and flag models), M6 (self-review), no 401 listed, no definition of "already reviewed" vs "no longer current" (both 409, so the client cannot tell them apart; add an error code in the body), feedback length limits, whether approval feedback is optional.
- **Evidence check:** QA engineer and cross-project user are rejected, DB rows for version status, review row and audit event, reload shows persistence.

---

## 5. Initial permission matrix (superseded by `PLATFORM_PERMISSIONS.md`)

**[Resolved X2/X10]** A member may hold several roles per project (permissions are the union), any logged-in user can create a project and becomes its Owner, and non-members get 403 `NOT_MEMBER` if the resource exists and 404 if it does not. The table below is the original single-role sketch; the authoritative matrix is in `PLATFORM_PERMISSIONS.md`. `-` means denied (403).

| Action | Owner | Req. Engineer | QA Engineer | Reviewer |
|---|---|---|---|---|
| View requirements, tests, dashboard | Yes | Yes | Yes | Yes |
| Create / edit / archive requirement | Yes | Yes | - | - |
| Create / edit / archive test case | Yes | - | Yes | - |
| Request AI analysis of a requirement | Yes | Yes | Yes | - |
| Request AI test generation | Yes | - | Yes | - |
| Approve / reject test-case version | - | - | - | Yes |
| Resolve an impact flag | - | - | - | Yes |
| Manage members / project settings | Yes | - | - | - |

Note that J3 says only the Reviewer may review (so Owner is excluded). That is kept above, but it means a project must always have at least one Reviewer. A project with none can never approve anything, so project creation should either require one or warn. **[Decided: Owner alone cannot review; Owner + Reviewer may. Not blocked, but the dashboard shows `noEligibleReviewer` and member changes warn `NO_REVIEWER`.]**

---

## 6. Inferred design (starting point, [Inferred] unless noted)

### 6.1 State machines

**Requirement status:** `draft` then `active` then `archived` (restore returns the prior status). Editing creates a new version and does not change status. **[Resolved X9]** Owner or Requirements Engineer moves `draft` to `active` (`POST /api/requirements/:id/activate`).

**Test-case version status:** `draft` then `approved` or `rejected`. Editing creates a new version in `draft`. Prior approval is not carried over [Stated].

**Impact flag:** `open` then `resolved(decision)`. Decisions suggested: `still_valid`, `needs_update`, `obsolete`. `needs_update` should prompt creating a new test-case version.

**AI job:** `queued` then `processing` then `completed` or `failed` [Stated].

### 6.2 Core entities

| Entity | Key fields | Notes |
|---|---|---|
| User | id, email, password hash, name | |
| Project | id, name, owner | |
| Membership | user, project, roles[] | Unique (user, project), at least one role **[Resolved X2]** |
| Requirement | id, project, title, status, current version | Unique (project, normalized title) |
| RequirementVersion | id, requirement, number, statement, created by, created at | Immutable |
| AcceptanceCriterion | id, requirement version, code (AC-01), text | Unique (version, code) |
| TestCase | id, project, title, status (active/archived), current version | |
| TestCaseVersion | id, test case, number, steps, expected result, type (positive/negative/boundary/exception), source (manual/AI), status | Immutable content |
| TestLink | test case version, requirement version, criterion (optional) | Resolves M4 |
| Review | test case version, reviewer, decision, feedback, at | One per version [Stated: 409 if already reviewed] |
| ImpactFlag | test case version, from req version, to req version, status, decision, resolver | |
| AiJob | id, type (analysis/generation), target, status, error, attempts, result ref | Persist in Postgres |
| AuditEvent | id, actor, project, entity type/id, action, payload, at | Append-only |

### 6.3 Endpoint inventory

| Endpoint | In proposal? |
|---|---|
| `GET /api/projects/:projectId/requirements` | Stated (J1) |
| `GET /api/requirements/:id` | Stated (J1) |
| `POST /api/projects/:projectId/requirements` | Stated (J2) |
| `GET /api/test-cases` | Stated (J3); **replaced by `GET /api/projects/:projectId/test-cases`** (X3). Full inventory: `PLATFORM_PERMISSIONS.md` section 2 |
| `POST /api/test-case-versions/:id/reviews` | Stated (J3) |
| Auth: login, logout, current user | Missing |
| Projects: create, list mine, members | Missing |
| Requirement: edit (new version), archive, version history | Missing (core function) |
| Test case: create, edit, archive, link management | Missing (core function) |
| AI: request analysis, request generation, job status | Missing |
| Impact flags: list, resolve | Missing |
| Dashboard summary | Missing |
| Audit log list | Missing |

Only 5 of roughly 25 endpoints are written down. The remainder should be added to the OpenAPI document as they are built, because the proposal says the API will be documented with OpenAPI/Swagger.

### 6.4 Impact-analysis rule (proposed)
When a new requirement version is saved, diff against the previous version by criterion code and text. A test linked (directly or through a criterion) to a changed, added-removed or reworded criterion is flagged. Statement-only changes: either flag all linked tests (conservative) or none. The proposal's "criteria differences only" suggests none, so state this explicitly or a statement-only edit will silently flag nothing.

---

## 7. Non-functional audit

| Area | Stated | Gap |
|---|---|---|
| Responsive UI | Table on wide, cards on narrow | No breakpoints or target devices |
| Accessibility | Labelled fields, accessible errors, keyboard use | No target (e.g. WCAG 2.1 AA) or checking method (axe in Playwright is a cheap option) |
| Security | Server-side role checks, sanitization, key in env | No rate limiting, password policy, CORS config, security headers, CSRF plan |
| Reliability | Transactions for J2 | Transaction expectations for edit, review and flag creation are not stated; the review write plus audit event should also be atomic |
| Observability | Audit history, failed jobs on dashboard | No application logging or request-id plan |
| Testing | Jest, Supertest, Playwright | No coverage target, no test-DB strategy, no mock LLM |
| Operations | Docker Compose for Postgres and Redis | Whether the API and web app also run in Compose is not stated; "locally runnable" implies one command start |
| Data | Prisma migrations | Seed data for demo and evidence is not mentioned |

---

## 8. Test and evidence plan implied by the proposal

| Evidence | Journey | Automatable? |
|---|---|---|
| Screenshots at narrow and wide widths with filter applied | J1 | Playwright screenshots |
| Empty-result state | J1 | Playwright |
| Keyboard-only walkthrough | J1 | Playwright keyboard test, manual check |
| GET 200 / 403 / 404 | J1 | Supertest |
| Rendered rows equal DB rows | J1 | Playwright plus DB query |
| POST 201 / 400 / 409 / 403 | J2 | Supertest |
| Direct request bypasses browser validation | J2 | Supertest |
| Record survives server restart | J2 | Scripted manual check |
| DB rows: version, criteria, audit | J2 | SQL queries or Prisma test |
| Review 201 / 403 / 400 / 409 | J3 | Supertest |
| QA engineer and other-project user rejected | J3 | Supertest |
| Status and dashboard counts update and persist after reload | J3 | Playwright |

---

## 9. Suggested build order

1. **Foundation:** `.gitignore`, monorepo layout, Docker Compose (Postgres), Prisma schema, migrations, seed, auth, membership guard and permission matrix.
2. **J2 then J1:** requirements create (with version 1, criteria, audit in one transaction), then list, search, filter and detail. J2 first so J1 has real data.
3. **Requirement edit and versioning,** plus test-case CRUD and linking.
4. **J3:** review flow, with the status model settled first (C1, M2).
5. **Impact analysis:** diff, flags, flag resolution.
6. **AI module:** provider interface and mock provider, job table, then Redis/BullMQ, then analysis and generation.
7. **Dashboard, audit log view,** accessibility and responsive pass, Playwright suite, README.

This ordering keeps all three graded journeys working early and defers the riskiest, most external dependency (the LLM) until the core is stable.

---

## 10. Decisions needed from the team

1. Confirm approval status of the domain and the React/NestJS/Prisma stack (R1).
2. ~~Single role or multiple roles~~ **Decided: multiple roles (M5).**
3. ~~Can an Owner review~~ **Decided: no; Owner + Reviewer may.**
4. ~~How are flagged tests resolved~~ **Decided: separate flag-resolution endpoint.**
5. Where do links point after a requirement gets a new version (M4)?
6. Session cookies or JWT (M1).
7. Which LLM provider, and is a mock provider acceptable for demo and tests (M9)?
8. ~~Statement-only edit flags tests?~~ **Decided: no, warn only.**
9. Is self-review allowed (M6)?
10. Which parts of the AI scope are firm for the course deliverable vs stretch (R2)?

---

## 11. Cross-reference with the graduation layer

The platform should leave room for the research layer without building it. Cheap provisions: keep `TestCaseVersion.source` (manual/AI), keep the AI job table generic, and allow an optional per-version score and explanation payload to be attached later. Nothing in the course proposal requires the trust score, and the graduation proposal's evaluation (benchmark, calibration) needs labelled correct/mistake data, which review decisions (approve/reject with feedback) can supply if they are stored cleanly. This is a reason to keep reject feedback structured (for example a mistake-type field), though that is optional for the course deliverable.

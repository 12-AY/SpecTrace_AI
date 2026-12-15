# SpecTrace AI: Software Requirements Specification (SRS)

**Version:** 0.5 (draft, 2026-12-06; SDD gap fixes G-1..G-18 applied). **Status:** awaiting team review; TBDs 2-14 and 16 decided 2026-12-06 (TBD-2 provisional: model to be selected). Remaining: TBD-1, 15, 17. Drafted by an Opus agent from the approved design documents; structure follows ISO/IEC/IEEE 29148:2018 and IEEE 830. Where the course proposal disagrees with an approved decision, the approved decision wins and the Source column cites the fix (for example PERM-X3).

---

## 1. Introduction

### 1.1 Purpose
This SRS defines the testable requirements for the SpecTrace AI course platform (CSE362c / CSE5531, Fall 2026). It is the baseline for the implementation, the test suites and the journey evidence (J1-J3). Its readers are the two developers, the course staff and the reviewers.

### 1.2 Scope
SpecTrace AI is a web service for software teams. It covers:
- versioned requirements with stable acceptance criteria;
- test cases linked to those requirements and criteria;
- human review of draft test cases, whether written manually or by AI;
- impact flags raised on approved tests after a requirement changes;
- AI analysis and test generation, saved only as drafts;
- an append-only audit history;
- a project dashboard.

The research layer is out of scope: benchmark, detection signals, trust score and calibration belong to the graduation project. The platform only stores `source` (manual/ai) and the author on each test-case version.

### 1.3 Definitions and acronyms
| Term | Meaning |
|---|---|
| AC / criterion code | Acceptance-criterion identifier `AC-NN`. Server-assigned, stable across versions, never reused |
| Current version | The version whose `version_number` equals the parent's `current_version_number` |
| Draft / Approved / Rejected | Statuses of a test-case version (DEF-D2) |
| Lifecycle | Whether a test case is `active` or `archived` |
| Impact flag | A record that a linked test may no longer match a changed requirement (DEF-D3) |
| Stale | A test case with at least one open flag on any of its versions (ERD §12) |
| Uncovered criterion | A current criterion with no criterion-level link from the current, non-rejected version of an active test case |
| CSRF / IDOR | Cross-site request forgery / insecure direct object reference |
| P0/P1/P2 | Priority tiers from SCOPE §3 |
| T / I / D | Verification by Test, Inspection or Demonstration |

**Source prefixes:** PROP = course proposal (journeys J1-J3); SCOPE = `PLATFORM_SCOPE.md` (F1-F10, O1-O6); PERM = `PLATFORM_PERMISSIONS.md` (R-n roles, rows 1-43, Dn decisions, Xn fixes, Sn scoping); DEF = `PLATFORM_DEFINITIONS.md` (D1-D5, Q1-Q11); ERD = `PLATFORM_ERD.md`; AUD = `PLATFORM_AUDIT.md`. DEF-Dn and PERM-Dn are different numbering schemes: always read the prefix.

### 1.4 References
1. `SpecTrace_AI_Project_Proposal.docx` (course proposal; currently in the repository root, to be moved to `docs/`)
2. `docs/PLATFORM_SCOPE.md` v0.2
3. `docs/PLATFORM_PERMISSIONS.md` v0.2
4. `docs/PLATFORM_DEFINITIONS.md` v0.2
5. `docs/PLATFORM_ERD.md` v1.0
6. `docs/PLATFORM_AUDIT.md` (§7, NFR gaps)
7. ISO/IEC/IEEE 29148:2018; IEEE Std 830-1998; WCAG 2.1

### 1.5 Overview
Section 2 describes the product context. Section 3 holds the specific requirements: functional (3.1), interfaces (3.2), non-functional (3.3), data (3.4) and constraints (3.5). Section 4 gives the traceability skeleton. Section 5 holds use cases, glossary and open issues.

---

## 2. Overall description

### 2.1 Product perspective
A new, self-contained web application with three parts: a React single-page app (`apps/web`), a NestJS REST API (`apps/api`), and PostgreSQL 16 accessed through Prisma. `packages/shared` holds the permission matrix, the title-key function and the Zod schemas. Redis and BullMQ are added with the AI module (P2). The only external dependency is an LLM provider reached from the server through a provider interface; a mock provider ships with the repository.

### 2.2 Product functions (summary)
| ID | Function | Tier |
|---|---|---|
| F1 | Authentication (register, login, logout, me) | P0 (rate limit P1) |
| F2 | Projects and members | P0 (archive/restore P1) |
| F3 | Versioned requirements with criteria | P0 (archive, `STALE_EDIT` P1) |
| F4 | Versioned test cases with links | P0 (archive, `STALE_EDIT` P1) |
| F5 | Review of draft test-case versions | P0 |
| F6 | Impact analysis and flags | P1 |
| F7 | AI analysis and generation jobs | P2 |
| F8 | Audit history | write P0; read P1 |
| F9 | Dashboard | P1 |
| F10 | Non-functional (UI states, OpenAPI, Compose, seed) | basics P0; rest P1 |

### 2.3 User classes
Roles are per project, and a member may hold several (PERM-R-1); permissions are the union.

| Class | Description |
|---|---|
| Unauthenticated visitor | Can only register or log in |
| Owner | Manages the project and members; can do everything a Requirements Engineer or QA Engineer can; cannot review or resolve flags unless also a Reviewer (PERM-R-5) |
| Requirements Engineer | Creates, edits, activates and archives requirements; requests AI analysis |
| QA Engineer | Creates, edits and archives test cases; requests AI analysis and generation |
| Reviewer | Approves or rejects draft test-case versions; resolves impact flags |

Any authenticated user can create a project and becomes its Owner (PERM-R-3, PERM-X10). A non-member has no access to a project.

### 2.4 Operating environment
Desktop and mobile evergreen browsers (versions TBD-5); Node.js LTS (TBD-6); PostgreSQL 16 and, in P2, Redis via Docker Compose; developer machines on Windows, macOS or Linux.

### 2.5 Design and implementation constraints
1. **Approved stack:** React, TypeScript, Vite, Tailwind, TanStack Query, React Hook Form and Zod; NestJS with OpenAPI; PostgreSQL and Prisma; Jest, Supertest and Playwright; Docker Compose. Redis and BullMQ arrive with F7.
2. npm-workspaces monorepo (SCOPE-O5).
3. IDs are UUIDs. Version tables are immutable, except `test_link.linked_at_requirement_version`, which only the flag service updates (PERM-X5).
4. Prisma compatibility: native Prisma constraints plus hand-written CHECK constraints and triggers.
5. The server is the only place where access is enforced; the UI may hide controls but is never relied on for security (PERM §4).
5a. The web app additionally uses React Router v6 and Vitest with Testing Library (acknowledged additions to the approved stack). [G-18]
6. Team of two developers.

### 2.6 Assumptions and dependencies
- Data volume is seed scale: a few thousand rows per table (ERD §12).
- No email service, so no invitations, verification or password reset.
- The session is a stateless signed cookie with an 8-hour absolute expiry; logout clears the cookie but cannot revoke a stolen token, because there is no session table. [G-6]
- The P0 journey demos use the P0 subsets of J1 and J3 acceptance; keyboard operation, `hasStaleTests` and the dashboard update belong to the final evidence run in P1. [G-11]
- The real LLM provider is not chosen (TBD-2); every P0 and P1 feature works without it.
- Milestone dates and supervisor are unknown (TBD-1).

---

## 3. Specific requirements

Tables use **P** for priority and **V** for verification. All error responses use the body in IR-API-002.

### 3.1 Functional requirements

#### 3.1.0 Cross-cutting (FR-X)
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-X-001 | The system shall return, for each of the 43 routes in PERM §2, the status and error code given in that route's persona cell. | P0* | PERM §2 | T: table-driven Supertest |
| FR-X-002 | The system shall apply access checks in the fixed order: CSRF, session, id, membership, role, DTO, then service rules. | P0 | PERM §2 order of checks | T |
| FR-X-003 | The system shall return 404 for a malformed UUID path parameter, never 500. | P0 | PERM §3.3 | T |
| FR-X-004 | The system shall return 403 `NOT_MEMBER` to a non-member when the resource exists, and 404 when it does not. | P0 | PERM-R-8 | T |
| FR-X-005 | The system shall return 400 `INVALID_LINK_TARGET` for a link id in a request body that belongs to another project or is unknown, without revealing which applies. | P0 | PERM §3.4 | T |
| FR-X-006 | The system shall return 400 `INVALID_REFERENCE` for any other foreign or unknown id in a request body. | P0 | PERM §3.4 | T |
| FR-X-007 | The system shall read the caller's roles from the database on every request, never from the cookie. | P0 | PERM-R-2 | T: role removed, retry returns 403 |
| FR-X-008 | The system shall scope every list query by the `projectId` taken from the path through the guard context. | P0 | PERM §3.1 | T + I |
| FR-X-009 | The system shall deny any route that carries none of the markers `@Public`, `@Authenticated` (session only; routes 4-6) or `@Authorize`. [G-4] | P0 | PERM §4 | T: DiscoveryService test |
| FR-X-010 | The system shall leave affected table row counts unchanged after any denied request. | P0 | SCOPE §6 | T: matrix test |
| FR-X-011 | The system shall return 409 `PROJECT_ARCHIVED` for every mutation in an archived project except project restore and project archive (archiving an archived project returns 409 `ALREADY_ARCHIVED`, FR-PRJ-015; amended 2026-12-07, P1 plan C-1). | P0 | PERM §5.4 | T |
| FR-X-012 | The system shall paginate every list response, including routes 6, 11, 18, 20 and 34, as `{ items, page, pageSize, total }`, default `pageSize` 20, maximum 100 (above 100 returns 400 `INVALID_PAGE_SIZE`), stable sort ending in `id`. [G-17] | P0 | SCOPE-O2, PERM-S7 | T |

\*FR-X-001 applies at the tier of each individual route.

#### 3.1.1 F1 Authentication (FR-AUTH)
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-AUTH-001 | The system shall create a user account from an email, a password and a display name of 1-100 characters. | P0 | DEF-Q2, ERD §3 | T |
| FR-AUTH-002 | The system shall trim and lowercase the email before storing or comparing it. | P0 | ERD §3 | T |
| FR-AUTH-003 | The system shall return 409 `EMAIL_TAKEN` when the email is already registered. | P0 | PERM row 1 | T |
| FR-AUTH-004 | The system shall store passwords only as argon2id hashes. | P0 | DEF-D1 | I + T |
| FR-AUTH-005 | The system shall reject a password shorter than 8 or longer than 128 characters, or lacking an uppercase letter, a lowercase letter, a digit and a symbol, with 400 `WEAK_PASSWORD`. | P0 | AUD §7 | T |
| FR-AUTH-006 | The system shall set an httpOnly, SameSite=Lax session cookie on successful login. | P0 | DEF-Q1 | T |
| FR-AUTH-007 | The system shall return 401 `BAD_CREDENTIALS` for an unknown email or wrong password. | P0 | PERM row 2 | T |
| FR-AUTH-008 | The system shall expire a session 8 hours after login, with no refresh token. | P0 | DEF-D1 | T: clock-mocked |
| FR-AUTH-009 | The system shall return 204 from logout whether or not a session exists. | P0 | PERM row 3 | T |
| FR-AUTH-010 | The system shall return the current user from `GET /api/auth/me` for a valid session. | P0 | PERM row 4 | T |
| FR-AUTH-011 | The system shall return 401 for any non-public route called without a valid session. | P0 | PERM-R-8 | T |
| FR-AUTH-012 | The system shall return 403 `CSRF_HEADER_MISSING` for any mutating request without the `X-Requested-With` header. | P0 | DEF-D1, PERM §4 | T |
| FR-AUTH-013 | The system shall limit register requests to 10 per minute per IP address. | P1 | SCOPE-O2 | T |
| FR-AUTH-014 | The system shall limit login requests to 10 per minute per IP address. | P1 | SCOPE-O2 | T |

A rate-limited request returns 429 `RATE_LIMITED` with a `Retry-After` header (decided TBD-8). Seeded demo users exist for every role (ERD §15).

#### 3.1.2 F2 Projects and members (FR-PRJ)
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-PRJ-001 | The system shall let any authenticated user create a project and make the creator its Owner. | P0 | PERM-R-3 | T |
| FR-PRJ-002 | The system shall write the project, the Owner membership and the audit event in one transaction. | P0 | PERM row 5 | T |
| FR-PRJ-003 | The system shall reject a project name outside 1-200 characters with 400. | P0 | ERD §3 | T |
| FR-PRJ-004 | The system shall list only the projects in which the caller holds a membership. | P0 | PERM row 6 | T |
| FR-PRJ-005 | The system shall let the Owner add an existing user, identified by email, with one or more roles. | P0 | PERM-R-4 | T |
| FR-PRJ-006 | The system shall return the same 404 `USER_NOT_FOUND` body for unknown and unavailable emails. | P0 | PERM-S6 | T |
| FR-PRJ-007 | The system shall return 409 `ALREADY_MEMBER` when the user is already a member. | P0 | PERM row 12 | T |
| FR-PRJ-008 | The system shall reject an empty role list with 400 on both add and change. | P0 | PERM rows 12-13 | T |
| FR-PRJ-009 | The system shall store up to four distinct roles per membership and grant the union of their permissions. | P0 | PERM-R-1, ERD §3 | T |
| FR-PRJ-010 | The system shall let a non-Owner member delete only their own membership. | P0 | PERM row 14 | T |
| FR-PRJ-011 | The system shall return 409 `LAST_OWNER` when a change, removal or leave would leave the project with no Owner. | P0 | PERM §5.1 | T |
| FR-PRJ-012 | The system shall keep at least one Owner when two Owners demote each other at the same time. | P0 | PERM §5.1, ERD §10 | T: parallel requests |
| FR-PRJ-013 | The system shall include `warning: NO_REVIEWER` in the response when a membership change leaves the project with no Reviewer. | P1 | PERM §5.2 | T |
| FR-PRJ-014 | The system shall prompt the creator to add themselves as Reviewer on project creation. | P1 | PERM §5.2 | D |
| FR-PRJ-015 | The system shall return 409 `ALREADY_ARCHIVED` when archiving an archived project. | P1 | PERM row 9 | T |
| FR-PRJ-016 | The system shall return 409 `NOT_ARCHIVED` when restoring an active project. | P1 | PERM row 10 | T |
| FR-PRJ-017 | The system shall leave authored versions, reviews and audit events unchanged when a membership is removed. | P0 | PERM §5.8 | T |

#### 3.1.3 F3 Requirements (FR-REQ)
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-REQ-001 | The system shall write the requirement, version 1, its criteria and the audit event in one transaction and return 201. | P0 | PROP J2 | T + DB query |
| FR-REQ-002 | The system shall reject a missing or blank title with 400. | P0 | PROP J2 | T |
| FR-REQ-003 | The system shall reject a missing or blank statement with 400. | P0 | PROP J2 | T |
| FR-REQ-004 | The system shall reject a request with zero criteria with 400. | P0 | PROP J2 | T |
| FR-REQ-005 | The system shall reject duplicate criterion entries within one request with 400, where duplicate means equal text after trim, whitespace collapse and lowercasing, or a repeated code on edit. [G-7] | P0 | PROP J2, PERM row 16 | T |
| FR-REQ-006 | The system shall reject title and statement lengths above the limits in TBD-9 with 400. | P0 | PROP J2 | T |
| FR-REQ-007 | The system shall return 409 `DUPLICATE_TITLE` when the normalized title already exists in the project (trim, collapse whitespace, lowercase), including concurrent creates. | P0 | ERD §6 | T |
| FR-REQ-008 | The system shall assign criterion codes `AC-NN` on the server from a per-requirement counter; clients never create codes. On edit a client may reference an existing code to keep or reword that criterion, and an unknown code returns 400 `INVALID_REFERENCE`. [G-7] | P0 | PERM-S3 | T |
| FR-REQ-009 | The system shall never reissue a criterion code that was removed from a requirement. | P0 | DEF-Q8 | T |
| FR-REQ-010 | The system shall keep the code of each unchanged criterion across versions. | P0 | DEF-D4 | T |
| FR-REQ-011 | The system shall create new requirements with status `draft`. | P0 | ERD §3 | T |
| FR-REQ-012 | The system shall filter the requirement list by a search term matched against the normalized title. | P0 | PROP J1, ERD §6 | T |
| FR-REQ-013 | The system shall filter the requirement list by status (`draft`, `active`, `archived`). | P0 | PROP J1 | T |
| FR-REQ-014 | The system shall filter the requirement list by `hasStaleTests`. | P1 | PROP J1, ERD §12 | T |
| FR-REQ-015 | The system shall return requirement detail with the current text, criteria with codes, version history and linked test cases. | P0 | PROP J1 | T + Playwright |
| FR-REQ-016 | The system shall save each edit as a new immutable version N+1. | P0 | PROP §2 | T |
| FR-REQ-017 | The system shall return 409 `STALE_EDIT` when `expectedVersion` differs from the current version number. | P0 | PERM-D6, ERD §5 | T |
| FR-REQ-018 | The database shall reject every UPDATE and DELETE on `requirement_version`. | P0 | ERD §3 | T: trigger test |
| FR-REQ-019 | The database shall reject every UPDATE and DELETE on `acceptance_criterion`. | P0 | ERD §3 | T: trigger test |
| FR-REQ-020 | The system shall activate only a `draft` requirement; an archived requirement returns 409 `REQUIREMENT_ARCHIVED` and an active one returns 409 `INVALID_TRANSITION`. [G-2] | P0 | PERM row 22, PERM-X9 | T |
| FR-REQ-021 | The system shall return 409 `ALREADY_ARCHIVED` when archiving an archived requirement. | P1 | PERM row 23 | T |
| FR-REQ-022 | The system shall restore an archived requirement to its `statusBeforeArchive`. | P1 | PERM-S4 | T |
| FR-REQ-023 | The system shall return 409 `NOT_ARCHIVED` when restoring a requirement that is not archived. | P1 | PERM row 24 | T |
| FR-REQ-024 | The system shall return 409 `REQUIREMENT_ARCHIVED` for edit, analysis or generation on an archived requirement. | P1 | PERM §5.5 | T |
| FR-REQ-025 | The system shall reject a new link to an archived requirement with 409 `REQUIREMENT_ARCHIVED` (decided TBD-10); a link is new when its (requirement, criterion) pair is absent from the previous test-case version. [G-8] | P1 | PERM §5.5 | T |

#### 3.1.4 F4 Test cases (FR-TC)
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-TC-001 | The system shall create test-case version 1 as `draft` with `source = manual` and the caller as author. | P0 | PERM row 26 | T |
| FR-TC-002 | The system shall validate `steps` as a non-empty array of `{action, expected}`; invalid input returns 400. | P0 | ERD §3 | T |
| FR-TC-003 | The system shall return 400 `INVALID_LINK_TARGET` for a linked criterion code that does not exist in the linked requirement's current version. | P0 | ERD §3 | T |
| FR-TC-004 | The system shall reject duplicate (requirement, criterion) links within one version with 400. | P0 | ERD §3 | T |
| FR-TC-005 | The system shall record on each link the requirement version current at link time. | P0 | DEF-D4 | T |
| FR-TC-006 | The system shall filter the test-case list by the current version's status. | P0 | PERM-S5 | T |
| FR-TC-007 | The system shall filter the test-case list by lifecycle. | P1 | PERM-S5 | T |
| FR-TC-008 | The system shall filter the test-case list by `stale`. | P1 | PERM-S5 | T |
| FR-TC-009 | The system shall filter the test-case list by `requirementId` and by a search term. | P0 | PERM row 25 | T |
| FR-TC-010 | The system shall save each edit as a new version N+1 with status `draft`, whatever the previous status was. | P0 | DEF-D2 | T |
| FR-TC-011 | The system shall copy the previous version's links into a new version unless the request supplies links; copied links take `linkedAtRequirementVersion` from the locked current requirement version, and a copied criterion code that no longer exists returns 400 `INVALID_LINK_TARGET` naming the code. [G-8] | P0 | DEF-D4 | T |
| FR-TC-012 | The system shall change links only by creating a new version. | P0 | PERM §2 | I |
| FR-TC-013 | The database shall allow only one UPDATE on `test_case_version`: `status` from `draft` to `approved` or `rejected`. | P0 | ERD §3 | T: trigger test |
| FR-TC-014 | The system shall return 409 `STALE_EDIT` on a test-case edit with a mismatched `expectedVersion`. | P0 | PERM-D6 | T |
| FR-TC-015 | The system shall return 409 `TEST_CASE_ARCHIVED` on an edit of an archived test case. | P1 | PERM §5.6 | T |
| FR-TC-016 | The system shall return 409 `ALREADY_ARCHIVED` or `NOT_ARCHIVED` on an invalid test-case archive or restore. | P1 | PERM rows 31-32 | T |
| FR-TC-017 | The system shall list the test cases whose current version links the requirement, in any lifecycle, with criterion codes, linked-at version, status, lifecycle and stale flag. [G-13] | P0 | PERM row 20 | T |
| FR-TC-018 | The system shall show a "requirement archived" badge on tests linked to an archived requirement. | P1 | DEF-D4 | D |

#### 3.1.5 F5 Review (FR-REV)
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-REV-001 | The system shall record an approval of the current draft by a Reviewer and return 201. | P0 | PROP J3 | T |
| FR-REV-002 | The system shall write the status change, the review row and the audit event in one transaction. | P0 | ERD §10 | T + DB query |
| FR-REV-003 | The system shall store the feedback text on a rejection. | P0 | PROP J3 | T |
| FR-REV-004 | The system shall return 400, and change nothing, for a rejection without non-blank feedback. | P0 | DEF-Q4 | T |
| FR-REV-005 | The system shall accept an approval with no feedback. | P0 | DEF-Q4 | T |
| FR-REV-006 | The system shall return 403 `FORBIDDEN_ROLE` to a caller without the Reviewer role, including an Owner without it. | P0 | PERM-R-5, PERM-D2 | T |
| FR-REV-007 | The system shall return 403 `SELF_REVIEW` when the reviewer is the version's author; for AI drafts the author is the job requester. | P0 | PERM-R-7, DEF-Q3 | T |
| FR-REV-008 | The system shall return 409 `ALREADY_REVIEWED` for a version that is not `draft`, checked before currency. | P0 | DEF-D2, PERM-X7 | T |
| FR-REV-009 | The system shall return 409 `NOT_CURRENT` for a draft that is not the current version. | P0 | DEF-D2 | T |
| FR-REV-010 | The system shall return 409 `TEST_CASE_ARCHIVED` when reviewing a version of an archived test case. | P1 | PERM row 33 | T |
| FR-REV-011 | The system shall persist exactly one review row when two reviews of one version arrive in parallel. | P0 | PERM §5.3, ERD §3 | T: parallel |
| FR-REV-012 | The system shall never carry an approval to a later version. | P0 | PROP J3 | T |
| FR-REV-013 | The web app shall show a new review status only after the server confirms it, with no optimistic updates. | P0 | PROP J3 | Playwright |
| FR-REV-014 | The system shall list the reviews of a test-case version. | P0 | PERM row 34 | T |

#### 3.1.6 F6 Impact analysis (FR-IMP), all P1
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-IMP-001 | The system shall diff the criteria of the new and previous requirement versions by code and text, inside the edit transaction. | P1 | DEF-D3 | T |
| FR-IMP-002 | The system shall open a flag on the current version of each active test case linked to a removed or reworded criterion code. The current version is flagged whatever its status (draft, approved or rejected; amended 2026-12-07, P1 plan C-15). | P1 | DEF-D3, ERD §12 | T |
| FR-IMP-003 | The system shall open a flag on each test linked to the whole requirement when any criterion is added, removed or reworded. | P1 | DEF-D3 | T |
| FR-IMP-004 | The system shall not flag criterion-level links when the only change is an added criterion. | P1 | DEF-Q7 | T |
| FR-IMP-005 | The system shall create no flags for an edit whose criteria are unchanged. | P1 | DEF-Q5 | T |
| FR-IMP-006 | The system shall include `warnings: ["NO_CRITERIA_CHANGE"]` in the response to an edit whose criteria are unchanged. | P1 | PERM-S2 | T |
| FR-IMP-007 | The system shall include `flaggedCount` in every requirement-edit response. | P1 | PERM-S2 | T |
| FR-IMP-008 | When an open flag exists for a (test-case version, requirement) pair, the system shall update its `toRequirementVersion` and merge `changedCriteria` instead of creating a second flag. | P1 | DEF-D3, ERD §3 | T |
| FR-IMP-009 | The system shall return 403 `FORBIDDEN_ROLE` on flag resolution by a caller without the Reviewer role. | P1 | PERM row 37 | T |
| FR-IMP-010 | The system shall return 400 for a `needs_update` or `obsolete` resolution without a note. | P1 | DEF-D3 | T |
| FR-IMP-011 | The system shall return 409 `ALREADY_RESOLVED` for a flag that is not open. | P1 | PERM row 37 | T |
| FR-IMP-012 | The system shall advance the link's `linkedAtRequirementVersion` to the current version on a `still_valid` resolution. | P1 | PERM-X5 | T |
| FR-IMP-013 | The system shall archive the test case on an `obsolete` resolution. | P1 | DEF-Q6, PERM-X6 | T |
| FR-IMP-014 | The system shall filter flags by `status`, `decision`, `requirementId` and `testCaseId`. | P1 | PERM-S1 | T |
| FR-IMP-015 | The system shall allow resolving flags on archived requirements and archived test cases. | P1 | PERM §5.5-5.6 | T |
| FR-IMP-016 | The system shall never change a test-case version's status during flag creation or resolution. | P1 | DEF-D2, AUD C1 | T |
| FR-IMP-017 | The system shall treat a test case as stale while any of its versions has an open flag. | P1 | ERD §12 | T |

#### 3.1.7 F7 AI features (FR-AI), all P2
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-AI-001 | The system shall return 202 with a job id for an accepted analysis request, on any requirement version. | P2 | DEF-D5, PERM-X8 | T |
| FR-AI-002 | The system shall return 202 with a job id for an accepted generation request. | P2 | PERM row 39 | T |
| FR-AI-003 | The system shall reject a generation `count` outside 1-10 with 400. | P2 | DEF-Q11 | T |
| FR-AI-004 | The system shall return 409 `NOT_CURRENT` for a generation request on a non-current version. | P2 | PERM-X8 | T |
| FR-AI-005 | The system shall return 409 `JOB_ALREADY_ACTIVE` while a queued or processing job exists for the same version and type. | P2 | DEF-D5, ERD §3 | T |
| FR-AI-006 | The worker shall fail the job, saving nothing, when the project or requirement was archived since the request. | P2 | PERM §3.6 | T |
| FR-AI-007 | The worker shall validate provider output against a Zod schema. | P2 | DEF-D5 | T |
| FR-AI-008 | The system shall mark a job `failed` with `INVALID_OUTPUT`, saving nothing, when validation fails. | P2 | DEF-D5 | T |
| FR-AI-009 | The system shall save each generated test as a `draft` version with `source = ai`, the requester as author and the job id. | P2 | DEF-D5, PERM-R-7 | T |
| FR-AI-010 | The system shall drop cited criterion codes that do not exist in the target version. | P2 | DEF-D5 | T |
| FR-AI-011 | The system shall fail a generation job when no valid cited code remains. | P2 | DEF-D5 | T |
| FR-AI-012 | The system shall abort a provider call after 60 seconds. | P2 | DEF-D5 | T: mock delay |
| FR-AI-013 | The system shall retry a failed job up to 3 attempts in total, with exponential backoff. | P2 | DEF-D5 | T |
| FR-AI-014 | The system shall store only sanitized error text, with no raw provider output and no secrets. | P2 | DEF-D5 | T |
| FR-AI-015 | The system shall record the provider and model on each job. | P2 | DEF-D5 | T |
| FR-AI-016 | The system shall select the provider by environment variable and use the mock provider when no key is set, except in production, where a real provider configured without a key shall stop the server from starting (amended 2026-12-10). | P2 | DEF-D5 | T |
| FR-AI-017 | The system shall pass requirement text to the model as delimited untrusted data. | P2 | DEF-D5 | I |
| FR-AI-018 | The web app shall render model output as text only, never as HTML. | P2 | DEF-D5 | T + I |
| FR-AI-019 | The web app shall poll job status until the job reaches `completed` or `failed` (every 2 s, then every 5 s after 30 s; decided TBD-11). | P2 | SCOPE §4 | Vitest (intervals) + Playwright |

#### 3.1.8 F8 Audit history (FR-AUD)
| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-AUD-001 | The system shall write an audit event in the same transaction as each state change of an entity in ERD `audit_entity_type`, including flag side effects and AI job request, completion and failure (claims and retries are logged, not audited). | P0 | SCOPE §7.4 | T |
| FR-AUD-002 | The system shall record actor, entity type, entity id, a dot-notation action from the shared constant list, and data on each event. | P0 | ERD §3 | T |
| FR-AUD-003 | The database shall reject every UPDATE and DELETE on `audit_event`. | P0 | ERD §3 | T: trigger test |
| FR-AUD-004 | The system shall expose no audit write endpoint. | P0 | PERM row 43 | I + T |
| FR-AUD-005 | The system shall list a project's audit events newest first, filterable by entity type and id, and paginated. | P1 | PERM row 43 | T |
| FR-AUD-006 | The web app shall display the audit list read-only. | P1 | SCOPE §3 | D |

#### 3.1.9 F9 Dashboard (FR-DSH), all P1
Every value is computed live with the queries in ERD §12.

| ID | Requirement | P | Source | V |
|---|---|---|---|---|
| FR-DSH-001 | The system shall return requirement counts by status. | P1 | PROP §2 | T |
| FR-DSH-002 | The system shall return the pending-review count as defined in ERD §12; it excludes drafts whose links all point at archived requirements, so it can be lower than the list at route 25 with `status=draft`. [G-14] | P1 | ERD §12 | T |
| FR-DSH-003 | The system shall return the stale-test count: active test cases with at least one open flag; archived test cases are not counted (amended 2026-12-07, P1 plan Q-5). | P1 | ERD §12 | T |
| FR-DSH-004 | The system shall return the count of jobs that failed in the last 7 days, plus the latest 5 with their `errorCode`. | P1 | ERD §12 | T |
| FR-DSH-005 | The system shall return the uncovered-criteria count; whole-requirement links and rejected versions do not count as coverage. | P1 | ERD §12 | T |
| FR-DSH-006 | The system shall return `noEligibleReviewer`, true when no member holds the Reviewer role. | P1 | PERM §5.2 | T |
| FR-DSH-007 | The system shall return `draftsWithoutEligibleReviewer`. | P1 | ERD §12 | T |
| FR-DSH-008 | The system shall reflect a committed review in the next dashboard response. | P1 | PROP J3 | Playwright |

### 3.2 External interface requirements

**User interface**
| ID | Requirement | P | V |
|---|---|---|---|
| IR-UI-001 | List views shall render as a table at or above the breakpoint and as cards below it (breakpoint 768 px, decided TBD-5). | P0 | Playwright at 375 and 1280 px |
| IR-UI-002 | Every data view shall show a loading state while data is pending. | P0 | Playwright |
| IR-UI-003 | Every data view shall show an empty state when there are no results. | P0 | Playwright |
| IR-UI-004 | Every data view shall show an error state that displays the server's error `message`. | P0 | Playwright |
| IR-UI-005 | Search, filters, paging, the detail view and every form shall be operable by keyboard alone. | P1 | Playwright keyboard script |
| IR-UI-006 | Each form field shall have a programmatic label, and each validation error shall be programmatically associated with its field. | P0 | axe + I |
| IR-UI-007 | The web app shall hide controls the caller's roles cannot use, using `can()` from `packages/shared`. | P1 | D |

**REST API**
| ID | Requirement | P | V |
|---|---|---|---|
| IR-API-001 | The API shall implement exactly the 43 routes in PERM §2 as amended by PERM §9 (S1-S8), plus the unauthenticated `GET /api/health`, which is excluded from the 43-route contract and from the permission matrix test. [G-5] | P0 | T: route discovery |
| IR-API-002 | Every error shall return the body `{ statusCode, code, message }`, plus an optional `errors: [{ path, message }]` for field-level validation failures, which use the generic code `VALIDATION_FAILED` (400). [G-1] | P0 | T |
| IR-API-003 | Every list route shall return the envelope in FR-X-012. | P0 | T |
| IR-API-004 | Every route shall appear in the OpenAPI document with request schema, response schemas and error codes. | P1 | I + T: spec lint |
| IR-API-005 | The API shall accept and return JSON only; timestamps shall be ISO 8601 UTC. | P0 | T |

**Database:** PostgreSQL 16 through Prisma migrations; integrity triggers and CHECK constraints in hand-written SQL migrations (ERD §7, §10). Only the API connects to the database (IR-DB-001, P0, I).

**LLM provider:** a server-side `LlmProvider` interface takes a prompt and a JSON schema and returns validated JSON or a typed error. A `MockProvider` ships with the repository. The real provider is an `OpenAiCompatibleProvider` configured by base URL, model name and API key, all read from environment variables; the API key is never returned to the client (IR-LLM-001, P2, T + I).

| ID | Requirement | P | V |
|---|---|---|---|
| IR-LLM-002 | The deployed provider shall be Groq's free tier through the OpenAI-compatible adapter; switching to another OpenAI-compatible service (OpenRouter, Together, Ollama, OpenAI) shall require only configuration changes. | P2 | D + T |
| IR-LLM-003 | The system shall record the provider (the host of the service, or `mock`) and the exact model name on every AI job, so a retired hosted model remains identifiable. | P2 | T |
| IR-LLM-004 | The chosen generation model shall be an open-weight model that Groq serves and that the research environment (Kaggle) can run at 4-bit quantization, so the research layer's calibration describes the same generator the platform deploys. | P2 | I |
| IR-LLM-005 | The system shall send only requirement text and criteria to the provider, never user emails, names or credentials. | P2 | I + T |

**Free-tier constraints (accepted):** rate limits, daily token caps and model retirement apply and can change; free-tier terms on prompt logging must be read before any non-public data is sent; the demo must be able to fall back to the mock provider. The research layer treats a different, larger model as a held-out generator to test whether the trust score transfers across generators.

**Docker Compose:** a root `docker-compose.yml` starts `postgres:16`, plus Redis from P2. Whether the API and web app also run in Compose is TBD-12 (IR-OPS-001, P0, D).

### 3.3 Non-functional requirements
Status: **D** = decided. Rows previously marked **Pr** (proposed) were accepted on 2026-12-06 (TBD-16) and are now **D**.

| ID | Category | Requirement (measurable) | Status | P | V |
|---|---|---|---|---|---|
| NFR-SEC-001 | Security | Enforce every authorization decision on the server; UI checks have no effect on access. | D | P0 | T (matrix) |
| NFR-SEC-002 | Security | Never commit the LLM key or any secret to git. | D | P0 | I + secret scan |
| NFR-SEC-003 | Security | Never include a stack trace or SQL text in error responses; a 500 returns a generic message. | D | P0 | T |
| NFR-SEC-004 | Security | Store all user text as plain text and escape it on render; no HTML rendering of user or model content. | D | P0 | T + I |
| NFR-SEC-005 | Security | Restrict CORS to the configured web origin. | D | P1 | T |
| NFR-SEC-006 | Security | Mark the session cookie `Secure` when served over HTTPS. | D | P1 | I |
| NFR-PERF-001 | Performance | List endpoints (rows 15, 25, 35, 41, 43): p95 <= 300 ms at seed scale on a developer laptop with local Postgres. | D | P1 | T: 200-request load script |
| NFR-PERF-002 | Performance | Dashboard endpoint: p95 <= 500 ms at seed scale. | D | P1 | T |
| NFR-PERF-003 | Performance | Mutation endpoints: p95 <= 500 ms at seed scale, excluding the AI provider. | D | P1 | T |
| NFR-PERF-004 | Performance | AI request endpoints return 202 within 500 ms without waiting for the provider. | D | P2 | T |
| NFR-REL-001 | Reliability | Every multi-row write (create, edit plus diff, review, flag resolve, member change) commits atomically or not at all. | D | P0 | T: fault injection |
| NFR-REL-002 | Reliability | Concurrency races (edit, review, resolve, last owner, active job) resolve through conditional updates or unique constraints with exactly one winner. | D | P0 | T: parallel |
| NFR-REL-003 | Reliability | Committed data survives an API and database restart (named Docker volume). | D | P0 | D: J2 restart |
| NFR-REL-004 | Reliability | AI job state persists in PostgreSQL, so losing Redis loses no job status. | D | P2 | T |
| NFR-USA-001 | Accessibility | Journey pages meet WCAG 2.1 AA. | D | P1 | axe in Playwright: 0 serious or critical |
| NFR-USA-002 | Accessibility | Every interactive element shows a visible focus indicator. | D | P1 | I |
| NFR-USA-003 | Usability | A user whose roles allow J1-J3 can complete each one without documentation, as shown in the demo script. | D | P2 | D |
| NFR-MNT-001 | Maintainability | TypeScript strict mode in every workspace; lint passes with zero errors. | D | P0 | I + CI |
| NFR-MNT-002 | Maintainability | The permission matrix, title key and Zod schemas exist only in `packages/shared`. | D | P0 | I |
| NFR-MNT-003 | Testability | Snapshot test of `PERMISSIONS`; a test fails if any route or `Action` is unmapped. | D | P0 | T |
| NFR-MNT-004 | Testability | Tests run against a real test Postgres, with no database mocks in Supertest. | D | P0 | I |
| NFR-MNT-005 | Testability | Line coverage of API services shall be at least 80 %, enforced in CI (controllers and generated code excluded; decided TBD-13). | D | P1 | CI report |
| NFR-POR-001 | Portability | From a clean checkout, the documented steps (install, compose up, migrate, seed, dev) produce a running app. | D | P0 | D on a fresh clone |
| NFR-POR-002 | Portability | Runs on Windows, macOS and Linux hosts with Docker. | D | P0 | D |
| NFR-INT-001 | Data integrity | Immutability, uniqueness, composite-FK project isolation, open-flag and active-job uniqueness, review atomicity and last-owner backstop are enforced in the database, not only in services. | D | P0 | T: trigger tests on `postgres:16` |
| NFR-INT-002 | Data integrity | Every FK uses ON DELETE RESTRICT; nothing cascades. | D | P0 | I + T |
| NFR-AUD-001 | Auditability | Every state-changing project route produces at least one audit event in the same transaction; auth routes 1-3 are exempt because `audit_event` requires a project. [G-10] | D | P0 | T: per-route assertion |
| NFR-OBS-001 | Observability | Log every unhandled server error with method, route, status and a request id as JSON lines with an `x-request-id` header echoed on every response; passwords, cookies and the LLM key are never logged (decided TBD-14). | D | P1 | I |
| NFR-OBS-002 | Observability | Failed AI jobs are visible to all members through the dashboard and route 41. | D | P2 | T |

### 3.4 Data requirements
The authoritative model is ERD §1-6, with the §16 amendments and the §18 deviations (table `users`, normalisation-backstop CHECK on `title_key`).

Key entities: `users`, `project`, `membership` (roles array); `requirement`, `requirement_version`, `acceptance_criterion` (immutable); `test_case`, `test_case_version` (immutable except the one status transition), `test_link`; `review` (insert-only), `impact_flag`, `ai_job`, `audit_event` (append-only).

| ID | Requirement | P | V |
|---|---|---|---|
| DR-001 | The system shall never hard-delete projects, requirements, versions, criteria, test cases, links, reviews, flags, AI jobs, audit events or users; archive replaces delete. | P0 | T: trigger and RESTRICT tests |
| DR-002 | The only row deletion allowed is a `membership` row, when a member leaves or is removed. | P0 | I |
| DR-003 | Every version, flag, job, link and review row shall carry a `projectId` that a composite FK proves equal to its parent's project. | P0 | T |
| DR-004 | Seed data shall create the users, projects A, B and C, the 25 requirements, TC1-TC7, the AI jobs and about 40 audit events in ERD §15, with fixed UUIDs and timestamps. | P0 | T: seed test |
| DR-005 | The seed shall refuse to run when `NODE_ENV=production`. | P0 | T |

Retention: all history is kept for the life of the database; no retention limit is defined.

#### 3.4.1 Field limits (decided, TBD-9)
| Field | Limit |
|---|---|
| Requirement title | 1-200 characters |
| Requirement statement | 1-5000 characters |
| Acceptance criterion text | 1-1000 characters; at most 30 criteria per requirement version |
| Test-case title | 1-200 characters |
| Test-case steps | at most 50 steps; `action` and `expected` each 1-1000 characters |
| Test-case expected result | 1-2000 characters |
| Review feedback, flag note | 1-2000 characters |
| Project name | 1-200 characters (ERD §3) |
| Display name | 1-100 characters (ERD §3) |

### 3.5 Constraints and out of scope
Constraints are those in 2.5. Out of scope (SCOPE §4): running tests or generating executable test code; model training or fine-tuning, multi-agent AI and microservices; embeddings, pgvector and semantic similarity; Jira or GitHub integrations and email notifications; invitations to unregistered users, email verification, password reset, SSO and refresh tokens; real-time collaboration (only AI jobs are polled); attachments, comments, tags and requirement-to-requirement links; export or import and reporting beyond the dashboard; custom roles; hard deletion; the research layer. "Could be added" items stay out until P2 is finished and the team agrees in writing.

---

## 4. Verification

### 4.1 Traceability matrix (skeleton)
U = unit/service test (Jest). S = Supertest against the test Postgres. P = Playwright. DB = SQL trigger and constraint tests. D = demonstration or inspection.

| Requirement group | U | S | P | DB | D | Acceptance link |
|---|---|---|---|---|---|---|
| FR-X-001..012 | 009 discovery | matrix and IDOR | | | | Cross-cutting |
| FR-AUTH-001..014 | hashing, rate limiter | yes | login flow | | | all |
| FR-PRJ-001..017 | last owner | yes, incl. parallel | | last-owner backstop | 014 | - |
| FR-REQ-001..011 | title key, codes | yes | create form | 018-019 | | J2 |
| FR-REQ-012..015 | | yes | list, filters, detail, widths | | | J1 |
| FR-REQ-016..025 | yes | yes | | yes | | J2 / F6 |
| FR-TC-001..018 | link copy | yes | | 013 | 018 | J3 |
| FR-REV-001..014 | yes | PERM §6C cases 1-16 | review flow, reload | unique review, G2 | | J3 |
| FR-IMP-001..017 | diff engine | yes | flag resolve | open_marker | | - |
| FR-AI-001..019 | schema, mock | yes | job polling | active_marker | | - |
| FR-AUD-001..006 | | per-route | | append-only | 006 | J2, J3 |
| FR-DSH-001..008 | queries | yes | count update | | | J3 |
| IR-UI-* | | | + axe | | yes | J1 |
| IR-API-* | yes | yes | | | OpenAPI | all |
| NFR-* | per row | per row | axe | INT | POR, REL-003 | - |
| DR-001..005 | | yes | | yes | yes | - |

### 4.2 Journey acceptance criteria (from SCOPE §6)
| Journey | Criteria (abridged) | Requirement IDs |
|---|---|---|
| J1 | Search, status and `hasStaleTests` filters return only matching rows; paging works; table at wide widths and cards at narrow; loading, empty and error states; keyboard-only use; detail shows text, codes, history and links; 200 member, 403 `NOT_MEMBER` outsider, 404 unknown id, 401 logged out; rendered rows equal database rows | FR-REQ-012..015, FR-X-004/012, IR-UI-001..005 |
| J2 | 201 with one transaction (requirement, v1, criteria, audit); bad input returns 400 or 409 with browser validation bypassed; 403 for QA and Reviewer; 401 logged out; data survives a restart | FR-REQ-001..011, FR-AUD-001, NFR-REL-003 |
| J3 | Approve or reject the current draft; reject without feedback returns 400; status shown only after server confirmation and survives reload; QA, Owner-only and outsider get 403, logged-out gets 401; `SELF_REVIEW`, `ALREADY_REVIEWED`, `NOT_CURRENT`; no approval carry-over; database rows match; dashboard updates | FR-REV-001..014, FR-DSH-008, FR-TC-010 |
| Cross | Matrix test covers every route and persona; denied requests change no rows | FR-X-001, FR-X-010 |

---

## 5. Appendices

### 5.1 Use cases

**UC-J1 Browse and inspect requirements**
- **Actor:** any project member. **Preconditions:** logged in and a member of project P.
- **Main flow:**
  1. The actor opens P; the system shows a loading state, then the first page of 20 requirements.
  2. The actor enters a search term, selects a status and toggles "has stale tests"; the system returns only matching rows with `total`.
  3. The actor moves between pages.
  4. The actor opens a requirement; the system shows the current statement, criteria with codes, version history and linked test cases.
- **Alternate flows:** A1 no matches, an empty state; A2 narrow viewport, cards instead of a table; A3 keyboard-only use.
- **Error flows:** E1 outsider, 403 `NOT_MEMBER`; E2 unknown or malformed id, 404; E3 expired session, 401 and redirect to login; E4 server error, an error state with the message.
- **Postconditions:** no data changes.

**UC-J2 Create a requirement**
- **Actor:** Requirements Engineer, or Owner, of P. **Preconditions:** logged in; P is active.
- **Main flow:**
  1. The actor opens "New requirement" and enters a title, a statement and one or more criteria.
  2. The client validates with the shared Zod schema.
  3. The system validates again, normalizes the title and assigns AC-01..AC-n.
  4. In one transaction the system inserts the requirement (`draft`), version 1, the criteria and an audit event, and returns 201.
  5. The list refreshes and shows the new row.
- **Alternate flows:** A1 the actor adds or removes criterion rows before submitting.
- **Error flows:** E1 blank title or statement, zero criteria or duplicate criterion entries, 400 with field errors, also when sent directly; E2 duplicate normalized title, 409 `DUPLICATE_TITLE`; E3 QA or Reviewer, 403 `FORBIDDEN_ROLE`; E4 no session, 401; E5 missing CSRF header, 403 `CSRF_HEADER_MISSING`; E6 archived project, 409 `PROJECT_ARCHIVED`.
- **Postconditions:** the requirement, v1, criteria and audit row persist across restarts and are visible in UC-J1.

**UC-J3 Review a draft test-case version**
Review applies to drafts only. Flagged approved tests go through the flag workflow (row 37); a `needs_update` flag leads QA to create a new draft, which then enters this use case (PERM-X4). The list route is project-scoped (PERM-X3).
- **Actor:** a Reviewer of P who is not the version's author. **Preconditions:** the test case is active and its current version is `draft`.
- **Main flow:**
  1. The actor lists pending drafts through `GET /api/projects/:projectId/test-cases?status=draft`.
  2. The actor opens a version, chooses Approve (feedback optional) or Reject (feedback required), and submits.
  3. In one transaction the system inserts the review, sets the status and writes the audit event, and returns 201.
  4. The UI updates after the response; the dashboard pending count drops; the change survives a reload.
- **Alternate flows:** A1 reject with feedback, status `rejected` and feedback stored; A2 the actor is Owner and Reviewer, allowed; A3 the test case is edited later, v N+1 is a draft and the earlier approval does not carry over.
- **Error flows:** E1 reject without feedback, 400; E2 QA or Owner without Reviewer, 403 `FORBIDDEN_ROLE`; E3 outsider, 403 `NOT_MEMBER`; E4 no session, 401; E5 the actor is the author or requested the AI job, 403 `SELF_REVIEW`; E6 already reviewed, 409 `ALREADY_REVIEWED`; E7 not current, 409 `NOT_CURRENT`; E8 archived test case, 409 `TEST_CASE_ARCHIVED`; E9 concurrent review, the loser gets 409.
- **Postconditions:** exactly one review row exists; version status, review row and audit event agree in the database.

### 5.2 Glossary
- **Acceptance criterion:** a testable condition on a requirement, identified by a stable code.
- **Archive:** a reversible soft removal that makes an entity read-only.
- **Author:** the `createdById` of a version; for AI drafts, the job requester.
- **Coverage:** a criterion-level link from the current, non-rejected version of an active test case.
- **Expected version:** the optimistic-concurrency token, equal to `current_version_number`.
- **Flag decision:** `still_valid` (link advanced to the current version), `needs_update` (QA must edit the test), `obsolete` (the test is archived).
- **Mock provider:** a deterministic LLM stand-in for tests and demos.
- **Requirement status:** `draft`, `active` or `archived`.
- **Seed scale:** the dataset in ERD §15.
- **Version:** an immutable snapshot of a requirement or test case.

### 5.3 Open issues and TBDs
| # | Item | Needed by |
|---|---|---|
| TBD-1 | Course milestone dates and supervisor name (SCOPE-O3) | before sprint planning |
| TBD-2 | ~~Real LLM provider~~ **Decided 2026-12-10:** an OpenAI-compatible provider adapter (base URL, model, API key from environment) pointed at **Groq's free tier**, with the model `openai/gpt-oss-20b`. Research runs on **Kaggle**. Still to check: the free-tier limits, Groq's prompt-logging terms and a 4-bit run on Kaggle. See 3.2 | done |
| TBD-3 | ~~Response status for `register`~~ **Decided:** 201 with the user body, and the session cookie is set (user is logged in) | done |
| TBD-4 | ~~`pageSize > 100`~~ **Decided:** reject with 400 `INVALID_PAGE_SIZE` | done |
| TBD-5 | ~~Responsive breakpoint and browsers~~ **Decided:** cards below 768 px; latest 2 versions of Chrome, Edge, Firefox and Safari | done |
| TBD-6 | ~~Node.js version~~ **Decided:** Node 22 LTS (`.nvmrc`, `engines >=22`) | done |
| TBD-7 | ~~Password policy~~ **Decided:** 8-128 characters with upper, lower, digit and symbol; 400 `WEAK_PASSWORD` | done |
| TBD-8 | ~~Rate-limit status~~ **Decided:** 429 `RATE_LIMITED` with `Retry-After` | done |
| TBD-9 | ~~Length limits~~ **Decided:** see 3.4.1 | done |
| TBD-10 | ~~Archived-link error code~~ **Decided:** 409 `REQUIREMENT_ARCHIVED` | done |
| TBD-11 | ~~AI polling interval~~ **Decided:** 2 s, then 5 s after 30 s | done |
| TBD-12 | ~~API and web in Compose~~ **Decided:** Compose runs Postgres only (Redis from P2); api and web run with npm scripts | done |
| TBD-13 | ~~Coverage target~~ **Decided:** 80 % lines on API services, enforced in CI | done |
| TBD-14 | ~~Logging~~ **Decided:** JSON lines plus `x-request-id` | done |
| TBD-15 | ~~Re-run trigger tests on `postgres:16`~~ **Done 2026-12-06:** 30 database integrity tests pass on PostgreSQL 16.16 (local embedded build); CI runs them on the `postgres:16` image | done |
| TBD-16 | ~~Proposed NFR figures~~ **Accepted** as written | done |
| TBD-17 | Proposal wording (J3 unscoped list route, "flagged needs review", "criterion IDs unique") is superseded by PERM-X3, X4 and S3; note this in the milestone evidence | team |

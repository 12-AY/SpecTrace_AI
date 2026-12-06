# SpecTrace AI: Platform Final Scope (v0.2)

Status: **P0/P1/P2 tiering and cut order approved on 2026-12-06.** O2, O5 and O6 are settled; O3 (milestone dates, supervisor) and O4 (LLM provider) remain. Builds on the approved decisions in `PLATFORM_DEFINITIONS.md` (v0.2) and `PLATFORM_PERMISSIONS.md` (v0.2, sections 2-9). The priority tiers in section 3 are my proposal. The course milestone dates are not in the proposal, so the tiers are ordered by dependency, not by calendar.

---

## 1. Goal

A web service where a software team keeps versioned requirements with acceptance criteria, writes test cases linked to them, reviews drafts (manual or AI-generated) before they count as approved, and sees which approved tests need re-checking after a requirement changes.

Users and their per-project roles: Owner, Requirements Engineer, QA Engineer, Reviewer (a member may hold several).

---

## 2. In scope

| # | Capability | Key rules (decided) | Journey |
|---|---|---|---|
| F1 | Auth | Register, login, logout, me; httpOnly cookie, CSRF header on mutations, 401 vs 403 | all |
| F2 | Projects and members | Any user creates a project and becomes Owner; Owner adds existing users by email with roles; last-owner protection; archive/restore | - |
| F3 | Requirements | Create (v1, criteria, audit in one transaction), list with search/status/stale filter/paging, detail, edit = new immutable version with `expectedVersion`, activate, archive/restore; server-assigned stable criterion codes | J1, J2 |
| F4 | Test cases | Create, list, detail, edit = new draft version, links to requirement + criterion code, archive/restore | J3 |
| F5 | Review | Reviewer approves or rejects the current draft; feedback required on reject; no self-review; approval never carries to a new version | J3 |
| F6 | Impact analysis | On requirement edit, diff criteria by code and text; open flags on affected linked tests; Reviewer resolves with `still_valid`, `needs_update`, `obsolete`; statement-only edits warn but do not flag | - |
| F7 | AI features | Requirement analysis and test generation (max 10 drafts) as tracked jobs; schema-validated output saved only as drafts; mock provider; real provider chosen later | - |
| F8 | Audit history | Append-only events for important changes, read-only list per project | - |
| F9 | Dashboard | Requirement counts, pending reviews, stale tests, failed AI jobs, uncovered criteria, `noEligibleReviewer` | - |
| F10 | Non-functional | Responsive (table to cards), accessible forms and keyboard use, loading/empty/error states, OpenAPI docs, Docker Compose, seed data, runs locally | all |

The route-level contract for every capability is the 43-row matrix in `PLATFORM_PERMISSIONS.md` section 2, with the S1-S8 adjustments in section 9.

---

## 3. Priority tiers (proposed)

| Tier | Contents | Why this order |
|---|---|---|
| **P0: graded core** | F1; F2 (create project, add members; archive deferred to P1); F3; F4 (create, list, detail, edit, links; archive deferred to P1); F5; F8 write path (events recorded); F10 basics (seed data, Docker Compose for Postgres, responsive list, error states) | These deliver J1, J2 and J3 end to end, with the evidence the proposal promises |
| **P1: product value** | F6 impact analysis and flags; F9 dashboard; F8 read endpoint and UI; archive/restore across F2-F4; `STALE_EDIT`; S1-S8 items; login rate limit; accessibility pass; OpenAPI completeness | Needs P0 data and the status model; this is what makes it more than CRUD |
| **P2: AI and polish** | F7: job table, mock provider, in-process runner, analysis and generation UI; then Redis/BullMQ; real LLM provider; wider Playwright coverage; README and demo script | Riskiest external dependency, so last; the proposal already says Redis is added when the AI module is built |

Rule: do not start a tier until the tier above passes its tests. If time runs short, cut from P2 first, then from P1 (archive/restore of projects first).

---

## 4. Out of scope

Carried over from the proposal and the decisions so far:
- Running tests or generating executable test code.
- Model training or fine-tuning, multi-agent AI, microservices.
- Embeddings, pgvector, or semantic-similarity matching (flagging uses explicit links and criteria differences only).
- Jira/GitHub integrations and email notifications.
- Invitations to unregistered users, email verification, password reset, SSO, refresh tokens.
- Real-time collaboration or live updates (the UI polls AI jobs only).
- File attachments, comments or threads on requirements, tags, and requirement-to-requirement links.
- Export/import (CSV, PDF, Word) and reporting beyond the dashboard.
- Custom roles or editable permissions.
- Hard deletion of requirements, test cases or audit events (archive only).
- The research layer (benchmark, detection signals, trust score, calibration), which belongs to the graduation project. The platform only keeps `source` (manual/AI) and the author on each test version so the research layer can attach later.

Anything listed in the proposal as "could be added if achievable" stays here until the P2 tier is finished and the team agrees in writing.

---

## 5. Assumptions and constraints

1. Stack approved: React, TypeScript, Vite, Tailwind, TanStack Query, React Hook Form and Zod; NestJS, OpenAPI; PostgreSQL with Prisma; Jest, Supertest, Playwright; Docker Compose. Redis and BullMQ arrive with the AI module.
2. The app must run locally with documented steps; the LLM key lives only in environment variables and never in git.
3. Two developers (Hagar and Ahmed). No supervisor name or milestone dates are recorded yet; add them here when known.
4. IDs are UUIDs; version tables are never updated except the single `linkedAtRequirementVersion` column (flag service only).
5. Pagination default 20, max 100, envelope `{ items, page, pageSize, total }` (S7, to confirm).
6. Error body is always `{ statusCode, code, message }`.

---

## 6. Acceptance criteria per journey

**J1 Browse/discover**
- Requirement list in a project shows only matching rows for a search term, a status filter and `hasStaleTests`; paging works; table at wide width and cards at narrow width.
- Loading, empty and error states exist; search, filters and the detail view work by keyboard only.
- Detail shows text, criteria with codes, version history and linked tests.
- `GET` returns 200 for a member, 403 `NOT_MEMBER` for an outsider, 404 for an unknown id, 401 when logged out.
- Rendered rows match the database rows.

**J2 Create/submit**
- Valid form creates the requirement, version 1, criteria and audit event in one transaction and returns 201; the list refreshes.
- Empty statement, no criterion, duplicate title and duplicate criterion input return 400 or 409 as specified, even when the browser's own validation is bypassed.
- QA and Reviewer get 403; a logged-out request gets 401.
- After a server restart the record, version 1 and audit event are still present and visible in J1.

**J3 Review/update**
- A Reviewer approves or rejects the current draft; reject without feedback returns 400; the UI shows the new status only after the server confirms, and it survives a reload.
- QA, Owner-only, outsider and logged-out callers are rejected (403/403/403/401); self-review returns 403 `SELF_REVIEW`.
- Reviewing a version already reviewed returns 409 `ALREADY_REVIEWED`; reviewing a non-current draft returns 409 `NOT_CURRENT`.
- After editing an approved test, the new version is a draft and the earlier approval does not carry over.
- Version status, review row and audit event match in the database; dashboard counts update.

**Cross-cutting**
- The table-driven permission test covers every route and persona and passes.
- Every deny cell leaves database row counts unchanged.

---

## 7. Definition of done (per feature)

1. Route appears in OpenAPI and in the permission matrix with an `@Authorize` or `@Public` decorator.
2. Server-side validation and typed error codes as in the matrix; UI never relied on for security.
3. Unit or service tests for rules; Supertest cases for every persona; Playwright only for journey flows.
4. Audit event written in the same transaction as the change.
5. Works from a clean checkout using the documented Docker Compose and seed steps.

---

## 8. Open items

| # | Item | Needed by |
|---|---|---|
| O1 | ~~Confirm the P0/P1/P2 tiering and the cut order~~ **Approved 2026-12-06** | Done |
| O2 | ~~Pagination envelope and login rate limit~~ **Decided 2026-12-06:** `{ items, page, pageSize, total }`, default 20, max 100, stable sort ending in `id`; per-IP limit of 10/min on register and login (P1) | Done |
| O3 | Course milestone dates and supervisor name | Before planning sprints |
| O4 | LLM provider (deferred) | Start of P2 |
| O5 | ~~Repo layout~~ **Decided 2026-12-06:** npm workspaces monorepo: `apps/api` (NestJS + Prisma), `apps/web` (Vite React), `packages/shared` (permissions, title key, Zod schemas), `docker-compose.yml` at root | Done |
| O6 | ~~Docs location and `.gitignore`~~ **Decided 2026-12-06:** documents move to `docs/`; `.gitignore` added before any install | Done |

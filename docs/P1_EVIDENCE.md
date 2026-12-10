# P1 evidence

Run on 2026-12-08, Windows 11, Node 24, embedded PostgreSQL 16.16 (not Docker). Nothing here comes from GitHub CI; those jobs are written but have not run.

## Results

| Check | Result |
|---|---|
| Shared unit tests | 78 passing |
| API suites (`npm run test:cov -w @spectrace/api`) | 36 suites, 1168 tests passing; line coverage 99.8% of services, repositories and the criteria diff (gate: 80%) |
| Web component tests | 84 passing |
| Playwright + axe (`npm run e2e -w @spectrace/web`), desktop 1280 px and mobile 375 px | 39 passing, 7 skipped on purpose (mutating specs run on desktop only) |
| axe, WCAG 2.1 A and AA | no serious or critical findings on: requirements list, requirement detail, new requirement with errors shown, review queue, dashboard, flags list, flag detail, audit, members |
| `docs/openapi.json` | 39 operations; a test fails if the committed file differs from a fresh generation; `@redocly/cli@1 lint` reports it valid with one warning (no `license` field) |
| Latency (`npm run perf -w @spectrace/api`, 200 measured requests per scenario, sequential) | every p95 at or under 30 ms against targets of 300 ms (lists), 500 ms (dashboard, mutations) |

Latency detail (ms, p95): lists 16.4 to 17.4, dashboard 17.3, create requirement 17.3, edit requirement with diff 21.2, create test case 17.4, edit test case 16.7, review 15.8, resolve flag 28.1. The p50 of almost every scenario is 15.4 to 15.6 ms. That is the timer resolution of the Windows development machine, so single-digit differences below it are not meaningful. Seed scale only (project A: 25 requirements, 7 test cases); this does not show behaviour with large data.

## Requirement to test

| Requirement | Proved by |
|---|---|
| FR-PRJ-015/016, FR-REQ-021..025, FR-TC-015/016 (archive, restore) | `test/{projects,requirements,test-cases}/archive.e2e.spec.ts`; web `p1.test.tsx`; Playwright `p1-screens.spec.ts` (archive and restore a requirement) |
| FR-X-011 (project archive does not block itself) | `test/projects/archive.e2e.spec.ts` |
| FR-IMP-001..017 (diff, flags, resolve, stale) | `test/impact/{criteria-diff.spec,impact-diff.e2e.spec,flags.e2e.spec,resolve.e2e.spec,stale.e2e.spec}.ts`; `test/db/integrity.spec.ts` (flag guard trigger); races in `test/concurrency/concurrency-p1.e2e.spec.ts` |
| FR-IMP-010 (note rules, resolve UI) | `resolve.e2e.spec.ts`; web `p1.test.tsx`; Playwright `p1-screens.spec.ts` (reviewer resolves a flag) |
| FR-DSH-001..008 | `test/dashboard/dashboard.e2e.spec.ts`; Playwright `p1-screens.spec.ts`, `j3.spec.ts` (pending count drops after a review) |
| FR-AUD-005/006 | `test/audit/audit.e2e.spec.ts`; Playwright `p1-screens.spec.ts` (audit page, axe) |
| FR-AUTH-013/014, NFR-SEC-005/006 | `test/auth/rate-limit.e2e.spec.ts`, `test/core/cors-cookie.e2e.spec.ts`, `test/core/config.spec.ts` |
| FR-PRJ-013/014 (NO_REVIEWER, creator prompt) | `test/projects/members.e2e.spec.ts`; web `p1.test.tsx` |
| Permission rows 9-37, 42, 43 | `test/permissions/matrix.e2e.spec.ts` and `idor.e2e.spec.ts` |
| IR-API-004 (documented responses) | `test/openapi/openapi.spec.ts`; the matrix parses every success body with its published schema |
| NFR-PERF-001..003 | `apps/api/perf/run.ts` results above (`apps/api/perf/results/` is not committed) |
| NFR-MNT-005 | the coverage gate in `apps/api/jest.config.js` |
| IR-UI-001..005, NFR-USA-001/002 | Playwright `j1.spec.ts` (table on desktop, cards on mobile, empty and error states), `keyboard.spec.ts`, axe in every spec |
| J1 | `e2e/j1.spec.ts`; web `requirements.test.tsx` |
| J2 | `e2e/j2.spec.ts` (create, client and server validation, duplicate title, role limits, persists after reload) |
| J3 | `e2e/j3.spec.ts` (queue, no status change before the server answers, reject needs feedback, dashboard count); web `testcases.test.tsx` |

## Known gaps

- Skip link, fixed 2026-12-10: the shell moved focus to main on page load, so the first Tab missed the link. Checked with web component tests and a one-off Chromium run against a faked API. The full Playwright suite, including the updated `keyboard.spec.ts`, then ran against the real API on 2026-12-10: 39 passing, 7 skipped on purpose.
- J3 items not covered in the browser: the SELF_REVIEW message for the owner, and a QA edit after approval producing a draft (both are covered by API tests).
- A keyboard-only run of J2 and J3 was not written; only J1 browsing and the empty-form submit are keyboard-driven.
- Playwright runs Chromium only, on one machine. Firefox, Safari and a real phone were not tried.
- GitHub CI (the `e2e`, `perf` and OpenAPI lint jobs, and the coverage artifact) has not run.  The Redocly lint passed locally but has not run in CI.
- Docker was not used; PostgreSQL ran as the embedded 16.16 server.

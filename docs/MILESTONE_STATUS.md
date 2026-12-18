# Milestone status against the course rules

Checked on 2026-12-17 (updated after the no-database work from the Opus plan) against `docs/Project_Rules_and_Milestones.docx`, at commit `9b31782` on branch `p2-ai-features`. Legend: **DONE** = evidence exists in the repository; **PARTIAL** = built, but evidence or a piece is missing; **MISSING** = nothing in the repository.

What I re-ran today: shared tests (84 passing) and web component tests (98 passing) locally, and the full CI workflow on GitHub (run 50149465872, commit `9b31782`, all three jobs green: API 43 suites / 1510 tests, Playwright 44 passed / 10 skipped, perf p95 at most 17.2 ms; summary in `evidence/quality/ci-run-50149465872.txt`). CI runs on Linux with a PostgreSQL service container, so it is not a Docker Compose run. What I did **not** re-run locally: the API suites and Playwright (no PostgreSQL on this machine).

## Summary

| | Count |
|---|---|
| DONE | 27 |
| PARTIAL | 7 |
| MISSING | 5 |

The product itself (J1-J3, API, data, security, tests) is ahead of the milestones. What we are behind on is **evidence and packaging**: a version tag, the diagnosis case, the test-run evidence (needs a database), slides, cross-browser checks and a clean-checkout setup run.

## M0 (Week 9): scope

| Item | Status | Evidence |
|---|---|---|
| Approved domain | PARTIAL | Proposal says "subject to approval"; no approval recorded in the repo. Confirm it was approved. |
| Team roster | DONE | `docs/SpecTrace_AI_Project_Proposal.docx` |
| Repository | DONE | github.com/12-AY/SpecTrace_AI, 40 commits |
| One-page scope and README summary | DONE | `docs/PLATFORM_SCOPE.md`, `README.md` |
| J1, J2, J3 defined | DONE | proposal section 3; SRS 4.2 |

## M1 (Week 10): interface

| Item | Status | Evidence |
|---|---|---|
| Semantic, responsive interface | DONE | table at 768 px and above, cards below; Playwright at 1280 and 375 px |
| Labeled forms | DONE | `label htmlFor`, `aria-describedby`, `aria-invalid`; axe clean |
| Interaction/state plan | DONE | SDD section 5 (route map, query keys, invalidation table) |
| Meaningful repository history | PARTIAL | 40 commits from 2026-12-06 with clear messages, but **all under one author** (12-AY). Hagar's work is not visible in history. |

## M2 (Week 11): client interaction

| Item | Status | Evidence |
|---|---|---|
| Event, state, derived data, rendered UI | DONE | TanStack Query, URL-param filters, `apps/web/src/test/*.test.tsx` |
| Modular code | DONE | `api/`, `pages/`, `ui/`, shared package |
| One defect diagnosed and fixed with before/after evidence | DONE | Skip link: real before run (2 failed) and after run (3 passed), diff and write-up in `evidence/ui/defect-skip-link*` (2026-12-17). |

## M3 (Week 12): integration

| Item | Status | Evidence |
|---|---|---|
| Browser/server integration | DONE | `/api` proxy in dev, API serves the built app in production |
| HTTP contract | DONE | `docs/openapi.json`, 43 operations, test fails if stale |
| Server-side validation | DONE | Zod schemas in `packages/shared`, `ZodValidationPipe`; direct-request tests |
| Persistent data survives restart | PARTIAL | PostgreSQL with named volume; the restart demo is a manual README script. **Never run with Docker** (not installed on the dev machine) and no recorded result. |
| One complete end-to-end journey | DONE | `e2e/j1.spec.ts`, `j2.spec.ts`, `j3.spec.ts` |

## M4 (Week 13): quality and security

| Item | Status | Evidence |
|---|---|---|
| Accessibility checks | DONE | axe (WCAG 2.1 A/AA) on 9 screens, no serious or critical findings |
| Keyboard behaviour | PARTIAL | J1 and the empty-form submit are keyboard-driven. `apps/web/e2e/keyboard-j2-j3.spec.ts` is written (type-checked, lint-clean, lists) but **not yet run** (needs a database). |
| Compatibility checks | MISSING | Chromium only. Firefox and WebKit projects added to `playwright.config.ts` (`PW_ALL_BROWSERS=1`) but not run; no phone test. |
| Regression checks | DONE | shared 84, web 98; API 43 suites / 1510 tests (99.78% line coverage); Playwright 44 passed, 10 skipped (desktop and mobile, Chromium). Run on GitHub CI 2026-12-17, `evidence/quality/ci-run-50149465872.txt`. Not re-run on this machine. |
| Positive and negative tests | DONE | permission matrix over every route, IDOR suite, validation cases |
| Business-rule test | DONE | no self-review, reject needs feedback, approval does not carry to a new version, no review of a non-current version |
| Relevant threats listed | DONE | `evidence/security/THREATS.md`: 16 threats mapped to code and tests, with gaps. Suite output not re-run (no database). |
| Implemented controls | DONE | server-side authz, CSRF header, argon2id, httpOnly cookie, rate limit, CORS, generic 500s, plain-text rendering |
| Evidence that verifies the controls | DONE | `matrix.e2e`, `idor.e2e`, `rate-limit.e2e`, `cors-cookie.e2e`, `filter.e2e` |
| Insufficient-evidence diagnosis case | MISSING | Plan only (`evidence/diagnosis/PLAN.md`); must be run for real with a database |
| Open defects and next actions | DONE | `evidence/quality/OPEN_DEFECTS.md` (15 items) |

## M5 (Weeks 14-15): final

| Item | Status | Evidence |
|---|---|---|
| Final tagged version | MISSING | `git tag` is empty. Tag after the gaps below are closed and record the hash. |
| Tested setup instructions | PARTIAL | README is complete, but a fresh-clone run on Windows and on Unix (WP14 acceptance check) was never done |
| Reproducible J1-J3 | DONE | demo seed with fixed ids, six demo accounts, README demo script |
| Schema and seed data | DONE | Prisma migrations 0001-0005, `seed.ts`, `seed-demo.ts` |
| Evidence in clearly named folders (UI, HTTP, validation, quality, security) | PARTIAL | `evidence/` created with an index. Filled so far: ui (defect before/after), security (threats, secret scan), quality (open defects). `http/` and `validation/` are empty and the test-run outputs are missing (need a database). |
| No secrets committed | DONE | `.env` ignored, `.env.example` is dev-only, no key pattern found in tracked files |
| Report | DONE (draft) | `docs/SpecTrace_AI_Project_Report_v1.1.0.docx`; the team must fill in contributions and the version hash |
| Presentation slides | MISSING | None in the repository |
| Concise demo script | PARTIAL | `docs/DEMO_SCRIPT.md` drafted (about 8 minutes); not yet rehearsed or timed |
| Individual contributions and defense readiness | MISSING | Not recorded anywhere. Report section 15 has a table to fill in. |
| CI has run | DONE | Run 50149465872 on `p2-ai-features` at `9b31782`: test, e2e and perf all succeeded. Summary in `evidence/quality/ci-run-50149465872.txt`; full log is only at the run link. |

## Beyond the minimum (not required by the rules)

Done: impact flags, dashboard, audit page, archive and restore, AI analysis and generation with mock and Groq providers (live smoke run 2026-12-15), Render deployment config.
Not built and optional: P2-4 (Redis/BullMQ worker; the in-process runner is the fallback) and P2-5 (wider Playwright coverage). The rules say extra features do not replace mandatory evidence, so close the gaps above first.

## Suggested order to close the gaps

1. Run the API suites and Playwright locally with Docker or PostgreSQL and save the output under `evidence/quality/` (the CI run covers the same suites on Linux, so this now adds the local and Docker evidence).
2. Write the insufficient-evidence diagnosis case (pick a real failure, record what the first log shows, what is missing, what extra evidence settles it).
3. Write the threat list and map each threat to its control and test (`evidence/security/`).
4. Save before/after output for one fixed defect (`evidence/ui/` or `evidence/http/`).
5. Do the fresh-clone run with Docker on Windows and Unix, including the restart demo; record it.
6. Run Playwright on Firefox (and WebKit if possible); add a keyboard-only J2 and J3 test.
7. Fill in contributions in the report, make the slides, tag the final commit.

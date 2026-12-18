# Milestone status against the course rules

Checked on 2026-12-18 against `docs/Project_Rules_and_Milestones.docx`, on branch `p2-ai-features`. Legend: **DONE** = evidence exists in the repository; **PARTIAL** = built, but evidence or a piece is missing; **MISSING** = nothing in the repository.

Where the evidence comes from: GitHub Actions runs on a Linux runner with PostgreSQL 16 or Docker Compose (this Windows machine has no Docker; for a local run an embedded PostgreSQL 16.16 was used, see `evidence/quality/local-api-tests-coverage.txt`). The latest full run is recorded in `evidence/quality/ci-run-final.txt`; earlier runs in `ci-run-50149465872.txt` and `ci-run-50296114274.txt`. The on-demand evidence jobs and scripts are described in `evidence/README.md`. Shared (84) and web (98) tests were also run locally.

## Summary

| | Count |
|---|---|
| DONE | 32 |
| PARTIAL | 7 |
| MISSING | 0 |

What is still open needs people or other machines: the journeys each member can defend, a real-phone test, a Windows fresh-clone run, the instructor's domain approval, and rehearsing the slides and demo. The Redis worker (P2-4) was cut on purpose (SDD section 24).

## M0 (Week 9): scope

| Item | Status | Evidence |
|---|---|---|
| Approved domain | PARTIAL | Proposal says "subject to approval"; no approval recorded in the repo. Confirm it was approved and save `evidence/scope/domain-approval.*`. |
| Team roster | DONE | `docs/SpecTrace_AI_Project_Proposal.docx` |
| Repository | DONE | github.com/12-AY/SpecTrace_AI |
| One-page scope and README summary | DONE | `docs/PLATFORM_SCOPE.md`, `README.md` |
| J1, J2, J3 defined | DONE | proposal section 3; SRS 4.2 |

## M1 (Week 10): interface

| Item | Status | Evidence |
|---|---|---|
| Semantic, responsive interface | DONE | table at 768 px and above, cards below; Playwright at 1280 and 375 px |
| Labeled forms | DONE | `label htmlFor`, `aria-describedby`, `aria-invalid`; axe clean |
| Interaction/state plan | DONE | SDD section 5 |
| Meaningful repository history | PARTIAL | Clear messages, but most commits are under one author (12-AY); Hagar's commits are a minority. |

## M2 (Week 11): client interaction

| Item | Status | Evidence |
|---|---|---|
| Event, state, derived data, rendered UI | DONE | TanStack Query, URL-param filters, `apps/web/src/test/*.test.tsx` |
| Modular code | DONE | `api/`, `pages/`, `ui/`, shared package |
| One defect diagnosed and fixed with before/after evidence | DONE | Skip link (`evidence/ui/defect-skip-link*`), and the stale filter (`evidence/quality/defect-stale-filter*`: 1 failed before, 6 passed after). The flag-resolve message fix has after-output only (`evidence/ui/defect-flag-resolve-message.md`). |

## M3 (Week 12): integration

| Item | Status | Evidence |
|---|---|---|
| Browser/server integration | DONE | `/api` proxy in dev, API serves the built app in production |
| HTTP contract | DONE | `docs/openapi.json`, 43 operations, test fails if stale; transcripts in `evidence/http/` |
| Server-side validation | DONE | Zod schemas in `packages/shared`; direct-request tests; transcripts in `evidence/validation/` |
| Persistent data survives restart | DONE | `evidence/setup/restart-persistence-linux-docker.txt`: requirement survived `docker compose restart postgres` and an API restart (Linux runner, 2026-12-18) |
| One complete end-to-end journey | DONE | `e2e/j1.spec.ts`, `j2.spec.ts`, `j3.spec.ts`, plus seven AI journeys in `e2e/ai.spec.ts` |

## M4 (Week 13): quality and security

| Item | Status | Evidence |
|---|---|---|
| Accessibility checks | DONE | axe (WCAG 2.1 A/AA) on the main screens and the AI pages at 1280 and 375 px, no serious or critical findings |
| Keyboard behaviour | DONE | `keyboard.spec.ts` (J1, empty submit, AI panel) and `keyboard-j2-j3.spec.ts`, passing in CI (Chromium desktop) |
| Compatibility checks | PARTIAL | Firefox and WebKit run (`evidence/ui/compat-firefox-webkit*.txt`): 61 passed, 1 failure remains (Firefox page crash inside axe on the AI results page); the WebKit failure was fixed. A real phone loaded the app (reported; steps not recorded in `evidence/ui/compat-real-phone.md`). |
| Regression checks | DONE | shared 84, web 98, API 43 suites / 1510 tests (99.78 % line coverage), Playwright (desktop and mobile). CI summaries in `evidence/quality/`. |
| Positive and negative tests | DONE | permission matrix over every route, IDOR suite, validation cases |
| Business-rule test | DONE | no self-review (also for AI drafts), reject needs feedback, approval does not carry to a new version, no review of a non-current version |
| Relevant threats listed | DONE | `evidence/security/THREATS.md`: 16 threats mapped to code and tests, with gaps |
| Implemented controls | DONE | server-side authz, CSRF header, argon2id, httpOnly cookie, rate limit, CORS, generic 500s, plain-text rendering |
| Evidence that verifies the controls | DONE | `evidence/security/security-suites.txt`: 10 suites, 497 tests passed (matrix, IDOR, auth, rate limit, CORS and cookie, error filter, access) |
| Insufficient-evidence diagnosis case | DONE | `evidence/diagnosis/case.md` with first evidence, extra evidence and confirmation (login rate limit, real CI run) |
| Open defects and next actions | DONE | `evidence/quality/OPEN_DEFECTS.md` |

## M5 (Weeks 14-15): final

| Item | Status | Evidence |
|---|---|---|
| Final tagged version | DONE | Tag `v1.2.0`; the tagged commit is recorded in `evidence/quality/ci-run-final.txt` |
| Tested setup instructions | PARTIAL | README setup run from a clean checkout on Linux with Docker Compose (it first failed on `db:deploy` and was fixed, D-16). Windows not run. |
| Reproducible J1-J3 | DONE | demo seed with fixed ids, six demo accounts, README demo script |
| Schema and seed data | DONE | Prisma migrations 0001-0005, `seed.ts`, `seed-demo.ts` |
| Evidence in clearly named folders (UI, HTTP, validation, quality, security) | DONE | `evidence/` with an index; every folder is filled (phone and domain approval are listed as not done) |
| No secrets committed | DONE | `.env` ignored, `.env.example` is dev-only; secret scan and masked cookies in transcripts |
| Report | DONE | `docs/SpecTrace_AI_Project_Report_v1.10.0.docx`; contributions filled from git (section 15) |
| Presentation slides | PARTIAL | `docs/SpecTrace_AI_Slides_v1.0.0.pptx` (10 slides), rendered and checked in PowerPoint on 2026-12-18 (no overflow; every figure and error code on the slides checked against the evidence files); not rehearsed or timed |
| Concise demo script | PARTIAL | `docs/DEMO_SCRIPT.md` and the README script (J1-J3, J-AI-1..4); not rehearsed or timed |
| Individual contributions and defense readiness | PARTIAL | Report v1.3.0 section 15 lists the work per member taken from the git history (12 commits under Hagar, 40 under 12-AY; 50 of 52 carry a Claude Code co-author trailer). The "journey they can defend" column holds the journeys the team assigned: Hagar J1 and J3 (with the AI drafts), Ahmed J2 and J3 (back end focus). Each must be able to explain theirs end to end. |
| CI has run | DONE | Green runs on 2026-12-17 and 2026-12-18; latest in `evidence/quality/ci-run-final.txt` |

## Beyond the minimum (not required by the rules)

Done: impact flags, dashboard, audit page, archive and restore, AI analysis and generation with mock and Groq providers (live smoke run 2026-12-15), seven AI browser journeys, Render deployment config.
Cut: P2-4 (Redis/BullMQ worker); the in-process runner is the documented fallback (`docs/P2_EVIDENCE.md`, SDD section 24).

## What only people can close

1. Be ready to explain your assigned journeys end to end (Hagar: J1 and J3 with AI drafts; Ahmed: J2 and J3). Hagar needs to study the AI code, which was committed under the 12-AY account.
2. Fill in the phone model and the step results in `evidence/ui/compat-real-phone.md`.
3. Record the instructor's domain approval (`evidence/scope/`).
4. Rehearse and time the demo and the slides.
5. Optionally run the README on Windows.

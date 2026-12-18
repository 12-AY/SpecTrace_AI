# Open defects and next actions

Updated 2026-12-18. Evidence comes from GitHub Actions runs on `p2-ai-features` (summaries in this folder, raw files in `evidence/`). "Owner" is for the team to fill in.

| ID | Description | Severity | Evidence | Status | Next action | Owner |
|---|---|---|---|---|---|---|
| D-01 | Suites were not run on the development machine, which has no database | Medium | `ci-run-50296114274.txt`, `lint.txt`, `typecheck.txt`, `test-*.txt`, `perf.txt`, `../security/security-suites.txt` | Closed by CI (Linux, PostgreSQL 16); never run on this Windows machine | Run `evidence/README.md` commands on a machine with PostgreSQL if a local run is required | |
| D-02 | Restart persistence (NFR-REL-003) never run with Docker | High | `../setup/restart-persistence-linux-docker.txt` | Closed 2026-12-18 on a Linux runner with Docker Compose (requirement survived `docker compose restart postgres` and an API restart) | Optional: repeat on Windows | |
| D-03 | README setup never run from a clean checkout | High | `../setup/clean-checkout-linux-run1-FAILED-db-deploy-env.txt` (first run), `../setup/restart-persistence-linux-docker.txt` (after the fix) | Linux done; the first run found D-16. **Windows not run** | Run the README on Windows and save `setup/clean-checkout-windows.txt` | |
| D-04 | No insufficient-evidence diagnosis case | High | `../diagnosis/case.md` and its outputs | Closed 2026-12-18 (login rate limit, 429) | none | |
| D-05 | Browser tests ran on Chromium only | Medium | `../ui/compat-firefox-webkit.txt` (first run: 58 passed, 4 failed; after the J1 test fix, run 50304632608: 60 passed, 2 failed, saved in `../ui/compat-firefox-webkit-after-j1-fix.txt`) | Two real findings remain: Firefox crashed the page inside axe on the AI requirement journey ("Page crashed"), and in WebKit the arrow keys do not move radio selection in the J3 keyboard test (WebKit's default keyboard behaviour; not investigated further). No real-phone test. | Test on one real phone and save `ui/compat-real-phone.md`; investigate the Firefox crash | |
| D-06 | Keyboard-only J2 and J3 | Medium | `keyboard-j2-j3.spec.ts`, passed in CI runs 50149465872 onward; AI panel path in `keyboard.spec.ts` | Closed (passes on Chromium desktop) | none | |
| D-07 | GitHub CI had never run | Medium | `ci-run-50149465872.txt`, `ci-run-50296114274.txt` | Closed; final run on the last code commit is recorded in `ci-run-final.txt` | none | |
| D-08 | Login and register rate limit is per IP and in memory (T4) | Low | THREATS.md; it caused the diagnosis case | Accepted for the course scope | Shared store if more than one instance is ever run | |
| D-09 | Logout does not revoke the token; stolen token valid up to 8 h (T6) | Low | THREATS.md | Open | Document it, or add a server-side session list | |
| D-10 | No security headers or CSP (T7, T16) | Low | THREATS.md | Open | Small middleware in `apps/api/src/app.setup.ts` plus a test | |
| D-11 | No secret scan in CI (T11) | Low | THREATS.md | Open | Add a scan step to `ci.yml` | |
| D-12 | No per-user limit on AI requests (T15) | Low | THREATS.md | Open | Decide whether the active-job index is enough | |
| D-13 | J3 browser cases: SELF_REVIEW message and QA edit after approval | Low | SELF_REVIEW now covered by `ai.spec.ts` ("the requester cannot review their own AI draft; another reviewer approves it") | Partly closed; the QA-edit-after-approval case is API-tested only | Add one Playwright case | |
| D-14 | Groq data-retention terms not read; only invented demo data may be sent | Low | README (O-2) | Open | Read the terms before sending anything real | |
| D-15 | Large-data behaviour untested (perf measured at 25 requirements, 7 test cases) | Low | `P1_EVIDENCE.md` | Open | Seed more data and re-run `npm run perf` | |
| D-16 | **README setup failed from a clean checkout:** after `cp .env.example .env`, `npm run db:deploy` stopped with "Environment variable not found: DATABASE_URL", because Prisma reads only a `.env` next to the package and the seeds did the same | High | `../setup/clean-checkout-linux-run1-FAILED-db-deploy-env.txt` | Fixed in commit b52dfd7 (`apps/api/scripts/prisma.js` loads the root `.env`; seeds load it explicitly); the rerun passed | none | |
| D-17 | The J1 test "desktop renders a table" decided by project name, so it failed on the Firefox and WebKit projects | Low | `../ui/compat-firefox-webkit.txt` | Fixed (checks viewport width) | none | |
| D-20 | The AI panel keyboard test failed once on the focus-ring check of the job link and passed on retry (CI run 50302034328): the ring was read while it was still appearing | Low | run 50302034328 log | Fixed by polling for the ring (`expect.poll`); passed first time in run 50304632608 | none | |
| D-18 | P2-4 (Redis, BullMQ worker) not built; NFR-REL-004 has no Redis-loss test | Medium | `docs/P2_EVIDENCE.md`, SDD section 24 | Accepted deviation | Build only if the course needs it | |
| D-19 | Contributions table, domain approval record and real-phone test need people | Medium | report section 15 | Open | Team to fill in | |

Fixed and recorded with before/after output: skip link (`../ui/defect-skip-link.md`), stale filter (`defect-stale-filter.md`). The flag-resolve message fix has after-output only, with the reason (`../ui/defect-flag-resolve-message.md`).

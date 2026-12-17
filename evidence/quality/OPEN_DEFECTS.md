# Open defects and next actions

Updated 2026-12-17 at commit `9b31782`. Sources: `docs/P1_EVIDENCE.md` (known gaps), `evidence/security/THREATS.md`, `docs/MILESTONE_STATUS.md`. "Owner" is for the team to fill in.

| ID | Description | Severity | Evidence | Status | Next action | Owner |
|---|---|---|---|---|---|---|
| D-01 | API suites, Playwright and perf not re-run locally since the P2 work; no database on the current machine. They did pass on GitHub CI on 2026-12-17 (`quality/ci-run-50149465872.txt`) | Medium | `docs/P1_EVIDENCE.md` | Partly closed (CI) | Install Docker or PostgreSQL 16, then run the commands in `evidence/README.md` and save the output in `quality/` | |
| D-02 | Restart persistence (NFR-REL-003) never run with Docker; no recorded result | High | README "Restart persistence demo" | Open | Run it and save `setup/restart-persistence.txt` | |
| D-03 | README setup never run from a clean checkout on Windows or Unix | High | SDD section 22 | Open | Follow the README word for word; save `setup/clean-checkout-*.txt` | |
| D-04 | No insufficient-evidence diagnosis case | High | none | Open | Run scenario A in `evidence/diagnosis/PLAN.md`, record real output | |
| D-05 | Browser tests run on Chromium only | Medium | `P1_EVIDENCE.md` | Config added (`PW_ALL_BROWSERS=1`); not run | `npx playwright install firefox webkit`, run, save `ui/compat-firefox-webkit.txt`; test on one real phone | |
| D-06 | Keyboard-only J2 and J3 | Medium | `apps/web/e2e/keyboard-j2-j3.spec.ts` | Spec written; not run (needs database) | Run on desktop; save `ui/keyboard-j2-j3.txt`; fix any finding | |
| D-07 | GitHub CI had never run | Medium | `quality/ci-run-50149465872.txt` | Closed 2026-12-17 (run 50149465872, all jobs green) | Full log is only at the run link; re-run CI on the final tagged commit | |
| D-08 | Login and register rate limit is per IP and in memory (T4) | Low | THREATS.md | Accepted for the course scope | Shared store if more than one instance is ever run | |
| D-09 | Logout does not revoke the token; stolen token valid up to 8 h (T6) | Low | THREATS.md | Open | Document it, or add a server-side session list | |
| D-10 | No security headers or CSP (T7, T16) | Low | THREATS.md | Open | Small middleware in `apps/api/src/app.setup.ts` plus a test | |
| D-11 | No secret scan in CI (T11) | Low | THREATS.md | Open | Add a scan step to `ci.yml` | |
| D-12 | No per-user limit on AI requests (T15) | Low | THREATS.md | Open | Decide whether the active-job index is enough | |
| D-13 | J3 browser cases not covered: SELF_REVIEW message for the owner; QA edit after approval producing a draft (covered by API tests only) | Low | `P1_EVIDENCE.md` | Open | Add two Playwright cases | |
| D-14 | Groq data-retention terms not read; only invented demo data may be sent | Low | README (O-2) | Open | Read the terms before sending anything real | |
| D-15 | Large-data behaviour untested (perf measured at 25 requirements, 7 test cases) | Low | `P1_EVIDENCE.md` | Open | Seed more data and re-run `npm run perf` | |

Fixed and recorded: skip link missed by the first Tab (`evidence/ui/defect-skip-link.md`).

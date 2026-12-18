# Evidence index

Each file starts with the date, commit, node version and the exact command, then the raw output. Do not edit outputs by hand. Do not save evidence as `.log` (git ignores it).

| Folder | Item | File | Status |
|---|---|---|---|
| `ui/` | Defect before/after (skip link) | `defect-skip-link.md`, `-before.txt`, `-after.txt`, `-fix.diff.txt` | **Done** (2026-12-17) |
| `ui/` | Defect (flag resolve message) | `defect-flag-resolve-message.md` | After only; no earlier code exists to run (explained in the file) |
| `quality/` | Defect before/after (stale filter) | `defect-stale-filter.md`, `-before.txt`, `-after.txt`, `-fix.diff.txt` | **Done** (real CI runs, 2026-12-18) |
| `ui/` | Keyboard-only J2, J3 and the AI panel | specs `keyboard-j2-j3.spec.ts`, `keyboard.spec.ts`; passed in CI runs 50296114274 and later (`quality/ci-run-*.txt`) | Done (summary lines; per-test output is in the run log) |
| `ui/` | Firefox and WebKit | `compat-firefox-webkit.txt` | **Done, with findings**: first run 58 passed and 4 failed; final run 61 passed and 1 failed (Firefox crash in axe, OPEN_DEFECTS D-05) |
| `ui/` | Real phone | `compat-real-phone.md` | **Partial**: reported working on a real phone over Wi-Fi; per-step results and device not recorded |
| `security/` | Threat list | `THREATS.md` | **Done** |
| `security/` | Secret scan | `secret-scan.txt` | **Done** (0 matches, 55 commits) |
| `security/` | Security suites output | `security-suites.txt` | **Done** (10 suites, 497 tests passed, CI 2026-12-18) |
| `http/`, `validation/` | Request transcripts: 200/201, 400, 401, 403, 404, 409, 429, CORS | `capture.sh` and its outputs | **Done** (CI 2026-12-18; cookie values masked) |
| `quality/` | Lint, typecheck, shared and web tests, perf | `lint.txt`, `typecheck.txt`, `test-shared.txt`, `test-web.txt`, `perf.txt` | **Done** (CI 2026-12-18) |
| `quality/` | API suites with coverage, Playwright | `ci-run-*.txt` (summaries; full logs at the run links) | **Done** (summaries) |
| `quality/` | Open defects | `OPEN_DEFECTS.md` | **Done** |
| `diagnosis/` | Insufficient-evidence case | `case.md`, `first-evidence.txt`, `extra-evidence.txt`, `confirm-limit1000.txt`, `PLAN.md` | **Done** (real run, CI 2026-12-18) |
| `setup/` | Clean checkout and restart persistence, Linux with Docker Compose | `restart-persistence-linux-docker.txt`; the first, failed attempt is kept as `clean-checkout-linux-run1-FAILED-db-deploy-env.txt` | **Done on Linux**; Windows not run |
| `scope/` | Domain approval | `domain-approval.*` | **Not done** (needs the instructor's approval) |

How the evidence was produced: `.github/workflows/ci.yml` has on-demand jobs (`evidence-tests`, `evidence-http`, `evidence-setup`) that run `evidence/run-logged.sh`, `evidence/capture.sh` and `evidence/restart-persistence.sh` on a GitHub Linux runner with PostgreSQL 16 or Docker Compose. The files were downloaded unchanged from the run artifacts. Every `.txt` starts with date, commit, node version and the exact command.

## Commands to fill the gaps (need PostgreSQL)
```
npm run lint
npm run typecheck
npm run test:shared
npm run test -w @spectrace/web
npm run test:cov -w @spectrace/api      # needs TEST_DATABASE_URL
npm run e2e -w @spectrace/web           # API running on :3000 against the e2e database
```
Pipe each through `2>&1 | tee evidence/quality/<name>.txt` (use Git Bash, not Windows PowerShell 5.1).

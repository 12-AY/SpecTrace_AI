# Evidence index

Each file starts with the date, commit, node version and the exact command, then the raw output. Do not edit outputs by hand. Do not save evidence as `.log` (git ignores it).

| Folder | Item | File | Status |
|---|---|---|---|
| `ui/` | Defect before/after (skip link) | `defect-skip-link.md`, `-before.txt`, `-after.txt`, `-fix.diff.txt` | **Done** (real runs, 2026-12-17) |
| `ui/` | Keyboard-only J2 and J3 | spec: `apps/web/e2e/keyboard-j2-j3.spec.ts`; output `keyboard-j2-j3.txt` | Spec written; output not yet |
| `ui/` | Firefox and WebKit | config: `PW_ALL_BROWSERS=1`; output `compat-firefox-webkit.txt` | Output not yet |
| `ui/` | Real phone | `compat-real-phone.md` | Not yet |
| `security/` | Threat list | `THREATS.md` | **Done** |
| `security/` | Secret scan | `secret-scan.txt` | **Done** (0 matches, 55 commits) |
| `security/` | Security suites output | `security-suites.txt` | Not yet (needs database) |
| `http/`, `validation/` | Request transcripts, 400/401/403/409/429, CORS | `capture.sh` and outputs | Not yet (needs database) |
| `quality/` | Open defects | `OPEN_DEFECTS.md` | **Done** |
| `quality/` | Full test runs, coverage, Playwright, CI log | see commands below | Not yet |
| `diagnosis/` | Insufficient-evidence case | `PLAN.md` then `case.md` | Plan only |
| `setup/` | Clean checkout, restart persistence | `clean-checkout-*.txt`, `restart-persistence.txt` | Not yet |
| `scope/` | Domain approval | `domain-approval.*` | Not yet (needs the instructor's approval) |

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

# Insufficient-evidence diagnosis case: plan (not yet executed)

**Status: NOT DONE.** No result is recorded here on purpose. The case must be run for real and the raw output saved in this folder. Needs PostgreSQL (see `evidence/quality/OPEN_DEFECTS.md`, D-01).

## Recommended scenario A: login fails in the browser tests

1. Start the API with the default `AUTH_RATE_LIMIT=10` from `.env.example` (CI uses 1000) and run `npx playwright test --project=desktop` in `apps/web`.
2. **First evidence** (save as `first-evidence.txt`): the Playwright failure, expected to be a timeout on `toHaveURL(/\/projects/)` inside `loginAs`. Record exactly what it shows.
3. **Why it is insufficient:** the same symptom fits a wrong password, a missing seed, the API being down, a `WEB_ORIGIN` or cookie problem, or rate limiting. The test output alone cannot tell them apart.
4. **Further evidence needed** (save as `extra-evidence.txt`): the Playwright trace (`trace: retain-on-failure` is already on; open with `npx playwright show-trace`) for the response to `POST /api/auth/login`; the API request log for the status code and its count; the `Retry-After` header.
5. **Resolve and confirm:** rerun with `AUTH_RATE_LIMIT=1000` and record that it passes.
6. Write `case.md`: hypotheses, first evidence, why it is insufficient, extra evidence, conclusion, prevention.

## Backups
- **B:** an AI job fails with "(HTTP 404)": point `LLM_BASE_URL` at a local stub that returns 404, run an analysis, read the job row and log. The provider body is never logged (by design), so a direct `curl` to the stub is the extra evidence.
- **C:** stop PostgreSQL while the API runs and load a list: a generic 500 `INTERNAL_ERROR`. The `x-request-id` response header matches the server log line that names the cause.

# Insufficient-evidence diagnosis case: browser tests fail at sign-in

All outputs in this folder are real, from GitHub Actions run 50299711587 (job `evidence-http`, commit `6ebc9aa`, Linux, Chromium). Nothing was edited by hand.

## 1. Symptom
`npx playwright test --project=desktop` against an API started with the default `AUTH_RATE_LIMIT=10`: **10 failed, 17 passed** (`first-evidence.txt`).

## 2. First evidence, and why it is not enough
Every failure has the same shape (`first-evidence.txt`):

```
Error: expect(page).toHaveURL(expected) failed
Expected pattern: /\/projects/
Received string:  "http://localhost:4173/login"
Timeout: 5000ms
  at fixtures.ts:14   (loginAs: the line after clicking Sign in)
```

The page stayed on `/login`. That is all the test output shows. The same symptom fits several causes:

| Hypothesis | Would also give "still on /login" |
|---|---|
| Wrong password or missing seed user | yes |
| API down or unreachable through the web proxy | yes |
| `WEB_ORIGIN`, CORS or cookie problem | yes |
| Rate limiting on the login route | yes |

The test output alone cannot tell them apart. Note that the failures are not spread evenly: the first logins in the run worked (17 tests passed), so "wrong password" and "API down" were already doubtful, but the output does not prove it.

## 3. Extra evidence
`extra-evidence.txt`, from the API request log and a direct request:
- The log has 31 `POST /api/auth/login` requests in the run and **11 of them were answered 429**, and the 429s are mixed in with 200 responses from earlier in the same run.
- A direct login attempt made right afterwards returned `429 Too Many Requests`, with the body `{"statusCode":429,"code":"RATE_LIMITED","message":"Too many requests. Try again later"}`.
- A separate check of the limiter alone (`../validation/rate-limit-429.txt`): 10 wrong-password attempts return 401, the 11th and later return 429 with `Retry-After: 60`.

## 4. Conclusion
The sign-in step was refused by the login rate limit (10 requests per minute per client address, in memory). A full Playwright run signs in more than 10 times a minute from one address, so later tests were refused and the page stayed on `/login`. The other hypotheses are ruled out by the 429 responses in the log.

## 5. Confirmation
Same command, same code, `AUTH_RATE_LIMIT=1000`: **35 passed, 0 failed** (`confirm-limit1000.txt`).

## 6. Prevention
- CI sets `AUTH_RATE_LIMIT=1000` for the browser tests (it already does in the `e2e` job); the evidence jobs do the same except where the limit itself is the subject.
- A failed `loginAs` should say what the server answered. Proposed (not done): make `loginAs` read the response of `POST /api/auth/login` and fail with its status, so a 429 is visible in the first line of the failure.
- The limiter is in memory and per address; this is recorded as D-08 in `evidence/quality/OPEN_DEFECTS.md`.

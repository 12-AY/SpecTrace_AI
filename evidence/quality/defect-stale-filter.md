# Defect: the "has stale tests" filter counted archived test cases (before / after)

**Symptom:** a requirement showed as having stale tests when its only open flag sat on an archived test case. The data model counts active test cases only (P1 plan C-5).

**Fix (commit d0f9a43, P1-2f):** the filter uses `STALE_FLAG = { status: 'open', testCase: { lifecycle: 'active' } }` instead of `{ status: 'open' }`.

**Before / after (real runs, GitHub Actions run 50301373371, job `evidence-tests`, PostgreSQL 16):**
`npm run test -w @spectrace/api -- test/impact/stale.e2e.spec.ts`

| | File | Result |
|---|---|---|
| Before: the two filter lines put back to `{ status: 'open' }` in the working tree, then restored | `defect-stale-filter-before.txt`, change in `defect-stale-filter-fix.diff.txt` | 1 failed, 5 passed: "an open flag on an archived test case does not make hasStaleTests true (P1 plan C-5)" |
| After: the file as committed | `defect-stale-filter-after.txt` | 6 passed |

Only the two lines of the filter were reversed (not the whole commit), so the other tests in the file still compile and pass.

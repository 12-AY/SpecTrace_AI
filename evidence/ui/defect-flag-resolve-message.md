# Defect: the flag resolve result vanished (what can and cannot be shown)

**Symptom:** after resolving an impact flag, the success message disappeared when the flag was refetched.

**Fix:** the result is kept in component state next to the form and shown independently of the refetch (`FlagDetailPage`, `result` state in `apps/web/src/pages/FlagPages.tsx`).

**Regression test:** `apps/web/src/test/p1.test.tsx`, "a Reviewer resolves a flag and sees what happened". It passes in the web suite (`evidence/quality/test-web.txt`, 98 passed).

**Before output: not available.** The defect was found in a browser run and fixed before the flag page was first committed (commit 208bcc7), so no earlier version of the code exists in git to run the test against. We do not recreate the old behaviour by hand, because that would be invented evidence. Only the after state is recorded.

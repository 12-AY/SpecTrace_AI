# Defect: the skip link was missed by the first Tab (before / after)

**Rule:** M2 asks for one defect, diagnosed and fixed, with before/after evidence.

## Symptom
On page load, keyboard focus was already inside the main region, so the first Tab skipped the "Skip to content" link. Keyboard users never reached it.

## Diagnosis
`AppShell.tsx` ran `main.current?.focus()` in an effect on every `location.pathname`, including the first render and redirects that happen during page load. The intent was to move focus after a *navigation*, not after a *load*.

## Fix (commit f2d7ef5)
Focus moves to main only after a real navigation. A page load or refresh (navigation type POP), including redirects (REPLACE), leaves focus at the top. Full diff: `defect-skip-link-fix.diff.txt`.

## Before / after (real runs, same command)
`cd apps/web && npx vitest run src/test/app.test.tsx -t "focus"`

| | File | Result |
|---|---|---|
| Before (effect set back to the pre-fix version in the working tree, then restored) | `defect-skip-link-before.txt` | 2 failed, 1 passed |
| After (file as committed) | `defect-skip-link-after.txt` | 3 passed |

The two tests that fail before the fix are:
- "leaves focus at the top on first load, so Tab reaches the skip link, and moves it to main after navigating"
- "a redirect during page load does not move focus past the skip link"

The `-t "focus"` filter also selects one unrelated test ("a wrong password shows the server message in a focused alert"), which passes in both runs.

Each output file starts with the date, commit, node version and the exact command. AppShell.tsx was restored with the committed version after the "before" run; `git status` shows no change to it.

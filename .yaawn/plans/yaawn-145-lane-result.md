--- summary

#145 done
# Summary: #145 — Outcome lines recorded at a step finish are not auto-committed and pushed

Outcome lines written at a step finish are now committed and pushed by the run itself, so you no longer have to do it by hand before the worktree can be removed.

## Failures

- The new tests passed as soon as they were written. Their failure was proven by temporarily breaking the code, then restoring it.
- The full test suite, type check, and lint did not run in these sessions. The verify stage must run them. This summary does not confirm its result.

## Manual checks

- Manual UI test: does not apply, because no UI changed. Confirm that a finish run commits and pushes the outcome line and offers the worktree removal.
review: 8 blocking, 10 finding(s)
verification: 5/5 passed

run result: all 1 targets done

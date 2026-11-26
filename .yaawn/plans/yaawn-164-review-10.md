# Review: #164 — chunk 10 of 17

## Verdict

blocking: 4
findings: 4

The changes have gaps in the repair guard, conflict cleanup, timeout handling, and failed-lane reporting that can leave the run in an incorrect state or mislead the developer.

## Findings

### 1. A new skip can replace an existing skip undetected

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts:247`
- **What is wrong:** The guard compares only the total number of each marker in a file. A repair can remove `it.skip` from one test and add it to a different test, leaving the count unchanged; the guard accepts the newly skipped test. This violates plan step 6 and design decision 16, which prohibit adding skip or disable markers.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`, compare the actual added marker-bearing changes rather than only per-file totals, so a marker newly applied to a different test is rejected while a genuinely unchanged moved line can be recognized.

### 2. Failed conflict sessions can leave unrelated files behind

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/main-sync.ts:214`
- **What is wrong:** When a conflict session creates an unrelated untracked file, the guard accepts it and `commitResolvedMerge` rejects the resolution as an unrelated change. The subsequent `git merge --abort` does not remove that untracked file, and the pre-session snapshot is never restored. The failed lane therefore retains an unauthorized conflict-session edit, contrary to the conflict-only restriction in plan step 12 and the rollback requirement of OWASP A10.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/main-sync.ts`, restore the pre-session snapshot when a conflict session fails its resolution checks or otherwise cannot be committed, including removal of unrelated untracked files, before abandoning the merge.

### 3. A timed-out implement session can be treated as successful

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts:216`
- **What is wrong:** `runSession` returns `null` for a timeout, but this path accepts a checked progress step regardless of the return value. If an agent checks off a step before hanging, the stage can advance or finish even though the session was killed partway through. This contradicts design decision 29 and plan step 10, which require a timed-out session to be a failed attempt.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts`, treat a timeout or incomplete session as a failed attempt even when it changed the progress log, while preserving the intended handling of ordinary nonzero exits.

### 4. A failed process can publish a successful lane result

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:108`
- **What is wrong:** The caller marks a lane failed when its process exits nonzero or abnormally, but this function returns any existing worktree result unchanged. If the child writes an all-done result and then fails before exiting, the saved result still says all targets are done and has no To-unblock line. This violates plan step 16 and design decisions 31 and 33 for failed lanes.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`, reconcile the result with `run.state` and emit a failed-lane result ending in a To-unblock line when the child failed despite a successful-looking worktree result.

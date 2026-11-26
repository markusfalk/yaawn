# Review: #164 — chunk 2 of 17

## Verdict

blocking: 4
findings: 4

The repair and conflict paths have guardrail and outside-cause handling gaps that can leave prohibited changes behind or continue a lane that should stop.

## Findings

### 1. A repair can move a skip marker onto a different test

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts:245`
- **What is wrong:** The guard compares only the total number of each marker in a file. A repair can remove an existing `it.skip` from one test and add `it.skip` to a failing test in the same file; the count is unchanged and the new skipped test is accepted. This violates plan decision 16, which prohibits added skip markers, and weakens the guardrail against unattended test suppression.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts`, compare marker-bearing additions against the actual pre-session diff or equivalent test identities so moving a marker to a different test is rejected while unchanged markers remain allowed.

### 2. Undoing a repair does not restore the index

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts:444`
- **What is wrong:** The snapshot and restore cover working-tree content but never capture or restore the real index. If a repair stages a forbidden CI change and the guard restores the worktree, the forbidden version remains staged; likewise a staged change with its worktree reset to the original is invisible to the tree comparison. The session is therefore not restored to its pre-session state as required by plan step 6 and decision 16, and a subsequent Git operation can retain or commit the rejected change.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-guard.ts`, snapshot and validate the real index as well as the worktree, and restore its original entries whenever a repair is undone or reject index changes before proceeding.

### 3. Failed conflict sessions leave unrelated edits behind

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/main-sync.ts:190`
- **What is wrong:** When a conflict session edits an unrelated file, `commitResolvedMerge` detects it and returns a problem, but this path only aborts the merge. The pre-session repair snapshot is not restored when the guard itself passed, and `git merge --abort` does not remove unrelated untracked files or reliably revert unrelated edits. Those unauthorized edits remain in the failed lane despite plan decision 9 limiting the session to conflicted files.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/main-sync.ts`, retain the pre-conflict snapshot and restore the session's changes when resolution fails before aborting the merge, including unrelated added files.

### 4. An outside repair verdict does not stop later targets

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/implement-stage.ts:134`
- **What is wrong:** An `outside: expired login`, `outside: full disk`, or `outside: undeclared tool` verdict stops this stage and records a blocker, but does not set the lane's `handle.outsideCause`. The target runner uses that field to skip remaining targets, so an outside cause reported by an implement repair lets the lane continue launching work on later targets. This violates plan decisions 7 and 32.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/implement-stage.ts`, propagate an outside repair verdict to the lane's outside-cause state before stopping so subsequent targets are skipped with the same unblock reason.

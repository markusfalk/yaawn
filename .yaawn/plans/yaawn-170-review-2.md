# Review: #170 — chunk 2 of 4

## Verdict

blocking: 3
findings: 3

The update path has gaps in conflict-session isolation, retry handling, and shutdown. These can leave unexpected edits or work running after the launcher stops.

## Findings

### 1. The conflict guard misses edits to existing untracked plan files

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts:178`
- **What is wrong:** The repair snapshot excludes `.yaawn/plans`, while the subsequent merge check only compares the names of pre-existing untracked files, not their contents. If a conflict session edits an existing untracked plan or progress file outside the conflict list, neither check notices it, and the update can succeed with that edit still present. On failure, restoring the snapshot also cannot restore its original contents. This violates design decisions 5 and 6 and the OWASP exceptional-conditions check for rolling back partial work.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts`, snapshot and compare the contents of non-session plan files as well, and restore unexpected changes before treating the conflict as settled or undone.

### 2. A failed conflict session can be retried instead of stopping

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts:121`
- **What is wrong:** `runSession` automatically starts another agent session after a waitable outage or usage-limit response. A first session can therefore edit conflict files and fail, then a second session can continue from those edits and be accepted. The wait can also hold up every pre-launch update for a long time. Design decision 6 and the answer to question 3 require one session, with a failed session treated as unsettled.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts`, invoke the conflict agent through a single-attempt session path and treat any failed attempt as unsettled so its changes are undone.

### 3. Pre-launch updates run before shutdown handling is installed

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.ts:531`
- **What is wrong:** The launcher awaits all pre-launch child updates before registering its signal handlers at line 541. If the launcher receives a termination signal while a child is fetching or running a conflict session, the launcher exits without stopping or waiting for that child. The orphan can continue changing the issue worktree after the run has stopped, violating the OWASP exceptional-conditions requirement to clean up multi-step operations and the plan's controlled conflict-session flow.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.ts`, install shutdown handling before starting pre-launch updates and ensure it terminates and waits for the update process and its descendants before exiting.

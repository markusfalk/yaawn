# Review: #170

## Verdict

blocking: 13
findings: 13

Reviewed in 4 chunk(s), split by diff size.

- Chunk 1 of 4: The update has failure paths that can leave a merge unfinished or suppress its resolution report, and its work commits do not identify the step that created them.
- Chunk 2 of 4: The update path has gaps in conflict-session isolation, retry handling, and shutdown. These can leave unexpected edits or work running after the launcher stops.
- Chunk 3 of 4: The update has rollback and conflict-session safety gaps that can lose or leave changes behind while reporting the worktree as preserved.
- Chunk 4 of 4: The update flow has shutdown handling gaps and can omit settled files from lane results. All assigned files were reviewed.

## Findings

### 1. Report cleanup can bypass rollback

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-worktree-update.ts:324`
- **What is wrong:** The unguarded cleanup in `finally` can throw, for example if the conflict session creates a directory at the report path or the file cannot be removed. The exception escapes `settledOrNot` before `settleClash` can abort the merge and before `mergeWithWork` can restore the original HEAD. The command then reports failure while the worktree may still contain an open merge and the pre-update work commit. This violates plan step 3 and OWASP A10's rollback requirement.
- **Suggested change:** In `.yaawn/lib/yaawn-worktree-update.ts`, handle report cleanup failures without bypassing the merge outcome and ensure every exceptional path after the work commit runs the appropriate rollback.
- **Action:** fixed — report removal can no longer throw (`removeReport`), any throw while settling becomes unsettled (merge aborted), and any throw after the work commit becomes `failed` with the pre-update HEAD restored, `packages/workflow/agents/lib/yaawn-worktree-update.ts`

### 2. A failed note write silently loses the step-end report

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-worktree-update.ts:200`
- **What is wrong:** `writeNote` ignores all errors, yet `settleWith` returns success. If the git directory is unwritable or note creation otherwise fails, design or document proceeds and its usage recorder has no note to print, so the developer never sees the promised per-file resolutions at the step's end. Keeping the text in the commit does not supply the planned end-of-step report. This violates design decision 15 and plan steps 3 and 9.
- **Suggested change:** In `.yaawn/lib/yaawn-worktree-update.ts`, propagate note persistence failures and preserve a reliable way to report every settled file at the step's end, with a clear failure if that cannot be done.
- **Action:** fixed — a note that cannot be written now makes the clash unsettled and the update is undone, so success is never reported without the step-end note, `packages/workflow/agents/lib/yaawn-worktree-update.ts`

### 3. Work commits always identify the step as pending

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts:154`
- **What is wrong:** Every caller uses the hard-coded `pending` step, so uncommitted work is committed as `chore(yaawn): pending work before merging main for #<n>` even when design, document, or implement initiated the update. Plan step 2 and design decision 7 require the actual step in that commit message; the shared library supports it, but the CLI never supplies it.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts`, accept and validate the initiating step and pass it to `updateWorktreeFromMain` for each caller.
- **Action:** fixed — `issue-worktree.ts --update` requires `--step <design|document|implement>` (allowlist) and passes it to the work commit; the launcher passes `implement`; design/document SKILLs updated, `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/lane-update.ts`

### 4. The conflict guard misses edits to existing untracked plan files

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts:178`
- **What is wrong:** The repair snapshot excludes `.yaawn/plans`, while the subsequent merge check only compares the names of pre-existing untracked files, not their contents. If a conflict session edits an existing untracked plan or progress file outside the conflict list, neither check notices it, and the update can succeed with that edit still present. On failure, restoring the snapshot also cannot restore its original contents. This violates design decisions 5 and 6 and the OWASP exceptional-conditions check for rolling back partial work.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts`, snapshot and compare the contents of non-session plan files as well, and restore unexpected changes before treating the conflict as settled or undone.
- **Action:** fixed — untracked/ignored files under `.yaawn/plans` and `.yaawn/metrics` (except the session's run files) are copied and hashed before the session and restored after it; any change makes the clash unsettled, `packages/workflow/agents/skills/yaawn-implement/scripts/unguarded-files.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts`

### 5. A failed conflict session can be retried instead of stopping

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts:121`
- **What is wrong:** `runSession` automatically starts another agent session after a waitable outage or usage-limit response. A first session can therefore edit conflict files and fail, then a second session can continue from those edits and be accepted. The wait can also hold up every pre-launch update for a long time. Design decision 6 and the answer to question 3 require one session, with a failed session treated as unsettled.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/main-update-conflict.ts`, invoke the conflict agent through a single-attempt session path and treat any failed attempt as unsettled so its changes are undone.
- **Action:** fixed — the conflict session runs through the new single-attempt `runSessionAttempt` (no wait, no rerun); any failed attempt is unsettled and undone, `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts`

### 6. Pre-launch updates run before shutdown handling is installed

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.ts:531`
- **What is wrong:** The launcher awaits all pre-launch child updates before registering its signal handlers at line 541. If the launcher receives a termination signal while a child is fetching or running a conflict session, the launcher exits without stopping or waiting for that child. The orphan can continue changing the issue worktree after the run has stopped, violating the OWASP exceptional-conditions requirement to clean up multi-step operations and the plan's controlled conflict-session flow.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.ts`, install shutdown handling before starting pre-launch updates and ensure it terminates and waits for the update process and its descendants before exiting.
- **Action:** fixed — the signal handler is registered before the pre-launch updates; update children run in their own process group, which is stopped and awaited; no further update or lane starts once stopping, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/lane-update.ts`

### 7. Rollback loses the original staged version

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-worktree-update.ts:362`
- **What is wrong:** The pre-update commit stages the entire working tree, and this reset restores only HEAD, not the original index. If a file has different staged and unstaged edits, `git add -A` overwrites the staged version and the mixed reset leaves only the working-file version. The staged-only content is lost even though plan step 3 and design decision 7 promise to undo the update and preserve the original work.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-worktree-update.ts`, snapshot the original index before staging and restore it on every failed update, along with the original HEAD and working files.
- **Action:** fixed — the original index is saved with `git write-tree` before the work commit and restored with `read-tree` after the HEAD reset on every undo, `packages/workflow/agents/lib/yaawn-worktree-update.ts`

### 8. Report cleanup can bypass the entire rollback

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-worktree-update.ts:324`
- **What is wrong:** If the resolver creates a directory at the report path, or removal otherwise fails, `rmSync` throws from `finally`. That rejection bypasses both `settleClash`'s merge cleanup and `mergeWithWork`'s restoration, leaving the merge and the pre-update work commit in place. This violates plan step 3 and OWASP A10's rollback requirement; the launcher can then start the lane after the child exits with an error.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-worktree-update.ts`, handle report cleanup errors without bypassing merge cleanup and ensure the outer update always attempts rollback when resolution throws.
- **Action:** fixed — covered by the change for finding 1 (cleanup never throws; every throw after the work commit runs the undo), `packages/workflow/agents/lib/yaawn-worktree-update.ts`

### 9. Conflict sessions can alter ignored files without detection

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts:178`
- **What is wrong:** The repair snapshot excludes ignored files, and the later merge check also lists untracked files with `--exclude-standard`. A conflict session can therefore overwrite an ignored local file outside the conflict list and still be accepted; an unsuccessful session cannot restore that file either. This violates design decisions 5, 6, and 26 and the OWASP A06 trust boundary requiring edits to be limited to clashing files.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts`, enforce and verify the allowed-file boundary for ignored files as well, preserving their original content if the session changes them.
- **Action:** fixed — every ignored file in the worktree is guarded (copy + hash within caps, metadata stamp beyond); any change is restored where possible and makes the clash unsettled, naming files not put back, `packages/workflow/agents/skills/yaawn-implement/scripts/unguarded-files.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts`

### 10. Failed restoration is reported as successful

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts:111`
- **What is wrong:** The update explicitly returns a reason containing `worktree not restored` when abort or reset fails, but the attended formatter always appends `worktree left as it was`. The resulting contradictory FAIL line tells the developer the tree is safe even when it may still contain a merge or partial edits. This violates design decision 26 and OWASP A10.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`, distinguish restoration failures from restored failures and report the actual worktree state without claiming it was left unchanged.
- **Action:** fixed — results carry a structured `restored: false` when an undo step fails; the attended FAIL line says `worktree NOT restored — check <path>` instead of `worktree left as it was`, and an unattended not-restored update exits 2, `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`, `packages/workflow/agents/lib/yaawn-worktree-update.ts`

### 11. Pre-launch updates run before shutdown handling is installed

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:531`
- **What is wrong:** The launcher awaits every pre-launch update before registering its signal handlers. If the launcher receives a process-directed SIGTERM while an update or its conflict session is running, it exits without stopping or waiting for that child, which can continue changing the issue worktree after the launcher has ended. This violates the plan's rollback and worktree-safety decisions and the OWASP A10 resource-cleanup check.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, install shutdown handling before starting pre-launch updates, stop and wait for the active update on a signal, and prevent subsequent updates or lanes from starting.
- **Action:** fixed — covered by the change for finding 6, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`

### 12. Stopping a lane does not stop the update's process tree

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:467`
- **What is wrong:** The new lane-start update adds the `npx` wrapper to `children`, but the existing shutdown path sends SIGTERM only to that wrapper. The `tsx` process and its conflict session can survive the wrapper, so the launcher can close the lane and commit metrics while the update is still editing or merging the same worktree. This violates the plan's worktree-safety decision and OWASP A10's resource-cleanup and concurrency checks.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, manage the update's actual process tree on shutdown and wait until the update and its conflict session have stopped before closing the lane.
- **Action:** fixed — the update child stops and awaits its conflict session (SIGTERM, SIGKILL after 5 s) and undoes the merge before exiting; the launcher waits up to 15 s for the update group, then kills it, reports the worktree as not restored, and skips that lane's metrics commit, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`

### 13. Lane results silently omit settled conflicts after the first 50

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:365`
- **What is wrong:** `laneUpdateLines` retains at most 50 `main:` lines, and this call saves only those retained lines in the lane result. A merge settling 51 or more files therefore reports a successful update but omits the remaining files; the unattended update has already deleted its note, so the omitted lines cannot be recovered by the lane. The same filtering occurs before launch. This violates design decision 15, which requires a result line for each settled file.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, preserve and append a bounded, validated report that includes every settled file for both pre-launch and lane-start updates, rather than silently dropping lines after 50.
- **Action:** fixed — lines past the 50-line cap or a cut 64 KiB stream are no longer dropped silently: one `main: … <n> more settled files not listed — the merge commit lists every settled file` line is appended, for pre-launch and lane start, `packages/workflow/agents/skills/yaawn-implement/scripts/lane-update.ts`

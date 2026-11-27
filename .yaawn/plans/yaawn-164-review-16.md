# Review: #164 — chunk 16 of 17

## Verdict

blocking: 2
findings: 2

The chunk has two failure-path defects that prevent the lane from stopping or giving a usable recovery instruction as planned.

## Findings

### 1. Verify continues after an outside cause in a repair session

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts:193`
- **What is wrong:** Plan steps 9 and 10 require an expired login, full disk, undeclared tool, or lasting outage found by an agent session to end the lane. `runSession` records such a cause on `handle.outsideCause`, but this path ignores it and treats a missing verdict as a repair. The loop reruns verification and can fetch and merge main or consume further repair attempts before the target stops. A guard violation also returns `undone` without checking the outside cause.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts`, check `handle.outsideCause` after the guard has handled the session's changes and stop the repair loop with a foreign failure before retrying verification or syncing main.

### 2. Conflict recovery asks to resolve an aborted merge

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts:119`
- **What is wrong:** Plan steps 12 and 16 require the run to abort an unresolvable merge and provide an actionable unblock line. The conflict handler aborts the merge before recording this blocker, so the worktree no longer contains the conflicts or an in-progress merge to resolve and commit. Following this instruction cannot complete the stated action.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts`, tell the developer to initiate the merge of the remote default branch again before resolving the named conflicts and committing it, then relaunch the lane.

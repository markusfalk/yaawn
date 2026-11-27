# Review: #170 — chunk 4 of 4

## Verdict

blocking: 3
findings: 3

The update flow has shutdown handling gaps and can omit settled files from lane results. All assigned files were reviewed.

## Findings

### 1. Pre-launch updates run before shutdown handling is installed

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:531`
- **What is wrong:** The launcher awaits every pre-launch update before registering its signal handlers. If the launcher receives a process-directed SIGTERM while an update or its conflict session is running, it exits without stopping or waiting for that child, which can continue changing the issue worktree after the launcher has ended. This violates the plan's rollback and worktree-safety decisions and the OWASP A10 resource-cleanup check.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, install shutdown handling before starting pre-launch updates, stop and wait for the active update on a signal, and prevent subsequent updates or lanes from starting.

### 2. Stopping a lane does not stop the update's process tree

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:467`
- **What is wrong:** The new lane-start update adds the `npx` wrapper to `children`, but the existing shutdown path sends SIGTERM only to that wrapper. The `tsx` process and its conflict session can survive the wrapper, so the launcher can close the lane and commit metrics while the update is still editing or merging the same worktree. This violates the plan's worktree-safety decision and OWASP A10's resource-cleanup and concurrency checks.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, manage the update's actual process tree on shutdown and wait until the update and its conflict session have stopped before closing the lane.

### 3. Lane results silently omit settled conflicts after the first 50

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:365`
- **What is wrong:** `laneUpdateLines` retains at most 50 `main:` lines, and this call saves only those retained lines in the lane result. A merge settling 51 or more files therefore reports a successful update but omits the remaining files; the unattended update has already deleted its note, so the omitted lines cannot be recovered by the lane. The same filtering occurs before launch. This violates design decision 15, which requires a result line for each settled file.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, preserve and append a bounded, validated report that includes every settled file for both pre-launch and lane-start updates, rather than silently dropping lines after 50.

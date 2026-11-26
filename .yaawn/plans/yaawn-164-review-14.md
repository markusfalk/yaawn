# Review: #164 — chunk 14 of 17

## Verdict

blocking: 3
findings: 3

The session timeout can leave child processes running, and two boundary cases prevent the planned timeout and conflict-repair behavior from working correctly.

## Findings

### 1. Escalation is cancelled while descendants can still run

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:345`
- **What is wrong:** When a timed-out session's group leader exits on SIGTERM, this cancels the scheduled SIGKILL. `killLeftovers` sends only another SIGTERM, so a descendant that ignores SIGTERM can keep running and modifying the worktree after the stage has resumed. This violates plan step 10 and decision 29, which require the timed-out process group to be killed, and the OWASP A10 resource-cleanup check.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`, ensure surviving members of a timed-out process group are terminated before the session settles, including when the group leader exits before the grace period.

### 2. Large valid session timeouts fire immediately

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:292`
- **What is wrong:** Node timers overflow above 2,147,483,647 ms and fire almost immediately. The settings accept positive whole minutes, so a valid `sessionTimeoutMinutes` of 35792 or more causes every session to time out immediately instead of after the configured duration. This violates plan steps 3 and 10 and decision 29.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`, schedule long session timeouts in bounded intervals until the configured deadline, as the wait implementation already does.

### 3. Conflict prompt changes valid file names

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts:427`
- **What is wrong:** `sanitizeStepText` collapses repeated whitespace, replaces backticks, and truncates long strings. Those characters and long paths can occur in valid Git file names, so the conflict session is told to edit a different path and cannot resolve the actual conflict. This violates plan step 12 and decision 9.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`, represent conflict paths losslessly in a safely delimited or escaped format and instruct the session how to interpret that format.

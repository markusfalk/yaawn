# Review: #200 — Security & privacy, part 1 of 1

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The review fails closed on unlistable changes, but its new failure reporting can disclose internal error details in the issue result.

## Findings

### 1. Listing errors expose internal details in the issue result

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts:377`
- **What is wrong:** The complete message from any listing exception is put into the blocker and then the To-unblock line, which is included in the issue result. Git and filesystem errors can contain local paths and other environment details; converting the message to plain text and truncating it does not remove those details. This violates the A02 and A10 checks requiring generic user-facing errors without system details.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`, map listing failures to safe, predefined diagnostic messages or error categories before recording the blocker, keeping raw exception details out of the issue result.

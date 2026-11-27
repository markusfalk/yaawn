# Review: #164 — chunk 8 of 17

## Verdict

blocking: 3
findings: 3

The review found three blocking problems in verification recovery and the conflict unblock instruction. The specified chunk was reviewed against the requested axes.

## Findings

### 1. Outside causes do not stop the verification repair loop

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts:193`
- **What is wrong:** When a verification repair session detects an expired login, full disk, or lasting outage, `runSession` records `handle.outsideCause`, but this function continues as if the repair completed and can return `repaired`. The loop reruns all verification commands and may attempt further repairs; if a flaky command now passes and there is no saved repair diff, the target can even be recorded as passed despite the outside cause. This violates design decisions 6 and 7, which require the lane to stop on a known outside cause.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts`, check the session's outside cause immediately after `runSession` and stop the repair loop with a foreign failure before rerunning verification.

### 2. Relaunch discards repairs that still need review

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts:384`
- **What is wrong:** If verification repairs make the commands pass but the repair review finds a weakened test or cannot produce a readable report, verification fails while the repair changes remain in the worktree. On relaunch this call removes their saved diffs before the commands run; if they still pass, there are no current repair diffs and the review is skipped, so the same unreviewed or known-weakened changes can receive a passed verification record. This violates design decision 17's repair-review guardrail.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/verify-stage.ts`, retain and review outstanding repair diffs across a failed verification relaunch until their review succeeds or the corresponding changes are removed.

### 3. Conflict unblock instruction assumes an active merge

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/unblock.ts:119`
- **What is wrong:** The conflict recovery path aborts the unsuccessful merge before recording this blocker, so the worktree normally has no merge or conflict markers to resolve and no merge to commit. Telling the developer to resolve and commit that already-aborted merge omits the action needed to recreate it, contrary to design decisions 9 and 31's actionable unblock instruction.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/unblock.ts`, tell the developer to start the merge of the remote default branch again before resolving and committing its conflicts, then relaunch the lane.

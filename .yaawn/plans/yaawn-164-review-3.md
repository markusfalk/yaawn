# Review: #164 — chunk 3 of 17

## Verdict

blocking: 3
findings: 3

The review found three failure paths that can bypass the planned checks or report a failed attempt as successful.

## Findings

### 1. Main checks stop after three merges

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-loop.ts:97`
- **What is wrong:** The loop skips every subsequent main check after three successful or conflict-resolved merges. If main moves again while a stage is still repairing, the next repair runs without fetching and rerunning against the new main. This violates design decision 8 and plan step 12, which require the check before each repair session; the only planned limits are on repair sessions, not merges.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-loop.ts`, remove the merge-count cutoff and check main before each repair as specified.

### 2. A timed-out fix pass can be treated as successful

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/review-stage.ts:396`
- **What is wrong:** `runPassOnce` records but otherwise ignores the session result. A timed-out session returns `null`, yet if it checked its steps before hanging, or timed out before creating any fix steps in an otherwise completed progress log, `attempt` reports success and the target can proceed. This violates design decision 29: a timed-out session is a failed attempt.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/review-stage.ts`, retain the incomplete session result and make the fix attempt fail and enter the repair loop even when the progress log has no unchecked steps.

### 3. An incomplete repair review can pass as a clean review

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/repair-review.ts:112`
- **What is wrong:** A report containing `## Verdict` and `weakened: 0` but no `## Findings` section is accepted because the missing section produces zero finding bodies. A session can therefore leave a truncated report and still pass the weakened-test check, contrary to design decision 17 and the fail-closed review contract.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/repair-review.ts`, require a Findings section and an explicit `No findings.` for a zero verdict before accepting the report; retry incomplete reports.

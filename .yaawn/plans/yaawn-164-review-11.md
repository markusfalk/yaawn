# Review: #164 — chunk 11 of 17

## Verdict

blocking: 5
findings: 5

The chunk has failures in fix-stage completion, repair budgets, and synchronization with main, as well as added comments that violate the clean-code rules.

## Findings

### 1. A failed fix session can pass without fixing any findings

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts:320`
- **What is wrong:** Plan step 8 requires unchecked fix work to trigger a repair. If the fix session times out or fails before adding fix steps, the existing implementation progress log can still contain only checked steps. `attempt` ignores the session result and `outcome` treats that log as a pass, so even blocking review findings can remain unfixed while the lane continues. An outside cause can similarly be missed because `stopBeforeRepair` is reached only after a failed attempt. This violates the plan's fix and cause-check decisions.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/review-stage.ts`, propagate incomplete sessions and outside causes into a failed attempt, and require evidence that the applicable findings were processed before passing the fix stage.

### 2. Repair review retries receive a fresh stage budget

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts:280`
- **What is wrong:** Plan step 14 requires unreadable repair-review reports to be retried under the fix or verify stage's budget. Starting a new `runRepairLoop` resets both counters, so a stage that already used ten repairs can start additional retries, exceeding the per-stage cap and bypassing its no-progress history.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts`, run report retries using the originating stage's remaining repair budget and progress streak.

### 3. The loop stops checking main after three merges

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts:97`
- **What is wrong:** The new merge cap silently skips every subsequent fetch after three merges. If main advances again before a later failure, the stage starts a repair without incorporating a potentially relevant fix. This contradicts design decision 8 and plan step 12, which require the check before a repair on each failure and do not set a merge limit.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`, remove the merge-count cutoff and continue checking main before each eligible repair.

### 4. A repair review can pass without a findings section

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts:111`
- **What is wrong:** A report containing `## Verdict` and `weakened: 0` but no `## Findings` produces an empty findings list and is accepted as clean. An incomplete report therefore bypasses the required review of saved repair diffs instead of being retried, contrary to plan step 14 and OWASP A10's fail-closed handling.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts`, require a present, readable Findings section before accepting a zero-finding verdict.

### 5. Added comments restate code behavior

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts:71`
- **What is wrong:** The added comment repeats what `sectionLines` already expresses, and similar explanatory and redundant comments occur throughout the new repair-loop and review code. The applicable clean-code comments rule prohibits redundant comments and requires code to express behavior instead.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-review.ts` and the other changed files in this chunk, remove redundant explanatory comments and use descriptive names where clarification is needed.

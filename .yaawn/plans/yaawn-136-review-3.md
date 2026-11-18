# Review: #136 — chunk 3 of 4

## Verdict

blocking: 4
findings: 6

Reviewed all six assigned files against the implementation plan, applicable clean-code instructions, and matching OWASP references. Static review found outcome-visibility and aggregation defects, a test-expectation rule violation, and two non-blocking refactoring opportunities.

## Findings

### 1. Outcome reporting is unreachable without token usage

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/index.ts:106`
- **What is wrong:** The new enrichment and outcome-reporting path is placed after the existing token-only early return. A log containing a valid PR outcome and workflow runs whose sessions have no usage therefore prints only the implement-plan hint: it never enriches the PR, displays its timeline, or renders outcome aggregates. This violates plan steps 1-4 and 8: recorded outcomes and failed/stopped workflow history must not depend on having token measurements.
- **Suggested change:** In `packages/workflow/cli/src/metrics/index.ts`, separate the token-trend availability check from outcome availability. Preserve the hint for genuinely empty data, but allow recorded outcomes and their associated runs through enrichment, aggregates, and issue selection even when their token usage is unavailable.

### 2. A removed value label never clears the cached classification

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/aggregates.ts:145`
- **What is wrong:** Any historical `value-class` line takes precedence over every issue-label snapshot, regardless of log order. For example, after a Commercial value-class line, a newer issue outcome with `labels: ["Yaawn: Story"]` still contributes the issue to Commercial. This happens through the normal enrichment path when someone removes the value label: the updated label snapshot is cached, but there is no replacement value-class line. Backlog and effort shares remain incorrectly classified both online and offline, contrary to plan step 4 and the log-order folding and current-backlog decisions.
- **Suggested change:** In `packages/workflow/cli/src/metrics/aggregates.ts`, fold classification-bearing events in log order. A newer issue outcome with a recorded labels array must replace or clear the classification; retain the earlier classification only when the later event does not record labels.

### 3. Missing usage silently lowers the resolved-issue cost

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/aggregates.ts:105`
- **What is wrong:** `sessionTokens` turns absent or rejected usage into zero, and every merged issue still enters `resolvedIssues`. Consequently, one resolved issue with 1,000 recorded tokens plus another resolved issue whose usage is missing produces an apparently complete average of 500 tokens per resolved issue. The second cost is unknown, not a measured zero. Unlike the existing trend path, which requires token data and retains missing-usage counts, the new aggregate loses that distinction. This violates the clean-code fail-fast/strong-data-model guidance and makes the plan step 4 cost metric misleading.
- **Suggested change:** In `packages/workflow/cli/src/metrics/aggregates.ts`, retain usage availability separately from token totals. Keep all merged issues in outcome counts, but expose a measured-cost cohort or an explicitly incomplete cost result rather than including unmeasured issues as zero-cost observations.

### 4. New timestamp assertions reuse the production formatter

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/index.test.ts:944`
- **What is wrong:** The PR-panel expectation calls the same `localMinute(Date.parse(...))` formatter as production. The new timeline helper at line 974 and waiting-time assertion at line 1035 do the same. A formatter regression can therefore change actual and expected text together without failing these checks. This violates the explicit clean-code testing rule that expected values come from an independent source, not the implementation's calculation.
- **Suggested change:** In `packages/workflow/cli/src/metrics/index.test.ts`, make the new timestamp expectations literal worked examples under a controlled timezone, or construct fixtures with known local date components and assert literal local timestamps. Do not call the production date formatter to construct expected panel or timeline text.

### 5. The log-writing fixture helper is duplicated

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/metrics/index.test.ts:1040`
- **What is wrong:** The added edge-case suite repeats the identical `writeLog` helper added at line 968 and already present at line 799. Several new tests also repeat its direct file-writing expression. This adds DRY debt and gives fixture serialization several places to drift.
- **Suggested change:** In `packages/workflow/cli/src/metrics/index.test.ts`, move the shared `writeLog(lines)` helper to file scope and reuse it across the relevant describe blocks and new outcome fixtures.

### 6. Timeline assembly mixes milestone extraction and duration calculation

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/metrics/issue-details.ts:190`
- **What is wrong:** The new `timelineOf` function combines issue/PR/deployment milestone construction, workflow-run mapping, filtering, sorting, adjacent-duration calculation, total calculation, and waiting-state assembly. It also sorts the runs before sorting the complete milestone list again. This leaves function-size and abstraction-level debt under the clean-code axis; adding another milestone requires navigating unrelated timing mechanics.
- **Suggested change:** In `packages/workflow/cli/src/metrics/issue-details.ts`, extract recorded milestone collection and stage-duration calculation into focused helpers, leaving `timelineOf` to assemble the result. Sort the complete milestone list once while preserving the existing tie order.

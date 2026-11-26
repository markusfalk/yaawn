# Review: #165 — chunk 4 of 4

## Verdict

blocking: 4
findings: 4

The new report can omit recorded agent activity and failure counts, and it does not consistently apply the planned ordering and stage-counting rules.

## Findings

### 1. Repair and conflict sessions do not count toward agent stages

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures.ts:134`
- **What is wrong:** Plan step 3 counts sessions by their stage prefix, including retries. The shared session-name parser classifies labels such as `implement-conflict-1`, `fix-repair-review`, and `verify-conflict-1 retry 1` as `other`, which this mapping discards. An agent that only ran one of those sessions in a stage gets no credit for that stage, skewing its failure rate or omitting it from the comparison.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures.ts`, recognize the recorded conflict and repair-review label patterns and their retries when mapping sessions to stages.

### 2. Per-agent failure counts are cut off on narrow terminals

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures-render.ts:68`
- **What is wrong:** The entire per-agent line is shortened as one string. At 40 columns a long agent name, or several agents on one cause, can hide a count or whole agent entries. This violates Design Decision 10 and the plan's requirement to retain per-agent counts while fitting the terminal.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures-render.ts`, lay out the agent entries so every count remains visible, shortening names and wrapping entries across indented lines when necessary.

### 3. Failed stages are credited to an agent that did not run them

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures.ts:124`
- **What is wrong:** The failed stage is always added for `stageAgent`, even when a session in that same stage names a different agent, and even when the stage is missing. Plan step 3 counts the configured agent as a fallback when the failed stage ran no session; otherwise the sessions identify who ran it. For example, a review session by Claude with `stageAgent: codex` adds a review stage to both agents, inflating Codex's denominator and changing its failure rate.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures.ts`, add the failed-stage fallback only for a known failed stage with no session in that stage, and count session agents for stages that did run sessions.

### 4. Tied causes are sorted by internal ID instead of displayed name

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/failures.ts:75`
- **What is wrong:** Design Decision 12 and plan step 2 require ties in count and latest failure to sort by cause name, but the comparator sorts the IDs. For example, `disk-full` precedes `gh-login`, placing “full disk” before “expired gh login” when both have the same count and latest timestamp.
- **Suggested change:** In `packages/workflow/cli/src/metrics/failures.ts`, sort tied causes by their displayed names, passing the report texts into the ordering where needed.

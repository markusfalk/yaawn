# Review: #122

## Verdict

blocking: 2
findings: 2

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The implementation in this chunk is largely aligned with the plan and design decisions for unified Vibe usage/peak handling, but one changed file is outside the documented plan scope for #122 and should be removed before merge.
- Chunk 2 of 2: The chunk mostly implements the planned Vibe step-usage work and documentation updates, but it has one blocking correctness gap: a read failure in unified Vibe child-session discovery is silently ignored instead of warning and recording no data.

## Findings

### 1. Unplanned metrics run artifact included in the chunk

- **Severity:** blocking
- **Location:** `.yaawn/metrics/runs/yaawn-122.jsonl:1`
- **What is wrong:** This file change is outside the issue plan scope (`.yaawn/plans/yaawn-122-llm-plan.md` does not include `.yaawn/metrics/runs/yaawn-122.jsonl` in its files/steps). It is a transient run artifact rather than implementation code/docs for the fix, so it violates the plan axis rule to flag out-of-scope changes.
- **Suggested change:** In `.yaawn/metrics/runs/yaawn-122.jsonl`, remove this file from the #122 change set (do not include it in the issue’s implementation diff) so the chunk contains only planned code/test/docs changes.
- **Action:** unresolved — not applied — the file is the issue's per-run metrics log, which the metrics README says is written in the issue's worktree and committed with the issue's branch; it is intended workflow output, and deleting it would destroy the run's metrics

### 2. Unreadable unified child-session metadata is silently dropped

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts:458`
- **What is wrong:** `unifiedVibeMetas()` catches all errors while reading/parsing `meta.json` and silently skips those sessions. This can hide child sessions linked via `parent_session_id`, causing undercounted Vibe usage/peak without warning, which violates the plan/security expectation that read failures are surfaced and recorded as no data rather than silently producing partial metrics.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, change unified-session meta discovery to fail loud for unreadable/unparseable unified `meta.json` (so `orWarn(...)` records no data), or explicitly propagate a failure state that makes `windowRecord()` return `{ usage: null, peakContext: null }` with a warning instead of continuing with partial child-session traversal.
- **Action:** fixed — `unifiedVibeMetas()` skips only folders without a meta.json and throws on any other unreadable, unparseable, or non-object meta.json, so `orWarn` warns and records no data — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts` and `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts`

--- summary

#122 done
# Summary: #122 — Metrics report shows no data for Vibe interactive steps

## What was wrong

Think of the metrics log as a fuel receipt for each step. For Vibe, the receipt for the four interactive steps (prepare, create, save, verify) had the time on it, but the "fuel used" lines were blank. So the metrics report showed "no data" for Vibe's token usage and peak context.

- **Token usage** = how much text the AI read and wrote.
- **Peak context** = the biggest amount of text the AI had to hold in mind at once during the step.

## What changed

Like a meter reader visiting a logbook, the step recorder now reads Vibe's session log and writes the real numbers onto the step's line.

1. **Finds the right session.** `newestVibeSession` now looks in Vibe's newer folder layout (`logs/session/unified/<uuid>/`), not only the older one. A folder only counts as a session if it has a real `meta.json`, so helper folders like `continue-pointers` are ignored.
2. **Ties each step to one session.** The step's bookmark file is now named `vibe-<sessionId>-<step>.json`. If Vibe switches to a different session in the middle of a step, nothing is recorded, instead of mixing two sessions.
3. **Reads each AI call from the journal.** Every AI call leaves a `core_input` line in `journal/*.jsonl` with its token counts and a timestamp. Only calls inside the step's start–finish window count (both edges included).
4. **Counts each call once.** The same call can appear more than once in the log. Calls with the same `action_id` are counted only once — even across files and sessions.
5. **Includes subagents.** Sessions linked as children (via `parent_session_id` or `child_sessions` in `meta.json`) are added to the same total, because subagent work is part of the step's cost. The walk is capped at depth 4 and never loops.
6. **Records a real peak.** The largest single call in the window (input including cached tokens, children included) becomes the peak, marked `kind: "peak"`. This matches how Claude's peak already works.
7. **Shared helper.** A new `vibeTokens()` in `yaawn-tokens.ts` turns Vibe's usage into the common token format. It is now used both here and by the implement step's existing `vibeUsage`.

The result is written as one `{allAgents}` total plus a `kind: "peak"` peak — the format the metrics report already reads for Copilot and Claude. So the report itself did not change.

## What stays the same, on purpose

- **Older Vibe sessions** (the legacy layout) still record `usage: null` and the `lastTurn` peak. That format has no per-call records, so guessing would be wrong.
- **Safe reading.** The log is treated as untrusted. Symlinks are not followed, only regular files are read, and oversized or broken lines are skipped. If anything can't be read, the recorder prints a warning and records "no data". It never blocks the step.

## Tests and docs

- New tests in `step-usage.test.ts` and `peak.test.ts` cover: the full start/finish flow, `action_id` dedupe, window edges, an empty window, broken or oversized lines, an unreadable journal or child session, a mid-step session switch, child sessions in the total, and a child's larger call becoming the peak.
- Both copies of the metrics README (`.yaawn/metrics/README.md` and `packages/workflow/yaawn/metrics/README.md`) now explain how Vibe step lines are recorded. They were edited by hand rather than synced, because the two copies already differed on an unrelated line that a sync would have overwritten.
- Code changes are mirrored in both copies (`packages/workflow/agents/...` and `.yaawn/...`) via `npm run sync:self`.

## Changed files

- `packages/workflow/agents/lib/yaawn-tokens.ts` (+ `.yaawn/lib/` copy)
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `peak.ts`, `usage.ts`, `step-usage.test.ts`, `peak.test.ts` (+ `.yaawn/skills/` copies)
- `.yaawn/metrics/README.md`, `packages/workflow/yaawn/metrics/README.md`

## Manual checks

- **manual ui test (Definition of Done)** — no UI code changed. Check that the metrics report shows real Vibe numbers for prepare/create/save/verify instead of "no data".
- **Vibe subagents** — confirm that Vibe subagent sessions really are the ones linked via `parent_session_id`/`child_sessions` (local data showed only 2 linked sessions, and every `child_sessions` was empty). Also confirm a subagent session never becomes the "newest" session during a step — if it did, the step would record nothing.
### Review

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
### Verification

- step-1 passed — npm ci — .yaawn/plans/yaawn-122-verify-step-1.log
- step-2 passed — npm run typecheck — .yaawn/plans/yaawn-122-verify-step-2.log
- step-3 passed — npm run lint — .yaawn/plans/yaawn-122-verify-step-3.log
- step-4 passed — npm test — .yaawn/plans/yaawn-122-verify-step-4.log
- step-5 passed — npm run build:workflow — .yaawn/plans/yaawn-122-verify-step-5.log


run result: all 1 targets done

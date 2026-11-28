# Review: #183 — Correctness & robustness, part 1 of 1

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The change follows the plan steps and design decisions and meets AC-1 to AC-7. Stopped lanes stay on the untouched `stoppedResult` path, and malformed timing falls back to a dash. Two non-blocking gaps: the "lane total" row sums one target in a multi-target lane, and the session-side timing capture has no test. Good enough to ship.

## Findings

### 1. "lane total" row sums only the target's sessions, not the lane's, in a multi-target lane

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:388`
- **What is wrong:** `stageOverview` builds the `lane total` row from `usageCells(sessions)`. `finalResult` in `run-result.ts` passes it `outcome.usage.get(issue)`, the sessions of one target only. `runLines` sums every target of the lane for `run tokens:`. A lane runs several targets one after another (`runInOrder`). In that case each target's table shows a row labelled `lane total` whose tokens differ from the lane's `run tokens:` line. Design Decision 5 says "the lane-total row matches the run-tokens total line". The README documents the per-target sum, and single-target lanes match, so the impact is a misleading label rather than wrong per-stage data. That is why this is non-blocking.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, either rename `laneTotalLabel` to something like `target total` (and update the README/SKILL.md wording and the tests), or pass the lane's full session list to `stageOverview` for the total row so it matches `runLines`. Add a two-target `run-result.test.ts` case that pins the chosen behaviour.

### 2. No test covers the timing capture in `sessions.ts` (finished and stopped in-flight sessions)

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:491`
- **What is wrong:** Plan step 2 adds `startSessionWindow()` and wires it into two places: `runSessionOnce`, which passes `ranFor` to `recordUsage`, and `recordStoppedLane`, which spreads `sessionWindow()` into the in-flight session's record. The tests check that `recordUsage` stores a window it is handed (`session-usage.test.ts`) and that the parser keeps it (`metrics.test.ts`). Nothing checks that a real session attempt or a stopped lane's in-flight session records `startedAt`/`endedAt`, or that `startedAt` is not after `endedAt`. If either wiring regressed, every Time cell would silently fall back to the summed duration alone, and no test would fail.
- **Suggested change:** Add a test for `startSessionWindow` in a `sessions` test file: `startedAt` is fixed at creation, `endedAt` is read on call, and both are valid ISO strings with start ≤ end. Also add a `recordStoppedLane`/stop-path assertion that the in-flight session record carries both fields.

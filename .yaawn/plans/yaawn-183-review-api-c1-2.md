# Review: #183 — API & contract design, part 2 of 2

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

This part's interface changes follow Design Decisions 2, 5, 6, 8 and 9 and stay backward compatible: the reworked Stages and perspectives table formats, the trimmed `run(parent)` signature, and the additive run-metrics fields. One non-blocking gap: the README describes the timestamp format more loosely than the parser accepts. Good enough to ship.

## Findings

### 1. Metrics README states a looser timestamp format than the parser accepts

- **Severity:** non-blocking
- **Location:** `packages/workflow/yaawn/metrics/README.md:41`
- **What is wrong:** The README is the documented contract of the run-metrics JSONL format, and it says a `startedAt`/`endedAt` value "that is not a valid ISO timestamp is dropped on its own". The parser (`isIsoTimestamp` in `metrics.ts`) accepts only the exact `Date#toISOString` shape: UTC `Z`, milliseconds, and a round trip. Values like `2026-11-06T02:14:05Z` (no milliseconds) or `2026-11-06T03:14:05.000+01:00` (an offset) are valid ISO 8601, yet they are silently dropped. A reader or tool that writes or checks the log from the README would expect them to be kept. Design Decision 3 says ISO timestamps are "strictly parsed", so the strictness is intended — only the documentation of it is imprecise.
- **Suggested change:** In `packages/workflow/yaawn/metrics/README.md`, state the exact format: for example, "as UTC ISO timestamps in the exact `Date#toISOString` form (`2026-11-06T02:14:05.000Z`, milliseconds and `Z` required); any other value, even other valid ISO 8601 forms, is dropped on its own."

## Digest

- `stage-overview.ts` exports a new `UsageCells` (`agent`, `time`, `tokens`). `StageRow` drops `usage` and extends `Partial<UsageCells>`. `StageSession` gains optional `agent`, `startedAt`, and `endedAt` next to `durationMs`.
- `stageTable(rows, total?)` always renders `Stage | State | Agent | Time | Tokens`, then a `lane total` row (state `—`). Missing cells show `—`, and every cell passes `tableCell`.
- `stageOverview(issue, state, progress?, sessions = [], laneSessions = sessions)`: stage rows sum the target's sessions of that stage, and a stage that did not run keeps dashes. The lane-total row sums `laneSessions`.
- The Time cell is local `HH:MM:SS → HH:MM:SS (summed duration)`, built from the sessions that carry valid timing. Without start and end it shows the summed duration alone, and with no timing at all a dash. Agents are listed once each, in run order.
- `reviewPerspectivesSection(issue, sessions = [])` appends `Agent | Time | Tokens` after the cycle columns. Each perspective row sums the sessions whose label `perspectiveOfSession` maps to it.
- `target-run.ts`: `run(parent)` drops its `debug` parameter and calls `reportFinalResult(parent, outcome, agent)`. Tests are updated, including a failed lane with no session data that renders all dashes plus the lane-total row.
- Metrics README: the example session carries `agent`, `startedAt`, and `endedAt`. It documents the optional ISO `startedAt`/`endedAt`, and notes that `debug` is always `false` on new lines but stays in the schema.
- Expects from part 1: `perspectiveOfSession` in `session-files.ts`; strictly parsed `startedAt`/`endedAt`/`agent` on `LaneSession` (`metrics.ts`); `run-result.ts` passes target and lane sessions to `stageOverview` and passes sessions to `reviewPerspectivesSection`; `overnight.ts` calls `run(parent)` without `debug`.

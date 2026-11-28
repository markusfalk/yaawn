# Review: #183 — Security & privacy, part 2 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

No security or privacy problems in this part. Every new Agent, Time, and Tokens cell goes through `tableCell`, which strips control characters and escapes pipes. Malformed agent names and timestamps show a dash instead of being trusted. No secrets, paths, or personal data are newly exposed. Good enough to ship.

## Findings

No findings.

## Digest

- `stage-overview.ts`: the Stages table always has the columns Stage, State, Agent, Time, and Tokens, and ends with a `lane total` row. `StageRow` now extends `Partial<UsageCells>`, replacing the old `usage` debug cell.
- `StageSession` gains optional `agent` (`AgentName`), `startedAt`, and `endedAt` (ISO).
- Time is "earliest start → latest end (summed duration)" in local `HH:MM:SS`. A session counts toward the range only when both ends parse and end ≥ start. Records with only `durationMs` show the summed time alone. No timing at all shows a dash.
- Agent lists each non-empty agent once, in run order. Tokens come from `usageLine`.
- A stage that did not run (pending or skipped, or `progress.ran === false`) keeps dashes, whatever sessions name it.
- `stageOverview(issue, state, progress, sessions = [], laneSessions = sessions)`: stage rows sum the target's sessions matched by `stageOfSession`. The lane-total row sums `laneSessions`.
- `reviewPerspectivesSection(issue, sessions = [])`: each perspective row gains Agent, Time, and Tokens, summed over its sessions matched by `perspectiveOfSession`.
- Every cell, the new ones included, passes `tableCell` (control characters collapsed, `\` and `|` escaped).
- `target-run.ts`: `run(parent)` no longer takes `debug`, and `reportFinalResult` is called with three arguments. Tests are updated to match, including the fallback table with dashes and the lane-total row.
- `metrics/README.md`: documents `agent`, `startedAt`, and `endedAt` on session entries (malformed values are dropped), and that `debug` is always `false` on new lines.
- Expects from part 1: `perspectiveOfSession` in `session-files.ts`, and `metrics.ts` validating `agent` against the registry and timestamps as strict ISO. Also expects `run-result.ts` to pass `sessions` and `laneSessions`, and `reportFinalResult` to drop its `debug` parameter.

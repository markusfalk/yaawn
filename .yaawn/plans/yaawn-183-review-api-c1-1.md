# Review: #183 — API & contract design, part 1 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The interface changes in this part — CLI flag retirement, the additive run-metrics fields, the reworked result format, and the trimmed exported signatures — follow Design Decisions 2, 3 and 9 and stay backward compatible. Good enough to ship from this perspective.

## Findings

No findings.

## Digest

- CLI: `parseLaunchRequest` no longer returns `debug`; a legacy `--debug` is accepted and silently ignored (also when repeated). The usage lines drop `[--debug]`. `splitDebugFlag`/`debugFlag` are gone; the new export `dropDebugFlag` strips a `--debug` that an older parent copy may still append to `overnight.ts lane <issue>`.
- `parallel.ts`: `LaneRun.debug` removed; `laneProcessArgs` no longer appends `--debug`.
- Run-metrics JSONL (additive, DD 2/3): `LaneSession` gains optional `startedAt`/`endedAt` (`SessionWindow`, strict `Date#toISOString` format, each dropped on its own when malformed, session kept). `recordRunMetric` writes `debug: false` on every new line; the field stays in `RunMetric` (DD 9).
- Capture: `sessions.ts` adds `startSessionWindow()`, stores it on `InFlightSession.sessionWindow`, and passes it to `recordUsage` (new required last parameter) and to the stopped in-flight record.
- `session-files.ts`: new `perspectiveOfSession(label)` maps `review-<id>-c<n>-<part|whole>` and `fix-<id>-c<n>-<blocking|non-blocking|repair-review>` (retry suffix stripped) to the perspective id; ids follow `[a-z]+`, matching the perspective id pattern.
- `run-result.ts`: `TargetResultOptions.debug` replaced by `laneSessions` (defaults to the target's sessions); `runLines(outcome)` and `reportFinalResult(parent, outcome, agent)` drop `debug`; tokens lists are always rendered for done/failed results; `stageOverview(issue, state, progress, sessions, laneSessions)` and `reviewPerspectivesSection(issue, sessions)` are called with sessions always.
- `lane-results.ts`: the no-result failed-lane table is typed `StageRow[]` and relies on `stageTable` to render dash cells and the lane-total row.
- SKILL.md documents the new `Stage | State | Agent | Time | Tokens` table, the lane-total row, the perspective `Agent | Time | Tokens` columns, always-on token lists, the `debug`/`startedAt`/`endedAt` metric fields, and removes `--debug` from `<args>` and step 6.
- Expects from part 2: `stage-overview.ts` to export `StageRow`, `StageSession` (with agent/startedAt/endedAt), `stageTable(rows, total?)`, the 5-arg `stageOverview`, and the 2-arg `reviewPerspectivesSection`, with headers, `lane total`, `—`, and the `HH:MM:SS → HH:MM:SS (total)` cell as SKILL.md documents; `target-run.ts` `run(parent)` without `debug`; the metrics README to document the same fields.

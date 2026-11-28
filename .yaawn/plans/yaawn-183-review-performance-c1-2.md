# Review: #183 — Performance & scalability, part 2 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The new per-stage and per-perspective usage cells filter and fold the lane's session list (a few dozen records at most) once per row — a fixed 5–6 rows — at result-write time only; no I/O, hot path, or growth concern. Good enough to ship from a performance view.

## Findings

No findings.

## Digest

- `stage-overview.ts`: the Stages table always has Agent, Time, and Tokens columns plus a `lane total` row; the `--debug`-only usage column is gone.
- `stageOverview(issue, state, progress?, sessions = [], laneSessions = sessions)` fills each stage row from the target's sessions whose label maps to that stage (`stageOfSession`), and the lane-total row from every session of the lane; stages that did not run keep dashes.
- Time cell: local `HH:MM:SS → HH:MM:SS (summed duration)` from parsed `startedAt`/`endedAt` (malformed spans dropped), falling back to summed `durationMs` or a dash.
- Agent cell: distinct `agent` names in run order; Tokens cell: `usageLine` over the sessions.
- `reviewPerspectivesSection(issue, sessions = [])` adds Agent/Time/Tokens per perspective via `perspectiveOfSession`.
- `StageSession` gains optional `agent`, `startedAt`, `endedAt`; it expects part 1 (`sessions.ts`, `session-usage.ts`, `lane-results.ts`, `metrics.ts`) to record and pass these fields and to call `reportFinalResult` without a debug flag.
- `target-run.ts`: `run(parent)` drops the `debug` parameter; tests updated for the new table and signature.
- `metrics/README.md`: documents `startedAt`/`endedAt` per session and that `debug` is always `false` on new lines.

--- summary

#117 done
# Summary: #117 — Metrics report: show duration in addition to tokens

## The short version

Think of a delivery receipt. Until now, the metrics log showed what each run cost in tokens — the price — but not how long the trip took. This change tapes a stopwatch to every run and every overnight session. The elapsed time is written into the log next to the tokens, and all four views of the metrics report now show it. Runs logged before this change show `-`. Nothing breaks.

All 11 plan steps are checked off in the progress log.

## What changed and why

### 1. Starting the stopwatch where the work happens (the "writer")

Only the lane that runs the work can time it. A *lane* is one worker process that implements a plan. So the timing lives in the implement-plan scripts.

- `parallel.ts` notes when a lane starts (`startedAt`) and writes `durationMs` (end minus start) when the lane ends. This happens for **done, failed, and stopped** lanes alike, because slow failures are exactly the ones worth seeing. The clock starts before the worktree is set up, so a lane that fails there still gets a duration. A lane stopped while still waiting in line never started, so it gets no duration — one is never invented.
- `overnight.ts` times each session from spawn to exit with a small stopwatch (`startStopwatch()`). It writes `durationMs` on the session entry, both for normal ends and for stopped lanes.
- `metrics.ts` accepts the new optional field. It keeps it only if it is a sensible number (a non-negative whole number of milliseconds). Anything else is quietly dropped, but the session itself is kept.
- If the clock jumps backwards, the duration becomes 0, never negative.
- All script changes are mirrored into `.yaawn/skills/yaawn-implement-plan/scripts/`, because the agent payload is kept in two copies (ADR).

### 2. One optional field on the log line

Each run line and each session entry may now carry `durationMs`. Old lines without it still read fine. Older yaawn versions ignore it. No migration is needed.

### 3. Reading the log and showing durations (the CLI "reader")

The report reads `durationMs` and checks it again: a bad value (negative, fractional, a string, absurdly large, …) counts as "no duration". The line itself still counts as readable.

Durations are shown compactly by `formatDuration`: `42s`, `12m`, `1h 05m`, `26h 05m` past a day, `0s` under one second, and `-` when there is none. Very large values are capped at `9999h 59m` so a bogus number can't stretch the columns.

The four views:

- **Run statistics** — a new list under the counts, headed "Every run, newest first". Each row shows local date and time, issue, state word, and duration.
- **Trend rows** — a duration column after the token total, on both trend lines. It is the sum over all of the issue's runs (every state). The per-plan-step line divides it by the step count. A mix of timed and old runs shows the partial sum; `-` only when no run has a duration.
- **Issue picker** — each row shows the issue's total duration next to its total tokens.
- **Issue details** — a `duration` column after `share`, on session rows, stage subtotals, and the totals row. On a narrow terminal, total, share, and duration stay visible.

### 4. Messages and docs

- New text in `messages.ts` and `wizard.json`: the `duration` column title (`metricsColumnDuration`) and the run-list header (`metricsStatsRunList`). State words reuse the existing `metricsRuns*` strings.
- Both metrics READMEs (kept byte-identical) describe the new field, the four views, the format, and one `jq` example.
- The project glossary has a new **Duration** entry and updated Metrics report / Trend view / Issue picker / Issue details entries.

## Notes from the run

- A fixture mistake from step 3 was fixed in step 10: 94,200,000 ms is `26h 10m`, not `26h 05m`.
- Overnight sessions only ran the "red first" tests (proving each test fails before the fix). The green runs were not done overnight — `/yaawn-verify-executed-plan` checks those.
- The process-spawning code in `overnight.ts` and `parallel.ts` is checked by the type checker, not by unit tests. The tests cover the small pure timing helpers (`startStopwatch`, `laneDurationOf`) with fake timers.

## Files changed

- CLI metrics: `packages/workflow/cli/src/metrics/` — `log-reader.ts`, `report.ts`, `render.ts`, `issue-details.ts`, `names.ts`, `index.test.ts`
- Messages: `packages/workflow/cli/src/config/messages.ts`, `packages/workflow/config/wizard.json`
- Writer scripts (both copies): `packages/workflow/agents/skills/yaawn-implement-plan/scripts/` and `.yaawn/skills/yaawn-implement-plan/scripts/` — `metrics.ts`, `overnight.ts`, `parallel.ts` and their tests
- Docs: `packages/workflow/yaawn/metrics/README.md`, `.yaawn/metrics/README.md`, `.yaawn/yaawn-project-glossary.md`

## Manual checks for you

- [ ] Manual UI test (Definition of Done)
- [ ] Read the metrics README duration additions and the glossary Duration entry for wording (Step 11, docs only)
### Review

# Review: #117

## Verdict

blocking: 0
findings: 0

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: The reviewed chunk implements the planned duration tracking and reporting changes consistently across writer scripts, CLI parsing/rendering, tests, and docs, including legacy/malformed-duration handling and all targeted report views. The review is complete for the listed chunk files.

## Findings

No findings.

run result: all 1 targets done

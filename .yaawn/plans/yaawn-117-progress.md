# Progress: #117 — Metrics report: show duration in addition to tokens

## Steps

- [x] Step 1 — [cli-metrics] Tracer bullet: durationMs on a run flows readMetricsLog → buildReport → renderReport, per-run list shows `12m`
  - red confirmed: index.test.ts#lists each run with its duration in the run statistics failed with no per-run row in the run statistics (missing behavior)
  - LoggedRun.durationMs parsed via isCount (non-negative safe integer, else undefined); session durationMs not parsed yet (Step 2)
  - RunStatistics.runList (RunEntry: time, issue, state, durationMs), newest first, rendered as rows after "Unreadable lines" in renderStatistics
  - Tracer shortcuts for later steps: formatDuration in render.ts is minutes-only (`12m`, `-`) → full format in Step 3; row shows raw state word and has no list header → messages in Step 3/10
  - Root needed `pnpm install --frozen-lockfile` (no node_modules); run tests from repo root: `npx vitest run packages/workflow/cli/src/metrics/index.test.ts`
  - Green not run in this session (overnight rule: only red-first runs); verify-executed-plan checks it
- [x] Step 2 — [cli-metrics] LoggedSession.durationMs parsed via isCount like the run's; legacy and malformed values read as undefined, line stays readable
  - red confirmed: index.test.ts#readMetricsLog: durationMs (3 tests) failed with LoggedSession having no durationMs key (missing behavior)
  - Tests call readMetricsLog directly (imported from ./log-reader.js) since session durations render only from Step 6; toMatchObject needs the durationMs key present, so parseSession always sets it (undefined when absent)
  - A05/A10: rejects negative, fractional, > MAX_SAFE_INTEGER, 1e300, string, null, bool, object, array; never makes a line unreadable
- [x] Step 3 — [cli-metrics] formatDuration full format (42s/12m/1h 05m/26h 05m/0s/-) and aligned per-run rows in run statistics
  - red confirmed: index.test.ts#formatDuration (it.each + cap test) and #lists every run newest first… failed with the minutes-only tracer formatter ("0m" for 42s, "60m" for 1h 00m) — missing behavior
  - formatDuration: floor per unit; seconds only under 1 min; "-" also for negative/NaN/Infinity; capped at 9999h 59m (A05/A10, bogus huge value can't widen columns)
  - runRows pads time/issue/state, right-aligns duration; `two()` now exported from names.ts and reused (no duplicate)
  - State word is still the raw validated enum (done/failed/stopped); per-run list header and any i18n of state words are Step 10
  - Accidentally ran `tsc --noEmit` once (clean); no other runs besides red-first
- [x] Step 4 — [cli-metrics] TrendRow.durationMs = sum over all the issue's runs (every state), per-plan-step row divides by steps; right-aligned duration column after total, before the partial marker, on both trend lines
  - red confirmed: index.test.ts#shows the summed duration of an issue's runs on both trend lines… failed with trend rows ending at the token total, no duration column (missing behavior)
  - durationOf: runs without durationMs add nothing; undefined (renders "-") only when no run has one — a mix of timed and legacy runs shows the partial sum
  - Bar width now subtracts the duration column and a third gap; huge sums stay finite and formatDuration caps them (A05/A10)
  - Test isolates trend lines by splitting stdout on "Total per run:" / "Total per plan step:" / "Peak context vs. limit"
- [x] Step 5 — [cli-metrics] Picker row shows formatDuration(sum of the issue's run durations, every state) after the token total, "-" when no run has one
  - red confirmed: index.test.ts#shows the issue's total duration next to its token total on its picker row, - when no run has one failed with the row ending at the token total "3k", no duration (missing behavior)
  - First test draft expected "3.0k"; compactCount renders "3k", fixed before recording red
  - report.ts durationOf renamed/exported as totalDurationOf(runs) and reused by pickerLabel (no duplicate sum)
  - Existing metricsPickerRow template in wizard.json gained "  {duration}" (no new key; Step 10 adds only new keys)
- [x] Step 6 — [cli-metrics] Issue details: summed duration column after share on session, stage-subtotal and totals rows ("-" without any); narrow layout keeps total, share, duration
  - red confirmed: index.test.ts#shows the summed duration after share on session, stage subtotal and totals rows, - without any, also when narrow failed with rows ending at share / no data, no duration column (missing behavior)
  - SessionRow/StageDetails/IssueDetails gain durationMs; report.ts totalDurationOf widened to any `{ durationMs }[]` and reused for sessions (no duplicate sum)
  - DetailsRow.duration kept outside cells (DURATION_COLUMN = 5) so "no data" rows still show their duration; "no data" is padded to the shown token columns so the duration stays aligned
  - Totals row gets a blank share cell so its duration lines up; title row now trimEnd()s
  - Duration column title is a "" placeholder (DURATION_TITLE in issue-details.ts) → Step 10 wires a new metricsColumnDuration key and extends COLUMN_TITLES in index.test.ts
  - Existing issue-details test regexes extended with a trailing `\s+-` (legacy fixture rows have no duration)
- [x] Step 7 — [writer] metrics.ts: optional durationMs on LaneSession and RunMetric; sessionOf keeps it only as a non-negative safe integer, else drops the key (session kept)
  - red confirmed: metrics.test.ts#parseLaneSessions keeps a session's durationMs failed with durationMs missing from the parsed session (missing behavior)
  - Invalid durationMs omits the key (conditional spread) rather than setting undefined, so existing toEqual tests and JSON lines stay unchanged; A05/A10 rejects negative, fractional, string, Infinity, NaN, > MAX_SAFE_INTEGER, 1e300, null, bool, object, array
  - No runtime test for RunMetric.durationMs on append (JSON passes any field through, test would pass at once); the type is checked by tsc, Step 9 tests the written value
  - Mirrored metrics.ts and metrics.test.ts to .yaawn/skills/yaawn-implement-plan/scripts/ (ADR two copies; diff -r clean)
- [x] Step 8 — [writer] overnight.ts: exported startStopwatch() times each session spawn→exit; durationMs written on the session entry in recordUsage (usage or not) and recordStoppedLane (elapsed at stop)
  - red confirmed: overnight.test.ts#startStopwatch (2 tests) failed with the stub stopwatch reading 0 instead of the elapsed ms (missing behavior)
  - Seam: runSession/recordUsage spawn real processes and are private, so the timing is the pure exported startStopwatch (Date.now based, fake timers in the test); wiring into runSession/recordStoppedLane is type-checked, not unit-tested
  - Stopwatch starts right before spawn, stops on "exit" (before killLeftovers/drainOutput, so output draining is not counted); InFlightSession carries `elapsed` for the stop path; "failed to start" records no session (unchanged)
  - A05/A10: clock jumping back clamps to 0, never negative; metrics.ts sessionOf still validates on read (Step 7)
  - Mirrored overnight.ts and overnight.test.ts to .yaawn/skills/yaawn-implement-plan/scripts/ (diff -rq clean)
- [x] Step 9 — [writer] parallel.ts: LaneRun.startedAt (null until runLane starts it) and recordRunMetric spreads exported laneDurationOf(startedAt) → durationMs for done, failed and stopped lanes
  - red confirmed: parallel.test.ts#laneDurationOf (2 tests) failed with the stub returning {} instead of the elapsed durationMs (missing behavior)
  - startedAt is set in runLane right after the stopping check, before ensureWorktree (not at spawn), so a lane failing on its worktree still gets a duration
  - Lanes stopped while still waiting in the pool have startedAt null → durationMs key omitted (never invented); clock jumping back clamps to 0 (A05/A10); append stays inside the existing try/catch
  - Seam: pure exported laneDurationOf with fake timers (vi.setSystemTime); recordRunMetric/runLane wiring is type-checked, not unit-tested
  - Mirrored parallel.ts and parallel.test.ts to .yaawn/skills/yaawn-implement-plan/scripts/ (diff -rq clean)
- [x] Step 10 — [cli-metrics] metricsColumnDuration ("duration") titles the details duration column; metricsStatsRunList ("Every run, newest first") heads the per-run list; state words come from metricsRuns* with {count} filled empty, sanitized and trimmed
  - red confirmed: index.test.ts#lists every run newest first… (header line expected above the first row) and every issue-details test (COLUMN_TITLES regex now ends `share\s+duration`) failed with no list header / empty duration title (missing behavior)
  - Fixed a Step 3 fixture error: 94_200_000 ms is 26h 10m, not 26h 05m → fixture now 93_900_000 in both #formatDuration and the run-list test
  - DURATION_TITLE placeholder removed from issue-details.ts; header and state words are emitted only when the run list is non-empty
  - Accidentally ran `prettier --check` once (its reported diffs are pre-existing lines, nothing reformatted)
- [x] Step 11 — [docs] Both metrics READMEs (byte-identical, cmp clean): durationMs on run line + session entries in the example and a field bullet, duration in run statistics / trend / picker / issue details, compact format and "-", one jq duration example; glossary: new Duration entry, Metrics report / Trend view / Issue picker / Issue details updated
  - Edited packages/workflow/yaawn/metrics/README.md and copied it over .yaawn/metrics/README.md (both were identical before)
  - jq example uses `if .durationMs` (0 is truthy in jq, only null/false print empty); no test step (docs only), no security route matched

## AC → tests

- AC-1 ← packages/workflow/cli/src/metrics/index.test.ts#lists each run with its duration in the run statistics; #lists every run newest first with its local date and time, issue, state word and duration, legacy runs as -; #formatDuration
- AC-2 ← packages/workflow/cli/src/metrics/index.test.ts#shows the summed duration of an issue's runs on both trend lines, per plan step divided by the steps, - without any
- AC-3 ← packages/workflow/cli/src/metrics/index.test.ts#shows the issue's total duration next to its token total on its picker row, - when no run has one
- AC-4 ← packages/workflow/cli/src/metrics/index.test.ts#shows the summed duration after share on session, stage subtotal and totals rows, - without any, also when narrow
- AC-5 ← packages/workflow/cli/src/metrics/index.test.ts#lists every run newest first with its local date and time, issue, state word and duration, legacy runs as - (failed and stopped rows show durations); packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.test.ts#laneDurationOf (writer records durationMs for every lane state)
- AC-6 ← packages/workflow/cli/src/metrics/index.test.ts#reads legacy lines without durationMs as runs and sessions with no duration; #lists every run newest first with its local date and time, issue, state word and duration, legacy runs as -

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done)
- Read the metrics README duration additions and the glossary Duration entry for wording (Step 11, docs only)

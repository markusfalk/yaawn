# Decisions: #117 — Metrics report: show duration in addition to tokens

## Decisions

- Persona: Maintainer — The metrics report's named user in the project glossary; improving the workflow project is the Maintainer's stated goal (from issue)
- Underlying need: Visibility into how long runs and sessions take — Stated without the report; the report is where the Maintainer already looks, so hand-reading the raw log is the manual cost this removes (from issue)
- Benefit: See where the workflow spends time and find slow spots to improve — A real benefit, not a restatement — turns the report from a cost ledger into a speed ledger (from issue)
- Doing nothing: Slow runs go unnoticed — dragging runs get retried or abandoned without anyone knowing why — proves the problem is real; nothing breaks outright, time is silently lost (from issue)
- Scope: Duration in all report views at once — run statistics, trend rows, picker rows, issue details — cutting any view leaves the report half-blind; the 4-way split was declined (from issue)
- Run states: Every state (done, failed, stopped) shows duration — slow failed and stopped runs are exactly the ones worth seeing (from issue)
- Legacy runs: Runs recorded before duration tracking stay visible, marked as having no duration — old data is never dropped and never breaks the report (from issue)
- Display: Durations compact and human-readable (42s, 12m, 1h 05m) — matches the compact token counts (bulk) (from issue)
- Cost of ownership: Small permanent cost — one more field per row to maintain, document and fit in the terminal — accepted as worth it; no future feature is blocked (bulk) (from issue)
- Value type: Efficiency (primary) — saves the Maintainer's time by revealing slow runs (from issue)
- INVEST: Passes all six criteria — independent, negotiable, valuable, estimable, small enough for one sprint, testable (from issue)

## Questions
## Facts: Domain
- Issue #117 adds run- and session-level durations to `.yaawn/metrics/yaawn-runs.jsonl` and to every report view (run statistics, token trend rows, issue picker rows, issue details); legacy lines without duration must still render, marked as no duration.
- Reader/renderer context — CLI package `packages/workflow/cli/src/metrics/`: `log-reader.ts` exports `METRICS_LOG_SEGMENTS`, `metricsLogPath`, `readMetricsLog`, `UnsafeLogError`, types `LoggedRun`/`LoggedSession`/`AgentUsage`/`RecordedPeak`/`RunState`/`MetricsLog` (symlink-safe O_NOFOLLOW read, 1 MiB line cap); `report.ts` exports `buildReport`, `MetricsReport`, `RunStatistics`, `TrendLine`/`TrendRow`, `LimitCheck`, `peakLevel`, `hasTokenData`, `sessionSplit`, `addSplits`; `render.ts` exports `renderReport`, `reportWidth`, `ReportStyle`, `bar`, `compactCount`, `levelPaint`, `shorten`, `padPainted`; `issue-details.ts` exports `issuesOf`, `pickerLabel`, `issueDetailsOf`, `renderIssueDetails`, `worstPeakLevel`, `runsByState`, `StageKind`/`STAGE_ORDER`; `names.ts` exports `issueName`, `localMinute`/`localDate`, `sessionNameOf`/`sessionNameText`; `index.ts` exports `runMetrics(messages, deps, config)`, `MetricsDeps`, `MetricsConfig`, `CLEAR_SCREEN`. Call site: `cli/src/cli/run.ts` `earlyExit()` calls `runMetrics` when `args.ts` parses `metricsCommand === "metrics"`; entry `cli/src/cli/main.ts` → `run()`; `metricsConfig` built in `run.ts` from `config.agentSettingsPath` + `settings.brandColor`. Tests: `metrics/index.test.ts`, `cli/run.test.ts`, `config/config.test.ts`, `sync/sync.test.ts`.
- Messages context — `cli/src/config/messages.ts`: `MESSAGE_KEYS` lists ~70 `metrics*` keys (lines 81-144+), exports `Messages`, `decodeMessages`, `fill`; the English strings live in `packages/workflow/config/wizard.json`.
- Lane-side writer context — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/`: `metrics.ts` exports `metricsDir`, `metricsLogPath`, `laneMetricsPath(issue)` (`.yaawn/plans/yaawn-<issue>-overnight-metrics.json`), `appendRunMetric` (O_NOFOLLOW append, one line), `writeLaneMetric`, `readLaneSessions`/`parseLaneSessions` (bounded 1 MiB, validated, O_NOFOLLOW read of the lane file), types `RunMetric`/`LaneMetric`/`LaneSession`/`RunMetricState`; `usage.ts` produces per-session `NamedSessionUsage`/`Usage`/`TokenCount`; `overnight.ts` (the lane, running in the issue worktree) calls `writeLaneMetric(laneMetricsPath(...))` after every session (`writeLaneProgress`) and at lane end (`reportLaneMetric`); `parallel.ts` (orchestrator in the main copy) `recordRunMetric(run)` appends the `RunMetric` line via `appendRunMetric` with sessions from `readLaneSessions(path.join(run.worktree, laneMetricsPath(...)))`. Tests colocated: `metrics.test.ts`, `usage.test.ts`, `overnight.test.ts`, `parallel.test.ts`.
- Cross-boundary access: the lane writes `.yaawn/plans/yaawn-<issue>-overnight-metrics.json` in its own worktree (`.yaawn/plans` is gitignored, `targets.ts` `plansDir`); the main copy reads that file out of the lane worktree and appends one line to the committed `.yaawn/metrics/yaawn-runs.jsonl` in the main copy; the CLI reads the log at `metricsLogPath(resolveProjectRoot(env, cwd))` (INIT_CWD else cwd, `cli/project-root.ts`). Duration must travel lane file → `RunMetric` line → `LoggedRun`/`LoggedSession` parse → all four views.
- Feature flags: No code-level feature-flag mechanism anywhere in `packages/workflow` — grep for featureFlag/feature flag in `cli/src` and the implement-plan scripts finds none; the term appears only as prose about rollout strategy in `agents/yaawn-glossary.md` and `yaawn-create-plan/SKILL.md` (for consumer apps).
- Docs: `.yaawn/metrics/README.md` and `packages/workflow/yaawn/metrics/README.md` are byte-identical (68 lines each; the latter is the seed-only payload synced into consumer projects' `.yaawn/metrics/` per `sync.test.ts`/`config.test.ts`); the README documents the JSONL line format, all report views, picker, issue details, and jq examples. Glossary `.yaawn/yaawn-project-glossary.md` defines Metrics report, Trend view, Limit check, Issue picker, Issue details, Main copy, Issue worktree, Stage, Stopped lane, Workflow step — no standalone Run or Session entries.
<!-- end Domain -->
## Decisions
- Run duration source: main copy records lane start in memory (startedAt on LaneRun when the lane process starts in parallel.ts); recordRunMetric writes durationMs = end - start — no cross-worktree plumbing, covers done/failed/stopped alike
- Session duration source: the lane measures each session wall-clock (spawn to exit) and adds durationMs to the session entry in recordUsage / recordStoppedLane; flows through the lane file into the log unchanged
- Log field format: optional `durationMs` (non-negative integer ms) on the run line and each session entry — lines predating duration tracking stay valid and render as "no duration"
## Decisions
- Run statistics view: a per-run list is added below the counts — one row per run with local date+time, issue, state and duration — since only that literally shows each run's duration (AC1)
- Missing duration marker: a plain "-" in the duration cell for runs/sessions without durationMs (legacy lines stay visible, marked)
- Issue details columns: a duration column on every session row, every stage subtotal row, and the totals row (total duration), matching the token columns
- Trend row duration: sum of durationMs over all runs of the issue that have one (resumed, failed, stopped included, like the token merge); "-" when none has
- Security (A05/A10): durationMs is validated as a non-negative safe integer on both parse paths (log-reader parseRun/parseSession for the committed log; metrics.ts sessionOf/parseLaneSessions for the untrusted lane file); invalid or missing becomes "-", never breaks rendering and never fails the lane; a bogus huge value is capped by the formatter, not trusted
## Decisions
- Domain ownership: two bounded contexts — the lane-side writer (agents/skills/yaawn-implement-plan/scripts/: metrics.ts, overnight.ts, parallel.ts) owns recording durationMs; the CLI metrics module (cli/src/metrics/) owns parsing and all four views. The only cross-boundary interface is the lane metrics file → log line, already validated at both ends (parseLaneSessions on the untrusted worktree file, readMetricsLog on the committed log)
- Rollout strategy: ship directly (no flag) — local CLI tool plus a backward-compatible append-only log: legacy lines render with "-", old readers ignore the new field, a failed append never fails the lane; rollback is a revert
- Seam exploration: n/a — ship directly uses no flag
## Decisions
- Test seams (human-confirmed): `readMetricsLog` (log-reader.ts), `buildReport` (report.ts), `renderReport` (render.ts), `pickerLabel`/`issueDetailsOf`/`renderIssueDetails` (issue-details.ts), `parseLaneSessions`/`appendRunMetric` (writer metrics.ts), session/run timing in overnight.ts + parallel.ts (fake timers) — tests colocated as *.test.ts next to each module
- Duration format: formatDuration(ms) — under 1 min "42s", under 1 h "12m" (whole minutes), 1 h+ "1h 05m" (zero-padded minutes, hours unbounded: "26h 05m"), under 1 s "0s", missing "-"
- Run-statistics per-run list: every run listed, newest first — no cap; capping would hide exactly the old slow runs the issue wants to surface
## Decisions
- Trend duration: both trend lines carry a duration column; the per-plan-step line divides total duration by plan-step count, like tokens
- Details column order: duration is appended as the last column after share — the narrow-terminal give-way rule (drop first 3 split columns) then keeps total, share and duration
- Docs scope: update the seed README packages/workflow/yaawn/metrics/README.md (line format + all four views + jq example), new message keys in packages/workflow/config/wizard.json, and the glossary (new Duration entry, updated view entries)
- Early exit: unchanged — runMetrics still exits with the no-data hint only when no run has token data; duration never widens the guard
## Decisions
- Data migration: none — durationMs is optional and legacy lines are never rewritten or backfilled (their start times are unrecoverable); they render as "-"; rollback is a plain revert (bulk)
- Limit check section: no duration column — no acceptance criterion asks for it; stays a peak-only view (bulk)
- README: add one jq duration-extraction example next to the existing token examples (bulk)
- Picker row with no durations: total duration shows "-" next to the token total (or "no data") (bulk)
- Per-run list rows: reuse the existing done/failed/stopped message words per row, no new strings for states (bulk)
- Reopen check: user confirmed no earlier decision needs revisiting — all recommendations stand
## Decisions
- Message strings: new metrics keys go into MESSAGE_KEYS in packages/workflow/cli/src/config/messages.ts, with the English text in packages/workflow/config/wizard.json (duration column title, per-run list header; per-run state words reuse existing metricsRuns* strings)
## Decisions
- Files to change (as written into the plan): packages/workflow/cli/src/metrics/log-reader.ts, packages/workflow/cli/src/metrics/report.ts, packages/workflow/cli/src/metrics/render.ts, packages/workflow/cli/src/metrics/issue-details.ts, packages/workflow/cli/src/metrics/index.test.ts, packages/workflow/cli/src/config/messages.ts, packages/workflow/config/wizard.json, packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts, packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts, packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts, packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.test.ts, packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts, packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.test.ts, packages/workflow/yaawn/metrics/README.md, .yaawn/metrics/README.md, .yaawn/yaawn-project-glossary.md

# Decisions: #183 — Run summary always shows agent, timing, and tokens per stage and perspective; drop --debug

## Decisions

- Persona: Developer — The summary's morning reader picks the agent/effort combination for implementation. (from issue)
- Underlying need: Always-visible timing and token data — Removing --debug is the consequence, not the goal; the pain happens every run. (from issue)
- Flag scope: Remove from launch options and user-facing docs; keep the run-metrics debug field — Historical metrics stay meaningful; the CLI and docs stop mentioning the flag. (from issue)
- Not-run rows: Keep the row, dash in agent/time/tokens — The table stays aligned; the state column carries the reason. (from issue)
- Time column: One Time cell: local wall-clock start → end with the compact summed total in parentheses, e.g. 02:14:05 → 03:01:47 (47m 42s) — Matches the machine's clock the Developer reads in the morning; one column keeps the table narrow. (from issue)
- Stopped runs: Stay minimal — no timing/token columns or lists — Done and failed runs get full columns and always-on token lists. (from issue)
- Perspective time cell: First turn start → last turn end, total = summed session durations — Consistent with stage totals; agents listed in run order. (from issue)
- Output surfaces: Same tables in terminal and posted issue comment — One format, posted verbatim as today. (from issue)
- Stages table: Lane-total row appended — Matches the existing run-tokens total line. (from issue)
- Agent column: Both tables, all agents in run order — Needed to choose agent/effort per stage and perspective. (from issue)
- Value type: Efficiency — Lets the Developer pick the agent/effort combination that implement issues best — less waste per issue. (from issue)
- Rollout flag: flag: no — No old path to protect — the change only alters what the run report shows. (from issue)

## Questions

- How are per-stage and per-perspective start/end computed from the session records? — owner: /yaawn-grill-design (from issue)
- What does a cell show when only some of a row's sessions carry timing (older records without duration)? — owner: /yaawn-grill-design (from issue)

## Decisions

- Rollout strategy: Ship directly (no flag) — recorded `Rollout flag: flag: no`: no old path to protect — the change only alters what the run report shows; rollback is a revert. (from issue)
- Seam exploration: n/a — ship directly uses no flag
## Facts: Domain
- Run-result rendering: packages/workflow/agents/skills/yaawn-implement/scripts/ — run-result.ts (targetResult, runLines(outcome, debug), reportFinalResult write laneResultPath + console; debug gates sessionUsageBlock "tokens:" list and passes sessions to stageOverview), stage-overview.ts (StageRow{stage,state,usage?}, StageSession=NamedSessionUsage & {durationMs?}, stageRows, stageTable (adds "Tokens and time" col only when any row has usage), stageOverview(issue,state,progress,debugSessions?), reviewPerspectivesSection(issue) building the ## Review perspectives table via PerspectivesTable from review-state.ts StoredTurn/ReviewState and endingText from review-turns.ts), lane-results.ts (laneReport, laneResult, combinedResult, printSummary — parent-side summary; failedLaneResult builds stageTable without usage).
- Launch args: launch-request.ts (LaunchRequest{issues,ready,maxParallel,debug}, debugFlag="--debug", splitDebugFlag, parseLaunchRequest); overnight.ts (usage strings name --debug; lane subcommand splitDebugFlag → run(parent, debug)); parallel.ts (LaneRun.debug, laneProcessArgs appends debugFlag, newLaneRun(..., request.debug), runMany(request)); target-run.ts run(...debug) → reportFinalResult.
- Usage/timing recording (always on, independent of --debug): usage.ts (Usage, SessionUsage, NamedSessionUsage, claudeUsage/vibeUsage/codexUsage, usageBlock, usageLine, sessionUsageBlock), session-usage.ts (recordUsage, reportLaneMetric, writeLaneFile/writeLaneProgress), sessions.ts (startStopwatch, runSessionAttempt records durationMs), session-specs.ts (SessionSpec, SessionHandle, per-stage session builders), metrics.ts (LaneMetric, RunMetric{debug:boolean, durationMs?, sessions:LaneSession[]}, LaneSession=NamedSessionUsage+durationMs/peakContext, appendRunMetric/appendIssueRunMetric/writeLaneMetric/readLaneRecord, parseLaneSessions), lane-metric.ts (recordRunMetric writes debug: run.debug + sessions into .yaawn/metrics/runs/yaawn-<issue>.jsonl).
- Metrics reader (separate bounded context): packages/workflow/cli/src/metrics/ — log-reader.ts (readMetricsLog, LoggedRun{agent,durationMs,sessions:LoggedSession[]}, LoggedSession, LoggedReview; no debug field read), report.ts (buildReport, sessionSplit, totalDurationOf), perspectives.ts/perspectives-render.ts (perspectiveStatsOf, renderPerspectiveStats), aggregates.ts, render.ts, index.ts (runMetrics). Reads the same run-metrics JSONL schema written by agents scripts — cross-domain schema contract.
- Shared lib used by skills: agents/lib/ — yaawn-agents.ts (AgentName), yaawn-tokens.ts (TokenCount, sumTokens, per-agent token readers), yaawn-markdown.ts (alignTable used by stageTable), yaawn-review-perspectives.ts (reviewPerspectives list), yaawn-verification.ts (step states for stage rows).
- User-facing docs naming --debug: packages/workflow/agents/skills/yaawn-implement/SKILL.md (7 mentions: launch, --debug result token lists, summary), packages/workflow/yaawn/metrics/README.md and repo .yaawn/metrics/README.md (log schema keeps `debug` field; usage recorded on every run, not only --debug).
- Issue #183 decisions already logged: keep run-metrics `debug` field, remove flag from launch options + docs; Stages table gets agent/time/tokens columns + lane-total row (Time cell = start → end (total)); not-run rows keep state+reason with dashes; Review perspectives rows get agent/time/tokens per perspective; stopped runs stay minimal; terminal and posted issue comment share one format.
<!-- end Domain -->

## Decisions

- Story #181 coupling: the Agent columns and per-agent metrics read the agent from each session record's `agent` field, validated against the `yaawn-agents.json` registry (`agentNames` in lib/yaawn-agents.ts, `sessionAgentOf` in metrics.ts) — never a hard-coded agent list — so Antigravity sessions from #181 (label `Yaawn: To Be Implemented`) are labeled and counted correctly once #181 merges; the new per-session timing fields are recorded in the shared `recordUsage` path, so #181's new usage reader slots into the same record. #181 and #183 touch the same files (usage.ts, session-usage.ts, metrics.ts, yaawn-tokens.ts); the later merge re-tests the other's cases.
- Security (A05/A09/A10): every new table cell (agent, time, tokens) goes through the existing `tableCell` sanitization (control chars collapsed, `|` and `\\` escaped); session records are parsed strictly (`fieldsOf`/`sessionOf`) and new timing fields are optional numbers/ISO strings only; a missing or malformed timing field degrades to a dash, never fails the run or leaks parser detail.

## Decisions

- Per-stage/per-perspective timing (resolves issue Q1): record optional `startedAt`/`endedAt` (ISO strings) per session on LaneSession — the code records only durationMs today, so the settled start → end (total) cell needs this additive recording; stage/perspective Time cell = min(startedAt) → max(endedAt) in local wall-clock, total = sum of session durationMs in parentheses. Usage recording in the run-metrics log stays exactly as before.
- Timing capture point: in the shared `recordUsage` path (session-usage.ts, fed by sessions.ts runSession) — one place, every agent including #181's Antigravity; no per-agent code.
- Partial timing (resolves issue Q2): compute each cell over the sessions that carry the data — Time over sessions with startedAt/endedAt (dash when none), Tokens over sessions with reported usage ("no usage reported" when none); a not-run row shows a dash in Agent, Time, and Tokens.

## Decisions

- Stages table shape: columns `Stage | State | Agent | Time | Tokens` for done/failed runs, plus a lane-total row appended at the end — Agent cell lists the row's sessions' agents in run order (comma-separated registry names; lane-total row lists all agents in run order), Time cell = local start → end with the compact summed total in parentheses (lane-total row: first session start → last session end, lane total), Tokens cell = the summed usage line (lane-total row = today's run-tokens total).
- Review perspectives table: each perspective row gains `Agent | Time | Tokens` columns alongside the per-cycle outcome cells; a perspective's sessions are its turns' sessions — labels `review-<id>-c…` and `fix-<id>-c…` — Time = first turn start → last turn end with summed total, agents in run order.
- --debug removal: the flag is still parsed but silently ignored (legacy scripts keep working); it disappears from every launch-options text (overnight.ts usage lines) and user-facing docs (yaawn-implement SKILL.md's 7 mentions, both metrics READMEs), so a user reading the launch options sees no debug option; every done/failed result always carries agent/time/tokens; the RunMetric `debug` field stays in the log schema and new lines record `debug: false`; the stopped-run result path (stoppedResult) is untouched and stays minimal.

## Decisions

- Domain ownership: all code changes are owned by the yaawn-implement scripts bounded context (packages/workflow/agents/skills/yaawn-implement/scripts/ — run-result.ts, stage-overview.ts, launch-request.ts, overnight.ts, parallel.ts, target-run.ts, session-usage.ts, sessions.ts, metrics.ts, lane-metric.ts, usage.ts); no new module, no cross-domain calls. The single cross-domain touch is the run-metrics JSONL schema shared with the cli/src/metrics reader: only additive optional fields (startedAt/endedAt), every existing field kept — both parsers (metrics.ts sessionOf, cli log-reader.ts) pick known fields and ignore unknown ones, so old and new lines both parse and the cli reader needs no change. Docs updated in place: yaawn-implement SKILL.md, packages/workflow/yaawn/metrics/README.md, repo .yaawn/metrics/README.md.
- Verification: unit tests at each module's public boundary — stage-overview.test.ts (new Stages table + lane-total row + perspectives columns, not-run dashes, partial-timing dash), run-result.test.ts (tokens list and run tokens always present, debug param gone), launch-request.test.ts / overnight.test.ts / parallel.test.ts (flag ignored, not forwarded, gone from usage text), session-usage.test.ts + metrics.test.ts (startedAt/endedAt recorded and strictly parsed, old lines without them still parse). Vertical slice first: stage-overview renders the full new Stages table from session records, one test green before the rest.
- Edge cases: skipped target in a done/failed run = every stage row not-run with dashes and its state reason kept; a lane with zero sessions still gets the table (all dashes) and no `tokens:` list; sessions without reported usage keep the "no usage reported" wording; malformed records fail closed to dash/unreadable per the security decision.

## Decisions

- Migration: none — the run-metrics log's new optional startedAt/endedAt are additive; old lines lack them and read as dashes (partial-timing decision); writer (metrics.ts) and cli reader (log-reader.ts) both pick known fields and ignore unknown ones, so new lines are still read by older readers. Reversible: the fields are optional and ignorable.
- Scope: confirmed — rendering (Stages + Review perspectives tables, always-on per-target tokens list and run-tokens total), launch-option and docs removal of --debug, and the minimal additive per-session timing recording are all named by the acceptance criteria; the run-metrics schema is otherwise untouched; the cli metrics report (`npx @yaawn/workflow metrics`) is out of scope.
- Approach: reuse the existing abstractions — stageOfSession label mapping (plus a new perspectiveOfSession parser beside it in session-files.ts for review-<id>-…/fix-<id>-… labels), alignTable, usageLine/sessionUsageBlock, tableCell on every cell; no new modules; the stopped-run path (stoppedResult) and the RunMetric debug field stay untouched.

## Questions

- How are per-stage and per-perspective start/end computed from the session records? — owner: /yaawn-grill-design (from issue) — answer: per-session optional startedAt/endedAt (ISO) recorded in the shared recordUsage path; a row's Time cell = min(startedAt) → max(endedAt) local wall-clock with the summed durationMs total in parentheses.
- What does a cell show when only some of a row's sessions carry timing (older records without duration)? — owner: /yaawn-grill-design (from issue) — answer: compute over the sessions that carry the data; dash when none do; not-run rows always dash.

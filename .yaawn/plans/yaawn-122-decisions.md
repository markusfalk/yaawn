# Decisions: #122 — Metrics report shows no data for Vibe interactive steps (token usage and peak context)

## Decisions

- Scope of the bug: One bug covering token usage and peak context for Vibe interactive steps — The single user-visible defect is "no data" in the metrics report (from issue)
- Affected steps: All four interactive steps (prepare, create, save, verify) — The implement step already records Vibe usage, so it is unaffected (from issue)
- Vibe versions in scope: Current unified session format only — Legacy-format handling is left open for the design grill (from issue)
- Why now: The Maintainer cannot compare per-step token cost across agents — The metrics report shows "no data" for Vibe steps (from issue)
- Repro scope: Every run in a current Vibe session, platform-independent — Confirmed against real session logs on 2026-11-08 (from issue)
- Subagent usage: Included in the step total — Subagents are part of the step's cost (from issue)
- Start state: Fresh Vibe session using the yaawn skill in the main copy, with an existing issue — That is the state the steps to reproduce begin from (from issue)
- Environment: Platform-independent; observed on macOS 27.2.0 arm64; browser fields not applicable — The log format issue is not OS-specific (from issue)

## Questions

- How should legacy-format Vibe sessions (before the unified session logs) be handled — keep showing no data, or fall back to cumulative session totals? — owner: /yaawn-grill-design (from issue)
- How is subagent (child session) token usage attributed to the step that spawned it? — owner: /yaawn-grill-design (from issue)
## Facts: Domain
- Issue #122: Vibe interactive steps (prepare/create/save/verify) log `usage:null, peakContext:null` → report renders "no data"; duration is recorded; implement step already records Vibe usage via `--output-dir` export.json.
- (a) Vibe session detection — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`: `newestVibeSession(vibeHome)` scans only direct children of `~/.vibe/logs/session` (legacy layout); current unified sessions live at `unified/<uuid>/` (meta.json + journal/*.jsonl), so detection picks non-session dirs. Same file: `detectAgent`, `newestSession`, `startStep`/`finishStep` (marker window in `.yaawn/metrics/step-markers/`), `runStepUsage`, `parseStepCommand`, types `StepContext`/`RecordedStep`/`DetectedAgent`.
- (b) Windowed per-step usage/peak — same scripts dir: `windowRecord()` (step-usage.ts) hard-codes `usage:null` for vibe; `copilotWindowUsage`/`claudeWindowUsage`/`claudeTranscripts` are the timestamped-window model. `peak.ts`: `PeakContext {tokens, kind:"peak"|"lastTurn"}`, `isInWindow`, `forEachSafeLine`, `copilotPeak`, `copilotWindowPeak`, `claudeWindowPeak`, `watchClaudePeak`, `vibeLastTurn(outputDir)`, `vibeSessionLastTurn(sessionDir)`. `usage.ts`: `Usage = {mainAgent,subagents} | {allAgents}`, `vibeUsage(exported)` (implement step, export.json), `copilotUsage`, `claudeUsage`, `readSessionUsage`, `usageBlock`/`sessionUsageBlock`. Shared parsing in `packages/workflow/agents/lib/yaawn-tokens.ts`: `TokenCount`, `noTokens`, `addTokens`, `sumTokens`, `subtractTokens`, `copilotTokens`, `claudeTokens`, `fieldsOf`/`nonNegative`/`optionalCount`.
- (c) Metrics log writer — `scripts/metrics.ts`: `metricsDir=".yaawn/metrics"`, `issueMetricsLogPath`, types `RunMetric`/`StepMetric`/`LaneSession`/`LaneMetric`, `appendRunMetric`, `appendIssueRunMetric` (appends one jsonl line to the issue worktree's `.yaawn/metrics/runs/yaawn-<n>.jsonl`), `writeLaneMetric`, `readLaneSessions`, `parseLaneSessions`; `session-usage.ts` (`recordUsage`, `readPeakContext`, `writeLaneFile`) feeds implement lanes.
- (d) Report reader/renderer — `packages/workflow/cli/src/metrics/`: `log-reader.ts` (`ISSUE_LOGS_SEGMENTS`, `readMetricsLog`, `mergeMetricsLogs`, `MetricsLog`/`LoggedRun`/`LoggedSession`; `parseUsage` already accepts the `allAgents` shape ~line 302), `report.ts` (`buildReport`, `limitCheckOf`, `hasTokenData`, `peakLevel`), `render.ts` (`renderReport`), `issue-details-render.ts` (the "no data" cell), `index.ts` `runMetrics`; wired from `cli/src/cli/run.ts:161`.
- Cross-domain access: `cli/src/metrics` reads ONLY the jsonl log shape under `.yaawn/metrics/runs/` — never the agents scripts or Vibe session files; writer and reader share only the log schema (`usage: {allAgents} | {mainAgent,subagents}`, `peakContext: {tokens,kind} | null`). Reader needs no change once the writer emits numbers. Skills invoke the recorder via CLI: `npx tsx .yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts start|finish <step> [--issue n]` (in the four interactive SKILL.md files). Behavior documented in `.yaawn/metrics/README.md` ("Vibe reports no usage per step, so its usage is null").
- Tests: `step-usage.test.ts` fakes agent homes with `mkdtempSync` — copilot `session-state/<uuid>/events.jsonl` with synthetic `session.usage_record` lines, claude `projects/<proj>/<uuid>.jsonl` assistant messages plus `subagents/`, vibe `logs/session/session_20261107_100000_ab12/meta.json` with `stats.last_turn_prompt_tokens`; asserts vibe step = `usage:null, peakContext:{kind:"lastTurn"}` (~lines 436-446). `peak.test.ts` fakes `meta.json` (incl. `subagents/*/meta.json`, symlink/oversize guards) and events.jsonl. `usage.test.ts` uses an inline `vibeExport` fixture (`{usage:{input_tokens,output_tokens,cached_input_tokens}}`) and writes `out/export.json` for `readSessionUsage("vibe", …)`. CLI tests `cli/src/cli/run-metrics*.test.ts` + `run-metrics.test-harness.ts` write log lines into `METRICS_LOG = .yaawn/metrics/runs/yaawn-1.jsonl` via `runLine`/`usageRunLine`/`usageSession` helpers — no Vibe session files involved.
<!-- end Domain -->

## Decisions

- Vibe usage source: `core_input` records of the session's `journal/*.jsonl`, deduped by `action_id`, summed when `payload.input.determinism.time_unix_ms` is in the marker window, mapped to `{allAgents:{inputTokens incl cached, cachedTokens, outputTokens}}` — verified on a live unified session: 21/21 usage-bearing core_input records timestamped; `action_result` repeats the same usage per action_id
- Legacy-format Vibe sessions: stay "no data" (`usage: null`) — unified session format only; resolves issue question 1
- Subagent usage: child sessions linked via `parent_session_id`/`child_sessions` in unified `meta.json` are walked from the step session and their windowed journal usage is summed into `allAgents` — subagents are part of the step's cost (issue decision 6); resolves issue question 2
- Peak context: true windowed per-call peak, `kind: "peak"` (max per-call input tokens incl. cached over the window records), replacing `lastTurn` for unified sessions
- Session detection: `newestVibeSession` scans `logs/session/unified/<uuid>/` (UUID-named dirs with `meta.json`) plus legacy direct children, ignoring non-session entries (`unified`, `continue-pointers`); marker named `vibe-<sessionId>-<step>.json` so a mid-step session switch records nothing
- Security (A05/A10): the unified journal and `meta.json` are untrusted session output — read with O_NOFOLLOW, regular files only, bounded lines/reads, UUID-validated path segments, malformed records skipped, read failures reported and recorded as "no data" so recording never blocks a step — the same rules the Copilot/Claude readers already apply

## Questions

- How should legacy-format Vibe sessions (before the unified session logs) be handled — keep showing no data, or fall back to cumulative session totals? — owner: /yaawn-grill-design (from issue) — answer: keep showing no data; unified format only (resolved in grill)
- How is subagent (child session) token usage attributed to the step that spawned it? — owner: /yaawn-grill-design (from issue) — answer: walk parent_session_id/child_sessions links, sum child journals in the window into allAgents (resolved in grill)

## Decisions

- Domain ownership: all changes stay in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/` (step-usage.ts, peak.ts, their tests), with shared token mapping in `packages/workflow/agents/lib/yaawn-tokens.ts` if needed — `packages/workflow/cli/src/metrics/` needs no change (log-reader.ts already parses `{allAgents}` and `kind:"peak"`); the only cross-domain contract is the unchanged jsonl log schema under `.yaawn/metrics/runs/`
- Rollout strategy: ship directly (no flag) — internal tooling reading local session logs, no runtime switch-off to protect; rollback is a revert, recorded as the reason
- Seam exploration: n/a — ship directly uses no flag

## Decisions

- Scope: writer-only, every step traces to the issue — CLI reader, implement-step path, and log schema untouched (bulk)
- Approach: reuse the windowed-recorder pattern (forEachSafeLine, isInWindow, addTokens/noTokens, {allAgents} shape, marker mechanism) and add a Vibe journal reader next to the Copilot/Claude ones; no new abstractions (bulk)
- Interfaces: Vibe marker filename gains the session id (`vibe-<sessionId>-<step>.json`), marker content unchanged; `vibeSessionLastTurn` stays for the implement lane path (session-usage.ts via vibeLastTurn); only step-usage.ts's Vibe branch switches to the new windowed reader; jsonl log schema unchanged (bulk)
- Failure/edge cases: unreadable or malformed journal/child session warns and records "no data", never blocks the step; oversized lines skipped by the bounded splitter; detection requires meta.json so non-session dirs are ignored; mid-step session switch finds no marker and records nothing (same as Copilot/Claude); empty window yields usage null; legacy sessions yield usage null (bulk)
- Data migration: n/a — no migration; existing log lines stay valid (bulk)
- Verification: fixture-based unit tests faking `unified/<uuid>/{meta.json, journal/*.jsonl}` — update the `usage: null` expectation (~step-usage.test.ts:443-446) to real usage + `kind: "peak"`, add dedupe/window/empty/unreadable/mid-step-switch/child-session cases, update `.yaawn/metrics/README.md`; tracer bullet = one finishStep test proving a Vibe step line with real `{allAgents}` usage and peak (bulk)
- Domain exploration: ran — brief in `## Facts: Domain` above

## Decisions

- New symbols named by the plan: `vibeTokens()` in `packages/workflow/agents/lib/yaawn-tokens.ts` (reused by `vibeUsage` in `usage.ts`), the `core_input` journal line parser and `vibeWindowPeak` in `peak.ts`, `vibeWindowUsage(sessionDir, from, to)` with the child-session walk in `step-usage.ts`, the Vibe branch of `windowRecord()` wired to them via `orWarn` — review correction: plan symbols must appear verbatim in this log

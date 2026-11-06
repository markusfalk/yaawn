# Decisions: #114 — Metrics report: pick a run and see tokens per stage and session

## Decisions

- Persona: Maintainer — The benefit is tuning the yaawn workflow, the Maintainer's goal (from issue)
- Problem: A run cost more than expected and the session behind it can't be seen; today the log is eyeballed — Evidence from a real expensive run (from issue)
- Alternative: Run details view in the metrics report — Beats a per-session breakdown in the all-runs report, a documented query, and doing nothing (from issue)
- Run selection: Interactive picker after the all-runs report; without a terminal the metrics report fails with an error, replacing #109's "not a terminal" criterion; reverses ADR installer/yaawn-0001 fully for the metrics report — Maintainer prefers picking over naming the run and accepts losing pipes, files, and CI logs [ADR] (from issue)
- Picker rows: All runs incl. failed and stopped, newest first, with issue, date and time, state, total tokens — Failed and stopped runs are often the expensive ones; the total spots the outlier (from issue)
- Details grouping: Stage subtotals with sessions underneath — Stages alone would hide which plan step was expensive (from issue)
- Agent split: Main agent and subagents added together — The question is which session, not which agent (from issue)
- Details extras: Header, run totals, share of run total per row; no peak context — Peak context is already in the limit check (from issue)
- After details: Back to the picker, with a quit choice — Comparing runs is the next step (from issue)
- Empty log: Today's hint, no picker, no error (bulk) — Keeps #109 behavior (from issue)
- Missing token data: Sessions show "no data", left out of totals and shares (bulk) — Never invent numbers (from issue)
- Long run list: The picker scrolls (bulk) — All runs stay reachable (from issue)
- Quit: Quit choice, Escape, or Ctrl+C ends without error (bulk) — Leaving is not a failure (from issue)
- Width: Details fit the terminal width (bulk) — Consistent with #109 (from issue)
- Docs: Metrics log docs, website, README explain picker, details, and terminal need (bulk) — Feature must be discoverable (from issue)
- Value type: Efficiency (primary) (bulk) — Cuts tuning effort and token spend (from issue)

## Questions

- Update ADR installer/yaawn-0001 (terminal input only from the interactive install script) in place to the full reversal for the metrics report — owner: /yaawn-grill-design (from issue)

## Facts: Domain

- Source: origin/main (5d70acc, #109 merged via PR #113); local main 85deff4 is behind and lacks the metrics command — fast-forward main before implementing.
- Installer CLI (owns the report): packages/workflow/cli/src/metrics/ — index.ts `runMetrics(messages, deps: MetricsDeps, config: MetricsConfig)` reads settings limit, reads log, prints `messages.metricsNoData` (exit 0) when `!log.runs.some(hasTokenData)`, else `renderReport(buildReport(log, limit), …)`; MetricsDeps = stdout (ColorTarget, columns), stderr, env, cwd — no stdin, no prompts.
- log-reader.ts: `readMetricsLog(path)` → `MetricsLog { runs: LoggedRun[], unreadableLines }`; `LoggedRun { time, issue, branch, state, sessions }` — no `agent` parsed yet; `LoggedSession { label, usage: AgentUsage[] | undefined, hasPeakContext, peak }`; usage = [mainAgent, subagents] or [allAgents]; invalid usage → undefined. Safe open (O_NOFOLLOW, regular file only, 1 MiB line cap).
- report.ts: `buildReport`, exported `hasTokenData(run)`; private `sessionSplit`/`agentSplit` (fresh = max(0, input − cached), cached, output), `addSplits`, `TokenSplit`; dates via UTC ISO `dateOf`.
- render.ts: `reportWidth(columns)` (80 default, 40..1000), `renderReport`, exported `compactCount` (k/M); `shorten` with "…"; widths measured on plain text, Palette colours added last; strings from the log pass `sanitize`.
- CLI dispatch: cli/src/cli/run.ts `run(args, deps: RunDeps)`; RunDeps has stdin, stdout, stderr, env, cwd, `isTTY()` (stdin AND stdout terminals, cli/src/cli/terminal.ts), optional `prompts?: Prompts` (default `clackPrompts`). `earlyExit` (run.ts:139-178) calls `runMetrics` at :169 BEFORE the `!deps.isTTY()` check at :172 (noTerminal / uninstallNoTerminal).
- cli/src/cli/args.ts: `metricsCommand = "metrics"`, Options.metrics / metricsExtraArgs.
- Prompts seam: cli/src/wizard/prompts.ts `Prompts.select({message, choices: SelectChoice[], default?}, context?)`; `clackPrompts` wraps @clack/prompts 1.8.1 `select` (supports `maxItems` — scrolling, not used yet); `isCancel` → throws `cancelled()`; run.ts treats prompt cancellation via `isPromptCancellation` → EXIT_INTERRUPTED (130) for the wizard.
- Messages: packages/workflow/config/wizard.json `messages.metrics*` (metricsNoData, metricsUsage, …), `help` text says metrics "takes no arguments and needs no terminal"; types in cli/src/config/messages.ts.
- Tests: cli/src/cli/run.test.ts — harness injects scripted prompts and fake TTY/stdout (run.test.ts:77-82,193-194).
- Workflow (owns the log format, writer only): agents/skills/yaawn-implement-plan/scripts/parallel.ts `recordRunMetric()` :1140-1170 appends {timestamp, issue, state, stage?, agent, debug, prototype, worktree, branch, sessions}; no run id. Labels from overnight.ts: `overnight-session-${chunk.index}` (one per plan step) :192, `summarize`, `review-${chunk}` :214 (review chunks), `fix-session-${pass}` :230 (blocking | non-blocking). Old lines may have no agent, empty sessions, or label `run` (issue 94).
- Cross-domain: none needed — the CLI reads the JSONL file through its own log-reader; the writer stays unchanged.
- Docs: .yaawn/metrics/README.md + mirror packages/workflow/yaawn/metrics/README.md ("## Metrics report" says it needs no terminal, runs in CI); packages/workflow/README.md metrics section; index.html metrics section (added by #109); wizard.json `help`.
- ADR installer/yaawn-0001 (accepted) says read-only `metrics` runs without a TTY — the issue decided to reverse it fully for the metrics report.
<!-- end Domain -->

## Decisions

- Local main: fast-forwarded to origin/main by the developer — the brief's paths now exist locally
- Rollout strategy: Ship directly (no flag) — pre-1.0 CLI tooling change, yaawn has no flag provider; rollback is a revert (ADR installer/yaawn-0003 allows breaking changes pre-1.0)
- Seam exploration: n/a — Ship directly uses no flag
- Domain ownership: all changes in the installer CLI (packages/workflow/cli/src/metrics/, cli/src/cli/run.ts dispatch, config/wizard.json messages); log-reader also parses `agent`; the implement-plan writer (workflow domain) is untouched — the JSONL file is the contract
- Picker mechanism: reuse the injectable `Prompts.select` seam (cli/src/wizard/prompts.ts, clack select) extended with optional `maxItems` for scrolling; clack cancel (Escape/Ctrl+C) maps to exit 0 for metrics, wizard keeps 130
- Domain brief re-verified: local HEAD == origin/main (5d70acc) after the pull — brief stays valid (re-verified)
- ADR installer/yaawn-0001: rewrite in place now — every command (install, uninstall, metrics) needs a terminal; resolves the (from issue) question
- Date and time: local time `YYYY-MM-DD HH:MM` in picker rows and details header — tells apart several runs of one issue (e.g. #108's relaunch)
- ADR installer/yaawn-0001: rewritten in place (accepted, 2026-11-06) — every command needs a TTY
- Terminal check order: metrics checks the terminal first (stdin AND stdout TTY), before reading settings or the log — without a terminal nothing prints, new message `metricsNoTerminal` in wizard.json, exit 1, even with an empty log
- Unknown session labels: sessions matching none of the four stages go into an "other" stage shown last, named by the sanitized raw label or "unnamed" — never dropped, so totals stay complete
- Details layout: plain number table — name | fresh | cached | output | total | share; stage rows are subtotals, sessions indented under them; counts via `compactCount` (54.8k); no bars — AC asks for numbers only
- Test seams: `run()` in cli/src/cli/run.ts via the run.test.ts harness; a scripted `Prompts.select` fake injected via `RunDeps.prompts`; `runMetrics()` in cli/src/metrics/index.ts — approved by the human in the grill
- Security (A05): every string from the log (labels, agent, branch) passes `sanitize` before printing, also in picker option labels — terminal escape injection
- Security (A10): picker cancel and prompt errors fail closed — cancel exits 0 with nothing written, any other error is one sanitized stderr line and exit 1; the log is read once, read-only, through the existing safe reader
- Names: stages implement / summarize / review / fix / other in that order, empty stages omitted; sessions `overnight-session-<i>` → "plan step <i>", `summarize` → "summary", `review-<i>` → "review <i>", `fix-session-blocking` → "fix blocking findings", `fix-session-non-blocking` → "fix non-blocking findings"; sessions in run order (bulk)
- Picker row: `#<issue>  <YYYY-MM-DD HH:MM>  <state>  <total>`; total "no data" when no session has usage; "no issue" when issue missing (bulk)
- Picker navigation: "Quit" is the last option; cursor starts on the newest run and returns to the last picked run after details; `maxItems` 10, scrolls (bulk)
- Details header: issue · date time · state · agent; missing agent → "unknown"; a stopped run's stage is not shown — not in the AC (bulk)
- Share: whole percent of the run total; "no data" sessions show "no data" and no share, excluded from stage subtotals and run totals; a run without any usage shows "no data" totals (bulk)
- Flow: details print below the earlier output (no screen clear), the report is not reprinted; quit, Escape and Ctrl+C exit 0 (bulk)
- Width: name column shortened with "…" so every row fits `reportWidth` (40–1000, 80 when unknown) (bulk)
- Interfaces: `MetricsDeps` gains `stdin`, `isTTY` and `prompts` (RunDeps already provides them); details model and rendering in a new cli/src/metrics/run-details.ts; picker loop in cli/src/metrics/index.ts; log-reader parses `agent` (bulk)
- Docs: .yaawn/metrics/README.md + packages/workflow/yaawn/metrics/README.md, packages/workflow/README.md, index.html (ADR website/yaawn-0002), wizard.json `help` text says metrics needs a terminal — explain picking a run, the run details, and the terminal need (bulk)
- Migration: n/a — read-only report, log format unchanged
- Verification: every behavioural AC proven at `run()` through the run.test.ts harness with a scripted picker fake; details maths (stages, shares, no data, width) also at `runMetrics()`; docs AC checked by review
- Approach: alternatives (naming the run as an argument, per-session rows in the all-runs report) settled in the issue; the picker reuses the existing Prompts seam and report helpers (`sanitize`, `compactCount`, `reportWidth`, split maths) rather than new abstractions
- Glossary: added Run details and Run picker; Metrics report no longer one-shot — now ends in the run picker and needs a terminal
- Files to change: packages/workflow/cli/src/metrics/index.ts, packages/workflow/cli/src/metrics/log-reader.ts, packages/workflow/cli/src/metrics/report.ts (export split helpers), packages/workflow/cli/src/metrics/render.ts (export shorten), packages/workflow/cli/src/metrics/run-details.ts (new), packages/workflow/cli/src/metrics/index.test.ts (new, runMetrics seam), packages/workflow/cli/src/cli/run.ts, packages/workflow/cli/src/cli/run.test.ts, packages/workflow/cli/src/wizard/prompts.ts, packages/workflow/cli/src/config/messages.ts, packages/workflow/config/wizard.json, .yaawn/metrics/README.md, packages/workflow/yaawn/metrics/README.md, packages/workflow/README.md, index.html
- ADR and glossary edits made during this grill (.yaawn/adr/installer/yaawn-0001-terminal-input-only-from-interactive-installer.adr.md, .yaawn/yaawn-project-glossary.md) sit in the main copy's working tree — the developer commits them before /yaawn-implement-plan
- Plan review: merged the (from issue) Picker rows decision into the plan's Picker rows and navigation row — one row per topic

# Decisions: #109 — Metrics report: token trend and peak context limit check

## Decisions

- Persona: Maintainer — The report serves tuning yaawn itself, the same persona as #108 (from issue)
- Problem validity: Real, but not yet: only 2 runs carry token data and none carry peaks — Reading the log by hand is slow and misleading; the report pays off once data flows (from issue)
- Readiness: Depends on #108; built after it ships — The limit check needs recorded peaks (from issue)
- Alternatives: A report beats doing nothing and ad hoc agent summaries — Deterministic and free to run (from issue)
- Delivery: Published CLI subcommand `npx @yaawn/workflow metrics`, a one-shot printed view (reversed in /yaawn-grill-design; was repo-only) — Every consumer project has its own metrics log; installer ADR 0001 now limits the TTY rule to install and uninstall, so a read-only subcommand runs without a TTY (from issue)
- Benefit: Tune the workflow (e.g. plan-step size) on data instead of guesses — Same benefit as #108, now visible without reading the log (from issue)
- Workflow-steps view: Cut — Only implement records tokens, so the view would always give the same answer; add it when another step records tokens (from issue)
- Views and form: Two views (trend, limit check), one-shot terminal report, no flags, always all runs — Research decisions Q4, Q5, Q14, Q33, minus the cut steps view (from issue)
- Token split: Fresh input, cached input, output; main agent and subagents added together — Research decision Q6 (from issue)
- Trend: One point per done run in time order, two lines (total per run, total per plan step); failed and stopped runs left out — Research decisions Q10, Q11, Q23 (from issue)
- Verdict: Latest done run vs average of all earlier done runs; up or down beyond ±10 %, otherwise flat; % change shown; one verdict per line — Research decisions Q22, Q28, Q29, Q30 (from issue)
- Thin data: Trend always shows, whatever the run count; with one done run it says there is nothing to compare yet — It becomes more precise over time; a single run has no earlier runs to compare (from issue)
- Limit: 120,000 tokens by default, changeable in the project settings; one bar per session, over-limit and ≥90 % marked — Research decisions Q12, Q19, Q20 (from issue)
- Vibe sessions: Shown with the "last turn, not peak" marker — Carries #108's marker so a last turn is never read as a true peak (from issue)
- Sessions with peak "not recorded": Shown as "not recorded" — Keeps gaps from #108 visible (from issue)
- Runs without peaks: Left out of the limit check, skipped count shown; session totals never used instead — Research decision Q17 (from issue)
- Robustness: Unreadable lines skipped and listed; missing or empty log prints a hint and ends without error; runs without usage count only in run statistics — Research decisions Q8, Q25, Q26 (from issue)
- Output: No colors when turned off or not a terminal; fits the terminal width, 80 columns when unknown — Research decision Q27 (from issue)
- Documentation: Metrics log README, website, and package README (reversed in /yaawn-grill-design; was metrics log docs only) — A published command is user-facing, so the website follows website ADR 0002 (from issue)
- Split: No split — The views share one command, one log reader, and one report; splitting adds handover overhead without earlier value, and the limit check already waits on #108 (from issue)
- Value type: Efficiency (primary) — The report lets the Maintainer cut tokens and keep sessions under the limit (from issue)
- Per-plan-step line: Whole run total ÷ number of `overnight-session-<i>`; runs with none are left out of this line only — Research decision Q11; a legacy run has no step count but still has a run total (from issue)
- Limit setting: `contextLimitTokens` optional, default 120,000; a bad value or invalid settings JSON fails with exit 1; no upper bound — A typo in the limit must not go unnoticed (from issue)
- Subcommand parsing: `metrics` only as the first argument; any extra argument fails with a hint; `--help` lists it — No flags (decision 8); strict parsing keeps the flag surface closed (from issue)
- Log reader: The CLI has its own tolerant reader for the log; the skill keeps the writer — The CLI build (`rootDir: src`) cannot import the skill's `metrics.ts` (from issue)
- Log location: `./.yaawn/metrics/yaawn-runs.jsonl` relative to the working directory — Same project directory the installer works in; no git lookup (from issue)

## Questions

- Does the per-plan-step trend line count only implement sessions, and how does it treat runs without them, such as the older "run" label? — owner: /yaawn-grill-design — answer: Whole run total (all sessions) ÷ number of `overnight-session-<i>` sessions; a run with none (e.g. the older `run` label) is left out of the per-step line only and stays in the total-per-run line (see Design Decision 22) (from issue)
- How does the report read and validate the limit setting, and what happens on a bad value? — owner: /yaawn-grill-design — answer: Optional key `contextLimitTokens` in `.yaawn/yaawn-settings.json`; missing file or key → 120,000; any value that is not a positive safe integer, or invalid JSON, stops the report with an error (exit 1); no upper bound (see Design Decision 23) (from issue)
- Where in the yaawn repository does the report live, and how does the Maintainer start it? — owner: /yaawn-grill-design — answer: Not repo-only: it ships in the published CLI as `npx @yaawn/workflow metrics` and reads `./.yaawn/metrics/yaawn-runs.jsonl` relative to where it is run (see Design Decisions 5, 24–26) (from issue)
- Which test seams do the tests live at? — owner: /yaawn-create-plan (from issue)

## Facts: Domain

- CLI owner: `packages/workflow/cli/src/cli/`; executable `cli/main.ts:10-20` calls `run(process.argv.slice(2))`, assigns returned code to `process.exitCode`; npm `packages/workflow/package.json:16-23` maps `workflow` to `dist/cli/main.js`, publishes `dist/`, agents, yaawn etc.
- `cli/args.ts:22-70` parses flags only (help/version/uninstall/agent/package-root); unknown args ignored; no positional subcommand dispatch exists. `cli/run.ts:134-168` emits help via `helpText` (`cli/version.ts`) and exits 0, then enforces TTY; installer/uninstall share this interactive path. `cli/run.ts:160-165` returns error code for missing TTY; `cli/exit-codes.ts` defines 0/1/interrupted.
- Help builder: `cli/version.ts:3`; CLI tests use `cli/run.test.ts:92,182-206` TextSink/call `run()` directly with injected deps, not binary spawning. Test runner root `package.json:11` is Vitest; CLI tests under `cli/src/**/*.test.ts` (tsconfig excludes them). Existing `cli/run.test.ts` exercises help, errors and exit codes.
- Color: `display/palette.ts:12-45` uses `NO_COLOR`, `isTTY`, `hasColors`; no external color lib. Terminal width: owl checks terminal dimensions (`display/owl.ts:420+`), no shared report-width helper found.
- Skill writer owner: `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts:27-28,38-49,121` exports path constants, `RunMetric`, `appendRunMetric`; line shape timestamp, issue, state, optional stopped-stage, agent/debug/prototype/worktree/branch, sessions. State type excludes `started` (`:35`); records end timestamp.
- `usage.ts:14-36,255-276`: sessions `{session,usage}`; usage has `mainAgent` + `subagents` or Vibe `allAgents`, each `inputTokens`,`cachedTokens`,`outputTokens`; input includes cached. `overnight-session-<i>` naming is documented at `usage.ts:32` and log README lines 12; `sessions` can have null usage.
- #108 has not shipped: current `NamedSessionUsage` (`usage.ts:34-37`) has only `session` and `usage`; no peakContext property. Planned peak sibling therefore cannot be read from current writer output.
- Both log READMEs: `.yaawn/metrics/README.md:15` and `packages/workflow/yaawn/metrics/README.md:15` currently say no built-in report; sessions shape at line 12. Package README describes seeded metrics docs at `packages/workflow/README.md:36`, settings at 65,68; no metrics report instructions found. `index.html` documents setup/settings (e.g. 937, 2315, 2431, 2674), but no metrics report instructions found.
- Public boundary: CLI API exports in `cli/src/cli/index.ts` (run/args/terminal/help/errors-related contracts); skill writer exports `RunMetric`, `appendRunMetric`, `parseLaneSessions`. CLI tsconfig `rootDir: src`, include only `src/**/*.ts`, outDir `../dist`; skill scripts are outside rootDir, so CLI cannot import them. Package publishes both `dist/` and `agents/`, but skill code is not part of CLI build.
- Settings file writer is CLI `config/agents.ts:148-191` (`writeProjectSettings`); readers `config/agents.ts:52-73`/`config/config.ts:149,171`, plus skill `agent.ts` (cwd-relative). Current keys `agent`, `verificationOpensPullRequest` (`config/agents.ts:40-50`); existing settings readers tolerate malformed/invalid values by omitting them.
- Reusable strict JSON pieces exist at `cli/src/config/strict-json.ts`: `readJsonDocument`, `readObject`, `required`, `optional`, `JsonLocation`; CLI config uses strict schema validation. These are for package config, not consumer project settings; project-settings helper is permissive and no existing context-limit validation.
- Cross-domain access required: CLI report must read cwd-relative `.yaawn/metrics/yaawn-runs.jsonl` and `.yaawn/yaawn-settings.json`, while writer continues producing log lines; modify help/CLI dispatch and docs in both copies plus package README and website. CLI report parser must tolerate historical/malformed JSONL independently; peak data depends on #108.
- Real log sample (`.yaawn/metrics/yaawn-runs.jsonl`): 13 lines; first line keys timestamp, issue, state, worktree, branch, sessions; sessions include session/usage, usage mainAgent/subagents with inputTokens/cachedTokens/outputTokens. No peakContext in current sample. First record is issue 104, state done, sessions include overnight-session-1..5, summarize, review-1.
<!-- end Domain -->

## Decisions

- Domain ownership: CLI context owns the report — new `packages/workflow/cli/src/metrics/` module reads the log, computes the views and renders; `cli/args.ts` / `cli/run.ts` dispatch to it; `config/agents.ts` (project settings) owns the `contextLimitTokens` key (allow-list + a strict reader that throws); the skill writer `metrics.ts` stays untouched; docs in both metrics READMEs, `packages/workflow/README.md`, `index.html` — keeps settings rules in the settings module and report logic in one place
- Rollout strategy: Ship directly (no flag) — a new read-only subcommand that changes no existing behavior; the CLI has no feature-flag mechanism; rollback is a revert or a patch release
- Seam exploration: n/a — Ship directly uses no flag
- Report layout: one row per done run with a horizontal stacked bar (fresh / cached / output) scaled to the largest value and the total at the row end, for both trend lines; limit check one row per session grouped by run, bar against the limit — rows grow downward, so all runs always fit the width
- Run statistics: a summary block on top — runs in the log by state (done / failed / stopped), runs with token data, runs with peaks, unreadable lines with their line numbers — defines the AC's "run statistics"
- Settings preservation: add `contextLimitTokens` to the project-settings allow-list (`ProjectSettings`, `allowListed`, `orderedSettings`) so a re-install keeps a valid value; an invalid one is dropped like other keys — `updateProjectSettings` drops every non-allow-listed key today
- Fresh input: `inputTokens − cachedTokens` per agent (log `inputTokens` include cached, `usage.ts` TokenCount) — matches the log format
- Test seams: `run()` in `packages/workflow/cli/src/cli/run.ts` with injected deps and a temp project dir (the `metrics` subcommand end to end: args, exit codes, help, report output); `packages/workflow/cli/src/config/agents.ts` strict `contextLimitTokens` reader + `writeAgentSetting` keeps the key — approved by the human in the grill
- Limit check scope: all runs with peaks — done, failed and stopped; the run header shows its state — any session can cross the limit, and #108 records stopped lanes' peaks
- Partial usage: a run where only some sessions have usage sums those sessions; its row shows a "partial" marker with the count of sessions without usage — keeps the data visible without hiding the gap
- Project dir: resolved with `resolveProjectRoot` (`cli/project-root.ts`, INIT_CWD, else cwd), same as the installer — npx may change the working directory (bulk)
- Log read: open O_NOFOLLOW, regular file only, streamed line by line, no total cap, lines over 1 MiB count as unreadable; missing file → hint, exit 0; any other read failure (symlink, permission) → error, exit 1 (bulk)
- Unreadable line: not a JSON object, `timestamp` not a date, `state` not done/failed/stopped, or `sessions` not an array; blank lines ignored (bulk)
- Usage validation: a session's usage counts as missing unless every count is a finite non-negative integer and `cachedTokens ≤ inputTokens` (bulk)
- Pre-peak run: no session has a `peakContext` key → skipped from the limit check and counted; a malformed `peakContext` shows "not recorded" (bulk)
- Time order: sort by `timestamp`, ties keep file order; row label = date + issue number (bulk)
- Limit bars: scaled to max(limit, largest peak) with a limit tick; text markers "over limit", "≥ 90 %", "last turn, not peak", "not recorded" survive no-color; color (`display/palette.ts`) only adds emphasis (bulk)
- Numbers: compact (e.g. 1.2M, 350k), locale-independent; % change whole percent with sign; verdict "▲ up", "▼ down", "→ flat" (bulk)
- Width: `stdout.columns` when known, else 80; narrower than 40 renders at 40 (bulk)
- Unreadable line list: up to 10 line numbers, then "and N more" (bulk)
- Security (A05): every log string printed (issue, labels, state) goes through `display/sanitize.ts` — log lines are untrusted and could carry terminal escapes (bulk)
- Messages: all report text, the hint, errors and the help entry live in `config/wizard.json` messages, validated strictly — ADR installer/0002 (bulk)
- Args: `metrics` only as the first argument; elsewhere today's behavior stays (ignored) (bulk)
- Security (A10): settings — missing file or key → 120,000; present but not a regular file, over the size cap, not JSON or not an object → error naming the file; key not a positive safe integer (string, 0, decimal, boolean) → error naming `contextLimitTokens`; errors on stderr, exit 1, nothing on stdout — fail closed (bulk)
- Per-plan-step thin data: with only one qualifying run that line alone says "nothing to compare yet" (bulk)
- Docs: "Metrics report" section in `packages/workflow/README.md` and `index.html`; `.yaawn/metrics/README.md` and `packages/workflow/yaawn/metrics/README.md` replace the "no built-in report" sentence, kept identical (bulk)
- Data migration: n/a — the report only reads the log; nothing is written
- Module files: `packages/workflow/cli/src/metrics/index.ts` (entry `runMetrics`), `packages/workflow/cli/src/metrics/log-reader.ts` (tolerant log reader), `packages/workflow/cli/src/metrics/report.ts` (statistics, trend, verdict, limit check), `packages/workflow/cli/src/metrics/render.ts` (bars, markers, width, colors); new message keys go into `MESSAGE_KEYS` in `packages/workflow/cli/src/config/messages.ts` and `packages/workflow/config/wizard.json`; the settings reader is exported through `packages/workflow/cli/src/config/index.ts`; settings tests live in `packages/workflow/cli/src/config/config.test.ts`, run tests in `packages/workflow/cli/src/cli/run.test.ts` — follows the CLI's existing folder-per-context layout
- Dispatch: `metrics` is handled in `run.ts` before the TTY check in `earlyExit` (ADR installer/0001: read-only subcommands run without a TTY), and before the config-driven install flow
- Reused display helpers: the `Palette` class and the `sanitize` function of the display module are reused unchanged, so they are named by symbol in the plan, not listed as files to change (review correction)
- Settings writers: the allow-list change covers every writer through `updateProjectSettings`; the plan names `writeAgentSetting` only (review correction)

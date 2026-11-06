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

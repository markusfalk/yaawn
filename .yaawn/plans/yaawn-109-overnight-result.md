--- summary

#109 done
# Summary: #109 — Metrics report: token trend and peak context limit check

## The short version

Think of the run-metrics log (`.yaawn/metrics/yaawn-runs.jsonl`) as a diary. Every `/yaawn-implement-plan` run writes one line into it. Until now, nothing read that diary back.

This change adds a reader. The new command `npx @yaawn/workflow metrics` reads the diary and prints a one-shot report in the terminal. The report answers two questions:

1. **Are runs getting cheaper or more expensive?** This is the trend view.
2. **Did any session get close to the context limit?** This is the limit check. The context limit is how much text a model can hold at once.

All 8 plan steps are marked done in the progress log.

## What changed, piece by piece

- **New command** (`cli/args.ts`, `cli/run.ts`). `metrics` must be the first argument. The CLI checks for it early, before the "is this an interactive terminal?" check, so it also works in scripts and CI. Any extra argument after `metrics` (for example `metrics -y`) is an error with a fixed how-to-run hint. The `--help` text now lists the command in a new "Commands:" block.
- **Safe log reader** (`metrics/log-reader.ts`, new). The log is treated as untrusted. The reader refuses symlinks and anything that is not a regular file. It reads in chunks, line by line. A line over 1 MiB counts as unreadable. Broken lines are skipped and counted, not fatal. Token counts only count if they are whole numbers ≥ 0 and `cachedTokens ≤ inputTokens`. If the log is missing or has no token data, the report prints a hint to run `/yaawn-implement-plan` first and exits with 0.
- **Report builder** (`metrics/report.ts`, new). It builds three blocks:
  1. **Run statistics**: runs by state (done / failed / stopped), runs with token data, runs with peaks, and up to 10 unreadable line numbers, then "and N more".
  2. **Trend**: done runs in time order, as two lines: total per run, and total per plan step. Each row is a stacked bar of fresh, cached, and output tokens. "Fresh" means `inputTokens − cachedTokens`. A run where some sessions lack usage gets a "partial" marker. Each line ends with a verdict: "▲ up", "▼ down", or "→ flat". The verdict compares the latest run with the average of earlier runs, using a ±10 % threshold. With only one run, it says "nothing to compare yet".
  3. **Limit check**: one row per session, grouped by run, for done, failed, and stopped runs. Each bar shows the recorded peak against the limit, with a tick mark at the limit. Markers: "over limit", "≥ 90 %", "last turn, not peak", and "not recorded". Session totals never stand in for a peak.
- **Limit setting** (`config/agents.ts`, `config/index.ts`). The limit is `contextLimitTokens` in `.yaawn/yaawn-settings.json`. The default is 120,000. A bad value (text, 0, negative, decimal, invalid JSON, a symlinked file) stops the report with an error on stderr and exit 1. The key was added to the settings allow-list, so a re-install no longer erases it.
- **Renderer** (`metrics/render.ts`, new). Bars fit the terminal width: 80 columns when the width is unknown, at least 40, at most 1000. Colour appears only when allowed, so not with `NO_COLOR` or when piped. The text markers carry the meaning without colour. Every string from the log goes through `sanitize`, so a crafted log line cannot inject terminal escape codes. Long session labels are shortened with "…". `display/index.ts` now exports `Palette` and `ColorTarget` for this.
- **Messages** (`config/messages.ts`, `config/wizard.json`). All report text, hints, and errors live in `wizard.json`.
- **Docs**. Both metrics READMEs (`.yaawn/metrics/README.md`, `packages/workflow/yaawn/metrics/README.md`) replace the "no built-in report" sentence and stay byte-identical. `packages/workflow/README.md` and `index.html` gained a "Metrics report" section. The website also has a new "Metrics" nav link.
- **Tests** (`cli/run.test.ts`, `config/config.test.ts`). The tests run the command through `run()` and through the settings reader.

## Files

Changed: `.yaawn/metrics/README.md`, `index.html`, `packages/workflow/README.md`, `packages/workflow/cli/src/cli/args.ts`, `packages/workflow/cli/src/cli/run.ts`, `packages/workflow/cli/src/cli/run.test.ts`, `packages/workflow/cli/src/config/agents.ts`, `packages/workflow/cli/src/config/config.test.ts`, `packages/workflow/cli/src/config/index.ts`, `packages/workflow/cli/src/config/messages.ts`, `packages/workflow/cli/src/display/index.ts`, `packages/workflow/config/wizard.json`, `packages/workflow/yaawn/metrics/README.md`.

New (untracked): `packages/workflow/cli/src/metrics/` (`index.ts`, `log-reader.ts`, `report.ts`, `render.ts`) and the run's working files under `.yaawn/plans/`.

## Things to know before verifying

- Each session ran only the failing ("red") test run. **No session ran the tests green.** `/yaawn-verify-executed-plan` must do that.
- `tsc --noEmit` was not run cleanly. It failed with TS2688 because node types were missing in the worktree.
- Step 1 ran `npm ci` in `packages/workflow`. The progress log says the lockfile did not change.
- The tests were run with `../main/node_modules/.bin/vitest`, because this worktree has no vitest binary.
- The progress log's "AC → tests" list has no entry for AC-5 or AC-19 to AC-21. Steps 5 and 7 say their AC numbers still need mapping during verification.
- Step 7 added a width cap of 1000 columns that the plan does not mention. It stops a bogus terminal width from creating huge bars.
- The strict settings reader rejects a symlinked `.yaawn/yaawn-settings.json`, but the older lenient reader still follows it.
- Step 6 narrowed one older test: a failed run now shows up once, in the limit check.

## Manual checks

- **Definition of Done, manual UI test:** there is no app UI. Run `npx @yaawn/workflow metrics` in a project with a metrics log and eyeball the terminal report. Check that the "Metrics report" section on the website `index.html` renders.
- **Step 8:** open `index.html`. Check that the new "Metrics report" section (after Installation) and the "Metrics" nav link render and fit on mobile widths. Check that the copy button copies `npx @yaawn/workflow metrics`.
- **Step 7:** run `npx @yaawn/workflow metrics` three ways: in a colour terminal, with `NO_COLOR=1`, and piped to `cat`. Check that colours appear only in the first case, the bars fit the window width, and the markers read the same in all three.
### Review

# Review: #109

## Verdict

blocking: 0
findings: 0

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The reviewed changes in this chunk are aligned with the plan steps and design decisions that apply to these files, including the agreed test seams (`run.ts` and `config/agents.ts`) for test placement. I found no clean-code or OWASP-security violations in this chunk that require changes.
- Chunk 2 of 2: The reviewed changes in this chunk are aligned with the #109 LLM plan scope and design decisions, and I found no clean-code or OWASP issues that require changes in these files.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-109-metrics-report-token-trend-and-peak-cont

branch: yaawn/109

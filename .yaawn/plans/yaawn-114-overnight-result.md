--- summary

#114 done
# Summary: #114 — Metrics report: pick a run and see tokens per stage and session

## The idea in one picture

Think of the metrics report as a receipt for every run. Before, it only showed the totals. Now there is a menu below the receipt. You pick one issue from the menu and see its line items over all its runs: which session used how many tokens.

## What changed for the user

`yaawn metrics` now works like this:

1. **It checks for a terminal first.** A terminal is an interactive window where you can type. Without one, the command stops before it reads any setting or the log. It prints the `metricsNoTerminal` error, which points you to reading the raw log with `jq`, and exits with code 1. This means the report no longer works in pipes, files, or CI logs. The Maintainer accepted that trade.
2. **It prints the all-runs report as before.** An empty log still shows today's hint, with no picker and no error.
3. **It shows the issue picker.** This is a scrollable list that shows 10 issues at a time. Each row reads `#<issue>  <local YYYY-MM-DD HH:MM>  <runs by state>  <total>`. Example states: "2 done, 1 failed". The date is the issue's latest run, and the issue with the newest latest run comes first. Runs without an issue sit under one "no issue" entry. "Quit" is last.
4. **Picking an issue prints its issue details below.** Then the picker comes back, with the cursor on the issue you just picked. The report is not printed again.
5. **Leaving is not a failure.** "Quit", Escape, and Ctrl+C all end with exit code 0 and print nothing to the error output. Any other picker error prints one cleaned-up line ("The issue picker failed: …") and exits with code 1.

## What the issue details show

- **A header:** the issue, the first and latest run date, the runs by state, and the agents used ("unknown" when the log names none).
- **A number table:** name | fresh | cached | output | total | share.
- **Stages with their sessions indented below.** The stages are implement, summarize, review, fix, and other. Stages with no sessions are left out. Sessions get plain names such as "plan step 3", "summary", "review 1", "fix blocking findings", or "fix non-blocking findings". Unknown labels go under "other", or "unnamed" when the label is missing.
- **Merged sessions.** A session with the same name in several runs (done, failed, or stopped) becomes one row. Main agent and subagents are added together. Share is the whole percent of the issue total.
- **Honest gaps.** A session without usage in any run shows "no data" and counts toward no total. A session with usage in only some runs shows their sum, marked "partial".
- **Fits the width.** Long names are cut with "…" so every line fits the terminal.

Why issues and not single runs? Failed and stopped runs are often the expensive ones, and grouping by issue prepares #115, which adds the other plan workflow steps per issue.

## Safety

Every text that comes from the log (labels, agents, and picker rows) is cleaned with `sanitize` before printing. So a log line cannot sneak terminal control codes onto your screen. Picker errors are kept to one line with no stack trace.

## Where the changes live

- `packages/workflow/cli/src/metrics/issue-details.ts` (new) — groups runs by issue, builds picker rows, merges sessions into stages, and draws the details table.
- `packages/workflow/cli/src/metrics/index.ts` — terminal check, the picker loop, and cancel and error handling.
- `packages/workflow/cli/src/metrics/log-reader.ts` — also reads the `agent` field now.
- `packages/workflow/cli/src/metrics/report.ts` and `render.ts` — share the existing token maths and `shorten` helper.
- `packages/workflow/cli/src/wizard/prompts.ts` — `Prompts.select` gained an optional `maxItems`.
- `packages/workflow/cli/src/config/messages.ts` and `packages/workflow/config/wizard.json` — new messages and the updated `help` text for `metrics`.
- Tests: `packages/workflow/cli/src/cli/run.test.ts` (picker, terminal check, cancel) and `packages/workflow/cli/src/metrics/index.test.ts` (new; stages, shares, "no data", "partial", narrow widths).
- Docs: both metrics READMEs (`.yaawn/metrics/README.md` and `packages/workflow/yaawn/metrics/README.md`), `packages/workflow/README.md`, `index.html` (`#metrics`), and the project glossary ("Run picker/Run details" renamed to "Issue picker/Issue details").

All 9 plan steps are marked done in the progress log. ADR installer/yaawn-0001 still says "run picker"; it was left alone because settled ADRs are records.

## Manual checks

- AC-15: read the "Metrics report" sections in `.yaawn/metrics/README.md` (= `packages/workflow/yaawn/metrics/README.md`), `packages/workflow/README.md` and `index.html#metrics` — each explains how to pick an issue, what the issue details show, and that the report needs a terminal; check the `#metrics` section looks right on the website
- manual ui test (Definition of Done) — run `yaawn metrics` in a real terminal: picker scrolls, details fit the width, Quit / Escape / Ctrl+C exit 0
### Review

# Review: #114

## Verdict

blocking: 0
findings: 0

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: The chunk’s changes align with the LLM plan and design decisions for the interactive issue picker/details flow, terminal gating, docs/help updates, and supporting tests. I reviewed all listed files in this chunk; no deviations or security/clean-code issues requiring action were found.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-114-metrics-report-pick-a-run-and-see-tokens

branch: yaawn/114

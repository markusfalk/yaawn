# Progress: #114 — Metrics report: pick a run and see tokens per stage and session

## Steps

- [x] Step 1 — tracer bullet: `runMetrics` shows an issue picker (`Prompts.select` via new `MetricsDeps.stdin/isTTY/prompts`) after the report; picking prints a details header below, Quit ends exit 0
  - red confirmed: run.test.ts#prints the report, then the picked issue's details and the picker again until Quit failed with `expected [] to have a length of 2` (no picker asked)
  - picker runs only when `deps.isTTY()`; without a terminal the report prints as before so #109's `terminal: false` tests stay green — step 2 replaces this with the `metricsNoTerminal` error
  - `run.ts` unchanged: `RunDeps` already satisfies the widened `MetricsDeps` structurally (`stdout` now also `NodeJS.WritableStream` for the prompt context)
  - new `metrics/issue-details.ts` holds `IssueKey`, `issuesOf` (first-appearance order, step 3 reorders), `issueName`, and a one-line `renderIssueDetails` (message `metricsIssueDetailsTitle`; step 7 replaces with the full header)
  - new messages: `metricsPickIssue`, `metricsQuit`, `metricsNoIssue`, `metricsIssueDetailsTitle`; Quit is a `unique symbol` choice value, so `choices` is annotated `SelectChoice<IssueKey | typeof QUIT>[]` (literal would widen to `symbol`)
  - test helper `scriptedPicker(answers, calls)` + `PickerCall` in run.test.ts answers by option name and records message/names/cursor — reuse it in later steps
  - deps were missing in this worktree: ran `npm ci` in `packages/workflow` for the red run
  - security lens: A05 — picker labels and header pass `sanitize`; A10 — prompt errors still propagate (step 4)
- [x] Step 2 — terminal check first: `runMetrics` checks `deps.isTTY()` before settings/log; without one prints `metricsNoTerminal` to stderr, exit 1, nothing on stdout (also empty/missing log); picker now always follows the report
  - red confirmed: run.test.ts#stops without a terminal and prints no report for %s failed with `expected +0 to be 1` (report printed, exit 0); #checks for a terminal before reading the limit setting failed with the limit-read error instead of `metricsNoTerminal`
  - every #109 metrics test moved from `terminal: false` to a terminal with the new `quittingPicker` (answers the last option, Quit); the extra-arguments tests keep `terminal: false` since `run.ts` rejects them before `runMetrics`
  - empty-log hint test now uses `scriptedPicker([], calls)` and asserts no picker call (AC-14)
  - `metricsNoTerminal` text points to reading the raw log with `jq`
  - security lens: A10 fail closed — terminal checked before any file read; message is static config text
- [x] Step 3 — issue picker: `issuesOf` groups runs of every state by issue (newest latest run first, ties later line first); label `#<issue>  <local YYYY-MM-DD HH:MM>  <runs by state>  <total|no data>`; cursor first issue then last picked; `Prompts.select` gained optional `maxItems` (10)
  - red confirmed: run.test.ts#lists every issue once, newest latest run first, with its runs by state and total, and scrolls after 10 failed with picker names `#106, #107, no issue, #108` (no date/state/total, first-appearance order)
  - choice values are the `IssueRuns` objects (not `IssueKey`): the "no issue" key is `undefined`, which as clack `initialValue` would lose the cursor; `renderIssueDetails` still takes `picked.issue`
  - `issue-details.ts` now exports `IssueRuns` {issue, runs, latest}, `issuesOf`, `pickerLabel`, `runsByState` (reuse in step 7 header), private `localMinute`, `totalOf`
  - exported `sessionSplit` and `addSplits` from `report.ts` early for the picker total (step 5 still parses `agent` and exports `TokenSplit` usage as needed)
  - new messages: `metricsPickerRow`, `metricsRunsDone/Failed/Stopped` (`{count} done`…), `metricsNoTokens` ("no data", reuse in details)
  - test helper changes: `scriptedPicker` also matches an option whose name starts with `<answer>  ` (so "#106" picks the full label); `PickerCall.cursor` is now the name of the default option, plus `maxItems`
  - root `npm ci --ignore-scripts` was needed for vitest in this worktree
  - security lens: A05 — picker labels built from numbers/enums/messages, still passed through `sanitize` (and clack adapter sanitizes again)
- [x] Step 4 — cancel: `runMetrics` catches picker errors; prompt cancellation (Escape/Ctrl+C → `ExitPromptError`) ends exit 0 with nothing on stderr, any other error prints `metricsPickerFailed` ("The issue picker failed: {error}", error via `oneLine`) and exit 1; wizard's 130 untouched
  - red confirmed: run.test.ts#ends with exit 0 and no error line when the picker is cancelled with Escape or Ctrl+C failed with `expected 130 to be +0`; #ends with one sanitized error line and exit 1 when the picker fails otherwise failed with `Install failed: tty lost [31m really` instead of `metricsPickerFailed`
  - cancel tests reuse `cancellingPrompts`; the other-error test uses an inline `failingPicker` whose message holds an escape sequence and a newline
  - the try/catch wraps the whole picker loop, so a details-render error is reported as `metricsPickerFailed` too
  - security lens: A10 — fails closed with one line, no stack; A05 — error text through `oneLine` (`sanitize` + collapse whitespace); the generic safety net's `fillSafely` would have leaked `[31m`
- [x] Step 5 — log reader: `LoggedRun.agent` (string or undefined, like `branch`) parsed in `log-reader.ts`; `TokenSplit`, `sessionSplit`, `addSplits` exported from `report.ts`
  - `sessionSplit`/`addSplits` were already exported in step 3, `TokenSplit` already was; only `agent` parsing was new
  - no test written: the plan's seams are `run()`/`runMetrics()`; the agent is proven through the details header in step 7
  - security lens: A05 — `agent` stays a raw log string here; step 7 must pass it through `sanitize` before printing
- [x] Step 6 — issue details model: `issueDetailsOf(runs)` merges sessions by label over all runs (first-appearance order), sorts into stages implement/summarize/review/fix/other (empty omitted), rows with split/total/share, "no data" and "partial"; `renderIssueDetails(IssueRuns, messages)` prints a minimal title + stage/session/total lines (two-space gaps)
  - red confirmed: index.test.ts (all 7 tests, e.g. #merges a session label across done, failed and stopped runs, main agent and subagents added) failed with `expected [] to deep equally contain StringMatching{…}` — the title prints but no detail lines below it
  - exported for step 7: `issueDetailsOf`, `STAGE_ORDER`, `stageNameOf`, `sessionNameText`, types `StageKind`, `SessionName`, `RowTokens`, `SessionRow`, `StageDetails`, `IssueDetails`; "no data" = `tokens`/`subtotal`/`total` undefined; step 7 replaces the minimal layout
  - `renderIssueDetails` now takes the `IssueRuns` (index.ts passes `picked`)
  - partial is per session occurrence: some sessions with the label have usage, some not; share = Math.round of issue total, 0% when total is 0; issue total row has no share
  - labels merge by raw label; other labels shown via `sanitize` + whitespace collapsed; empty after that or missing → "unnamed"; step/round numbers beyond safe integers stay in "other"
  - new messages: `metricsStage*` (5), `metricsSession*` (6), `metricsDetailsPartial`, `metricsDetailsTotal`, `metricsShare` ("{percent}%"); existing `metricsPartial` text did not fit
  - security lens: A05 — every log label sanitized and kept on one line; every rendered line passes `sanitize` again
- [x] Step 7 — details rendering: `renderIssueDetails(issue, messages, style: ReportStyle)` prints title, "Runs from <first> to <latest>: <runs by state>", "Agents: …" (first-seen, "unknown"), a muted column-title row, then the table (name | fresh | cached | output | total | share), stage rows, sessions indented, total row without share; every line fits `reportWidth`
  - red confirmed: index.test.ts#heads the details with the first and latest run date, the runs by state and the agents used and #fits every line of the details into a narrow terminal, cutting long names with an ellipsis failed with `expected -1 to be greater than or equal to 0` (no column-title row below the title yet)
  - index.ts builds the `ReportStyle` once and passes it to `pickIssues` → `renderIssueDetails`; `shorten` exported from `render.ts`
  - layout: one-space column gap (like the report); number columns as wide as title/values, right-aligned; name column = min(needed, width − number columns), so at width 40 the name column is 8 wide; "no data" left-aligned in the fresh column, muted
  - "partial" marker stays whole after the name (warning colour), the name before it is cut with "…"; if even 1 name char does not fit, the whole "name partial" is cut
  - every plain text passes `oneLine` (sanitize + collapse) before measuring; colours (title/muted/warning) added after padding, so the old final `lines.map(sanitize)` is gone (it would strip colours)
  - new messages: `metricsDetailsRuns`, `metricsDetailsAgents`, `metricsAgentUnknown`, `metricsColumnName` ("stage / session"), `metricsColumnFresh/Cached/Output/Total/Share`
  - index.test.ts: `runLine` now takes an ISO timestamp and an agent (pass `null` for none — `undefined` would hit the default); `detailsOf(issue, columns)` returns `header` (between title and column titles) and `lines` (rows below the column titles); new issue #109 fixture with a long label and million counts
  - security lens: A05 — agent strings from the log sanitized and kept on one line (fixture holds an escape sequence and a newline)
- [x] Step 8 — help text: `metrics` entry of the `help` message in `packages/workflow/config/wizard.json` now says it prints the report, then lets you pick an issue to see its token details over all its runs, and needs a terminal ("needs no terminal" dropped)
  - no test written: no test asserts the help text; JSON re-parsed fine; wizard.json has a single copy
  - security lens: no matched risk — static help text only
- [x] Step 9 — docs: "Metrics report" in both byte-identical metrics READMEs (new "Issue picker" / "Issue details" subsections, needs a terminal, `jq` without one), `packages/workflow/README.md` (two new bullets, needs a terminal), `index.html` `#metrics` (two new paragraphs in the section head); glossary "Run picker/Run details" → "Issue picker/Issue details", moved to alphabetical place, "Metrics report" entry now says "issue picker"
  - index.html: no third stage card — `.stages-2` is a 2-column grid, a third card would wrap; picker/details explained in the section-head text instead
  - left ADR installer/yaawn-0001 ("run picker") unchanged: settled ADRs are records, not in the step's file list
  - no test written: docs only; security lens: no matched risk

## AC → tests

- AC-1 ← packages/workflow/cli/src/cli/run.test.ts#lists every issue once, newest latest run first, with its runs by state and total, and scrolls after 10
- AC-2 ← packages/workflow/cli/src/cli/run.test.ts#lists every issue once, newest latest run first, with its runs by state and total, and scrolls after 10 ("no issue" entry)
- AC-3 ← packages/workflow/cli/src/cli/run.test.ts#lists every issue once, newest latest run first, with its runs by state and total, and scrolls after 10 (maxItems 10; real scrolling in the manual ui test)
- AC-4 ← packages/workflow/cli/src/metrics/index.test.ts#heads the details with the first and latest run date, the runs by state and the agents used
- AC-5 ← packages/workflow/cli/src/metrics/index.test.ts#lists the non-empty stages in order with their subtotals and shares; #merges a session label across done, failed and stopped runs, main agent and subagents added; #names the fix session in plain words; #lists other labels sanitized on one line and labels that are missing or not text as one unnamed row
- AC-6 ← packages/workflow/cli/src/metrics/index.test.ts#merges a session label across done, failed and stopped runs, main agent and subagents added; #lists the non-empty stages in order with their subtotals and shares
- AC-7 ← packages/workflow/cli/src/metrics/index.test.ts#lists the non-empty stages in order with their subtotals and shares; #shows no data totals for an issue without any usage
- AC-8 ← packages/workflow/cli/src/metrics/index.test.ts#shows no data for labels without usage in any run and keeps them as rows; #shows no data totals for an issue without any usage
- AC-9 ← packages/workflow/cli/src/metrics/index.test.ts#marks a label partial when only some runs holding it have usage
- AC-10 ← packages/workflow/cli/src/metrics/index.test.ts#fits every line of the details into a narrow terminal, cutting long names with an ellipsis
- AC-11 ← packages/workflow/cli/src/cli/run.test.ts#prints the report, then the picked issue's details and the picker again until Quit
- AC-12 ← packages/workflow/cli/src/cli/run.test.ts#prints the report, then the picked issue's details and the picker again until Quit; #ends with exit 0 and no error line when the picker is cancelled with Escape or Ctrl+C; #ends with one sanitized error line and exit 1 when the picker fails otherwise
- AC-13 ← packages/workflow/cli/src/cli/run.test.ts#stops without a terminal and prints no report for %s; #checks for a terminal before reading the limit setting
- AC-14 ← packages/workflow/cli/src/cli/run.test.ts#hints to run /yaawn-implement-plan first in a terminal and shows no picker for %s

## Manual checks (for the human, after the run)

- AC-15: read the "Metrics report" sections in `.yaawn/metrics/README.md` (= `packages/workflow/yaawn/metrics/README.md`), `packages/workflow/README.md` and `index.html#metrics` — each explains how to pick an issue, what the issue details show, and that the report needs a terminal; check the `#metrics` section looks right on the website
- manual ui test (Definition of Done) — run `yaawn metrics` in a real terminal: picker scrolls, details fit the width, Quit / Escape / Ctrl+C exit 0

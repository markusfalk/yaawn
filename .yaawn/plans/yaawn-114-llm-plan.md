# #114 — Metrics report: pick a run and see tokens per stage and session

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of the metrics report as a receipt for every run. Today it only shows the totals. This change adds a menu below the receipt. You pick one issue from the menu and see its line items over all its runs: which session used how many tokens.

#### From today to the new state

Today, `yaawn metrics` prints the all-runs report and stops. It also works in pipes and CI. After the change, it first checks for a terminal (an interactive window where you can type). Without one it stops at once with an error and exit code 1. With one, it prints the report as before. Then it shows an issue picker: a scrollable list of the logged issues that shows 10 issues at a time. The picker reuses the existing `Prompts.select` seam that the install wizard already uses. Picking an issue prints its details below and shows the picker again, with the cursor on that issue. "Quit", Escape, and Ctrl+C all end the command with exit code 0. An empty log still shows today's hint and no picker.

```mermaid
flowchart TD
  A["yaawn metrics"] --> B{"Terminal?"}
  B -- no --> E["Error, exit 1"]
  B -- yes --> C{"Any token data?"}
  C -- no --> H["Today's hint, exit 0"]
  C -- yes --> R["All-runs report"]
  R --> P["Issue picker"]
  P -- "pick an issue" --> D["Print issue details"]
  D --> P
  P -- "Quit / Escape / Ctrl+C" --> Q["Exit 0"]
  P -- "other error" --> X["One error line, exit 1"]
```

#### How the pieces fit together

The log reader also reads the `agent` field now. A new `issue-details.ts` groups the runs by issue and adds up every session of the same name across an issue's runs — done, failed, and stopped. It sorts these sessions into five stages: implement, summarize, review, fix, and other. It reuses the report's existing maths for fresh, cached, and output tokens. Each session row shows its numbers and its share of the issue total. A session without usage in any run shows "no data" and counts toward no total; one with usage in only some runs shows their sum, marked "partial". On top sits a header with the issue, the first and latest run date, the runs by state, and the agents used. Long names are cut with "…" so every row fits the terminal width. Every text from the log is cleaned before printing, so a log line cannot inject terminal control codes.

#### Docs and verification

The help text, both metrics READMEs, the package README, the website, and the project glossary explain the issue picker, the issue details, and the new terminal requirement. The raw log stays readable with `jq`. Tests drive `run()` with a fake terminal and a scripted picker. Tests on `runMetrics()` cover stages, shares, "no data", and narrow widths.

### Questions

| #   | Questions                                                                                                                              | Owner               | Answer                                                                                                     |
| --- | -------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | ---------------------------------------------------------------------------------------------------------- |
| 1   | Should ADR installer/yaawn-0001 (terminal input only from the interactive install script) be updated in place to the full reversal for the metrics report? | /yaawn-grill-design | Yes — rewritten in place during the grill: every command (install, uninstall, metrics) needs a terminal |
| 2   | The Human Readable summary, LLM Plan, and Design Decisions 9, 10, 11, and 16 still describe a run picker; revise them to the issue picker (rows 23–27) before implementing? | /yaawn-create-plan | Done: Human Readable, LLM Plan, and Files to Change revised in /yaawn-prepare-plan at the Maintainer's request |
| 3   | Rename the project glossary terms "Run picker" and "Run details" to the issue picker and issue details | /yaawn-grill-design | Yes: added to LLM Plan step 9 |

### Design Decisions

| #   | Decision              | Choice | Rationale |
| --- | --------------------- | ------ | --------- |
| 1   | Rollout strategy      | `Ship directly (no flag)` | Pre-1.0 CLI tooling change and yaawn has no flag provider; rollback is a revert (ADR installer/yaawn-0003 allows breaking changes pre-1.0) |
| 2   | Domain access         | Installer CLI only (`packages/workflow/cli/src/metrics/`, `cli/src/cli/run.ts`, `config/wizard.json`) | The JSONL log is the contract; the implement-plan writer (workflow domain) stays untouched; log-reader also parses `agent` |
| 3   | Test seams            | `run()` in `cli/src/cli/run.ts` (run.test.ts harness), a scripted `Prompts.select` fake via `RunDeps.prompts`, `runMetrics()` in `cli/src/metrics/index.ts` | Approved by the human in the grill |
| 4   | Picker mechanism      | Existing `Prompts.select` seam (clack select) with an optional `maxItems` | Reuses the injectable, tested prompt seam; clack scrolls and maps Escape/Ctrl+C to cancel |
| 5   | Terminal check        | First, before reading settings or the log; new `metricsNoTerminal` message, exit 1 | Without a terminal nothing prints, even with an empty log; ADR installer/yaawn-0001 rewritten |
| 6   | Date and time         | Local time `YYYY-MM-DD HH:MM` | Tells apart several runs of one issue (e.g. #108's relaunch) |
| 7   | Stages and names      | implement / summarize / review / fix / other; "plan step <i>", "summary", "review <i>", "fix blocking findings", "fix non-blocking findings"; unknown labels under "other" by sanitized raw label or "unnamed"; empty stages omitted | Plain words; no session is ever dropped, so totals stay complete |
| 8   | Details layout        | Number table: name \| fresh \| cached \| output \| total \| share; stage subtotal rows, sessions indented; `compactCount` | AC asks for numbers only; no bars |
| 9   | Picker rows and navigation (superseded by rows 23–24) | All runs incl. failed and stopped, newest first: `#<issue>  <YYYY-MM-DD HH:MM>  <state>  <total>`; "no data" / "no issue"; "Quit" last; cursor on newest, then on the last picked run; `maxItems` 10 | Failed and stopped runs are often the expensive ones; the total spots the outlier; all runs reachable |
| 10  | Header (superseded by row 25) | issue · date time · state · agent; missing agent → "unknown"; stopped stage not shown | Not in the AC (bulk) |
| 11  | Share and no data (superseded by row 26) | Whole percent of the run total; "no data" sessions show "no data", no share, excluded from subtotals and totals | Never invent numbers (bulk) |
| 12  | Flow and exit codes   | Details print below earlier output, report not reprinted; quit, Escape, Ctrl+C exit 0 | Leaving is not a failure (bulk) |
| 13  | Width                 | Name column shortened with "…" to fit `reportWidth` (40–1000, 80 unknown) | Consistent with #109 (bulk) |
| 14  | Security              | Every log string (labels, agent, branch) passes `sanitize`, picker labels included (A05); cancel exits 0 with nothing written, other errors one sanitized stderr line, exit 1 (A10) | Terminal escape injection; fail closed |
| 15  | Persona               | Maintainer | The benefit is tuning the yaawn workflow, the Maintainer's goal |
| 16  | Run selection (superseded by row 23) | Interactive picker after the all-runs report; without a terminal the metrics report fails with an error, replacing #109's "not a terminal" criterion | Maintainer prefers picking over naming the run and accepts losing pipes, files, and CI logs |
| 17  | Details grouping      | Stage subtotals with sessions underneath | Stages alone would hide which plan step was expensive |
| 18  | Agent split           | Main agent and subagents added together | The question is which session, not which agent |
| 19  | Details extras (totals and shares are per issue, see rows 23–26) | Header, run totals, share of run total per row; no peak context | Peak context is already in the limit check |
| 20  | Empty log             | Today's hint, no picker, no error | Keeps #109 behavior |
| 21  | Docs                  | Metrics log docs (both copies), website, package README, `help` text explain picker, details, and terminal need | Feature must be discoverable |
| 22  | Value type            | Efficiency (primary) | Cuts tuning effort and token spend |
| 23  | Picker unit | Issues instead of runs; all implement-plan runs of an issue merged, failed and stopped included; supersedes rows 9 and 16 | Prepares #115, which adds the other four plan workflow steps per issue |
| 24  | Picker row | `#<issue>` · latest run date and time · runs by state · total; newest latest run first; runs without an issue under one "no issue" entry; supersedes row 9 | Spots the expensive issue and its failed or stopped runs at a glance |
| 25  | Details header | Issue · first and latest run date · runs by state · agents used; supersedes row 10 | Runs of one issue can differ in state and agent |
| 26  | Merged sessions | Same session name across runs added into one row; share of the issue total; data in only some runs shows the sum, marked "partial" (bulk); supersedes row 11 | Never invent numbers; partial data stays visible |
| 27  | Existing plan | Revised to the issue picker in /yaawn-prepare-plan; `run-details.ts` renamed `issue-details.ts`; the label stays Ready To Implement | Maintainer's explicit request; see Question 2 |

### Files to Change

- `packages/workflow/cli/src/metrics/index.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `packages/workflow/cli/src/metrics/log-reader.ts`
- `packages/workflow/cli/src/metrics/report.ts`
- `packages/workflow/cli/src/metrics/render.ts`
- `packages/workflow/cli/src/metrics/issue-details.ts`
- `packages/workflow/cli/src/cli/run.ts`
- `packages/workflow/cli/src/cli/run.test.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/config/wizard.json`
- `.yaawn/metrics/README.md`
- `packages/workflow/yaawn/metrics/README.md`
- `packages/workflow/README.md`
- `index.html`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

1. **[Installer CLI — metrics]** Tracer bullet: in a terminal, the report prints, then an issue picker lists the logged issues; picking one prints its issue details header and the picker shows again; "Quit" ends with exit 0. Prove it with one test at `run()` (`packages/workflow/cli/src/cli/run.test.ts`, fake TTY and a scripted `Prompts.select` fake via `RunDeps.prompts`), green before any further test. Extend `MetricsDeps` in `packages/workflow/cli/src/metrics/index.ts` with `stdin`, `isTTY` and `prompts` (passed from `RunDeps` in `packages/workflow/cli/src/cli/run.ts`), add the picker loop after the report in `runMetrics`, and add the picker prompt and "Quit" messages to `packages/workflow/config/wizard.json` and `packages/workflow/cli/src/config/messages.ts`.
2. **[Installer CLI — metrics]** Terminal check first: in `runMetrics`, check `isTTY()` (stdin and stdout) before reading the settings or the log; without a terminal print the new `metricsNoTerminal` message to stderr and exit 1, with nothing on stdout — also for an empty log. With a terminal and no token data, keep today's `metricsNoData` hint, no picker, exit 0. Tests at `run()`.
3. **[Installer CLI — metrics]** Issue picker: group the logged runs of every state by issue; runs without an issue form one "no issue" entry. One option per issue, ordered by its latest run, newest first (ties: later file line first); label `#<issue>  <YYYY-MM-DD HH:MM>  <runs by state>  <total>` — the latest run's local date and time, the run count per state in the order done, failed, stopped with zero counts left out (e.g. `2 done, 1 failed`), and the total as the sum of fresh, cached and output over every session with usage in every run of the issue, "no data" when none has usage; every log string passes `sanitize`. "Quit" is the last option; the cursor starts on the first issue and, after details, on the last picked issue. Add an optional `maxItems` to `Prompts.select` in `packages/workflow/cli/src/wizard/prompts.ts`, passed to clack `select`, and use 10 so a long list scrolls. Tests at `run()` with the scripted picker fake (grouping, order, labels, run counts by state, "no issue", Quit).
4. **[Installer CLI — metrics]** Cancel: when the picker is cancelled (Escape or Ctrl+C, clack cancel surfacing as a prompt cancellation), `runMetrics` ends with exit 0 and no error line; the wizard keeps exit 130. Any other prompt error is one sanitized stderr line and exit 1. Tests at `run()`.
5. **[Installer CLI — metrics]** Log reader: parse `agent` into `LoggedRun` in `packages/workflow/cli/src/metrics/log-reader.ts` (string or undefined, like `branch`). Export the fresh/cached/output split helpers (`TokenSplit`, `sessionSplit`, `addSplits`) from `packages/workflow/cli/src/metrics/report.ts` so the details reuse the trend's maths (fresh = max(0, input − cached), main agent and subagents added).
6. **[Installer CLI — metrics]** Issue details model in the new `packages/workflow/cli/src/metrics/issue-details.ts`: take every run of the picked issue in log order and merge their sessions by session label — one row per label, in order of first appearance, usage added across runs. Sort the rows into stages implement (`overnight-session-<i>` → "plan step <i>"), summarize (`summarize` → "summary"), review (`review-<i>` → "review <i>"), fix (`fix-session-blocking` → "fix blocking findings", `fix-session-non-blocking` → "fix non-blocking findings") and other (any other label, sanitized raw label or "unnamed"), in that order, empty stages omitted. Each row: fresh, cached, output, total; "no data" when no run has usage for it; the sum of the runs with usage, marked "partial", when only some have. Stage subtotals and issue totals sum only rows with usage (partial rows included); share is the whole percent of the issue total, none for "no data" rows; an issue without any usage shows "no data" totals. Tests at `runMetrics()` in the new `packages/workflow/cli/src/metrics/index.test.ts` (merging across runs, partial, no data, other stage).
7. **[Installer CLI — metrics]** Issue details rendering in `packages/workflow/cli/src/metrics/issue-details.ts`: a header with the issue ("no issue" for the entry without one), the local date (`YYYY-MM-DD`) of the first and the latest run, the runs by state as in the picker, and the distinct agents used in first-seen order ("unknown" for runs without one), then a table name | fresh | cached | output | total | share with stage subtotal rows and sessions indented under them, a text "partial" marker after the name of partial rows, then the issue totals row; counts via `compactCount`, the name column shortened with "…" (export `shorten` from `packages/workflow/cli/src/metrics/render.ts`) so every row fits `reportWidth` (40–1000, 80 unknown); widths on plain text, `Palette` colours added last; every log string sanitized. All labels and column titles live in `packages/workflow/config/wizard.json` and `packages/workflow/cli/src/config/messages.ts`. Details print below earlier output without clearing the screen; the report is not reprinted. Tests at `runMetrics()` (header, stages, shares, partial, no data, narrow width).
8. **[Installer CLI — metrics]** Help text: change the `help` message in `packages/workflow/config/wizard.json` so `metrics` says it prints the report, then lets you pick an issue to see its token details over all its runs, and needs a terminal (drop "needs no terminal").
9. **[Docs]** Update the "Metrics report" section in `.yaawn/metrics/README.md` and, byte-identical, `packages/workflow/yaawn/metrics/README.md`; the "Metrics report" section in `packages/workflow/README.md`; and the `#metrics` section in `index.html`: explain how to pick an issue (picker rows, scrolling, Quit / Escape / Ctrl+C), what the issue details show (header, stages with sessions added up over all runs, fresh / cached / output, share, totals, "partial", "no data"), and that the metrics report needs a terminal — no longer runs in pipes, scripts or CI; the raw log stays readable with `jq`. In `.yaawn/yaawn-project-glossary.md`, replace "Run picker" with "Issue picker" and "Run details" with "Issue details" and reword both entries to the issue view.

## Acceptance Criteria

Numbered by the overnight run: AC-1 to AC-15, in issue order. Map every one in the progress log.

- [ ] **Given** a project with a metrics log of recorded implement-plan runs, and the Maintainer runs the metrics report in a terminal
  - [ ] **When** the report has printed
    - [ ] **AC-1** **then** a picker below it lists every issue with recorded runs — done, failed, and stopped runs included — the issue with the newest latest run first, each with its issue, the date and time of its latest run, its number of runs by state, and its total tokens
    - [ ] **AC-2** **then** runs without an issue are listed under one "no issue" entry
    - [ ] **AC-3** **then** when the issues don't fit the screen, the list scrolls
  - [ ] **When** the Maintainer picks an issue
    - [ ] **AC-4** **then** the issue details print with a header showing the issue, the dates of its first and latest runs, its number of runs by state, and the agents used
    - [ ] **AC-5** **then** token usage is shown per stage — implement, summarize, review, fix — as a subtotal, with that stage's sessions underneath in run order, named in plain words (plan step 1, summary, review 1, fix blocking findings, …), each session added together over all runs of the issue
    - [ ] **AC-6** **then** each stage and session shows fresh input, cached input, and output tokens, main agent and subagents added together, and its share of the issue total
    - [ ] **AC-7** **then** the issue's totals over all its runs are shown
    - [ ] **AC-8** **then** sessions without token data in any run show "no data" and are left out of totals and shares
    - [ ] **AC-9** **then** a session with token data in only some runs shows the sum of those runs, marked "partial"
    - [ ] **AC-10** **then** the details fit the terminal width
    - [ ] **AC-11** **then** the picker shows again, so another issue can be picked
  - [ ] **When** the Maintainer chooses quit, presses Escape, or presses Ctrl+C
    - [ ] **AC-12** **then** the command ends without an error
- [ ] **Given** the input or the output is not a terminal
  - [ ] **When** the Maintainer runs the metrics report
    - [ ] **AC-13** **then** no report prints; an error says the metrics report needs a terminal, and the command ends with an error
- [ ] **Given** no metrics log, or a log without token data
  - [ ] **When** the Maintainer runs the metrics report
    - [ ] **AC-14** **then** today's hint to run /yaawn-implement-plan first prints, no picker shows, and the command ends without an error
- [ ] **Given** the metrics log documentation, the website, and the package README
  - [ ] **When** the Maintainer reads them
    - [ ] **AC-15** **then** each explains how to pick an issue, what the issue details show, and that the metrics report needs a terminal

**Value type:** Efficiency (primary)

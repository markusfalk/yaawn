<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want to see how implement-plan token usage develops over time and how close each session's peak context comes to the limit, so that I can tune the yaawn workflow — for example plan-step size — on data instead of guesses.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a project with yaawn installed has a metrics log with recorded implement-plan runs
  - [ ] **When** the Maintainer runs `npx @yaawn/workflow metrics` in the project folder
    - [ ] **then** a one-shot report prints in the terminal with two views — trend and limit check — always covering all runs
    - [ ] **then** token usage is shown as fresh input, cached input, and output, with main agent and subagents added together
    - [ ] **then** runs without token data stay out of the charts but still count in the run statistics
    - [ ] **then** log lines that can't be read are skipped, and the report shows how many and their line numbers
    - [ ] **then** the report fits the terminal width, or 80 columns when the width is unknown
- [ ] **Given** the trend view
  - [ ] **When** the report prints
    - [ ] **then** each done run is one point, in time order, on two lines: total per run and total per plan step
    - [ ] **then** failed and stopped runs are left out of the trend
    - [ ] **then** each line gets a verdict comparing the latest done run with the average of all earlier done runs: up or down when it differs by more than 10 %, otherwise flat, with the % change shown
    - [ ] **then** with only one done run, its point shows and the report says there is nothing to compare yet
- [ ] **Given** the limit check
  - [ ] **When** the report prints
    - [ ] **then** each session gets a bar comparing its peak context with the limit; sessions over the limit and those at 90 % or more of it are marked
    - [ ] **then** the limit is 120,000 tokens unless the project settings set another value
    - [ ] **then** sessions with a last-turn value instead of a true peak show the "last turn, not peak" marker
    - [ ] **then** sessions whose peak is "not recorded" show "not recorded"
    - [ ] **then** runs logged before peaks were recorded are left out, the report shows how many were skipped, and session totals never stand in for a peak
- [ ] **Given** the project settings file can't be read as settings, or sets a limit that is not a positive whole number
  - [ ] **When** the Maintainer runs `npx @yaawn/workflow metrics`
    - [ ] **then** no report prints; an error names the bad setting, and the command ends with an error
- [ ] **Given** the Maintainer adds anything after `metrics`
  - [ ] **When** the command runs
    - [ ] **then** no report prints; an error explains how to run it, and the command ends with an error
- [ ] **Given** the Maintainer asks `npx @yaawn/workflow` for help
  - [ ] **When** the help prints
    - [ ] **then** it lists the metrics command
- [ ] **Given** no metrics log, or a log without token data
  - [ ] **When** the Maintainer runs `npx @yaawn/workflow metrics`
    - [ ] **then** a short hint says to run /yaawn-implement-plan first, and the report ends without an error
- [ ] **Given** colors are turned off, or the output is not a terminal
  - [ ] **When** the Maintainer runs `npx @yaawn/workflow metrics`
    - [ ] **then** the report still prints, without colors
- [ ] **Given** the metrics log documentation, the website, and the package README
  - [ ] **When** the Maintainer reads them
    - [ ] **then** each explains how to run `npx @yaawn/workflow metrics` and what each view shows
    - [ ] **then** the metrics log documentation no longer says there is no built-in report

**Value type:** Efficiency (primary)

Background: `research/yaawn-metrics-visualizer.md` (Issue B). The peaks this report reads are recorded by #108 (Issue A).

## Dependencies

**Depends on:** #108

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Does the per-plan-step trend line count only implement sessions, and how does it treat runs without them, such as the older "run" label? | /yaawn-grill-design | Whole run total (all sessions) ÷ number of `overnight-session-<i>` sessions; a run with none (e.g. the older `run` label) is left out of the per-step line only and stays in the total-per-run line (see Design Decision 22) |
| 2 | How does the report read and validate the limit setting, and what happens on a bad value? | /yaawn-grill-design | Optional key `contextLimitTokens` in `.yaawn/yaawn-settings.json`; missing file or key → 120,000; any value that is not a positive safe integer, or invalid JSON, stops the report with an error (exit 1); no upper bound (see Design Decision 23) |
| 3 | Where in the yaawn repository does the report live, and how does the Maintainer start it? | /yaawn-grill-design | Not repo-only: it ships in the published CLI as `npx @yaawn/workflow metrics` and reads `./.yaawn/metrics/yaawn-runs.jsonl` relative to where it is run (see Design Decisions 5, 24–26) |
| 4 | Which test seams do the tests live at? | /yaawn-create-plan | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Maintainer | The report serves tuning yaawn itself, the same persona as #108 |
| 2 | Problem validity | Real, but not yet: only 2 runs carry token data and none carry peaks | Reading the log by hand is slow and misleading; the report pays off once data flows |
| 3 | Readiness | Depends on #108; built after it ships | The limit check needs recorded peaks |
| 4 | Alternatives | A report beats doing nothing and ad hoc agent summaries | Deterministic and free to run |
| 5 | Delivery | Published CLI subcommand `npx @yaawn/workflow metrics`, a one-shot printed view (reversed in /yaawn-grill-design; was repo-only) | Every consumer project has its own metrics log; installer ADR 0001 now limits the TTY rule to install and uninstall, so a read-only subcommand runs without a TTY |
| 6 | Benefit | Tune the workflow (e.g. plan-step size) on data instead of guesses | Same benefit as #108, now visible without reading the log |
| 7 | Workflow-steps view | Cut | Only implement records tokens, so the view would always give the same answer; add it when another step records tokens |
| 8 | Views and form | Two views (trend, limit check), one-shot terminal report, no flags, always all runs | Research decisions Q4, Q5, Q14, Q33, minus the cut steps view |
| 9 | Token split | Fresh input, cached input, output; main agent and subagents added together | Research decision Q6 |
| 10 | Trend | One point per done run in time order, two lines (total per run, total per plan step); failed and stopped runs left out | Research decisions Q10, Q11, Q23 |
| 11 | Verdict | Latest done run vs average of all earlier done runs; up or down beyond ±10 %, otherwise flat; % change shown; one verdict per line | Research decisions Q22, Q28, Q29, Q30 |
| 12 | Thin data | Trend always shows, whatever the run count; with one done run it says there is nothing to compare yet | It becomes more precise over time; a single run has no earlier runs to compare |
| 13 | Limit | 120,000 tokens by default, changeable in the project settings; one bar per session, over-limit and ≥90 % marked | Research decisions Q12, Q19, Q20 |
| 14 | Vibe sessions | Shown with the "last turn, not peak" marker | Carries #108's marker so a last turn is never read as a true peak |
| 15 | Sessions with peak "not recorded" | Shown as "not recorded" | Keeps gaps from #108 visible |
| 16 | Runs without peaks | Left out of the limit check, skipped count shown; session totals never used instead | Research decision Q17 |
| 17 | Robustness | Unreadable lines skipped and listed; missing or empty log prints a hint and ends without error; runs without usage count only in run statistics | Research decisions Q8, Q25, Q26 |
| 18 | Output | No colors when turned off or not a terminal; fits the terminal width, 80 columns when unknown | Research decision Q27 |
| 19 | Documentation | Metrics log README, website, and package README (reversed in /yaawn-grill-design; was metrics log docs only) | A published command is user-facing, so the website follows website ADR 0002 |
| 20 | Split | No split | The views share one command, one log reader, and one report; splitting adds handover overhead without earlier value, and the limit check already waits on #108 |
| 21 | Value type | Efficiency (primary) | The report lets the Maintainer cut tokens and keep sessions under the limit |
| 22 | Per-plan-step line | Whole run total ÷ number of `overnight-session-<i>`; runs with none are left out of this line only | Research decision Q11; a legacy run has no step count but still has a run total |
| 23 | Limit setting | `contextLimitTokens` optional, default 120,000; a bad value or invalid settings JSON fails with exit 1; no upper bound | A typo in the limit must not go unnoticed |
| 24 | Subcommand parsing | `metrics` only as the first argument; any extra argument fails with a hint; `--help` lists it | No flags (decision 8); strict parsing keeps the flag surface closed |
| 25 | Log reader | The CLI has its own tolerant reader for the log; the skill keeps the writer | The CLI build (`rootDir: src`) cannot import the skill's `metrics.ts` |
| 26 | Log location | `./.yaawn/metrics/yaawn-runs.jsonl` relative to the working directory | Same project directory the installer works in; no git lookup |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

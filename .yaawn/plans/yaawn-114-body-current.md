<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want to pick one implement-plan run in the metrics report and see how many tokens each of its stages and sessions used, so that when a run costs more than expected I can tell which part caused it and tune the workflow there.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a project with a metrics log of recorded implement-plan runs, and the Maintainer runs the metrics report in a terminal
  - [ ] **When** the report has printed
    - [ ] **then** a picker below it lists every run — done, failed, and stopped — newest first, each with its issue, date and time, state, and total tokens
    - [ ] **then** when the runs don't fit the screen, the list scrolls
  - [ ] **When** the Maintainer picks a run
    - [ ] **then** the run details print with a header showing the run's issue, date and time, state, and agent
    - [ ] **then** token usage is shown per stage — implement, summarize, review, fix — as a subtotal, with that stage's sessions underneath in run order, named in plain words (plan step 1, summary, review 1, fix blocking findings, …)
    - [ ] **then** each stage and session shows fresh input, cached input, and output tokens, main agent and subagents added together, and its share of the run total
    - [ ] **then** the run's totals over all sessions are shown
    - [ ] **then** sessions without token data show "no data" and are left out of totals and shares
    - [ ] **then** the details fit the terminal width
    - [ ] **then** the picker shows again, so another run can be picked
  - [ ] **When** the Maintainer chooses quit, presses Escape, or presses Ctrl+C
    - [ ] **then** the command ends without an error
- [ ] **Given** the input or the output is not a terminal
  - [ ] **When** the Maintainer runs the metrics report
    - [ ] **then** no report prints; an error says the metrics report needs a terminal, and the command ends with an error
- [ ] **Given** no metrics log, or a log without token data
  - [ ] **When** the Maintainer runs the metrics report
    - [ ] **then** today's hint to run /yaawn-implement-plan first prints, no picker shows, and the command ends without an error
- [ ] **Given** the metrics log documentation, the website, and the package README
  - [ ] **When** the Maintainer reads them
    - [ ] **then** each explains how to pick a run, what the run details show, and that the metrics report needs a terminal

**Value type:** Efficiency (primary)

## Dependencies

**Depends on:** #109

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Update ADR installer/yaawn-0001 (terminal input only from the interactive install script) in place to the full reversal for the metrics report | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Maintainer | The benefit is tuning the yaawn workflow, the Maintainer's goal |
| 2 | Problem | A run cost more than expected and the session behind it can't be seen; today the log is eyeballed | Evidence from a real expensive run |
| 3 | Alternative | Run details view in the metrics report | Beats a per-session breakdown in the all-runs report, a documented query, and doing nothing |
| 4 | Run selection | Interactive picker after the all-runs report; without a terminal the metrics report fails with an error, replacing #109's "not a terminal" criterion; reverses ADR installer/yaawn-0001 fully for the metrics report | Maintainer prefers picking over naming the run and accepts losing pipes, files, and CI logs [ADR] |
| 5 | Picker rows | All runs incl. failed and stopped, newest first, with issue, date and time, state, total tokens | Failed and stopped runs are often the expensive ones; the total spots the outlier |
| 6 | Details grouping | Stage subtotals with sessions underneath | Stages alone would hide which plan step was expensive |
| 7 | Agent split | Main agent and subagents added together | The question is which session, not which agent |
| 8 | Details extras | Header, run totals, share of run total per row; no peak context | Peak context is already in the limit check |
| 9 | After details | Back to the picker, with a quit choice | Comparing runs is the next step |
| 10 | Empty log | Today's hint, no picker, no error (bulk) | Keeps #109 behavior |
| 11 | Missing token data | Sessions show "no data", left out of totals and shares (bulk) | Never invent numbers |
| 12 | Long run list | The picker scrolls (bulk) | All runs stay reachable |
| 13 | Quit | Quit choice, Escape, or Ctrl+C ends without error (bulk) | Leaving is not a failure |
| 14 | Width | Details fit the terminal width (bulk) | Consistent with #109 |
| 15 | Docs | Metrics log docs, website, README explain picker, details, and terminal need (bulk) | Feature must be discoverable |
| 16 | Value type | Efficiency (primary) (bulk) | Cuts tuning effort and token spend |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want the metrics report to show how long runs and sessions took in addition to token usage, so that I can see where the workflow spends time — not just tokens — and find slow spots to improve.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I have at least one logged run and open the metrics report in a terminal
  - [ ] **When** I look at the run statistics
    - [ ] **then** each run also shows how long it took
- [ ] **Given** the token trend is displayed in the report
  - [ ] **When** I read an issue's row
    - [ ] **then** the row also shows the duration of its runs
- [ ] **Given** the issue picker is shown below the report
  - [ ] **When** I read an issue's row
    - [ ] **then** the row also shows the issue's total duration next to its total tokens
- [ ] **Given** I pick an issue in the issue picker
  - [ ] **When** the issue details are shown
    - [ ] **then** every session row shows its duration and the totals row shows the total duration
- [ ] **Given** a run ended as failed or stopped
  - [ ] **When** it appears in the report
    - [ ] **then** its duration is shown as well — duration is tracked for every run state, not only successful ones
- [ ] **Given** the report includes runs recorded before duration tracking existed
  - [ ] **When** I view the report
    - [ ] **then** those runs still appear, marked as having no duration, and nothing breaks

**Value type:** Efficiency (primary)

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Maintainer | The metrics report's named user in the project glossary; improving the workflow project is the Maintainer's stated goal |
| 2   | Underlying need | Visibility into how long runs and sessions take | Stated without the report; the report is where the Maintainer already looks, so hand-reading the raw log is the manual cost this removes |
| 3   | Benefit | See where the workflow spends time and find slow spots to improve | A real benefit, not a restatement — turns the report from a cost ledger into a speed ledger |
| 4   | Doing nothing | Slow runs go unnoticed — dragging runs get retried or abandoned without anyone knowing why | Proves the problem is real; nothing breaks outright, time is silently lost |
| 5   | Scope | Duration in all report views at once — run statistics, trend rows, picker rows, issue details | Cutting any view leaves the report half-blind; the 4-way split was declined |
| 6   | Run states | Every state (done, failed, stopped) shows duration | Slow failed and stopped runs are exactly the ones worth seeing |
| 7   | Legacy runs | Runs recorded before duration tracking stay visible, marked as having no duration | Old data is never dropped and never breaks the report |
| 8   | Display | Durations compact and human-readable (42s, 12m, 1h 05m) | Matches the compact token counts (bulk) |
| 9   | Cost of ownership | Small permanent cost — one more field per row to maintain, document and fit in the terminal | Accepted as worth it; no future feature is blocked (bulk) |
| 10  | Value type | Efficiency (primary) | Saves the Maintainer's time by revealing slow runs |
| 11  | INVEST | Passes all six criteria | Independent, negotiable, valuable, estimable, small enough for one sprint, testable |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

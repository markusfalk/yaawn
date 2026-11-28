<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want every run's result summary to always show, for each stage and each review perspective, which agent ran it, its start, end, and total time in one Time column, and its token usage — with the debug option removed — so that I can see in the morning where a run's time and tokens went and choose the agent and effort combination that implement my issues best.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a run of an issue that ends done or failed
  - [ ] **When** its result is printed in the terminal and posted to the issue
    - [ ] **then** the Stages table has one row per stage plus a lane-total row, with columns for agent, time, and token usage, where the time cell shows start → end with the total in parentheses, filled for every stage that ran
- [ ] **Given** a stage that did not run
  - [ ] **When** the result is shown
    - [ ] **then** its row keeps its not-run state and reason and shows a dash in the agent, time, and token cells
- [ ] **Given** a run that included a review
  - [ ] **When** the Review perspectives section is shown
    - [ ] **then** each perspective's row shows agent, one time cell (start → end with the summed total in parentheses), and token usage alongside the per-cycle outcome cells
- [ ] **Given** a run that ends done or failed
  - [ ] **When** its result is shown
    - [ ] **then** the per-target token list and the lane's run-tokens total are always included
- [ ] **Given** a stopped run
  - [ ] **When** its minimal result is shown
    - [ ] **then** it stays minimal — no timing or token columns or lists
- [ ] **Given** the launch options of a run
  - [ ] **When** a user reads them
    - [ ] **then** no debug option exists and every result carries the timing and token data
- [ ] **Given** any run
  - [ ] **When** it ends
    - [ ] **then** every session's usage is still recorded in the run-metrics log exactly as before

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How are per-stage and per-perspective start/end computed from the session records? | /yaawn-grill-design | |
| 2 | What does a cell show when only some of a row's sessions carry timing (older records without duration)? | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | The summary's morning reader picks the agent/effort combination for implementation. |
| 2 | Underlying need | Always-visible timing and token data | Removing --debug is the consequence, not the goal; the pain happens every run. |
| 3 | Flag scope | Remove from launch options and user-facing docs; keep the run-metrics debug field | Historical metrics stay meaningful; the CLI and docs stop mentioning the flag. |
| 4 | Not-run rows | Keep the row, dash in agent/time/tokens | The table stays aligned; the state column carries the reason. |
| 5 | Time column | One Time cell: local wall-clock start → end with the compact summed total in parentheses, e.g. 02:14:05 → 03:01:47 (47m 42s) | Matches the machine's clock the Developer reads in the morning; one column keeps the table narrow. |
| 6 | Stopped runs | Stay minimal — no timing/token columns or lists | Done and failed runs get full columns and always-on token lists. |
| 7 | Perspective time cell | First turn start → last turn end, total = summed session durations | Consistent with stage totals; agents listed in run order. |
| 8 | Output surfaces | Same tables in terminal and posted issue comment | One format, posted verbatim as today. |
| 9 | Stages table | Lane-total row appended | Matches the existing run-tokens total line. |
| 10 | Agent column | Both tables, all agents in run order | Needed to choose agent/effort per stage and perspective. |
| 11 | Value type | Efficiency | Lets the Developer pick the agent/effort combination that implement issues best — less waste per issue. |
| 12 | Rollout flag | flag: no | No old path to protect — the change only alters what the run report shows. |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

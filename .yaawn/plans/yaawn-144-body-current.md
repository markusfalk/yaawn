<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the overnight run's summary to show a stage overview with each stage's final state — including whether problems found during the run were fixed — instead of a list of historical failure notes, so that I understand the run's outcome at a glance in the morning without asking an agent or reconstructing it from the logs.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run has finished for an issue
  - [ ] **When** I read that issue's summary in the run result
    - [ ] **then** it contains a stage overview with one row per run stage (implement, summarize, review, fix, verify), each row showing that stage's final state
- [ ] **Given** a stage found problems during the run
  - [ ] **When** I read the stage overview
    - [ ] **then** each problem appears only with its final state — resolved or still open — and no historical intermediate notes are listed
- [ ] **Given** a stage never ran for the issue
  - [ ] **When** I read its row in the stage overview
    - [ ] **then** the row says the stage did not run and why
- [ ] **Given** a lane failed before its summary was written
  - [ ] **When** I read the run result
    - [ ] **then** that lane still shows a stage overview with the failed stage marked unresolved, alongside its failure details
- [ ] **Given** the verification step already covers the manual checks
  - [ ] **When** I read the summary
    - [ ] **then** it no longer repeats a manual-checks list
- [ ] **Given** I read the summary
  - [ ] **When** I compare it with the previous format
    - [ ] **then** the title, the one-line intro, and the next-steps part are unchanged
- [ ] **Given** the run prints per-issue result blocks
  - [ ] **When** a lane is done
    - [ ] **then** the separate review and verification one-line results no longer print — their information appears as rows in the stage overview — and the run-level result line (e.g. "all lanes done") still prints

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How is the stage table produced for lanes that never reached the summarize stage (no summary file exists)? | /yaawn-grill-design |        |
| 2   | Should stage rows be derived from the run's stage list at runtime so future stages appear automatically? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | `flag: no` recorded in /yaawn-refine: ships directly — it only changes the workflow's own summary output, no runtime switch needed |
| 2   | Persona | Developer — the morning reader of the run summary | Matches .yaawn/roles/developer.role.md; the reader of the run result is the developer |
| 3   | Need | Final state of each stage at a glance; the table is one rendering, not the need | Separates the need from the proposed fix (from issue) |
| 4   | Stage rows | All five stages always (implement, summarize, review, fix, verify); a stage that never ran shows "not run" with the reason | Stable shape; not-reached stages are final state too (from issue) |
| 5   | Problem status | Final state only — "passed — all fixed" when resolved, "failed — unresolved" when open; no historical intermediate notes | The morning reader wants the end state, not the history (from issue) |
| 6   | Deviations and deliberate stops | A short note on the stage's row | A deliberate stop is final state, not history (from issue) |
| 7   | Manual checks | Dropped from the summary; they stay in the progress log and are surfaced by the verify step | The verification phase already covers them (from issue) |
| 8   | Result lines | Review/verification one-liners fold into the stage table; the run-level result line (e.g. "all lanes done") stays | Per-issue stage detail lives in the table; the run-level outcome line remains (from issue) |
| 9   | Section name | "## Stages" | Matches the glossary term "Stage" (from issue) |
| 10  | Multi-lane runs | One stage table per issue, inside that issue's summary block in the run result | The summary is per target (from issue) |
| 11  | Failed lanes | Keep the failure details and add a minimal stage table with the failed stage marked unresolved | Final state must be visible even when no summary was written (from issue) |
| 12  | Rendering | A compact table, or any glanceable rendering of the same rows | The need is glanceability, not the table itself (from issue) |
| 13  | Unchanged parts | Title, one-line intro, and next steps stay as they are | Explicitly out of scope (from issue) |
| 14  | Value type | Efficiency (from issue) | Saves the developer a reconstruction session every morning |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

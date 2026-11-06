<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the verification of an implemented issue to run right away in my current conversation, so that I get the results in the same sitting and can open the pull request without waiting.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an implemented issue and a project with verification commands configured
  - [ ] **When** the developer starts the verification
    - [ ] **then** the commands run right away, and the developer is not asked to keep the computer on power or to leave the editor and terminal open overnight
    - [ ] **then** a short line appears in the conversation as each command finishes
    - [ ] **then** once all commands have finished, the conversation shows one line per command — pass or fail, plus the failing specs — without the full command output
    - [ ] **then** the full output of each command can still be opened in a log file
    - [ ] **then** when every command passes, the conversation moves straight on to the manual checks, without starting a new session or coming back later
  - [ ] **When** a verification command fails
    - [ ] **then** the remaining commands are skipped, the failure is reported in the conversation, and the developer is told to fix it and start the verification again
  - [ ] **When** the run is interrupted before it ends and the developer starts the verification again
    - [ ] **then** every command runs again from the start
- [ ] **Given** a project with no verification commands configured
  - [ ] **When** the developer starts the verification
    - [ ] **then** verification is the manual checklist only, as today

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Should Developer be added as a role to the project's user roles? | Product Owner | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | The developer runs verification; the user roles list only Product Owner |
| 2 | Goal | Verification always runs right away in the current conversation; the overnight mode is dropped | One mode is cheaper to maintain and document than a choice |
| 3 | Benefit | Results in the same sitting, pull request without waiting | Overnight only adds waiting |
| 4 | Progress | One short line as each command finishes | The developer can tell a long run is alive |
| 5 | Interrupted run | Starting again reruns every command from the start | Same as today; no resume state to keep |
| 6 | Checking results later in a new chat | Dropped | The run lives in the conversation, so there is nothing to check later |
| 7 | Failure | Stop at the first failing command; the rest are skipped (bulk) | Unchanged |
| 8 | Logs | Full output of each command still saved to a log (bulk) | Unchanged |
| 9 | Scope | Implementation (/yaawn-implement-plan) stays overnight (bulk) | Out of scope |
| 10 | No verification commands | Manual checklist only (bulk) | Unchanged |
| 11 | Value type | Efficiency (bulk) | Shorter wait from implementation to pull request |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

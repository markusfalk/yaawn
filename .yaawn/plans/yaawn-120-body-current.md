<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the project's verification commands to run, and their failures to be fixed, as part of the overnight implementation run, so that in the morning I only do the manual checks and open the pull request instead of watching the suites run and fixing failures by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue that is not a prototype, in a project with verification commands configured
  - [ ] **When** the overnight run has finished implementing it, review fixes included
    - [ ] **then** the verification commands run on that final code in their configured order
    - [ ] **then** the run's result shows each command as passed, failed, or skipped
- [ ] **Given** a verification command fails overnight because of the issue's changes
  - [ ] **When** the run handles the failure
    - [ ] **then** a fix session repairs the cause and every command runs again from the first one
    - [ ] **then** each fix attempt runs in its own agent session
    - [ ] **then** each fix session's token usage appears in the issue's metrics report
    - [ ] **then** the progress log notes what was fixed and lists every test that was changed
    - [ ] **then** no test is skipped or deleted, no check is loosened, and no verification command is changed to make it pass
- [ ] **Given** a command still fails after 3 fix attempts
  - [ ] **When** the overnight run ends
    - [ ] **then** the issue is reported as failed in verification, naming the failing command and its log
- [ ] **Given** a command fails for a reason the issue's changes did not cause
  - [ ] **When** the run handles the failure
    - [ ] **then** nothing is fixed for it, and the issue is reported as failed in verification, naming the command, its log, and that the cause lies outside the issue
- [ ] **Given** an issue whose overnight verification failed
  - [ ] **When** I relaunch the implementation for it
    - [ ] **then** the run picks up at the verification instead of implementing the issue again
- [ ] **Given** an issue whose overnight verification passed and whose branch has not changed since
  - [ ] **When** I verify the issue
    - [ ] **then** the verification commands do not run again, and I go straight to the manual checks
- [ ] **Given** an issue whose overnight verification passed but whose branch has changed since
  - [ ] **When** I verify the issue
    - [ ] **then** the verification commands run again live, as they do today
- [ ] **Given** an issue labelled as a prototype
  - [ ] **When** the overnight run implements it
    - [ ] **then** no verification commands run
- [ ] **Given** a project without verification commands
  - [ ] **When** the overnight run implements an issue
    - [ ] **then** the run behaves as it does today

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does the run tell failures caused by the issue's changes apart from foreign ones (already failing on main, broken tool)? | /yaawn-grill-design | |
| 2 | How do parallel lanes run their suites at the same time without interfering (ports, databases, shared caches)? | /yaawn-grill-design | |
| 3 | How does verification detect that the branch changed since the overnight pass? | /yaawn-grill-design | |
| 4 | Where is the overnight verification result stored and shown — the run result, the progress log, or both? | /yaawn-grill-design | |
| 5 | How do the glossary's "Verification commands" entry and the /yaawn-verify-executed-plan docs change? | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | Runs the plan pipeline and does verification today |
| 2 | Goal | Run and fix verification overnight (full story, not the run-only quick win) | Running without fixes still leaves the fix-and-restart loop to the developer |
| 3 | Scope | Verify the final code after review fixes | A green result means the pushed branch is green |
| 4 | Guardrail | Never weaken checks (skip/delete tests, loosen rules, change commands); changed tests are listed | No compromise in quality |
| 5 | Prototypes | Skip overnight verification | Throwaway code has no quality bar |
| 6 | Fix attempts | 3 | Enough for follow-on failures without burning tokens all night |
| 7 | Foreign failures | Report, don't fix | Keeps the issue's branch in scope |
| 8 | Exhausted fixes | Issue fails in verification; a relaunch resumes at verification | No re-implementation needed |
| 9 | Changed after overnight | /yaawn-verify-executed-plan reruns the commands live | A stale result is never trusted |
| 10 | Cost | Longer runs and more tokens accepted | The cost lands while the developer sleeps |
| 11 | Value type | Efficiency | Removes the attended verification loop |
| 12 | Fix sessions | One agent session per fix attempt, each recorded in the metrics report | Keeps context small and makes every fix's cost visible |
| 13 | Split | None | Slice 1 alone makes the commands run twice and adds no value without fixing and skipping the rerun |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

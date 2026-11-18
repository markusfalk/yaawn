<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want yaawn to commit its own metrics changes to the repository at the end of each workflow step, so that usage metrics are reliably preserved in git history, recognizable as yaawn's, without me having to remember to commit by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a yaawn step has written new metrics data in an issue worktree
  - [ ] **When** the step ends
    - [ ] **then** the metrics changes appear as a commit on that issue's branch without the maintainer committing anything by hand
- [ ] **Given** a yaawn step has written new metrics data
  - [ ] **When** yaawn commits at the end of the step
    - [ ] **then** the commit contains only metrics-folder changes and nothing else
- [ ] **Given** a yaawn step produced no metrics changes
  - [ ] **When** the step ends
    - [ ] **then** no commit is created
- [ ] **Given** metrics changes exist only in the main copy
  - [ ] **When** the step ends
    - [ ] **then** yaawn does not commit there, so projects with a protected main branch stay safe
- [ ] **Given** yaawn committed metrics changes
  - [ ] **When** the maintainer browses the repository history
    - [ ] **then** the commit is recognizable as yaawn's: a commitlint-style message with scope yaawn that references the issue, with the reference omitted when the run has no issue
- [ ] **Given** the auto-commit cannot happen cleanly (for example the commit fails or two runs race)
  - [ ] **When** the step ends
    - [ ] **then** yaawn prints a warning and the step still completes successfully

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does yaawn detect the end of a workflow step and scope the commit to metrics-folder changes only? | /yaawn-grill-design |        |
| 2   | How does a consumer project allow the `yaawn` commitlint scope, and should the installer set that up? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Maintainer | The role file describes developing and improving the yaawn workflow project; this story serves that goal |
| 2   | Goal | yaawn commits its own metrics changes at the end of each workflow step | The step end is when the metrics write is complete and nothing is mid-flight; chosen over end-of-session and after-each-write |
| 3   | Benefit | Metrics reliably preserved in git history with zero remembering | Today the maintainer remembers at session end; irregular manual commits cause both lost data and gaps in history |
| 4   | Scope of the exception | Every yaawn project, all agents | It is a workflow behavior, not repo- or agent-specific |
| 5   | Commit target | The copy where the change was made (issue worktrees); never the main copy | Main is protected in some projects where all changes must go through a PR; run logs live in issue worktrees anyway |
| 6   | Commit content | Only git-tracked metrics-folder files | Gitignored step markers stay ignored; the commit never includes non-metrics files |
| 7   | Commit identity | Commitlint-style message with scope `yaawn` referencing the issue; reference omitted when the run has no issue | Makes yaawn's commits recognizable in history; consumers must allow the `yaawn` scope in their own commitlint config |
| 8   | Failure behavior | Warn and continue | A failed or racing metrics commit never fails the run, never interrupts, and never creates an empty commit |
| 9   | Rollout flag | flag: no | Reverting the change restores the never-commit rule, so it ships directly |
| 10  | Split | No split — single story | The split assessment proposed a spike plus two stories; the user kept the one story |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

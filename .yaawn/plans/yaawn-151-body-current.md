<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the yaawn workflow to automatically commit and push all uncommitted changes in my issue's worktree to the worktree's branch on the remote at the end of every pipeline step that finished without errors, so that my work is never lost and the team always sees current progress — without me running git commands by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a pipeline step on my issue finished without errors and my issue worktree has uncommitted changes
  - [ ] **When** the step ends
    - [ ] **then** all uncommitted changes are committed with a conventional-commit message that references the issue in the footer, and pushed to the worktree's branch on the remote, with no git command from me
    - [ ] **then** if the push is rejected because the remote branch moved ahead, the changes are rebased onto it and the push is retried
- [ ] **Given** a pipeline step on my issue finished without errors and the worktree has no uncommitted changes
  - [ ] **When** the step ends
    - [ ] **then** nothing is committed or pushed
- [ ] **Given** a pipeline step on my issue ended with an error
  - [ ] **When** the step ends
    - [ ] **then** the worktree changes stay uncommitted locally and I am told the step failed
- [ ] **Given** the automatic push cannot complete cleanly (network unreachable, rebase conflict, or the worktree's branch no longer exists on the remote)
  - [ ] **When** the step tries to commit and push
    - [ ] **then** I get one clear message saying what failed, and my changes remain safe in the local worktree
- [ ] **Given** the main copy
  - [ ] **When** any pipeline step ends
    - [ ] **then** it is never automatically committed or pushed

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How is a step's error-free completion detected? | /yaawn-grill-design |        |
| 2   | How are commit, push, rebase-and-retry, and failure reporting implemented? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | Role file .yaawn/roles/developer.role.md; goal: develop software with an ai agent without compromise in quality |
| 2   | Trigger | End of every pipeline step | Chosen over session-end or continuous push; the developer forgets manual steps |
| 3   | Scope | All uncommitted changes in the issue worktree; worktrees only | The main copy is never auto pushed — direct pushes to the default branch would bypass PR review |
| 4   | Green gate | Step finished without errors; on error the changes stay uncommitted locally and the developer is told | Failed steps must not push their state to the remote branch |
| 5   | Push rejected | Rebase onto the moved-ahead remote branch and retry | Keeps the automatic push working without manual git |
| 6   | Failure handling | Network unreachable, rebase conflict, or missing remote branch: one clear message, changes stay local | Work is never lost; conflicts are resolved by hand |
| 7   | Commit message | Conventional-commit pattern with the issue referenced in the footer | The remote branch reads as a reviewable timeline of steps |
| 8   | Cost | Per-step network wait accepted | Permanent cost worth never losing work |
| 9   | Rollout flag | flag: no | The behavior is additive, small, and reversible; a flag would add complexity for little safety |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want to be offered the removal of an issue's worktree right after its pull request is opened, so that finished worktrees don't pile up in my project folder.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue verified from the main copy, with its own worktree holding no untracked files
  - [ ] **When** its pull request is opened, or found already open
    - [ ] **then** she is asked whether to remove the worktree, with removal as the suggested answer and keeping it one click away
    - [ ] **then** the question says the verification summary and logs go with it
    - [ ] **then** the question says the worktree can be brought back from the pushed branch
  - [ ] **When** she chooses to remove it
    - [ ] **then** the worktree's folder no longer exists in the project folder
    - [ ] **then** the issue's local branch is deleted
    - [ ] **then** the pushed branch and the pull request are unchanged
    - [ ] **then** she is told which folder and which local branch were removed
  - [ ] **When** she chooses to keep it
    - [ ] **then** the worktree and the local branch stay as they are
  - [ ] **When** the removal fails
    - [ ] **then** she is told why, and the worktree stays
- [ ] **Given** the issue's worktree holds untracked files
  - [ ] **When** its pull request is opened
    - [ ] **then** she is not asked, and is told the worktree stays and which untracked files block its removal
- [ ] **Given** her verification session runs inside the issue's own worktree
  - [ ] **When** its pull request is opened
    - [ ] **then** she is not asked
- [ ] **Given** the issue was verified in the main copy, with no worktree of its own
  - [ ] **When** its pull request is opened
    - [ ] **then** she is not asked, and the main copy stays
- [ ] **Given** the pull request cannot be opened
  - [ ] **When** the attempt fails
    - [ ] **then** she is not asked
- [ ] **Given** she removed the worktree and its local branch, and the pull request needs changes
  - [ ] **When** she picks the issue up again
    - [ ] **then** the work continues from the pushed branch, with all her pushed commits
- [ ] **Given** an issue's implementation has finished
  - [ ] **When** she is handed over to verification
    - [ ] **then** she is told to run verification from the main copy
    - [ ] **then** she is never told to switch into the issue's worktree to verify

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Should Developer be added to the product's user roles list? | Product Owner | |
| 2 | Does picking an issue up again already continue from the pushed branch when the local branch is gone? | Developer (/yaawn-create-plan) | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | She runs verification and owns the worktrees; Developer is not yet in the user roles list |
| 2 | Problem | Finished worktrees pile up because she forgets to remove them | Reported by the user as today's pain |
| 3 | Solution | Ask right after the pull request opens | Preferred over offering removal after merge, a separate cleanup, or doing nothing |
| 4 | Untracked files | Removal is not offered, and the blocking files are named | Nothing that lives only in the worktree may be lost |
| 5 | Verification files | The question mentions that the summary and logs go with the worktree | They are the only record of the run |
| 6 | Local branch | Deleted along with the worktree; picking the issue up again continues from the pushed branch | Avoids leftover branches without losing pushed work |
| 7 | Session inside the worktree | Removal is not offered | Sessions are expected to run from the main copy |
| 8 | Review feedback | The question says the worktree can be brought back from the pushed branch | She knows removal is reversible |
| 9 | Handover | Verification is pointed to the main copy, never to the issue's worktree | Otherwise she would never be offered the removal |
| 10 | PR already open (rerun) | She is asked too (bulk) | Same moment of finished work |
| 11 | Suggested answer | Remove is suggested, keep is one click away (bulk) | Matches the pile-up pain |
| 12 | After removal | She is told which folder and local branch are gone (bulk) | Clear confirmation of a destructive action |
| 13 | Failed removal | She is told why and the worktree stays (bulk) | No half-removed state goes unnoticed |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

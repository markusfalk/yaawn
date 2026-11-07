<!-- Who and Why. Talk about this during Refinement. -->

As a developer verifying an executed plan with yaawn, I want to run `/yaawn-verify-executed-plan` from any worktree — the main copy or another issue's worktree — so that I can verify from where I already work.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue that has its own worktree and a fully executed plan
  - [ ] **When** I run `/yaawn-verify-executed-plan` from any worktree — the main copy, another issue's worktree, or the issue's own
    - [ ] **then** the verification starts for that issue instead of stopping with a worktree error
- [ ] **Given** I run `/yaawn-verify-executed-plan` from a worktree that is not the issue's own
  - [ ] **When** the verification runs
    - [ ] **then** it checks the code in the issue's own worktree, not the worktree my session is in
- [ ] **Given** an issue that has no worktree of its own
  - [ ] **When** I run `/yaawn-verify-executed-plan` from any worktree
    - [ ] **then** it warns and verifies the main copy, as today
- [ ] **Given** the verification passes and I confirm the manual checks
  - [ ] **When** I finish the issue from any worktree
    - [ ] **then** the pull request opens for the issue's branch, same as when the skill runs in the issue's worktree

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | persona | the story is written for the Developer who runs the plan pipeline | grounded in the repo's developer persona and existing yaawn stories, not a generic "user" |
| 2   | goal | run `/yaawn-verify-executed-plan` from any worktree (the main copy or another issue's worktree) | matching save-plan, which already works from anywhere; the original ask named only the main copy |
| 3   | benefit | the developer verifies from where they already work, the main copy where plan, grill, and save sessions run | the session switch itself is not the point |
| 4   | acceptance criteria | four Given/When/Then criteria covering start from any worktree, checking the issue's own worktree, the no-worktree warning, and opening the pull request from any worktree | each an observable outcome a non-developer can verify |
| 5   | edge cases | uncommitted changes in the issue's worktree are listed for the developer to decide on, and a verification already running stops the pre-flight | both keep working exactly as today |
| 6   | value type | Efficiency | the change smoothens the developer's own workflow |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

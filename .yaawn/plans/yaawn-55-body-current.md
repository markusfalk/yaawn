<!-- Who and Why. Talk about this during Refinement. -->

As a Developer using the yaawn workflow, I want to save an issue's plan to the issue without first finding out where the plan file lives, so that I never have to remember which worktree I created the plan in.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I created the plan for an issue in the main copy of my project
  - [ ] **When** I run the save plan step for that issue from any worktree of the project
    - [ ] **then** the step finds the plan file and saves the plan to the issue, without me opening or naming the worktree that holds it
- [ ] **Given** I created the plan for an issue in the issue's own worktree
  - [ ] **When** I run the save plan step for that issue from any other worktree or from the main copy
    - [ ] **then** the step finds the plan file in the issue's own worktree and saves the plan from there
- [ ] **Given** several worktrees hold a plan file for the issue and I am standing in one of them
  - [ ] **When** I run the save plan step
    - [ ] **then** it uses the plan file in the worktree I am in
- [ ] **Given** several worktrees hold a plan file for the issue and I am in none of them
  - [ ] **When** I run the save plan step
    - [ ] **then** it stops and names the worktrees that hold a plan file, instead of silently saving one of them
- [ ] **Given** no worktree of my project holds the plan file for the issue
  - [ ] **When** I run the save plan step
    - [ ] **then** it stops with a clear message telling me to create the plan first, and it never rebuilds a plan from a conversation
- [ ] **Given** the step finds the plan file in a worktree other than the one I am in
  - [ ] **When** I write the plain-language summary the step asks for
    - [ ] **then** the step stores the summary with the plan file, and the plan it saves to the issue includes the summary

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
|     |          |        |           |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner, I want to create prototype work items that let me experiment and test feature ideas with customers before committing to a full implementation, so that I can validate ideas cheaply, learn what works, and turn those learnings into real stories.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I am preparing a new work item
  - [ ] **When** I choose the prototype type
    - [ ] **then** I can define the experiment's goal, hypothesis, timebox, and success criteria
    - [ ] **then** the issue is saved with its own type label, separate from stories, refactors, spikes, bugs, and other changes
    - [ ] **then** the prototype is grilled on what it teaches, not on how it is built
- [ ] **Given** a prototype issue has a saved plan
  - [ ] **When** the plan is created
    - [ ] **then** the plan includes no test steps — no tests are planned or written
    - [ ] **then** the plan carries no code-quality requirements, because the code never goes to production
- [ ] **Given** a prototype issue is ready for implementation
  - [ ] **When** the overnight implementation runs
    - [ ] **then** all changes are made on a branch whose name starts with `prototype/`
    - [ ] **then** the branch is never merged to the main branch and no pull request is opened for it
- [ ] **Given** a prototype experiment is finished
  - [ ] **When** I want to capture what I learned
    - [ ] **then** I can extract learnings from the prototype issue and its branch
    - [ ] **then** I can turn those learnings into a story that implements what the experiment discovered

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

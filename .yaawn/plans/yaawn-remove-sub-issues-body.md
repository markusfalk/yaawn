<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the yaawn workflow to no longer mention or support sub-issues anywhere, so that the workflow only describes what it actually does and nobody wastes time on a feature that no longer exists.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I read any yaawn skill, shared doc, or the yaawn website
  - [ ] **When** I look for how sub-issues are handled
    - [ ] **then** nothing presents sub-issues as a supported concept
- [ ] **Given** I start an overnight implementation run for an issue that has sub-issues
  - [ ] **When** the run executes
    - [ ] **then** it implements the issue itself only; the sub-issues are left untouched
- [ ] **Given** an issue that has sub-issues is marked ready to implement
  - [ ] **When** a ready-run picks up work
    - [ ] **then** the issue is picked up and run like any other ready issue
- [ ] **Given** I run the final verification for an issue that has sub-issues
  - [ ] **When** verification finishes
    - [ ] **then** it handles the issue like any other issue — verifies it alone and opens the issue's own pull request; it never offers to close sub-issues
- [ ] **Given** I install the published yaawn skills package into a project
  - [ ] **When** I read the installed copy
    - [ ] **then** it contains no sub-issue mentions either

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

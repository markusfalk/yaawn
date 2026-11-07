<!-- Who and Why. Talk about this during Refinement. -->

As a Developer who installs yaawn's agent skills into their project, I want to install and reference the package under the name @yaawn/workflow, so that the package name matches the yaawn product and is easier to remember and type.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a developer searches the npm registry for yaawn's skills package
  - [ ] **When** they view the package listing
    - [ ] **then** the package is published under the name @yaawn/workflow
- [ ] **Given** a developer installs the package by its new name
  - [ ] **When** the installation finishes
    - [ ] **then** the same skills, instructions, and payload files land in their project as before
- [ ] **Given** a developer reads yaawn's website, package README, or in-product guidance
  - [ ] **When** they look for the package name
    - [ ] **then** every current reference shows @yaawn/workflow
- [ ] **Given** a developer installs or updates the old package name
  - [ ] **When** the registry responds
    - [ ] **then** the package is deprecated and the notice tells them to migrate to @yaawn/workflow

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
|     |          |       |           |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

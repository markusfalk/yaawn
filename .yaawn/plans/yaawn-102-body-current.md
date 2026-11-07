<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want each user role to live in its own file in the roles folder at .yaawn/roles/, so that a role's name and its motivation are always kept apart and can never be misread, and reading a single role stays cheap as the role set grows.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I run the yaawn setup wizard and enter one or more user roles
  - [ ] **When** the wizard finishes
    - [ ] **then** each entered role is stored as its own file in the roles folder at .yaawn/roles/
    - [ ] **then** no combined roles file is created, seeded, or shipped anymore
- [ ] **Given** the setup wizard is run and no roles are entered
  - [ ] **When** it finishes
    - [ ] **then** no role files are created and the workflow falls back to the Developer role
- [ ] **Given** roles stored as individual files in the roles folder
  - [ ] **When** a story skill needs the product's roles
    - [ ] **then** it reads the individual role files
    - [ ] **then** a role name or motivation containing a dash separator is still read correctly, with name and motivation kept separate
- [ ] **Given** a stored role file
  - [ ] **When** new per-role information is added to it
    - [ ] **then** it can be added as its own section without changing how the role name and goals are read
- [ ] **Given** an existing project that still has the old combined roles file
  - [ ] **When** the current yaawn version runs there
    - [ ] **then** the old file is left untouched (not migrated, not deleted) and the workflow falls back to the Developer role

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Role file naming convention (slugified file names, extension)? | /yaawn-create-plan design grill |        |
| 2   | Behavior when a role file lacks its name heading? | /yaawn-create-plan design grill |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Framed "As a Developer" (the fallback role) | All roles benefit since every consumer sets up roles |
| 2   | Problem | The dash separator between role name and motivation is a latent structural defect | It exists only in skill instructions; no code parses it |
| 3   | Need | Role name and motivation structurally separate and never confusable; cheap per-role reads | Per-role files is the chosen answer to this need, not the need itself |
| 4   | Solution | One file per role in the roles folder at .yaawn/roles/ [ADR] | Beats sections-in-one-file and keep-file-plus-parser because skills stop parsing a whole list |
| 5   | Legacy combined file | Left untouched as an unknown file; workflow falls back to Developer | Consistent with accepted ADR yaawn-0003; no migration or deletion pre-1.0 |
| 6   | Cost of ownership | Touchpoints across both agent-payload copies, CLI wizard, installer config, tests, README, website accepted | Worth the value; no compatibility shims pre-1.0 |
| 7   | Edge cases | In scope: dash-containing role text, zero roles at setup; out of scope: missing name heading in a role file | Settled in grill |
| 8   | Default role | Developer fallback, made explicit | Current skill behavior, kept |
| 9   | Value type | Customer value (reduced error-proneness) | Primary classification |
| 10  | INVEST | Passes all six, including Small | Confirmed in grill |
| 11  | Split | Declined | Write and read path is one atomic format change; legacy coexistence is part of the value |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

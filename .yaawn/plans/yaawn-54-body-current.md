<!-- Who and Why. Talk about this during Refinement. -->

As a developer launching an overnight run, I want the main copy up to date before any issue worktree is created, so that no overnight run builds on a stale main copy — a stale start can waste the whole run and turn into conflicts when the pull request opens.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** the main copy is behind the remote
  - [ ] **When** I launch an overnight run — first time or relaunch
    - [ ] **then** the main copy is up to date before the first issue worktree is created
    - [ ] **then** every issue worktree starts from the latest state

- [ ] **Given** the main copy is already up to date
  - [ ] **When** I launch an overnight run
    - [ ] **then** the run starts without changing the main copy

- [ ] **Given** the main copy cannot be brought up to date — it has diverged from the remote, uncommitted changes stand in the way, or the remote is unreachable
  - [ ] **When** I launch an overnight run
    - [ ] **then** the launch stops before creating anything and tells me what to fix

- [ ] **Given** the main copy is ahead of the remote
  - [ ] **When** I launch an overnight run
    - [ ] **then** the issue worktrees start from it — it is the latest state

- [ ] **Given** I run the pre-flight checks for an overnight run
  - [ ] **When** the main copy is behind the remote
    - [ ] **then** the checks tell me how far behind it is and that the launch will bring it up to date

- [ ] **Given** the main copy has uncommitted changes
  - [ ] **When** I run the pre-flight checks
    - [ ] **then** the changes are listed, I am asked whether to continue, and they never end up inside an issue worktree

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

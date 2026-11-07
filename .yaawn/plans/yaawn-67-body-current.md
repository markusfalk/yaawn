<!-- Who and Why. Talk about this during Refinement. -->

As a Developer planning a change, I want the planning session to open with the design discussion and to delay only the seam and domain exploration until the discussion needs it, so that I reach a shared understanding of the design without waiting for upfront exploration and without spending exploration effort on facts the plan never uses.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I start a planning session for an issue
  - [ ] **When** the session begins
    - [ ] **then** the first design questions are asked without waiting for the seam and domain exploration to finish
- [ ] **Given** the discussion reaches a question about which part of the codebase owns the change
  - [ ] **When** the question is asked
    - [ ] **then** the domain exploration has already run, and the question is answered from its facts
- [ ] **Given** the chosen rollout strategy ships without a feature flag
  - [ ] **When** the plan is written
    - [ ] **then** the session never explored the codebase for seams and the plan introduces no seam or abstraction
- [ ] **Given** the chosen rollout strategy uses a feature flag
  - [ ] **When** the flag and the seam are planned
    - [ ] **then** the plan uses the project's existing way of checking flags, and the seam proposal names the candidate seams and the call sites they cover
- [ ] **Given** a previous planning session was interrupted
  - [ ] **When** I resume the session
    - [ ] **then** only the explorations that are still missing run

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

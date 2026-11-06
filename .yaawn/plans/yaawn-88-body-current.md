<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner or Developer using yaawn, I want to grill sessions that detect, read, and write Architecture Decision Records when the repository keeps them, so that settled architectural decisions constrain future work and significant new decisions are preserved permanently.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a repository with ADR files in common locations
  - [ ] **When** I run a grill session (story, design, refactor, spike, bug report, prototype, or other)
    - [ ] **then** the grill detects and reads all existing ADRs before the first round
  - [ ] **When** a question in the grill touches a topic an ADR covers
    - [ ] **then** the grill surfaces the relevant ADR
  - [ ] **When** I propose something that contradicts an ADR
    - [ ] **then** the grill asks whether that ADR is being superseded
- [ ] **Given** a repository without ADR files
  - [ ] **When** I run a grill session
    - [ ] **then** ADRs are never mentioned — the feature stays invisible
- [ ] **Given** a decision in a grill session that passes all three ADR gates (hard to reverse, surprising without context, a real trade-off)
  - [ ] **When** the session ends
    - [ ] **then** concept grills record it as an ADR candidate in their result
    - [ ] **then** design grills write it as a new ADR file named `yaawn-<number>-<title>.adr.md`
    - [ ] **then** the ADR follows the repo's existing format, or the MADR template (title, status, context, decision, consequences) when none exist
    - [ ] **then** the ADR records one decision with its context, rationale, and consequences
- [ ] **Given** a decision that fails any ADR gate
  - [ ] **When** the session ends
    - [ ] **then** no ADR is created — the decision stays in the issue or decision log
- [ ] **Given** an ADR that a new decision supersedes
  - [ ] **When** the new ADR is written
    - [ ] **then** the old ADR is marked as superseded and linked from the new one — existing ADRs are never edited

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does this story relate to existing issue #6 "Gated ADRs for lasting decisions"? | Product Owner |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Both Product Owner and Developer | Both run grills and benefit from ADR support |
| 2   | Goal | Grill sessions detect, read, and write ADRs when the repository keeps them | Prevents re-arguing settled decisions and preserves significant new ones |
| 3   | Benefit | Settled architectural decisions constrain future work; significant new decisions are preserved permanently | Teams stop re-litigating settled topics and future developers know why decisions were made |
| 4   | Acceptance criteria | Seven criteria covering detection, reading, surfacing, superseding, writing, no-ADR invisibility, and ADR immutability | Each criterion is testable and outcome-focused |
| 5   | Value type | Future Value + Efficiency Value | Preserves architectural knowledge and saves time by avoiding re-arguing |
| 6   | Concept challenge | Passed all gates — problem is real and frequent | Need is re-arguing settled decisions; grill-time support is the right approach |
| 7   | Edge cases | Superseded ADRs are the main edge case in scope | Other edge cases (false positives, missing directory) are handled implicitly |
| 8   | Cost of ownership | Worth the permanent cost | Value of not re-arguing outweighs maintenance burden |
| 9   | Quick win | Reading + writing together | Both halves needed from day one |
| 10   | ADR file naming | `yaawn-<number>-<title>.adr.md` | Identifiable as yaawn-created for later reference |
| 11   | ADR format | Follow repo conventions, or MADR template when none exist | Respects existing conventions; MADR provides a proven minimal structure |
| 12   | ADR immutability | Supersede, never edit existing ADRs | Preserves decision history; links maintain traceability |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

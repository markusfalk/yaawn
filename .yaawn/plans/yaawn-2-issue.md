<!-- Who and Why. Talk about this during Refinement. -->

As a developer integrating yaawn into my project, I want a clean, focused terminal experience during the interactive setup, so that I can quickly configure my team's definition of done and verification commands without visual clutter or accidental exits.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I am at a text input during the interactive setup
  - [ ] **When** the input field is empty
    - [ ] **then** the prompt is clean and uncluttered — I see the question and a cursor, without example text filling the input area
  - [ ] **When** I start typing
    - [ ] **then** my input is shown clearly

- [ ] **Given** I am entering items in the definition-of-done or verification-commands loop
  - [ ] **When** I press Enter without typing any text
    - [ ] **then** the prompt stays open and I see a hint reminding me to type an item or press Esc to finish
  - [ ] **When** I press Esc
    - [ ] **then** the loop finishes and proceeds with the items I have entered
  - [ ] **When** I press Ctrl+C
    - [ ] **then** the entire install is cancelled immediately

- [ ] **Given** the installer is running without a terminal (CI, piped output)
  - [ ] **When** the interactive setup would normally run
    - [ ] **then** the installer skips the interactive setup and prints plain `[agent-skills]` output, unchanged from current behavior

<!--
  Implementation details, architecture decisions, API contracts, constraints,
  relevant files, and context for implementors or AI agents.
  Optional during refinement — fill during planning or work.
-->

## Tasks

- [ ] Check with [Definition of Done](.yaawn/yaawn-definition-of-done.md)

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
| 1 | Key to finish item-entry loop | **Esc** | Already a "stop" gesture; Ctrl+C remains for full cancel; avoids introducing an obscure shortcut |
| 2 | Empty Enter behavior | **Stay in loop with hint** | Prevents accidental exits; user must deliberately press Esc to finish |
| 3 | Placeholder text | **Move example out of input area** | Reduces visual noise; example appears as a dim hint below the prompt instead |
| 4 | Full-screen / adaptive layout | **Removed from scope** | Dropped per product decision; story focuses on placeholder noise and input behavior only |

### LLM Plan

#### Definition of Done

- [ ] Check with [Definition of Done](.yaawn/yaawn-definition-of-done.md)


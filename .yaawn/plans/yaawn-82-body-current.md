<!-- Who and Why. Talk about this during Refinement. -->

As a developer setting up yaawn in my project, I want the install terminal to greet me with the owl mascot — blinking with a welcome message before the questionnaire, reading while I type, sitting and blinking while the install runs, in love when it completes, and shocked when it fails — so that the workflow's first impression feels warm, polished, and on-brand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I am running the installer for the first time
  - [ ] **When** the welcome screen appears before the first question
    - [ ] **then** I see the owl blinking — eyes opening and closing — alongside the welcome message
- [ ] **Given** I am answering an install question
  - [ ] **When** I type my answer
    - [ ] **then** the owl plays the reading animation — eyes looking left and right
- [ ] **Given** the install is running
  - [ ] **When** the waiting screen appears
    - [ ] **then** the owl sits and blinks — eyes opening and closing — without wing flapping
- [ ] **Given** the installation has completed
  - [ ] **When** the completion screen appears
    - [ ] **then** the owl shows the in-love face
- [ ] **Given** the installation has failed
  - [ ] **When** the failure screen appears
    - [ ] **then** the owl shows the shocked face
- [ ] **Given** I prefer reduced motion
  - [ ] **When** the installer runs
    - [ ] **then** the owl shows a static frame — no blinking, no reading animation
- [ ] **Given** the owl animation is on screen
  - [ ] **When** an install question appears
    - [ ] **then** the question appears and works exactly as before — the animation never blocks, garbles, or replaces it

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How to detect a reduced-motion preference in a terminal | /yaawn-grill-design during /yaawn-create-plan |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | The person running the installer; the website's setup flow has every teammate run it and past stories use "developer" |
| 2   | Goal | The install terminal shows the owl mascot at five moments | Blinking welcome, reading while typing, sitting and blinking while the install runs, in love on completion, shocked on failure |
| 3   | Benefit | The workflow's first impression feels warm, polished, and on-brand | The need is the feeling, not the owl |
| 4   | Acceptance criteria | Seven criteria | The five moments, a static frame for reduced motion, and questions that appear and work exactly as before |
| 5   | Value type | Market | A distinctive, memorable brand moment at the product's front door |
| 6   | Alternatives | The animated owl over a static owl or a text-only intro | The brand already moves on the website |
| 7   | Scope | All five moments in one story | They fit in one sprint; no split |
| 8   | Edge cases | Reduced motion shows a static frame; shocked owl on failure; no wing flapping while waiting | Surfaced and settled during the concept challenge |
| 9   | Drawbacks | Contained | The owl lives in the installer's display, away from the questions |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

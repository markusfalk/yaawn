<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want accessibility instructions for HTML, CSS, and JavaScript based on the A11Y Project checklist (https://www.a11yproject.com/checklist/), so that people with disabilities can use what I build — without me having to memorize or look up the rules myself.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** my project uses HTML, CSS, or JavaScript
  - [ ] **When** the skill set is installed
    - [ ] **then** for each of those languages, a matching accessibility instruction is installed, based on the A11Y Project checklist with the checklist linked as its source
- [ ] **Given** the accessibility instructions are installed
  - [ ] **When** I review what they cover
    - [ ] **then** together they cover all of the checklist's areas: content, global code, keyboard, images, headings, lists, controls, tables, forms, media, video, audio, appearance, animation, color contrast, and mobile and touch
    - [ ] **then** each instruction covers the areas that apply to its language
- [ ] **Given** I am creating or editing HTML, CSS, or JavaScript with my agent
  - [ ] **When** the work touches content the checklist has rules for
    - [ ] **then** the agent applies the matching checklist rules without me asking for each one (for example: images have alternative text, form inputs have labels, tables use header cells, there is exactly one top-level heading, links and buttons work with a keyboard alone, text has sufficient color contrast)
  - [ ] **When** I review the finished page against the A11Y Project checklist
    - [ ] **then** I find no violations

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

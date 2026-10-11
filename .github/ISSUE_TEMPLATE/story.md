---
about: Stories introduce new features.
assignees: ''
labels: ['Story', 'To Be Refined']
name: Story
projects: ['meddevo/4']
title: ''
---

<!-- Who and Why. Talk about this during Refinement. -->

As a ROLE, I want to GOAL, so that BENEFIT.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** SITUATION/ROLE/OTHER
  - [ ] **When** ACTION
    - [ ] **then** REACTION
  - [ ] **When** ACTION
    - [ ] **then** REACTION

<!--
  Implementation details, architecture decisions, API contracts, constraints,
  relevant files, and context for implementors or AI agents.
  Optional during refinement — fill during planning or work.
-->

## Tasks

- [ ] Check with [Definition of Done](docs/definition-of-done.md)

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

### LLM Plan

#### Definition of Done

<!-- Standard steps — include these in every plan. Source: docs/definition-of-done.md -->

- [ ] API Documentation — update Swagger docs if backend code was changed
- [ ] [Clean Code](https://gpcoder.gitbook.io/clean-code)
- [ ] Translations — create all UI strings if the UI changed
- [ ] Backend Access Rules — verify compliance if backend code was changed
- [ ] Browser matrix — manually verify in every browser from `apps/web-app/.browserslistrc` if the UI changed

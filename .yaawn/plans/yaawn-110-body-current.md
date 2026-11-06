<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want the human-readable summary that the plan-saving step writes into the issue to be concise and to use the most fitting Mermaid chart type, so that I read less and grasp any saved plan's approach at a glance.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a plan is saved to its issue
  - [ ] **When** the human-readable summary is written
    - [ ] **then** it is short, explains the implementation at concept level only, and no explanation repeats another
    - [ ] **then** it keeps the plain-language ELI5 writing style currently used for these summaries
    - [ ] **then** if the implementation has a visible structure (flow, architecture, sequence, states), it includes a high-level Mermaid diagram of the best-fitting chart type for each visible structure
    - [ ] **then** if the implementation is a simple linear flow, it stays prose and no diagram is forced in

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision   | Choice                                                            | Rationale                                                            |
| --- | ---------- | ----------------------------------------------------------------- | -------------------------------------------------------------------- |
| 1   | Persona    | Maintainer                                                        | The role file describes improving the yaawn workflow project itself  |
| 2   | Problem    | Human-readable summaries of saved plans are too long              | Costs reading time on every save; evidenced by the Maintainer's runs |
| 3   | Solution   | Change the plan-saving skill itself                               | External docs would drift out of sync with the workflow              |
| 4   | Scope      | Only the Human Readable section changes                           | The skill's own wording is machine-read and must not lose information |
| 5   | Splitting  | Keep as one story                                                 | SPIDER assessment proposed two slices; the user declined the split    |
| 6   | Diagrams   | One best-fitting high-level Mermaid diagram per visible structure | High-level overview; prose when the flow is linear                   |
| 7   | Style      | Keep the ELI5 plain-language style                                | Conciseness must not drop the current writing style                  |
| 8   | Value type | Efficiency                                                        | Less reading and faster grasp of saved plans for the Maintainer      |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

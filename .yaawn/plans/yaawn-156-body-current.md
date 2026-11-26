<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner triaging the issue board, I want every state label on an issue to name the pipeline step that comes next, so that I can tell at a glance which step an issue is waiting for without opening the issue.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a newly created yaawn issue
  - [ ] **When** I view its labels
    - [ ] **then** it carries the state label "Yaawn: To Be Refined", naming refinement as the next step
- [ ] **Given** an issue labelled "Yaawn: To Be Refined"
  - [ ] **When** the refine step saves the issue
    - [ ] **then** its state label is "Yaawn: To Be Designed"
- [ ] **Given** an issue labelled "Yaawn: To Be Designed"
  - [ ] **When** the design step completes
    - [ ] **then** its state label is "Yaawn: To Be Documented"
- [ ] **Given** an issue labelled "Yaawn: To Be Documented"
  - [ ] **When** the document step saves the plan
    - [ ] **then** its state label is "Yaawn: To Be Implemented"
- [ ] **Given** an issue labelled "Yaawn: To Be Implemented"
  - [ ] **When** the implement step finishes
    - [ ] **then** its state label is "Yaawn: To Be Verified"
- [ ] **Given** an issue labelled "Yaawn: To Be Verified"
  - [ ] **When** verification completes
    - [ ] **then** its state label is removed
- [ ] **Given** a prototype issue labelled "Yaawn: To Be Implemented"
  - [ ] **When** the implement step finishes
    - [ ] **then** its state label is "Yaawn: To Be Extracted", not "Yaawn: To Be Verified"
- [ ] **Given** a prototype issue labelled "Yaawn: To Be Extracted"
  - [ ] **When** the extract-learnings step finishes
    - [ ] **then** its state label is removed
- [ ] **Given** a spike issue
  - [ ] **When** refinement ends
    - [ ] **then** its state label is still "Yaawn: To Be Refined"
- [ ] **Given** an issue that a step sends back, e.g. verification fails and returns it to implementation
  - [ ] **When** the issue is waiting for that earlier step again
    - [ ] **then** its state label names that step again, e.g. "Yaawn: To Be Implemented"
- [ ] **Given** an open issue in any state at the time the migration runs
  - [ ] **When** the migration runs
    - [ ] **then** it catches all states present at that moment: every open issue ends up with the correct new state label, whether it carried an old label ("Yaawn: Ready To Implement" becomes "Yaawn: To Be Implemented"; "Yaawn: To Be Refined" keeps its name), a new label already, both, or no state label
- [ ] **Given** any yaawn issue
  - [ ] **When** I view its labels
    - [ ] **then** its type label, value labels, and implementation-group labels are unchanged by this story

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does each skill swap the state label atomically with its save, so a failed step never moves the label? | /yaawn-grill-design |        |
| 2   | Which docs and glossary entries (e.g. the Label lifecycle row) must be updated to the new label chain? | /yaawn-grill-design |        |
| 3   | How is the migration of all open issues executed, script or manually? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Product Owner | Triages the issue board; all roles benefit from step-named labels |
| 2   | Label chain | Yaawn: To Be Refined → To Be Designed → To Be Documented → To Be Implemented → To Be Verified → removed | Each state label names the next pipeline step, always with the "Yaawn: " prefix |
| 3   | Prototype path | After implement: To Be Extracted, removed when extract-learnings finishes | Prototypes never go to verification |
| 4   | Spike carve-out | Keeps To Be Refined after refinement | A spike is answered by a human, it never moves down the pipeline |
| 5   | Backwards moves | Label moves back with the issue | The label always names the step the issue is actually waiting for |
| 6   | Migration | All open issues: Ready To Implement → To Be Implemented; To Be Refined keeps its name | The only knowable mapping for existing issues |
| 7   | Unchanged labels | Type labels, value labels, and implementation-group labels stay | Only the state labels are reworked |
| 8   | Scope | One story, no split | All transitions share one naming scheme; splitting risks inconsistent label names |
| 9   | Value type | Efficiency | Less time spent inferring an issue's state from its body |
| 10  | Rollout flag | flag: no | Small, safe change — renaming labels carries no runtime risk |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

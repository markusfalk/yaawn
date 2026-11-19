<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer of the yaawn workflow, I want the five pipeline steps named after what they do — yaawn-refine, yaawn-design, yaawn-document, yaawn-implement, yaawn-verify — so that every step command says its own action and the workflow reads as one clear flow, not five variations of the word plan.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I want to turn a new idea or an existing issue into an approved work item
  - [ ] **When** I look at the yaawn steps available to me
    - [ ] **then** that step is named yaawn-refine
- [ ] **Given** an approved work item
  - [ ] **When** I look for the step that grills its design and produces the implementation plan
    - [ ] **then** that step is named yaawn-design
- [ ] **Given** a finished plan
  - [ ] **When** I look for the step that publishes it into the work item with a human-readable summary and marks the work item ready
    - [ ] **then** that step is named yaawn-document
- [ ] **Given** a ready work item
  - [ ] **When** I look for the step that executes it
    - [ ] **then** that step is named yaawn-implement
- [ ] **Given** an executed work item
  - [ ] **When** I look for the final gate that checks done-ness and opens the pull request
    - [ ] **then** that step is named yaawn-verify
- [ ] **Given** any living yaawn documentation, glossary, skill description, instruction, issue template, or website page that names a pipeline step
  - [ ] **When** I read it
    - [ ] **then** it uses the new names and calls the sequence the yaawn pipeline — no living surface still tells me to run an old longer name (historical plans, research notes, and past issues excepted)
- [ ] **Given** the accepted workflow ADR about the entry-point skill
  - [ ] **When** I read it after the rename
    - [ ] **then** it no longer names the old command and refers to the first pipeline step without a command name

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How are the two agent-payload copies kept in sync for the rename (regenerate vs edit both, per package ADR yaawn-0001)? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Maintainer | The role whose stated goal is developing and improving the yaawn workflow |
| 2   | Need | Precision, not brevity | The current names mislead about what a step does |
| 3   | Step names | yaawn-refine, yaawn-design, yaawn-document, yaawn-implement, yaawn-verify replace yaawn-prepare-plan, yaawn-create-plan, yaawn-save-plan, yaawn-implement-plan, yaawn-verify-executed-plan | All five in one change [ADR] |
| 4   | Old names | Hard rename — no aliases, no special old-name error | Consistent with installer ADR yaawn-0003: no backwards compatibility until 1.0.0 |
| 5   | ADR workflow-yaawn-0001 | Reworded neutrally — refers to the first pipeline step without naming a command | Not reversed; the entry-point rule itself still holds |
| 6   | Phrasing | "the yaawn pipeline" instead of "the plan pipeline" in living user-facing text | The word plan stays only for the plan artifact itself |
| 7   | History | .yaawn/plans/, research notes, and past issue comments keep the old names | They are point-in-time records |
| 8   | Surfaces | All living surfaces: five skill folders and frontmatter names, skill descriptions, glossary, instructions, root docs, issue templates, website, both agent-payload copies | No living surface may instruct running an old name |
| 9   | Value type | Efficiency | Less misleading wording and less cognitive load when running the workflow |
| 10  | Rollout flag | flag: no | A rename is trivially revertable; flagging adds no safety |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

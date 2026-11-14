<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner, I want to decide during the prepare-plan session whether each change ships behind a feature flag or ships directly, so that the rollback decision is made by me in the session I own — even when I don't attend the planning meeting.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I prepare a work item of any type except a spike in the prepare-plan session
  - [ ] **When** the session settles the work item
    - [ ] **then** I am asked whether the change ships behind a feature flag or ships directly, with each answer's cost explained in plain language (flag: switchable off at runtime, needs a follow-up cleanup; no flag: rollback means a revert)
    - [ ] **then** my answer and reason are recorded on the issue as a settled decision
- [ ] **Given** an issue carries a recorded flag decision from prepare-plan
  - [ ] **When** its planning session runs
    - [ ] **then** planning never asks the flag question again
    - [ ] **then** "flag: yes" leaves planning the choice between branch-by-abstraction + flag and flag-only (both use a flag)
    - [ ] **then** "flag: no" means the plan ships directly
- [ ] **Given** an issue reaches planning with no recorded flag decision
  - [ ] **When** its planning session runs
    - [ ] **then** planning does not ask the flag question and the plan ships directly, recording that as the reason
- [ ] **Given** an issue goes through prepare-plan again with a decision already recorded
  - [ ] **When** the session runs
    - [ ] **then** it keeps the recorded decision unless I change it explicitly
- [ ] **Given** planning finds the recorded decision does not fit the codebase
  - [ ] **When** the planning session runs
    - [ ] **then** it records an open question owned by me instead of silently re-deciding

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Which skill files, references, and glossary entries (including the packaged twin copies) must change to implement this | /yaawn-grill-design |        |
| 2   | Exact plain-language wording of the flag question and the cost of each answer in the prepare-plan session | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Product Owner | The PO owns the shipping/rollback decision and prepare-plan is their session |
| 2   | Goal | Decide in the prepare-plan session whether each change ships behind a feature flag or ships directly | The rollback decision belongs to the session the PO owns |
| 3   | Benefit | The PO decides even when absent from the planning meeting | Avoids rollout surprises where rollback meant a revert |
| 4   | Scope | Asked for every work item type except spikes (story, refactor, bug report, prototype, other change) | Every shipped change needs a rollback decision; spikes don't ship |
| 5   | Flag semantics | "flag: yes" settles the flag axis — planning picks between branch-by-abstraction + flag and flag-only; "flag: no" means ship directly [ADR] | A feature flag does not require branch by abstraction; both flag-based rollouts honor the PO's yes |
| 6   | Legacy issues | No recorded decision means ship directly, recorded as the reason; planning never asks the flag question | No backwards compatibility; older issues are ignored |
| 7   | Re-prepare | Keep the recorded decision unless changed explicitly | A settled decision stays settled |
| 8   | Codebase contradiction | Record an open question owned by the PO | Planning must not silently re-decide the rollout |
| 9   | Value type | Efficiency | Avoids rework and rollout surprises |
| 10  | Cost | One extra question per prepare-plan session, permanently | Accepted as the price for PO-owned rollback decisions |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

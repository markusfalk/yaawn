<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want reversed architecture decisions to update the existing decision record in place, so that every session reads only one current record per topic and context size doesn't grow with each reversal.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an accepted decision record exists for a topic
  - [ ] **When** a later decision contradicts it
    - [ ] **then** the existing record is updated in place instead of a new record being added
    - [ ] **then** the updated record carries the new date and accepted status
    - [ ] **then** exactly one record exists for that topic afterwards
- [ ] **Given** architecture decisions have been reversed several times
  - [ ] **When** a session prepares by reading the decision records
    - [ ] **then** the amount of record text it reads per topic stays constant, no matter how many reversals happened
- [ ] **Given** a decision record was updated in place
  - [ ] **When** someone wants to know what was decided earlier
    - [ ] **then** the earlier wording is recoverable from version history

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

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | The context cost is paid by whoever runs the sessions, not by the listed Product Owner role |
| 2 | Benefit | Flat context cost per topic | The need is lean context, not the update mechanism itself |
| 3 | Reversal handling | Update the existing record in place | One record per decision — no status bookkeeping; chosen over skipping history-marked records and over summarizing |
| 4 | Updated record | Fresh date and accepted status | The record reads as the current decision |
| 5 | History | Earlier wording recoverable from version history | Old citations pointing at changed content are accepted; version control is the source of truth |
| 6 | Scope | Convention for future reversals only | Existing stacked records stay as they are |
| 7 | Value type | Efficiency | Saves time and tokens in every future session |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

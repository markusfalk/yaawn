<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner, I want each acceptance criterion of a story to be ticked in its issue once the final verification has proven it, so that every closed story remains a record of which requirements were proven, ready for an audit, without anyone digging through the pull request.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a story whose acceptance criteria are each proven by a test or a manual check
  - [ ] **When** verify passes
    - [ ] **then** every criterion is ticked in the issue, whether a test or a confirmed manual check proved it
    - [ ] **then** every Given and When box above the criteria is ticked too
    - [ ] **then** the criteria are ticked whether or not verify opens a pull request
  - [ ] **When** verify ends without passing, because the criteria gate blocks, a verification command fails, or the developer declines a manual check
    - [ ] **then** no box in the Acceptance Criteria section is ticked, including boxes ticked earlier by a person or by a previous run
  - [ ] **When** the developer stops verify midway
    - [ ] **then** every box stays exactly as it was
- [ ] **Given** the ticks cannot be saved to the issue
  - [ ] **When** verify passes
    - [ ] **then** verify still passes and the pull request still opens
    - [ ] **then** the developer sees a warning that says how to set the ticks later
- [ ] **Given** an issue without acceptance criteria (refactor, bug report, spike, prototype, or other change)
  - [ ] **When** verify ends
    - [ ] **then** the issue body is unchanged

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does verify write the ticks without losing an edit someone makes to the issue at the same moment? | /yaawn-grill-design |  |
| 2 | After a failed save, what does the warning tell the developer to do to set the ticks later? | /yaawn-grill-design |  |
| 3 | Does a verify that reuses a matching overnight verification count as passing for ticking? | /yaawn-grill-design |  |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Product Owner | Answers for what was delivered and proven; their goal is product quality |
| 2 | Goal | Each acceptance criterion of a story is ticked in its issue once the final verification has proven it | Makes the verify gate's guarantee visible in the issue |
| 3 | Benefit | Every closed story remains an audit-ready record of which requirements were proven | Today the gate guarantees proof, but nobody outside can see it — an audit gap |
| 4 | Problem and cost | Worth the permanent cost of yaawn editing story bodies at verify | The audit gap is real; today the team trusts the gate and checks nothing by hand |
| 5 | Pass means | Ticks are set only when the whole verify passes, never per criterion on a partly failing run | A tick must mean proven on the final code |
| 6 | Moment | Ticks appear in one go when verify passes, after the manual checks are confirmed; the overnight verification never touches the issue | All proof is in by then |
| 7 | Manual criteria | Ticked once the developer confirms the manual check during verify | A fully proven story ends fully ticked |
| 8 | Given and When boxes | Ticked once every criterion beneath them is ticked | The section reads as complete |
| 9 | Proof form | Ticks only, no proof comment | Smallest version; the merged pull request holds the test details |
| 10 | Re-runs | The latest verify run wins; a blocked criteria gate, a failed verification command, or a declined manual check clears every box | The merged issue reflects the final code |
| 11 | Hand ticks | Yaawn owns every box in the Acceptance Criteria section and clears hand ticks on a failing run | A tick in the audit trail always means proven |
| 12 | Stop midway | Stopping verify midway changes no box | A stopped run has no result |
| 13 | No pull request | Criteria are ticked when verify passes, even when setup does not let verify open pull requests | The proof exists either way |
| 14 | Save fails | Verify still passes and the pull request still opens, with a warning that says how to set the ticks later | Same as a failed label move; a GitHub hiccup must not hold up a green pull request |
| 15 | Scope | Only issues with acceptance criteria (stories) are ticked; refactor, bug report, spike, prototype, and other issues stay unchanged | Only the story template has criteria checkboxes |
| 16 | Value type | Customer | Makes yaawn more useful to teams already using it who face audits |
| 17 | Rollout flag | flag: no | Low risk, easy to undo — a bad tick is visible and the next verify run fixes it |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

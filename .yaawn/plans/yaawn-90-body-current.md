<!-- Who and Why. Talk about this during Refinement. -->

As a developer running yaawn overnight, I want the overnight run to fix every finding its code review reports — blocking and non-blocking alike, so that I wake up to a branch where all review feedback has already been worked through.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run whose code review reports findings
  - [ ] **When** the review reports blocking and non-blocking findings
    - [ ] **then** the run's fix step works every reported finding to done — blocking and non-blocking alike
- [ ] **Given** a review that reports only non-blocking findings
  - [ ] **When** the overnight run finishes
    - [ ] **then** those findings are fixed too, not left behind for me
- [ ] **Given** a finished overnight run that worked review findings
  - [ ] **When** I read the review report in the morning
    - [ ] **then** every finding — blocking or not — is annotated with what was done about it (applied, or why it was not applied)
- [ ] **Given** a review that reports no findings
  - [ ] **When** the overnight run finishes
    - [ ] **then** no fix step runs and the run completes as it does today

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
| 1   | Persona | Developer, "as a developer running yaawn overnight" | Matches every existing yaawn story and the role that runs overnight runs |
| 2   | Goal | The overnight run fixes every finding its code review reports — blocking and non-blocking alike | The user asked for ALL issues fixed, not just the blocking ones |
| 3   | Benefit | Wake up to a branch where all review feedback has been worked through | No morning queue of findings to work by hand |
| 4   | Nits-only reviews | The fix step runs even when the review reports zero blocking findings | "ALL issues" includes a review with only non-blocking findings |
| 5   | Take-or-leave choice | Moves from per-finding to per-diff — the run never commits, so the human vetoes by reviewing the diff before merge | Keeps a human veto without leaving nits unfixed |
| 6   | Wrong or out-of-scope findings | Annotated "not applied" with the reason in the review report; the finding stays for the human | Same handling blocking findings get today |
| 7   | Opt-out | None — every run fixes everything the review reports | Keeps the behavior simple and predictable |
| 8   | Cost | Longer overnight runs and a bigger morning diff are accepted | The morning cleanup cost outweighs a longer run |
| 9   | Value type | Efficiency | Saves time and manual fix work every morning |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

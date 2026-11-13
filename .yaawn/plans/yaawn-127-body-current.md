<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want to start a launch even when some issues are blocked by other open issues through GitHub's native issue-blocking links, so that the unblocked issues still get implemented and I can see exactly which issues are waiting on which blockers, instead of the whole launch failing.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** several ready issues where blocking relationships form a chain
  - [ ] **When** I start a ready launch
    - [ ] **then** the unblocked issues are implemented as usual
    - [ ] **then** each blocked issue is skipped and reported with the open issue blocking it
    - [ ] **then** the report shows the whole blocking chain across the ready issues and their blockers
    - [ ] **then** the launch overall succeeds instead of failing entirely
- [ ] **Given** I explicitly name several issues to implement and one is blocked by an open issue
  - [ ] **When** I start that run
    - [ ] **then** the unblocked issues are implemented, the blocked one is reported as blocked, and the run exits successfully
- [ ] **Given** every ready issue is blocked
  - [ ] **When** I start a ready launch
    - [ ] **then** nothing is implemented, the output lists the blockers, and the command reports there is nothing to launch
- [ ] **Given** I explicitly name a single issue and it is blocked
  - [ ] **When** I start that run
    - [ ] **then** the issue is skipped and reported as blocked, and the command reports there is nothing to launch with a non-zero exit
- [ ] **Given** an issue was skipped as blocked
  - [ ] **When** its blocker is closed and I start a ready launch again
    - [ ] **then** the previously blocked issue is picked up automatically
- [ ] **Given** blocking relationships form a cycle, or a blocker's state cannot be determined
  - [ ] **When** I start a launch
    - [ ] **then** the launch stops with a failure naming the cycle or the unresolved dependency
- [ ] **Given** ready issues with blocking relationships
  - [ ] **When** I look at the read-only overview of what would be worked on
    - [ ] **then** blocked issues are listed as blocked there too
- [ ] **Given** yaawn splits one story into dependent issues
  - [ ] **When** the new issues are created
    - [ ] **then** the blocking links between them are set as native GitHub links and the old Depends-on body line is no longer written or preserved

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How are native blocking links read and written technically (API surface, failure modes)? | /yaawn-grill-design | Read via GraphQL `blockedBy` through `gh api graphql`; written via the `addBlockedBy` mutation with node IDs from `gh issue view --json id` — see decisions 26–28 |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | the role that starts launches experiences the whole-launch failure and the skip behavior |
| 2   | Problem validity | Whole-launch FAIL on any open dependency is real | frequent and costly today; the current workaround is manual re-runs |
| 3   | Need | Both launch-survives and visibility | unblocked work must proceed and the blocking structure must be visible |
| 4   | Solution | Skip blocked issues per-lane with a report, launch the rest | beats a better FAIL message and doing nothing for this role |
| 5   | Scope | All launch modes: ready, multi-issue, single explicit | consistent per-lane behavior everywhere |
| 6   | Single blocked explicit issue | Skipped, nothing-to-launch reported, non-zero exit | same as an empty ready run today |
| 7   | Cycle or unresolvable blocker | Hard FAIL naming the cycle or dependency | the launch stops; never silently skips |
| 8   | Auto-pickup | Blocked issues keep the ready label | picked up automatically once the blocker closes |
| 9   | Report | Per-issue blocked lines naming the open blocker, plus a chain view | worded as a wait instruction, not a command suggestion |
| 10  | Source of relationships | Native GitHub blocking links only | the Depends-on body line is ignored from now on; existing lines are not migrated |
| 11  | Write side | In scope: split-created issues get native links | the body line is no longer written or preserved |
| 12  | Cost of ownership | Docs/glossary rewrites for the old convention accepted | nothing else gets harder |
| 13  | Acceptance criteria | All launch-behavior criteria plus the write-side criterion | one coherent behavior, kept whole |
| 14  | Benefit wording | Unblocked issues run, blockers visible, no whole-launch failure | confirmed as the real benefit |
| 15  | Value type | Efficiency | removes wasted launches and manual re-runs |
| 16  | Split | Declined by the user | the blocking-chain behavior stays one story |
| 17  | Blocked definition | An issue is blocked iff any native blocker is open, regardless of the blocker's labels or assignee; a closed blocker counts as satisfied | settled in the research grilling (research/yaawn-implement-plan-blocking-chains.md) |
| 18  | Self-blocking | Counts as a cycle and FAILs naming it | a cycle includes self-blocking |
| 19  | Skip mechanics | A blocked issue gets no worktree and no lane, just one printed line; pre-flight exits 0 and launches the unblocked lanes | per-lane failure replaces the whole-launch FAIL |
| 20  | Blocked line wording | Blocked lines never use the word FAIL | FAIL stays reserved for checks that stop the launch |
| 21  | Re-check at launch | The run re-checks blockers automatically at launch via the same pre-flight | no separate launch-time check is needed |
| 22  | Report surfaces | Blocked lines also appear in the step-5 start message; the chain view covers the ready set plus all transitive blockers | visibility before and during the run |
| 23  | End-of-run summary | Unchanged — covers only lanes that actually ran | blocked issues never ran, so they stay out of the summary |
| 24  | Ripple | All dependency handling switches from the Depends-on body line to native links; execution order becomes moot (lanes have a single target) | follows from the source decision |
| 25  | Docs | Glossary Dependencies entry and the SKILL.md files of implement-plan, save-plan, and split-story documenting Depends-on get rewritten | part of dropping the old convention |
| 26  | Reading blockers | GraphQL `blockedBy` connection via `gh api graphql`; the `Issue` model gains a `blockedBy` field | REST only exposes `issue_dependencies_summary` counts, so `gh issue view --json` cannot list blockers |
| 27  | Writing links | `addBlockedBy` mutation; node IDs from `gh issue view --json id`; split-story's create-issue sets the edges, save-plan stops preserving the body line | native edges replace the Depends-on line on the write side |
| 28  | Consumers | The external-dependency FAIL, cross-lane conflict detection, dependency edges in grouping, and per-target gating all switch from the parsed body line to `blockedBy` | the old body-line parser had exactly these consumers beyond reading |
| 29  | Launch re-check | The run re-evaluates the same pre-flight at launch (parallel run calls the checked-lanes pre-flight) | any check added to pre-flight is re-evaluated at launch time automatically |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

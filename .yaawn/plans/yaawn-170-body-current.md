<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want every workflow step that works in an issue's existing worktree — design, document, the implement step, and each overnight lane as it starts — to bring that worktree up to date with the latest shared main branch first, even when its branch already holds commits from earlier steps, so that plans and overnight lanes never build on code that misses main's latest changes and I never have to stop a run to merge main by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue whose worktree is behind the shared main branch and whose branch holds commits from earlier steps
  - [ ] **When** the Developer starts design, document, or the implement step for the issue
    - [ ] **then** the worktree holds the latest main before the step reads any code, changes the plan, or launches the overnight run
    - [ ] **then** the issue's own commits and any uncommitted changes in the worktree are kept
    - [ ] **then** an update that met no clash shows no message
- [ ] **Given** main's changes clash with the issue branch's own commits or with uncommitted changes in its worktree
  - [ ] **When** the Developer starts design, document, or the implement step for the issue
    - [ ] **then** the step settles the clash itself, without asking first
    - [ ] **then** at the very end of the step, the Developer sees each clashing file and how it was settled
- [ ] **Given** a step cannot settle a clash
  - [ ] **When** it happens during design or document
    - [ ] **then** the step undoes the update, leaves the worktree as it was, names the clashing files, and stops before any other work
  - [ ] **When** it happens during the implement step
    - [ ] **then** that issue's lane is not launched, and the end of the step names it with its clashing files
    - [ ] **then** every other lane launches on the latest main
- [ ] **Given** an overnight run launches — first launch or relaunch — and the shared main branch moved ahead of a lane's branch
  - [ ] **When** the lane starts, also hours after the launch
    - [ ] **then** its first session of that run works on main as it is at the lane's start
    - [ ] **then** progress the lane made in an earlier run is kept
    - [ ] **then** no note asks the Developer to merge main by hand
- [ ] **Given** main's changes clash with a lane's own work as the lane starts
  - [ ] **When** the run settles the clash unattended
    - [ ] **then** the lane's result names each clashing file and how it was settled
  - [ ] **When** the run cannot settle the clash or cannot reach the shared main branch
    - [ ] **then** the lane still starts, on the base it has
    - [ ] **then** the lane's result says it is still behind main and why
    - [ ] **then** the run brings main in again before verification
- [ ] **Given** an issue's worktree is already up to date with the latest main
  - [ ] **When** any of these steps or a lane starts
    - [ ] **then** the worktree stays unchanged and nothing mentions it

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Do design and document read code from the issue worktree or the main copy — where does a worktree behind main actually make a plan stale? | /yaawn-grill-design | |
| 2 | How does a lane pick up main as it is at its own start (the main copy is synced only at launch), and how does that fit #164's main merge before verify? | /yaawn-grill-design | |
| 3 | What counts as a settled clash, and what counts as one the step or the run cannot settle? | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Type | Story, not bug | #163 deferred updating an existing issue worktree to its own story (its Q1 and DD 19); the launch's fast-forward-only rule skips every planned lane |
| 2 | Persona | Developer | The Developer runs the workflow steps and launches the overnight runs |
| 3 | Scope | Design, document, the implement step, and every overnight lane at first launch and relaunch | Refine creates the worktree fresh from the latest main; verify already merges main before the pull request |
| 4 | Split | Declined: one story | Every step uses the same update with the same clash rules; splitting would ship it twice and leave the rules half-defined |
| 5 | Benefit | Plans see main's latest changes, clashes surface while the Developer is present, and no run is stopped to merge main by hand | On 2026-11-26 the lane for #165 started 18 commits behind main without the merged #164 work it builds on and had to be stopped, merged by hand, and relaunched; #167 started 10 commits behind |
| 6 | Alternatives | Today's main merge after a failed try or before verify, and a merge by hand before launch, do not suffice | Lanes burn tries and tokens on code that is not there yet, and a merge by hand gets forgotten |
| 7 | Clash, Developer present | The step settles the clash itself without asking, and reports each clashing file and how it was settled at the very end of the step | Try to merge first, inform at the end |
| 8 | Unsettled clash in design or document | Undo the update, leave the worktree as it was, name the clashing files, and stop at once | Stopping is fine only while the Developer is at the computer |
| 9 | Unsettled clash in the implement step | Only that lane is not launched and is named at the end; every other lane launches on the latest main | One clash must not hold back the whole launch |
| 10 | Lane start | Each lane picks up main as it is at its own start, also a lane that waits for a free slot | Lanes that start later in the night also get the work merged meanwhile |
| 11 | Lane start that cannot update | A clash the run cannot settle, or an unreachable main: the lane still starts on the base it has, its result says it is still behind main and why, and the run brings main in again before verification | The overnight run should be affected by stops as little as it can be |
| 12 | Unattended clash report | The lane's result names each clashing file and how it was settled | Ready for the morning review |
| 13 | Relaunch | Every launch brings lanes up to date, and a lane keeps its progress | #54 promises the latest state on every launch, relaunch included |
| 14 | Uncommitted changes | Kept; the update goes around them, and a collision with them counts as a clash | A stopped lane's half-done work or the Developer's own edits are never lost |
| 15 | Already up to date | The worktree stays unchanged and nothing mentions it, lane starts included | No noise when there is nothing to do |
| 16 | Feedback | A clean update is silent; only clashes and failures are reported | Like #163: Developers are not interested in yaawn's inner workings |
| 17 | Drawbacks | Accepted: merge commits in the branch history, and clashes settled without asking first | The end report or the lane's result names every settled clash, so a wrong resolution is caught at review |
| 18 | Prototype lanes | Get the same update | They still start on the latest main, although their branch is never merged |
| 19 | Latest main | The shared main branch as the remote has it | The same branch verify merges before the pull request |
| 20 | Push | The update reaches the remote with the step's own green-end push; a stopped step pushes nothing | git ADR 0002: green steps push the issue branch automatically |
| 21 | No worktree yet | The step creates it from the latest main, as today | There is nothing to update |
| 22 | Value type | Customer | Makes yaawn less error-prone for the Developers who use it, like #163 |
| 23 | Rollout flag | flag: no | Pre-1.0, a revert is enough; a flag would keep the old path alive for nothing |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

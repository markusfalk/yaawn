<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want every workflow step to start from the latest shared main branch without my pulling it by hand, so that plans and new issue worktrees are never built on old code.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** the Developer's main copy is on the default branch, behind the shared main branch, and has no uncommitted changes
  - [ ] **When** the Developer starts any workflow step (refine, design, document, implement, verify)
    - [ ] **then** the step brings the main copy up to date before it reads any code, opens the issue's worktree, or changes the issue
    - [ ] **then** the step shows no message about the update
- [ ] **Given** the Developer's main copy is already up to date, or only has local commits that are not shared yet
  - [ ] **When** the Developer starts any workflow step
    - [ ] **then** the step starts without changing the main copy and shows no message about it
- [ ] **Given** the Developer's main copy is behind the shared main branch and has uncommitted changes
  - [ ] **When** the Developer starts any workflow step
    - [ ] **then** the step stops before any work, leaves the main copy unchanged, and tells the Developer to commit or set aside the changes first
- [ ] **Given** the Developer's main copy has diverged from the shared main branch
  - [ ] **When** the Developer starts any workflow step
    - [ ] **then** the step stops before any work, leaves the main copy unchanged, and tells the Developer to reconcile it by hand
- [ ] **Given** the Developer's main copy is not on the default branch
  - [ ] **When** the Developer starts any workflow step
    - [ ] **then** the step stops before any work, leaves the main copy unchanged, and tells the Developer to switch back to the default branch
- [ ] **Given** the shared repository cannot be reached, or the main copy has no shared branch to update from
  - [ ] **When** the Developer starts any workflow step
    - [ ] **then** the step stops before any work and tells the Developer why and what to fix
- [ ] **Given** another workflow step is already bringing the main copy up to date
  - [ ] **When** the Developer starts a second workflow step
    - [ ] **then** the second step waits until that update is done, then starts on the updated main copy

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Should a step also bring an existing issue worktree up to date with the latest main? | Product Owner (separate story) |        |
| 2   | How does the parallel /yaawn-implement launch, which already updates the main copy, avoid doing it twice? | /yaawn-grill-design |        |
| 3   | How long does a waiting step wait for another step's update, and what happens if that update never finishes? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | The role that runs the workflow and felt the pain; the Product Owner benefits along the way |
| 2   | Goal | Every workflow step (refine, design, document, implement, verify) starts from the latest shared main branch without a manual pull | "Plan steps" meant the five workflow steps |
| 3   | Benefit | Plans and new issue worktrees are never built on old code | Evidenced by plans built on old code and worktrees branched from an old main |
| 4   | Solution | The step brings the main copy up to date automatically at its start, before any other work | A warning would still rely on the Developer remembering |
| 5   | Scope | Main copy only; an existing issue worktree is not brought up to date | Keeps the story small; updating a worktree is its own story |
| 6   | Unsafe update | Behind with uncommitted changes, diverged, no shared branch, or unreachable remote stops the step before any work with the main copy unchanged and says what to fix | Matches the parallel /yaawn-implement launch; nothing runs on stale code |
| 7   | Off branch | A main copy on a branch other than the default stops the step and asks to switch back | A worktree never branches from the wrong base |
| 8   | Concurrent steps | A step started while another step updates the main copy waits, then goes on | No manual restart needed |
| 9   | Feedback | Silent whenever the update succeeds or nothing is to pull; only a stop explains itself | Users are not interested in yaawn's inner workings |
| 10  | Value type | Customer | Makes yaawn less error-prone for the Developers who use it |
| 11  | Rollout flag | flag: no | Small and fails closed — it only adds a safe update at the start of each step, and any unsafe case stops the step without changing anything |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

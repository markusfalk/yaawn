<!-- Who and Why. Talk about this during Refinement. -->

As a Developer using the yaawn workflow, I want the metrics report to show what each issue's AI-assisted runs actually produced — and where the work waited — next to what they cost, so that I can tell whether AI-assisted work actually shortens delivery and lands as business value, and steer the backlog toward high-value work.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue that completed the workflow
  - [ ] **When** I open its entry in the metrics report
    - [ ] **then** I also see its linked pull request: how large the change was, how many review rounds and comments it drew, and whether the recorded verification passed
- [ ] **Given** a pull request that is still open
  - [ ] **When** I view the issue's metrics
    - [ ] **then** I see how long it has been waiting for review and merge
- [ ] **Given** an issue with recorded workflow runs
  - [ ] **When** I view the report
    - [ ] **then** I see the end-to-end timeline — issue created, each workflow step, PR opened/merged, issue closed — with each stage's duration
- [ ] **Given** a pull request that was merged and deployed (e.g. by a GitHub Actions deploy workflow)
  - [ ] **When** I view the issue's metrics
    - [ ] **then** the merge counts as the issue's outcome and the deployment as the production outcome, with their times shown
- [ ] **Given** a story whose value type was decided in refinement
  - [ ] **When** the plan is saved
    - [ ] **then** the issue carries a value-class label
- [ ] **Given** issues carrying value-class labels
  - [ ] **When** I view the report
    - [ ] **then** I see aggregated views: token cost per resolved issue, cycle time by value type, and the share of open backlog and of AI effort per value class
- [ ] **Given** issues of different work-item types
  - [ ] **When** I view aggregated metrics
    - [ ] **then** I see outcomes grouped by type
- [ ] **Given** an issue that is a spike (no PR), a prototype (never merged), or had failed/stopped runs
  - [ ] **When** I view its metrics
    - [ ] **then** the outcome shows as "no PR" / "not merged" / alongside the failed run — never a crash or a false number

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does the report learn that a PR was merged and deployed (recorded at verify time into the run log, GitHub Actions deploy runs, deployments API, releases), and how are those joined to the issue? | /yaawn-grill-design |  |
| 2 | How do run logs join to issues and PRs (issue number, branch, PR by head), and where are gh results cached so the report also works offline? | /yaawn-grill-design |  |
| 3 | What are the exact value-label names for the five value types and their lifecycle (created if missing)? | /yaawn-grill-design |  |
| 4 | Feature-flag activation after merge has no generic tracking mechanism — revisit when a convention exists. | Product Owner |  |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | persona | Developer | Role from the roles folder; serves the goal of developing with an AI agent without quality compromise |
| 2 | outcome unit | merged PR counts as resolved; deployments tracked additionally where GitHub records them | Feature-flag activation is untrackable generically — accepted limitation |
| 3 | surface | interactive yaawn metrics report only | No pipe/CI export; the report stays TTY-only |
| 4 | data timing | outcomes captured during the workflow steps and committed with the run log | The report also works offline; workflow steps call gh and need auth |
| 5 | value class source | value label applied at save time, created if missing | Structured and queryable, unlike parsing the issue body |
| 6 | scope | full scope in one story, no quick win | The 5-slice SPIDER split was assessed and declined by the user; reason in a comment |
| 7 | edge cases in scope | spikes (no PR), prototypes (never merged), failed/stopped runs | Out of scope: pre-metrics issues, multiple PRs per issue, offline degradation |
| 8 | permanent costs accepted | run-log schema evolves with backward-compatible reads; save step writes a label; TTY-only report; gh calls in workflow | Constraints the implementation must respect |
| 9 | value type | Future value | Improving the team's measurement practice |
| 10 | Rollout flag | flag: no | Low-risk, revertable — a revert restores old behavior |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

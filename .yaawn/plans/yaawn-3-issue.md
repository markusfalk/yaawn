# Issue #3: Overnight runs stream their progress back through the skill's shell

<!-- Who and Why. Talk about this during Refinement. -->

As a developer running an overnight plan execution, I want the skill to start a shell, run the run inside it, and have the run stream back everything it is doing — its own progress and the live output of every task it runs — so that my agent and I can both read the full progress at any time, without me asking.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I ask the skill to launch an overnight run
  - [ ] **When** the skill launches it
    - [ ] **then** the skill starts a shell and runs the run inside it — I don't have to open a terminal or start anything myself
- [ ] **Given** an overnight run is in progress
  - [ ] **When** the run and its tasks work
    - [ ] **then** everything is streamed back live as it happens: each target's state (pending, running, done, failed, skipped), how many of its steps are finished, and the live output of every task it runs — the issue itself in single mode, each parallel sub-issue in sub-issue mode
- [ ] **Given** an overnight run is streaming its progress
  - [ ] **When** I look at the shell the run is running in
    - [ ] **then** I can read the full progress as it happens — I never have to ask for it
- [ ] **Given** an overnight run is streaming its progress
  - [ ] **When** my agent reads the run's stream
    - [ ] **then** the agent sees the full current progress — every target's state, steps finished, and the tasks' latest output — so the agent always knows what the run is doing
- [ ] **Given** an overnight run is in progress
  - [ ] **When** I read the stream
    - [ ] **then** I can tell whether the run is still alive or has stopped — the stream shows the latest activity and when it happened
- [ ] **Given** an overnight run has finished or was interrupted
  - [ ] **When** I read the stream
    - [ ] **then** the stream shows the final state of every target, including when each started and finished, and the run's overall result
- [ ] **Given** an overnight run streams its progress back
  - [ ] **When** it streams
    - [ ] **then** streaming never starts, stops, or duplicates the run; never edits the issue or the plan; never commits or pushes; and stays on my machine — no progress information is sent to GitHub or anywhere else

<!--
  Implementation details, architecture decisions, API contracts, constraints,
  relevant files, and context for implementors or AI agents.
  Optional during refinement — fill during planning or work.
-->

## Tasks

- [ ] Check with [Definition of Done](.yaawn/yaawn-definition-of-done.md)

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
|     |          |        |           |

### LLM Plan

#### Definition of Done

- [ ] Check with [Definition of Done](.yaawn/yaawn-definition-of-done.md)


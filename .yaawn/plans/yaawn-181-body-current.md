<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want to choose Google Antigravity as the coding agent for yaawn's setup, overnight runs, and reviews, so that I can use yaawn in every repo without giving up the agent I prefer.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** the Antigravity CLI is installed and signed in
  - [ ] **When** I pick Antigravity as my coding agent during yaawn's setup
    - [ ] **then** the setup finishes and confirms Antigravity is ready to use
    - [ ] **then** Antigravity appears alongside the existing agents in the list of agents yaawn offers
- [ ] **Given** I pick Antigravity during setup without the tool installed or without being signed in
  - [ ] **When** setup checks whether Antigravity is ready
    - [ ] **then** the setup does not finish and tells me exactly what is missing
- [ ] **Given** I have picked Antigravity as my coding agent
  - [ ] **When** I start an overnight run on an issue
    - [ ] **then** the work happens in that issue's own workspace and the result summary is posted back to the issue, like with the other agents
  - [ ] **When** several issues run in parallel
    - [ ] **then** the parallel Antigravity sessions do not block or corrupt each other
  - [ ] **When** a run finishes
    - [ ] **then** the token usage of the Antigravity sessions appears in yaawn's metrics report
  - [ ] **When** a run is interrupted and later resumed
    - [ ] **then** the Antigravity session continues from where it stopped instead of starting over
  - [ ] **When** an Antigravity session is still running after an interruption
    - [ ] **then** yaawn's pre-flight check detects and lists it, like for the other agents
  - [ ] **When** a lane starts in a headless environment without Antigravity authentication
    - [ ] **then** the lane fails fast with a clear error instead of hanging
  - [ ] **When** Antigravity authentication expires mid-run
    - [ ] **then** that lane fails with a clear message that re-authentication is needed
  - [ ] **When** a Google AI plan quota cap would be hit by a run
    - [ ] **then** I am warned before the run starts
- [ ] **Given** I run yaawn's skills from inside Antigravity itself
  - [ ] **When** I install yaawn
    - [ ] **then** yaawn's instructions and skills are available to Antigravity without manual copying
- [ ] **Given** a visitor reads the project's documentation or website
  - [ ] **When** they look at the list of supported agents
    - [ ] **then** Antigravity is listed as experimental, not as fully supported
- [ ] **Given** a developer who never picks Antigravity
  - [ ] **When** they set up yaawn or run overnight work
    - [ ] **then** everything behaves exactly as before

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Which agy flag-level claims hold on the installed binary (version flag, output-format usage parsing, symlink discovery, ps detection, resume, parallel-lane concurrency) | /yaawn-design |        |
| 2 | Which documentation surfaces name Antigravity as experimental without advertising full support | /yaawn-design |        |
| 3 | Minimum agy version to require in setup given the documented version churn | /yaawn-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Developer | Serves the Developer role's goal of developing software with an AI agent without quality compromise |
| 2 | Story text | As a Developer, I want to choose Google Antigravity as the coding agent for yaawn's setup, overnight runs, and reviews, so that I can use yaawn in every repo without giving up the agent I prefer | Demand-driven; without native support, Developers who prefer Antigravity run it by hand outside yaawn or skip yaawn entirely |
| 3 | Scope | Full agent in one story (setup choice, skills/instructions discovery, overnight headless lanes) | Same shape as Codex #134; no split |
| 4 | Rollout status | Experimental, visible in docs only | Ship and collect user reports per the research verdict; never advertised as fully supported, consistent with #180's principle |
| 5 | Edge cases | All unhappy paths in scope | Fail-fast on missing auth, clear failure on expired auth, quota warning, parallel-lane safety, leftover-process detection, resume after interruption |
| 6 | Cut list | Nothing cut | /yaawn-design does not reopen scope |
| 7 | Value type | Market | Appeals to Developers who prefer Antigravity and distinguishes yaawn from competing workflow tools |
| 8 | Relation to #180 | No dependency | Copilot removal is independent; the agent-list criterion holds regardless of which agents are listed |
| 9 | Rollout flag | flag: no | Additive change, no old path, so no flag and no cleanup follow-up |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

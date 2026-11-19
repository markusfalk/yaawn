<!-- Who and Why. Talk about this during Refinement. -->

As a Developer setting up yaawn in my project, I want to choose the agent, model, and thinking effort for each stage of the overnight run, grouped by stage, so that every stage runs with the tool best suited to it — without being locked to one agent's models.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I am running the yaawn setup in my project
  - [ ] **When** I reach the overnight configuration
    - [ ] **then** I see one group per stage of the overnight run, in the order implement, summarize, review, fix, verify
    - [ ] **then** in each group I choose the agent first, then a model of that agent, and the thinking effort only when that agent accepts one
    - [ ] **then** each group offers only the agents linked for the project
    - [ ] **then** the groups are prefilled with the saved choices when I re-run setup, and empty when nothing is saved yet
- [ ] **Given** I chose a different agent and model for the review stage than for the implement stage
  - [ ] **When** I complete the setup
    - [ ] **then** each stage's agent, model, and effort are saved per stage
    - [ ] **then** whenever a stage runs — in the overnight run or as a manual single-step run — that stage runs with its saved agent, model, and effort
- [ ] **Given** a stage has no agent saved
  - [ ] **When** a run starts
    - [ ] **then** the run stops with a clear message telling me to re-run the setup
- [ ] **Given** a stage's chosen agent is not authenticated
  - [ ] **When** the run reaches that stage
    - [ ] **then** the run stops before that stage with an error naming the stage and the agent
- [ ] **Given** an overnight run finished with stages on different agents
  - [ ] **When** I look at the run's metrics
    - [ ] **then** the metrics record which agent ran each stage
- [ ] **Given** I am in the setup
  - [ ] **When** I look at the configuration sections
    - [ ] **then** there is no single overnight-agent section anymore, and the step-1 agents linking is unchanged

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does the overnight runtime map each stage's saved agent and model to that agent's CLI invocation? | /yaawn-grill-design |        |
| 2   | What is the settings schema for per-stage agent, model, and effort, and how are old keys dropped on write? | /yaawn-grill-design |        |
| 3   | How do the pre-flight checks (leftover sessions, authentication) span multiple agents in one run? | /yaawn-grill-design |        |
| 4   | How does the wizard configuration express the per-stage groups? | /yaawn-grill-design |        |
| 5   | How do the run metrics store and render the agent per stage? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | The role that sets up yaawn and runs overnight runs (`.yaawn/roles/developer.role.md`). |
| 2   | Problem validity | Real: with one chosen agent, other agents' models cannot be used for a stage; today the review is run manually outside the run | Recurring pain on every overnight run. |
| 3   | Need vs solution | Need: best model per stage from any agent; the per-stage agent is the means | Confirmed in the open grill. |
| 4   | Setup shape | One group per stage in the order implement, summarize, review, fix, verify; per group: agent first, then a model of that agent; effort picker only when that agent accepts one | Grouped by stage, as requested. |
| 5   | Offered agents | Only the agents linked for the project (step-1 multiselect) | The run must be able to start the chosen agent. |
| 6   | Single overnight-agent section | Removed from setup; the step-1 agents linking stays untouched | Redundant once every stage picks its own agent. |
| 7   | Set-all shortcut and prefill | No set-all shortcut; on re-run the groups prefill from saved choices, empty when nothing is saved | Every stage is picked explicitly. |
| 8   | Runtime scope | Every stage run — overnight and manual single-step — uses its stage's agent, model, and effort | One configuration, no surprises. |
| 9   | Missing stage config at runtime | Fail closed: the run stops with a hint to re-run setup | An unattended run must not silently use the wrong agent. |
| 10  | Unauthenticated stage agent | Stop before that stage with an error naming the stage and the agent | No silent substitution. |
| 11  | Old settings files | Old keys are dropped on the next save; no migration | Settled by accepted ADR yaawn-0003 (no compatibility or migration until 1.0.0); the ADR was not reversed. |
| 12  | Metrics | The run metrics record the agent per stage | In scope for this story. |
| 13  | Value type | Efficiency | Removes the manual review babysitting. |
| 14  | Split | Declined — kept as one story | The runtime schema and the wizard UI build together anyway. |
| 15  | Rollout flag | flag: no | Pre-1.0 package; re-running setup recovers a broken config. |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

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

#### From one agent for the whole run to one agent per stage

Today the setup asks for a single overnight agent, and every stage of a run starts that same agent. After this change, the settings file `.yaawn/yaawn-settings.json` stores an `agents` map next to the existing `models` and `effort` maps — one entry per stage: implement, summarize, review, fix, verify. The old top-level `agent` key is dropped the next time the settings are saved. At run time, a new lookup called `sessionAgent(kind)` reads the saved agent for the stage about to start, checks it against the fixed list of known agent names, and passes it to the per-stage session description that already carries that stage's model and effort. Each stage's command line is therefore built from its own three saved values, and the run-wide `--agent` flag is gone — passing it stops the run with a hint to re-run the setup.

#### The setup wizard writes the per-stage choices

The wizard replaces its single overnight-agent picker with a new `stage-choices` section: one group per stage, in the order implement, summarize, review, fix, verify. In each group you pick the agent first — only agents linked for the project in step 1 are offered — then a model of that agent, then the thinking effort, which appears only when that agent accepts one. Re-running the setup prefills the groups from the saved choices; when nothing is saved yet, they start empty. Saving goes through the settings writer that only accepts known keys — the same writer that drops the old `agent` key.

#### The pieces and how they connect

```mermaid
flowchart LR
    subgraph cli["Installer and CLI"]
        wizard["Setup wizard<br/>stage-choices groups"]
        readers["Metrics readers<br/>log-reader and issue-details"]
    end
    subgraph payload["Agent payload (yaawn-implement scripts)"]
        resolve["Per-stage agent lookup<br/>sessionAgent(kind)"]
        run["Run orchestration<br/>overnight, parallel, single-step"]
    end
    wizard -->|"writes"| settings[".yaawn/yaawn-settings.json<br/>agents, models, effort per stage"]
    settings -->|"reads per stage"| resolve
    resolve --> run
    run -->|"writes"| log["Metrics log, JSONL<br/>agent on each session entry"]
    log -->|"reads"| readers
```

#### A run checks before it trusts

A run never guesses which agent to use: before anything starts it checks that all five stages have a saved agent, and before each stage it checks that the stage's agent is authenticated. Either check can stop the run with a clear message.

```mermaid
flowchart TD
    start["Run starts<br/>overnight or single-step"] --> complete{"All five stages<br/>have a saved agent?"}
    complete -->|"no"| stopSetup["Stop: re-run the setup"]
    complete -->|"yes"| stage["A stage starts"]
    stage --> auth{"That stage's agent<br/>is authenticated?"}
    auth -->|"no"| stopStage["Stop before the stage:<br/>error names stage and agent"]
    auth -->|"yes"| runStage["Run the stage with its<br/>saved agent, model, effort"]
    runStage --> record["Record the agent on<br/>the session's metrics entry"]
    record --> more{"More stages?"}
    more -->|"yes"| stage
    more -->|"no"| done["Run finished"]
```

#### Metrics remember which agent ran each stage

Each session entry in the run's metrics log (a JSONL file, one entry per line) gains the agent that ran it; the stage is already encoded in the session label. Older log lines without the field read as unknown. The issue details view renders the agent per stage, and the lane-level agent stays, now meaning the implement stage's agent.

#### How it is verified

Every slice ships with its own tests: agent resolution through to the built command line, the run-start and per-stage guards, the wizard groups and the settings writer, and the metrics parsing and rendering. Afterwards the `.yaawn/` payload copy is re-synced from `packages/workflow/agents/`, and one manual single-step run smoke-checks that each stage starts with its saved agent.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does the overnight runtime map each stage's saved agent and model to that agent's CLI invocation? | /yaawn-grill-design | `sessionAgent(kind)` reads `settings.agents[kind]` (allow-list validated) where `sessionModel`/`sessionEffort` already read per-stage settings; each `SessionSpec` carries its own stage agent; `agentCli` is unchanged per session; the run-wide `--agent` is removed |
| 2   | What is the settings schema for per-stage agent, model, and effort, and how are old keys dropped on write? | /yaawn-grill-design | `agents: { implement?, summarize?, review?, fix?, verify? }` beside the existing `models`/`effort` maps in `.yaawn/yaawn-settings.json`; the old top-level `agent` key is dropped on the next write by the existing allow-list in both settings readers (ADR installer/yaawn-0003) |
| 3   | How do the pre-flight checks (leftover sessions, authentication) span multiple agents in one run? | /yaawn-grill-design | Completeness of the per-stage map is checked at run start (fail closed with a re-run-setup hint); each stage start runs the existing `agentToolFailure` for that stage's agent and stops before the stage naming stage and agent; the leftover-session scan already spans all agent binaries and is unchanged |
| 4   | How does the wizard configuration express the per-stage groups? | /yaawn-grill-design | A new `stage-choices` section kind in `config/wizard.json` renders one group per stage (agent first, then that agent's models, then effort only when the agent accepts one), narrowed to the linked agents and prefilled from saved choices; the old single-select `agent` section is removed |
| 5   | How do the run metrics store and render the agent per stage? | /yaawn-grill-design | Each `RunMetric.sessions[]` entry gains the agent that ran it (session labels already encode the stage); the lane-level `agent` stays for the existing log-reader; issue details render the agent per stage from the session entries |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | `flag: no` recorded in /yaawn-refine: pre-1.0 package; re-running setup recovers a broken config; rollback is a revert plus a re-run of setup |
| 2   | Domain access | The settings file and the metrics JSONL are the only cross-domain interfaces: installer domain (`packages/workflow/cli/src/config`, `cli/src/wizard`, `packages/workflow/config`) writes `.yaawn/yaawn-settings.json` via the allow-listed writer; the workflow payload (`packages/workflow/agents/skills/yaawn-implement/scripts`) reads it at runtime and writes the metrics log; `cli/src/metrics` reads the log | Matches today's split; the two settings readers keep mirrored stage-key allow-lists, as they already do for `agent`/`models`/`effort` |
| 3   | Settings schema | `agents: { implement?, summarize?, review?, fix?, verify? }` beside `models`/`effort`; old top-level `agent` dropped on next write | Mirrors the existing per-stage `models`/`effort`; ADR installer/yaawn-0003 allows dropping old keys pre-1.0 |
| 4   | Runtime mapping | `sessionAgent(kind)` from `settings.agents[kind]`; per-stage `SessionSpec.agent`; run-wide `--agent` removed (still errors with a hint to re-run setup, per ADR installer/yaawn-0001) | Same seam as `sessionModel`/`sessionEffort`; one resolution path, no second source of truth |
| 5   | Setup shape | One group per stage in the order implement, summarize, review, fix, verify; per group: agent first, then a model of that agent, effort only when that agent accepts one (from issue) | Grouped by stage, as requested |
| 6   | Offered agents | Only the agents linked for the project in step 1 (from issue) | The run must be able to start the chosen agent |
| 7   | Wizard | New `stage-choices` section kind; the single overnight-agent section is removed and step-1 linking stays untouched; groups prefill from saved choices and are empty when nothing is saved; no set-all shortcut (from issue) | Redundant once every stage picks its own agent; every stage is picked explicitly |
| 8   | Missing stage config at runtime | Fail closed at run start with a clear hint to re-run the setup (from issue) | An unattended run must not silently use the wrong agent |
| 9   | Unauthenticated stage agent | Stop before that stage with an error naming the stage and the agent (from issue) | No silent substitution; preflight reads the map in the main copy for early failure, as today |
| 10  | Metrics | `agent` on each `RunMetric.sessions[]` entry; lane-level `agent` stays as the implement stage's agent; issue details render the agent per stage (from issue) | Session labels already encode the stage, so per-session agent is the minimal change |
| 11  | Old settings files | Old keys are dropped on the next save; no migration (from issue) | Settled by accepted ADR installer/yaawn-0003 (no compatibility or migration until 1.0.0) |
| 12  | Runtime scope | Every stage run — overnight and manual single-step — uses its stage's saved agent, model, and effort (from issue) | One configuration, no surprises |
| 13  | Security | Per-stage agent values read from settings are validated against the fixed `agentNames` allow-list; the binary is only ever spawned as an argument array without a shell; unknown keys dropped on write | OWASP A02/A05: settings stay fail-closed, no path from file text to the executed binary |
| 14  | Value type | Efficiency (from issue) | Removes the manual review babysitting |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/config/wizard.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/cli/src/wizard/build.ts`
- `packages/workflow/cli/src/wizard/section.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/wizard/wizard.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/wizard/prompts.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/cli/install.ts`
- `packages/workflow/cli/src/metrics/log-reader.ts`
- `packages/workflow/cli/src/metrics/issue-details.ts`
- `packages/workflow/cli/src/metrics/issue-details-render.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`

### LLM Plan

1. **[workflow payload — vertical slice]** Per-stage agent resolution end to end in the payload: add the `agents` stage map to the runtime settings read in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` (mirroring `models`), add `sessionAgent(kind)` validated against the `agentNames` allow-list, and set each `SessionSpec.agent` per stage in `session-specs.ts` so `agentCli` builds every stage's invocation from its own saved agent; add the same `agents` stage keys to the installer allow-list in `packages/workflow/cli/src/config/agents.ts` so the writer accepts them. Prove the happy path with one green test at the `agent.ts`/`session-specs.ts` boundary in `agent.test.ts`: a settings file with different agents per stage resolves each stage to its own agent through to `agentCli`.
2. **[workflow payload — run plumbing]** Remove the run-wide `--agent` from `overnight.ts`, `parallel.ts`, and `preflight.ts` (the flag stays accepted but errors with a hint to re-run setup, per ADR installer/yaawn-0001); in `target-run.ts` validate at run start that all five stages have a saved agent and fail closed with the re-run-setup hint otherwise; at each stage start run the existing `agentToolFailure` for that stage's agent and stop before the stage with an error naming the stage and the agent. Cover with `target-run.test.ts`, `preflight.test.ts`, `overnight.test.ts`, `parallel.test.ts`.
3. **[cli wizard]** Replace the single-select `agent` section in `packages/workflow/config/wizard.json` with one `stage-choices` section; implement the kind in `cli/src/config/wizard.ts` and `cli/src/wizard/` (`build.ts`, `section.ts`, `prompts.ts`, `wizard.ts`): one group per stage in the order implement, summarize, review, fix, verify; agent first with options narrowed to the linked agents, then that agent's models, then effort only when the agent is in `EFFORT_AGENTS`; prefill from saved `agents`/`models`/`effort`, empty when nothing is saved; save the per-stage map in `cli/src/cli/install.ts` via the allow-listed writer so the old top-level `agent` key is dropped on write. Cover with the wizard and config suites (`section.test.ts`, `prompts.test.ts`, `wizard.test.ts`, `config.test.ts`).
4. **[metrics]** Add `agent` to each `RunMetric.sessions[]` entry in `metrics.ts`; parse it in `cli/src/metrics/log-reader.ts` (old lines without the field read as unknown); render the agent per stage in `issue-details.ts` and `issue-details-render.ts`. Cover with `metrics.test.ts` and `cli/src/metrics/index.test.ts`.
5. **[payload sync + smoke]** Run `npm run sync:self` so the `.yaawn/` payload copy matches `packages/workflow/agents/` (guarded by `scripts/sync-self.test.ts`), then one manual single-step run (`overnight.ts lane <issue>`) as a smoke check that each stage starts with its saved agent.

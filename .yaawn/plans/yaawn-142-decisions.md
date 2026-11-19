# Decisions: #142 — Choose agent, model, and effort per overnight stage in setup

## Decisions

- Persona: Developer — The role that sets up yaawn and runs overnight runs (`.yaawn/roles/developer.role.md`) (from issue)
- Problem validity: Real: with one chosen agent, other agents' models cannot be used for a stage; today the review is run manually outside the run — Recurring pain on every overnight run. (from issue)
- Need vs solution: Need: best model per stage from any agent; the per-stage agent is the means — Confirmed in the open grill. (from issue)
- Setup shape: One group per stage in the order implement, summarize, review, fix, verify; per group: agent first, then a model of that agent; effort picker only when that agent accepts one — Grouped by stage, as requested. (from issue)
- Offered agents: Only the agents linked for the project (step-1 multiselect) — The run must be able to start the chosen agent. (from issue)
- Single overnight-agent section: Removed from setup; the step-1 agents linking stays untouched — Redundant once every stage picks its own agent. (from issue)
- Set-all shortcut and prefill: No set-all shortcut; on re-run the groups prefill from saved choices, empty when nothing is saved — Every stage is picked explicitly. (from issue)
- Runtime scope: Every stage run — overnight and manual single-step — uses its stage's agent, model, and effort — One configuration, no surprises. (from issue)
- Missing stage config at runtime: Fail closed: the run stops with a hint to re-run setup — An unattended run must not silently use the wrong agent. (from issue)
- Unauthenticated stage agent: Stop before that stage with an error naming the stage and the agent — No silent substitution. (from issue)
- Old settings files: Old keys are dropped on the next save; no migration — Settled by accepted ADR yaawn-0003 (no compatibility or migration until 1.0.0); the ADR was not reversed. (from issue)
- Metrics: The run metrics record the agent per stage — In scope for this story. (from issue)
- Value type: Efficiency — Removes the manual review babysitting. (from issue)
- Split: Declined — kept as one story — The runtime schema and the wizard UI build together anyway. (from issue)
- Rollout flag: flag: no — Pre-1.0 package; re-running setup recovers a broken config. (from issue)

## Questions

- How does the overnight runtime map each stage's saved agent and model to that agent's CLI invocation? — owner: /yaawn-grill-design (from issue)
- What is the settings schema for per-stage agent, model, and effort, and how are old keys dropped on write? — owner: /yaawn-grill-design (from issue)
- How do the pre-flight checks (leftover sessions, authentication) span multiple agents in one run? — owner: /yaawn-grill-design (from issue)
- How does the wizard configuration express the per-stage groups? — owner: /yaawn-grill-design (from issue)
- How do the run metrics store and render the agent per stage? — owner: /yaawn-grill-design (from issue)

## Decisions

- Rollout strategy: ship directly — flag: no recorded in /yaawn-refine: pre-1.0 package; re-running setup recovers a broken config. No runtime switch-off; rollback is a revert plus re-run of setup.
- Seam exploration: n/a — rollout strategy is ship directly and uses no flag
## Facts: Domain
- cli/src layout (packages/workflow/cli/src): cli/ = entry (args.ts parses --agent; run.ts Dispatcher install/uninstall/metrics; install.ts Installer builds wizard via build.ts, then linkAndSave writes config.saveAgent/saveModels/saveEffort/saveVerificationOpensPullRequest); config/ = package config (settings.ts settings.json schema; wizard.ts decodes config/wizard.json sections + kinds, AGENT_SECTION_ID="agent"; agents.ts agent allow-list + consumer-settings read/write; model-defaults.ts/effort-defaults.ts + EFFORT_AGENTS=copilot,claude,codex — vibe takes no effort; config.ts Config: agentSettingsPath=projectRoot/.yaawn/<settingsFileName>); wizard/ = build.ts (buildWizard, prefill), section.ts (Section with models/effort state, chosenModels/chosenEffort), prompts.ts (runWizard asks sections in order, interleaves models+effort per stage), wizard.ts (agentSection/selectAgent/narrow/applySelectedAgent/isSkipped, result()→{agent,repoAgents,models,effort}); link/ = per-agent links + linkedAgents(); metrics/ = log-reader.ts parses .yaawn/metrics/runs/yaawn-<n>.jsonl (LoggedRun has agent), issue-details.ts groups sessions into stages, issue-details-render.ts renders "Agents:"; sync/, display/ = payload install + renderer.
- Wizard: packages/workflow/config/wizard.json drives sections; kinds: text-list, multiselect, single-select, projects-list, roles-list, agents-multiselect, models-list, effort-list (singleton kinds). Current single "Overnight Agent" section id "agent" (single-select) is consumed via AGENT_SECTION_ID in config/wizard.ts, wizard/wizard.ts (agentSection/selectedAgent/narrow to repoAgents), wizard/build.ts previousSelections (requestedAgent→linked→previous→default), cli/install.ts (choice.agent→config.saveAgent; fallback). models-list/effort-list already ask per stage (MODEL_STAGES=implement,summarize,review,fix,verify), interleaved per stage in prompts.ts askModelsWithEffort; effort-list skipped when chosen agent is not isEffortAgent (vibe); prefill on re-run from previousModels/previousEffort + defaults of the chosen agent (yaawn-model-defaults.json / yaawn-effort-defaults.json in agents/lib, decoded by config/model-defaults.ts, effort-defaults.ts).
- Settings file: consumer project's .yaawn/yaawn-settings.json (settingsFileName in config/settings.json). config/agents.ts allow-lists keys agent, verificationOpensPullRequest, contextLimitTokens, models{stage:model}, effort{stage:{default,models{model:effort}}}; readProjectSettings drops non-allow-listed values, updateProjectSettings read-modify-write drops any unknown/old key on next write, atomic tmp+rename. Today the overnight agent is the single top-level "agent" key; models/effort are already per stage.
- Runtime orchestrator lives in the agent payload, not cli/src: packages/workflow/agents/skills/yaawn-implement/scripts/. overnight.ts (entry: questions|preflight|run|lane, --agent parsed by agentArguments); stages.ts STAGES=[implement,summarize,review,fix,verify] + stage markers; parallel.ts runMany spawns `overnight.ts lane <issue> --agent <name>` per lane; target-run.ts runTarget runs implement→summarize→review→fix(if findings)→verify, runWithAgent fails closed on bad choice, SessionHandle carries ONE agent; session-specs.ts builds SessionSpec{agent,kind,...} per stage (implementSession/summarizeSession/reviewSession/fixSession/verifyFixSession).
- Agent invocation: agent.ts is the abstraction — agentCli(agent, session) returns binary+args: copilot `-p … --model M --effort E --yolo --share <transcript> --usage-output-file --session-id`; claude `-p --model --effort --dangerously-skip-permissions --output-format stream-json --verbose`; vibe `-p --trust --auto-approve …` + env VIBE_ACTIVE_MODEL (no effort flag); codex `exec --cd <worktree> -c approval_policy="never" -m M -c model_reasoning_effort=E -` (prompt on stdin). sessionModel(agent,kind)=settings.models[kind] ?? model-defaults[agent][kind]; sessionEffort=settings.effort[kind].models[model] ?? effort[kind].default ?? effort-defaults[agent][kind] (no vibe entry); both read from the worktree's settings file at every session start (settingsPath from lib/yaawn-paths.ts, raw JSON re-parsed — separate from cli config/agents.ts reader). Auth: agentToolFailure = `which <agent>` + codex ~/.codex/auth.json readable + claude ≥2.1.211 version probe; sessions.ts startSession spawns agentCli command (no shell, process group).
- Pre-flight: preflight.ts checkedLanes/preflightMany — toolFailures (gh auth status, agentToolFailure(choice), keep-awake tool, git worktree), bare-layout, main-copy state, other active runs, cross-lane conflicts, leftover-sessions.ts (scans lane worktrees for processes named in agentNames, asks stop/refuse); agent read in MAIN copy and passed to each lane as --agent because worktrees branch from HEAD. Manual single-step = `overnight.ts lane <issue> [--agent]` run by hand (same runWithAgent path); step-usage.ts separately logs StepMetric (refine/design/document/verify) with the detected agent of the developer's own session.
- Metrics: scripts/metrics.ts appendIssueRunMetric/appendRunMetric append one JSONL line to .yaawn/metrics/runs/yaawn-<issue>.jsonl in the lane worktree (O_NOFOLLOW, one write). RunMetric today: timestamp, issue, step:"implement", state, stage?, agent (ONE agent per lane line), debug, prototype, worktree, branch, durationMs?, sessions[] ({session label, usage, peakContext, durationMs}) — no per-session/per-stage agent yet. LaneMetric{issue,state,agent,sessions} written to .yaawn/plans/yaawn-<n>-overnight-metrics.json (writeLaneMetric), parent appends via lane-metric.ts/metrics-commit.ts. CLI report: metrics/log-reader.ts (agent field parsed per run), issue-details.ts merges implement sessions into stages by label (names.ts), issue-details-render.ts shows distinct "Agents:" per issue.
- Cross-domain seams: cli/config writes .yaawn/yaawn-settings.json (allow-list, old keys dropped) ← read at runtime by agents/.../agent.ts readSettings/sessionModel/sessionEffort (own inline allow-list, keyed by stage for models/effort, single "agent" for the agent); wizard.json/agent section → install.ts → saveAgent; preflight (main copy) → --agent flag → lane → SessionHandle.agent → agentCli; lane metrics file → parent → .yaawn/metrics/runs log → cli metrics report. config/ + agents/ payload are synced into the project's .yaawn by sync/.
<!-- end Domain -->

## Decisions

- Settings schema: `agents: { implement?, summarize?, review?, fix?, verify? }` alongside existing per-stage `models`/`effort` in .yaawn/yaawn-settings.json; old top-level `agent` key is dropped on the next write by the existing allow-list — mirrors models/effort; ADR yaawn-0003 yaawn-0003 allows dropping old keys pre-1.0 without migration. Both settings readers (cli config/agents.ts, runtime agent.ts) get the same stage keys.
- Domain ownership: installer domain (cli/src/config + cli/src/wizard) owns writing the settings file via its allow-listed writer; workflow payload (agents/skills/yaawn-implement/scripts) owns runtime reads, per-stage spawning, pre-flight, and metrics writes; the settings JSON and the metrics JSONL are the only cross-domain interfaces; the two settings readers keep mirrored stage-key allow-lists as they do today for agent/models/effort.
- Security (A02/A05): per-stage agent values read from the settings file are validated against the fixed agent allow-list (agentNames) before use, the binary is only ever spawned as an argument array without a shell, and unknown/old keys are dropped on write — settings stay fail-closed with no path from file text to the executed binary.

## Decisions

- Runtime mapping: sessionAgent(kind) reads settings.agents[kind] (allow-list validated) where sessionModel/sessionEffort already read per-stage settings; each session builder sets its own SessionSpec.agent; agentCli is unchanged per session; the run-wide --agent flag and SessionHandle's single agent are removed from the lane/preflight plumbing; run start validates all five stages have a saved agent and fails closed with a re-run-setup hint (decision 9).
- Pre-flight across agents: completeness of the per-stage map is checked at run start (fail closed, re-run-setup hint); each stage start runs the existing agentToolFailure for that stage's agent and stops before the stage naming stage and agent (matches the AC); leftover-session scan already spans all agent binaries and is unchanged; preflight reads the map in the main copy for early failure, as today for the single agent.

## Decisions

- Wizard groups: one new section kind (stage-choices) in config/wizard.json renders one group per stage in the order implement, summarize, review, fix, verify; per group: agent single-select first (options narrowed to the agents linked in the step-1 agents-multiselect), then that agent's models-list, then effort-list only when the agent accepts one (EFFORT_AGENTS); prefill on re-run from saved agents/models/effort, empty when nothing is saved; the old single-select "agent" section (AGENT_SECTION_ID) is removed (decision 6).
- Metrics per stage: each RunMetric.sessions[] entry gains the agent that ran it (the session label already encodes the stage); the lane-level agent field stays as the implement stage's agent for the existing log-reader; issue-details renders the agent per stage from session entries; log-reader parses the new field, old lines without it read as unknown.

## Decisions

- Scope: covered by the (from issue) decisions — every design part traces to an acceptance criterion, nothing extra (bulk)
- Approach: no new abstraction — the per-stage agent rides the same seam as models/effort (settings map + allow-list + per-session resolution); agentCli, preflight and the leftover scan keep their shape (bulk)
- --agent flag: the run-wide --agent on lane/preflight is removed; the flag stays accepted but errors with a hint to re-run setup, per accepted ADR installer yaawn-0001 (removed flags keep erroring with a hint) (bulk)
- Verification: unit tests at each changed public boundary (agent.ts sessionAgent/readSettings, session-specs, preflight, metrics writer + log-reader, cli wizard/config) plus one manual single-step run as smoke (bulk)

## Questions

- How does the overnight runtime map each stage's saved agent and model to that agent's CLI invocation? — owner: /yaawn-grill-design — answer: sessionAgent(kind) from settings.agents[kind], per-stage SessionSpec.agent, agentCli unchanged per session; --agent removed
- What is the settings schema for per-stage agent, model, and effort, and how are old keys dropped on write? — owner: /yaawn-grill-design — answer: agents{stage} map beside models/effort; old top-level agent key dropped on next write by the allow-list (ADR yaawn-0003)
- How do the pre-flight checks (leftover sessions, authentication) span multiple agents in one run? — owner: /yaawn-grill-design — answer: completeness at run start, agentToolFailure per stage at stage start naming stage+agent; leftover scan unchanged
- How does the wizard configuration express the per-stage groups? — owner: /yaawn-grill-design — answer: new stage-choices section kind, one group per stage (agent → model → effort-if-accepted), narrowed to linked agents, prefilled from saved choices
- How do the run metrics store and render the agent per stage? — owner: /yaawn-grill-design — answer: agent on each RunMetric.sessions[] entry; lane-level agent stays; issue-details renders per stage from sessions

## Decisions

- Test files: payload suites `agent.test.ts`, `session-specs` via `agent.test.ts`, `target-run.test.ts`, `preflight.test.ts`, `overnight.test.ts`, `parallel.test.ts`, `metrics.test.ts`; cli suites `config/config.test.ts`, `wizard/section.test.ts`, `wizard/prompts.test.ts`, `wizard/wizard.test.ts`, `metrics/index.test.ts` — extended per the verification decision

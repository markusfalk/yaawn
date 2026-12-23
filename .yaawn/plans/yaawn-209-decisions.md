# Decisions: #209 — Vibe sessions ignore the configured thinking effort

## Decisions

- Summary: One problem, names the affected developer — Plain words, no solution or suspected cause (from issue)
- Steps to reproduce: Four numbered user actions ending at the launch command — Reproduces every time (from issue)
- Current behavior: Launch command names the model but not the effort — Only observed evidence; unverified stage-tag claim dropped (from issue)
- Expected behavior: Launch command carries the resolved effort with the same defaults as other agents — Observable behavior, not a fix (from issue)
- Scope: Overnight runs only, Vibe-specific — Other agents apply their configured effort (from issue)
- Affected versions: All Vibe versions with thinking-level support — Reporter's testing (from issue)
- Unsupported Vibe versions: Default effort passed like for other agents — Product owner decision; never silently dropped (from issue)
- Terminology: "Launch command" throughout — The reporter's word for the observed evidence (from issue)
- Environment: Vibe 3.1.5, yaawn latest, macOS — Known bullets filled, unknowns left empty (from issue)
- Logs: Section left empty — No logs provided, none invented (from issue)
- Rollout flag: flag: no — The ignored setting is simply wrong behavior; no legitimate old behavior to keep switchable; rollback means a revert (from issue)

## Questions

- The fix adds Vibe thinking-effort support that never existed before (new functionality) — confirm the fix scope during design — owner: /yaawn-grill-design (from issue)
- The suggested-fix comment proposes a clear error or fallback for older Vibe versions, while the settled decision passes the default effort — which behavior wins for versions without thinking support? — owner: /yaawn-grill-design (from issue)
- Which exact yaawn version reproduces the bug ("latest" is not pinned)? — owner: product owner (from issue)

## Decisions

- Rollout strategy: ship directly — flag: no recorded in /yaawn-refine: the ignored setting is simply wrong behavior; no legitimate old behavior to keep switchable; rollback means a revert (from issue)
- Seam exploration: n/a — ship directly uses no flag

## Facts: Domain

Bounded contexts (owning module — source paths; .yaawn/ copies are generated, edit targets live under packages/workflow/agents/**):
- Overnight orchestration: packages/workflow/agents/skills/yaawn-implement/SKILL.md + scripts/overnight.ts, scripts/parallel.ts (watchStages), scripts/lanes.ts, scripts/target-run.ts
- Command construction + runtime effort/model resolution: packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts — agentCli:779, agentCommands:752, claudeArgs:624, vibeArgs:642, codexArgs:674 + codexEffort:661, antigravityArgs:734 + antigravityEffortArgs:713, sessionModel:435, sessionEffort:476, configuredEffortIn:439, effortFrom:461, takesEffort:489, tagEffort:496, agentTag:516, sessionAgent:565, readStageAgents:589; spawn site scripts/sessions.ts startSession:118-137; specs scripts/session-specs.ts (SessionSpec carries agent/kind/promptPath/usagePath, NO model/effort)
- Installer-side settings/defaults: packages/workflow/cli/src/config/effort-defaults.ts (EFFORT_AGENTS:17, decodeEffortDefaults), cli/src/config/model-defaults.ts, cli/src/config/agents.ts (AGENT_VIBE:20, SETTING_EFFORT:131, StageEffort:173, EffortSetting:180, readEffortSetting:236, writeEffortSetting:632, MODEL_STAGES:156), cli/src/config/config.ts, cli/src/wizard/section.ts (asksEffort:375-378 gated by isEffortAgent)
- Defaults data (payload source of truth): packages/workflow/agents/lib/yaawn-effort-defaults.json (keys claude/codex/antigravity only — NO vibe), lib/yaawn-model-defaults.json (includes vibe), lib/yaawn-agents.json + yaawn-agents.ts (registry [claude,vibe,codex,antigravity])
- Stage reporting: scripts/stages.ts (STAGES:8, stageMarker:33, withAgentTag:97, fix line :333), scripts/parallel.ts:175-179 (agentTag -> progress line), scripts/stage-progress.ts, scripts/stage-overview.ts (stageRows:232/stageTable:293; Agent cell fed by scripts/metrics.ts LaneSession.agent:55-63 — plain names, no effort), scripts/lane-metric.ts
- Payload sync into generated .yaawn/ copies: packages/workflow/cli/src/sync/*, scripts/sync-self.mjs; docs surface: index.html (packages/workflow/shipped-surfaces.test.ts)

Effort resolution today (other agents), end to end:
yaawn-effort-defaults.json (per agent x stage) -> decodeEffortDefaults (strict over EFFORT_AGENTS x MODEL_STAGES) -> settings override .yaawn/yaawn-settings.json effort (stage default + per-model; wizard asks only when isEffortAgent) -> agent.ts: configuredEffortIn:439 (effort.<kind>.models.<model> ?? .default) -> effortFrom:461 (?? defaultIn(effortDefaultsUrl)) -> sessionEffort:476 (re-read at every session start) -> args: claude --effort (claudeArgs:630), codex -c model_reasoning_effort= (codexArgs:686), agy --effort only when slug names none (antigravityEffortArgs:713-715) -> agentCli:779 -> spawn (sessions.ts:126-137). Models analog via sessionModel:435 + yaawn-model-defaults.json (includes vibe; vibe model passes as env VIBE_ACTIVE_MODEL, agent.ts:762, Vibe has no --model flag :640).

Where exactly the effort is dropped for Vibe:
- agents/lib/yaawn-effort-defaults.json has no vibe key; cli/src/config/effort-defaults.ts:17 excludes vibe; agent.ts:65 "Vibe has no entry: it takes no thinking effort per session"
- takesEffort:489 -> tagEffort:496-505 returns [] -> agentTag:516-526 emits [vibe / <model>] with no effort segment
- vibeArgs:642-656 = [-p, prompt, --trust, --auto-approve, --disabled-tools, ask_user_question, --output, streaming, --output-dir, usagePath] — no effort flag; agentCommands.vibe:759-763 sets only env VIBE_ACTIVE_MODEL
- Enshrined: scripts/agent.test.ts:198-209 expects vibe args not toContain --effort; wizard section.ts:375-378 never asks effort for vibe stages; SKILL.md:203-220 documents effort flags for claude/codex/agy only; no vibe version gate exists (only claudeMinimumVersion agent.ts:130-139 via scripts/versions.ts)

Stage reporting [agent / model / effort] and what feeds it:
- agentTag (agent.ts:516-526) = [agent, model, ...tagEffort].join(' / '); unreadable settings -> undefined (untagged line); reads main-copy settings once per tag
- Live progress lines: scripts/parallel.ts watchStages :175 agentTag(run.agents[run.stage], run.stage), :179 prints via withAgentTag (stages.ts:97); fix line stages.ts:333; run.agents from readStageAgents (agent.ts:589)
- Lane-result Stages table: stage-overview.ts stageRows/stageTable — Agent cell lists session agents from metrics LaneSession.agent (names only today)

Public APIs and cross-domain access a fix needs:
- agent.ts exports consumed cross-module: agentCli (sessions.ts:14,126), sessionAgent/readStageAgents/stagesByAgent/StageAgents (session-specs.ts, parallel.ts:17, lane-metric.ts), agentTag (parallel.ts:17,175), agentToolFailure/transcriptExtension (preflight.ts), readReviewSettings (stage-overview.ts), failedStageFields (lane-metric.ts:5)
- Runtime scripts read payload JSON via relative URLs (agent.ts:59-67 -> ../../../lib/yaawn-*.json) and settings via lib/yaawn-paths.ts settingsPath — the same files cli/src/config/* decodes and the wizard writes; fix must change payload JSON + EFFORT_AGENTS decoder + wizard gating + agent.ts (vibeArgs/takesEffort) + SKILL.md together; contract tests keep cli decode equal to payload lists
- SessionSpec carries no model/effort: resolution lives in agent.ts at spawn; agentTag re-resolves from the same settings — one resolution module, two consumers (launch command + stage tag)

Tests covering effort resolution and launch-command construction:
- scripts/agent.test.ts (agentCli:102; claude effort :115-195; vibe unchanged :198-209; mid-run change :212-217), scripts/sessions.test.ts (:201-213 vibe VIBE_ACTIVE_MODEL), scripts/parallel.test.ts (watchStages; untagged fallback :122-142), scripts/stages.test.ts (withAgentTag :474-482), scripts/stage-overview.test.ts, scripts/overnight.test.ts
- packages/workflow/cli/src/config/config.test.ts (effort setting :1486+), packages/workflow/cli/src/wizard/section.test.ts (Section effort :447+)
- packages/workflow/agents/lib/yaawn-agents.test.ts (registry contract), packages/workflow/shipped-surfaces.test.ts
<!-- end Domain -->

## Decisions

- Unsupported Vibe versions (issue question 2): settled decision wins — always pass the resolved effort with the same defaults as other agents; no version detection, no error/fallback branch; an old Vibe that rejects the flag behaves like an old version of any other agent — user confirmed in design grill
- Fix scope (issue question 1): bug fix with full parity chain — Vibe gets effort support end to end like the other agents: defaults JSON entry, installer decoder (EFFORT_AGENTS), wizard question, settings read/write, launch command flag, stage tag, SKILL.md docs, and tests updated — user confirmed in design grill; a launch-command-only fix would pass an effort no user can configure
- Payload edit rule: all payload edits (agent.ts, lib/yaawn-effort-defaults.json, SKILL.md, payload tests) go only in packages/workflow/agents/ — the .yaawn/ copies are generated; sync once via npm run sync:self when the change is complete, and in a pipeline run only at the end of /yaawn-verify — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
- No compatibility or migration shims: pre-1.0 the installer understands only the current layout; no version detection or migration path is added for older settings or older Vibe versions — settled by yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0.adr.md (from ADR)
- Strict defaults decoding: the effort-defaults decoder rejects unknown keys and requires every effort agent x stage — the vibe entry in the payload JSON and EFFORT_AGENTS in the cli decoder must change in lockstep so strict decoding keeps passing — settled by yaawn-0002-installer-config-is-json-read-at-runtime.adr.md (from ADR)
- Security (A05): the settings effort value flows into the Vibe launch command — bake in the codebase's own flag-injection guard (codex plainWordPattern / antigravity agyValuePattern): validate the resolved effort as a plain word before adding --thinking, throw a naming error otherwise — a settings value can never be read as another flag
- Security (A10): unsupported effort values are never validated by yaawn and fail with the agent CLI's own error at session start — fail closed, never silently dropped; consistent with the settled no-version-gate decision
- Domain boundaries: payload domain (packages/workflow/agents/) owns runtime effort resolution, the Vibe launch command, the stage tag, and the defaults data; installer domain (packages/workflow/cli/) owns the EFFORT_AGENTS decoder, wizard gating, and settings; the payload JSON file plus contract tests are the cross-domain contract — no new cross-domain call or API extension — user confirmed in design grill
- Approach: pass the resolved effort as --thinking <effort> in vibeArgs — documented and verified in the installed Vibe CLI; mirrors how every other agent receives its effort via a flag; no env-var route (Vibe documents no thinking env var) — user confirmed in design grill
- Vibe default efforts: implement high, summarize medium, review max, fix high, verify max — user's own values chosen in design grill (supersedes the high/medium-anywhere recommendation); valid Vibe levels; apply only when no effort setting is saved for the stage
- Stage reporting width: the live progress-line tag [vibe / model / effort] covers "stage reporting shows that effort" — automatic once takesEffort(vibe) is true via the JSON entry; the lane-result stage overview Agent cell stays plain names (a metrics-format change would exceed the issue's evidence) — user confirmed in design grill
- Migration: none — the settings format is unchanged (effort is per stage and per model, agent-agnostic), existing saved efforts simply start applying to Vibe sessions, the defaults JSON gains a key and the decoder gains vibe in lockstep; rollback is a plain revert — user confirmed in design grill
- Data flow and interfaces: no interface changes — SessionSpec, agentCli, agentTag signatures and the settings format stay as they are; the only behavior deltas are the Vibe launch command gaining --thinking and the Vibe tag gaining its effort segment; settings -> configuredEffortIn/effortFrom/sessionEffort (re-read at every session start) -> vibeArgs and agentTag, one resolution module, two consumers
- Edge cases: unsupported effort value passes the plain-word guard and fails with Vibe's own error at session start (never silently dropped); a flag-like value throws yaawn's naming error before spawn; unreadable settings leave the line untagged (existing agentTag behavior); a mid-run settings change reaches only new sessions (existing sessionEffort pattern)
- Docs surfaces: index.html (Vibe blurb "Vibe takes no thinking effort" and the defaults list) and packages/workflow/README.md (the effort paragraph ending "Mistral Vibe takes no thinking effort per session yet...") become false with the fix and are updated in the same change; changelog history stays untouched — fact from codebase read in design grill
- Verification: proven at the existing public boundaries — agentCli tests in packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts (Vibe command carries --thinking with the resolved effort; precedence per-model settings > stage default > defaults JSON; plain-word guard throws on flag-like values; agentTag shows [vibe / model / effort]; the test at :198-209 asserting Vibe ignores efforts is rewritten, not deleted; a mid-run settings change reaches new sessions only); decodeEffortDefaults tests in packages/workflow/cli/src/config/config.test.ts (accepts the vibe entry, still rejects unknown keys and missing stages); wizard tests in packages/workflow/cli/src/wizard/section.test.ts, screen-prompts.test.ts and wizard.test.ts (a Vibe stage asks its effort, default shown from the vibe entry); the existing contract-test pattern keeps the payload JSON keys equal to EFFORT_AGENTS — chosen by the design session, not asked
- Glossary: no new project term settles in this session — existing entries (Agent tag, Progress line, Stage) already cover the vocabulary
- ADR candidates: none — every decision of this session is easily reversible config or code, so no decision passes all three ADR gates

## Decisions

- Additional facts (targeted reads in design grill): packages/workflow/cli/src/wizard/screen-prompts.test.ts:119 decodes the real payload JSON via payloadJson<EffortDefaults>('yaawn-effort-defaults.json'), so the JSON vibe key and EFFORT_AGENTS must land in the same step; packages/workflow/cli/src/wizard/wizard.test.ts and packages/workflow/cli/src/cli/run.test-harness.ts reference EFFORT_DEFAULTS_FILE (the harness copies the defaults files into test projects, no per-agent fixture); packages/workflow/cli/src/config/config.ts:340-344 effortDefaults() decodes the payload file through decodeEffortDefaults; the wizard gate is asksEffort in packages/workflow/cli/src/wizard/section.ts:375-378 (isEffortAgent), which needs no code change once EFFORT_AGENTS includes vibe
- Plan review corrections: all file references in the LLM Plan steps use full repo-relative paths; step 3 no longer names section.ts as a path (it is not a changed file — only its asksEffort behavior is pinned by tests)

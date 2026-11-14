# Decisions: #131 — Make thinking effort configurable per session stage during setup

## Decisions

- Persona: Developer — The role that sets yaawn up and lives with every run's cost and quality (from issue)
- Granularity: One thinking effort per session stage plus an optional per-model effort within a stage — Model choice and effort are orthogonal knobs: review needs depth, summarize needs speed (from issue)
- Defaults: The effort yaawn uses today, per agent and stage — Same rule as the models setting in #126 (from issue) (superseded for claude — see the "Claude default effort" decision below)
- Agent scope: Copilot and Claude only; Vibe sessions run unchanged until upstream mistral-vibe#1501 lands a per-session mechanism — Vibe's CLI has no flag or env var for thinking effort today (from issue)
- Unsupported values: Saved without warning; the session fails at startup with the agent CLI's own error, no fallback — Mirrors the models behavior in #126 (from issue)
- Wizard input: Free text per stage and per model, current value shown as default, no validation at setup — Valid levels differ per agent and model, so a fixed list would mislead (from issue)
- Fallback precedence: Model-specific effort, else the stage's effort, else today's effort — Several choices can apply to one session; the order is fixed (from issue)
- Value type: Efficiency — Cheaper, faster low-stakes stages; deeper thinking where quality pays (from issue)
- Delivery: One story, no split — The 4-slice SPIDER proposal was declined, mirroring #126 (from issue)

## Questions

- Which per-session mechanism each agent gets for headless runs (Copilot's effort flag vs its settings file; Claude's effort flag vs its CLAUDE_CODE_EFFORT_LEVEL env var) — owner: /yaawn-grill-design (from issue)
- The settings shape for per-stage and per-model effort in the project's local settings file — owner: /yaawn-grill-design (from issue)
- Whether the setup wizard notes that Vibe sessions are unaffected — owner: /yaawn-grill-design (from issue)
- How to add Vibe support once mistralai/mistral-vibe#1501 lands a per-session mechanism — owner: a future story (from issue)

## Decisions

- Per-agent effort mechanism (issue Q1): `--effort <level>` flag for both copilot and claude at spawn — per-invocation like `--model`, touches no global user config; copilot's settings file and claude's CLAUDE_CODE_EFFORT_LEVEL env var are not used
- Settings shape (issue Q2): one `effort` key in `.yaawn/yaawn-settings.json` shaped `effort: { [stage]: { default?: string, models?: { [model]: string } } }` — stage-wide effort plus optional per-model overrides within the stage; per-model key is the resolved model name for that session
- Wizard Vibe note (issue Q3): no note in the setup wizard about Vibe — effort choices apply to copilot/claude only and Vibe sessions run unchanged, per the settled agent scope

## Decisions

- Rollout strategy: Ship directly (no flag) — no feature-flag mechanism exists in this repo; a settings file without `effort` behaves exactly like today (defaults supply copilot's medium, claude's recorded default); rollback is installing the previous package version; no data migration
- Seam exploration: n/a — rollout strategy is ship directly, uses no flag
- Effort defaults (per agent+stage, "today's effort"): a new effort-defaults JSON records copilot "medium" for all five stages (today's hardcoded value) AND a concrete default effort string for claude, which is then always passed via `--effort` — exact claude value still to be set
- Wizard layout: new effort section, per stage one free-text input for the stage effort plus one free-text input for the effort of the model resolved for that stage (labeled with the model name); current value shown as default; mirrors the models-list section
## Facts: Domain
- Bounded contexts: two halves cooperate through files only, no shared code (precedent #126, .yaawn/plans/yaawn-126-llm-plan.md): installer CLI package `packages/workflow/cli/` owns the wizard + settings write; agent payload `packages/workflow/agents/` owns the settings read + spawn args.
- Contract between them: project-local git-ignored `.yaawn/yaawn-settings.json` (listed in `.yaawn/.gitignore`). Payload path constant: `settingsPath` in `packages/workflow/agents/lib/yaawn-paths.ts`; CLI side `Config.agentSettingsPath()` = `contain(projectRoot, ".yaawn", settings.settingsFileName)` in `packages/workflow/cli/src/config/config.ts`.
- Sync: `scripts/sync-self.mjs` (`npm run sync:self`) copies every top-level entry of `packages/workflow/agents/` into `.yaawn/`, never touching team state (`yaawn-settings.json`, `plans/`, `adr/`, ...); payload changes must be re-synced after editing.
- Settings write/read (CLI): `packages/workflow/cli/src/config/agents.ts` — keys `SETTING_AGENT`, `SETTING_VERIFICATION_OPENS_PULL_REQUEST`, `SETTING_CONTEXT_LIMIT_TOKENS`, `SETTING_MODELS` ("models"); `ProjectSettings` interface; `readProjectSettings`/`allowListed` allow-list drops unknown keys; `MODEL_STAGES` = implement|summarize|review|fix|verify; `ModelsSetting = Partial<Record<ModelStage,string>>`; helpers `allowListedModels`, `readModelsSetting`, `writeModelsSetting` (non-string stage value throws TypeError, unknown stage keys/empty strings dropped, atomic temp+rename write, `orderedSettings` stable key order, 64KiB cap, bounded read vs fail-closed strict read for contextLimitTokens). `config/config.ts` exposes `previousModels`/`saveModels`/`modelDefaults` (defaults decoded by `config/model-defaults.ts` `decodeModelDefaults` from `agents/lib/yaawn-model-defaults.json`, strict: every agent×stage non-empty string).
- Wizard: section kinds in `packages/workflow/cli/src/config/wizard.ts` — text-list, multiselect, single-select, projects-list, roles-list, agents-multiselect, models-list (`KIND_MODELS_LIST`, singleton). Flow for models-list: section `id:"models"` in `packages/workflow/config/wizard.json` → `wizard/build.ts` builds `Section` with `SectionModels {defaults, previous, agent}` → `wizard/section.ts` `Section`: `isModelsList()`, `defaultModel(stage)`, `currentModel(stage)` = typed ?? previous ?? default, `setModel` (free text, unchecked, trimmed, empty keeps current), `chosenModels()` (only values differing from default) → `wizard/prompts.ts` `askModels` (one input per stage, current shown as default, `modelsKeepHint` message) → `wizard/wizard.ts` `result()` adds `models` → `cli/install.ts` passes `models:{defaults: config.modelDefaults(packageRoot), previous: config.previousModels(projectRoot), agent}` into `buildWizard` and saves via `config.saveModels(projectRoot, choice.models)`.
- Spawn (payload): `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts` — `SessionKind` = the five stages; `readSettings()` reads `settingsPath` (ENOENT → undefined settings, invalid JSON → failure); `configuredModel(kind)` reads `models.<kind>`; `defaultModel(agent,kind)` from `lib/yaawn-model-defaults.json` (fail closed if missing); `sessionModel(agent,kind)` = configured ?? default, name never validated (CLI errors at spawn). `agentCli(agent, session)` returns `AgentCommand {binary, args, transcriptFromStdout, env}`: `copilotArgs` hardcodes `const copilotEffort = "medium"` passed as `--effort medium` (today's only effort); `claudeArgs` has `--model` but no effort flag/env today; `vibeArgs` no effort, model only via env `VIBE_ACTIVE_MODEL`. `sessions.ts` `startSession` spawns binary+args with `env: {...process.env, ...command.env}`; `session-specs.ts` builds one SessionSpec per kind (implement/summarize/review/fix/verify) — `spec.kind` is the stage key for settings lookup.
- Docs: `yaawn-implement-plan/SKILL.md` line ~185 documents the hardcoded `--effort medium`.
- Issue #131 decisions: effort per stage + optional per-model within stage; precedence model-effort → stage-effort → today's effort; copilot and claude only, vibe unchanged (no per-session mechanism until mistral-vibe#1501); free-text input, no setup validation, saved without warning, agent CLI's own error at spawn; defaults = today's effort per agent+stage.
<!-- end Domain -->

## Decisions

- Domain boundaries: files-only contract between two bounded contexts — CLI package `packages/workflow/cli/` owns the wizard effort section and the `effort` settings write; agent payload `packages/workflow/agents/` owns the effort-defaults JSON and the spawn-time resolve in `agent.ts`; the contract is the git-ignored `.yaawn/yaawn-settings.json` `effort` key plus `.yaawn/lib/yaawn-effort-defaults.json` synced by `npm run sync:self`; no code is imported across the two packages (mirrors #126)
- Claude default effort: user picked a concrete "high" for all five claude stages — flagged as contradicting the settled (from issue) Defaults decision ("the effort yaawn uses today" = no flag = CLI built-in default, medium for opus/sonnet as of 2026-11); re-asked next round
- Claude default effort: "high" for all five claude stages, always passed via `--effort` — a deliberate upgrade confirmed by the user over today's effective default (no flag = CLI built-in medium for opus/sonnet as of 2026-11); copilot stays "medium" x5 (today's hardcoded value)

## Decisions

- Stage keys and scope (bulk): effort is configurable for the five overnight stage sessions (implement, summarize, review, fix, verify — the same keys as `models`); plan-pipeline steps run in the developer's own session and are not configurable
- Invalid-value handling (bulk): a non-string effort entry is treated as absent (next precedence level applies); a corrupt/unreadable settings file fails closed like the `models` read; a well-formed but unsupported effort string is passed through and the agent CLI errors at spawn
- Defaults file (bulk): new `packages/workflow/agents/lib/yaawn-effort-defaults.json` (synced to `.yaawn/lib/` by sync-self), shape `{ [agent]: { [stage]: string } }` with copilot "medium" x5 and claude "high" x5; no vibe section; a missing default entry fails closed like models
- Spawn resolution (bulk): at every session start resolve `effort[stage].models[resolvedModel]` ?? `effort[stage].default` ?? defaults[agent][stage]; copilot and claude get `--effort <resolved>` in the args; vibe gets nothing; only sessions started after a change see the new value
- Settings write validation (bulk): CLI allow-lists the `effort` key; each stage value must be an object with optional string `default` and optional `models` record of strings; unknown stage keys and empty values dropped on write; atomic temp+rename write like `models`
- Docs (bulk): update `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md` (documents the hardcoded `--effort medium` today) and `packages/workflow/README.md`
- Verification (bulk): tests at existing public boundaries — `agent.test.ts` (resolved `--effort` in copilot/claude spawn args, none for vibe; precedence model > stage > default), `config/*.test.ts` (effort round-trip + validation), `wizard/*.test.ts` (decode/prompt/save of the effort section); no new test infrastructure
- Security (A05/A10/A02): effort values reach the agent only as elements of the argv array passed to `spawn` without `shell: true` (never shell-interpolated, never logged); settings reads stay bounded/fail-closed and the settings file stays local and git-ignored (mode 0o644 like the other settings); no secrets involved

## Decisions

- Plan symbols (for the step-4 verbatim check): the plan names `sessionEffort` in `agent.ts`; CLI symbols `SETTING_EFFORT`, `EffortSetting`, `allowListedEffort`, `readEffortSetting`, `writeEffortSetting` in `config/agents.ts`, `previousEffort`/`saveEffort`/`effortDefaults` in `config/config.ts`, `effort-defaults.ts` decoder, wizard kind `effort-list`, and files `packages/workflow/agents/lib/yaawn-effort-defaults.json`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`, `.../agent.test.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`, `packages/workflow/cli/src/config/{agents,config,effort-defaults,wizard}.ts`, `packages/workflow/cli/src/config/config.test.ts`, `packages/workflow/cli/src/wizard/{build,items,section,prompts,wizard}.ts` + their tests, `packages/workflow/cli/src/cli/install.ts`, `packages/workflow/config/wizard.json`, `packages/workflow/README.md`

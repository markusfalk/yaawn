### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Which per-session mechanism does each agent get for headless runs — Copilot's effort flag vs its settings file, Claude's effort flag vs its CLAUDE_CODE_EFFORT_LEVEL env var? | /yaawn-grill-design | `--effort <level>` flag for both copilot and claude at spawn |
| 2   | What is the settings shape for per-stage and per-model effort in the project's local settings file? | /yaawn-grill-design | One `effort` key in `.yaawn/yaawn-settings.json` shaped `effort: { [stage]: { default?: string, models?: { [model]: string } } }` |
| 3   | Does the setup wizard note that Vibe sessions are unaffected? | /yaawn-grill-design | No note — Vibe sessions run unchanged per the settled agent scope |
| 4   | How to add Vibe support once mistralai/mistral-vibe#1501 lands a per-session mechanism? | a future story | Same resolve, new flag — when mistral-vibe#1501 lands, resolve Vibe's effort from the same `effort` settings via sessionEffort and pass it through the upstream per-session mechanism in vibeArgs, mirroring copilot/claude |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | No feature-flag mechanism exists in the repo; a settings file without `effort` behaves exactly like today (defaults supply copilot's medium and claude's high); rollback is installing the previous package version; no data migration |
| 2   | Domain access | Files-only contract: CLI package owns the wizard effort section and the `effort` settings write; agent payload owns `yaawn-effort-defaults.json` and the spawn-time resolve in `agent.ts`; the contract is the git-ignored `.yaawn/yaawn-settings.json` plus `.yaawn/lib/yaawn-effort-defaults.json` synced by `npm run sync:self` | Mirrors #126; no code is imported across the two packages |
| 3   | Persona | Developer | The role that sets yaawn up and lives with every run's cost and quality (from issue) |
| 4   | Granularity | One thinking effort per session stage plus an optional per-model effort within a stage | Model choice and effort are orthogonal knobs: review needs depth, summarize needs speed (from issue) |
| 5   | Agent scope | Copilot and Claude only; Vibe sessions run unchanged until upstream mistral-vibe#1501 lands a per-session mechanism | Vibe's CLI has no flag or env var for thinking effort today (from issue) |
| 6   | Spawn mechanism | `--effort <level>` flag for both copilot and claude in the spawn args | Per-invocation like `--model`; touches no global user config (copilot settings file and CLAUDE_CODE_EFFORT_LEVEL not used) |
| 7   | Settings shape | `effort: { [stage]: { default?: string, models?: { [model]: string } } }` in `.yaawn/yaawn-settings.json`; per-model key is the resolved model name for the session | Stage-wide effort plus optional per-model overrides within the stage |
| 8   | Fallback precedence | Model-specific effort, else the stage's effort, else the defaults-file effort | Several choices can apply to one session; the order is fixed (from issue) |
| 9   | Defaults | Copilot "medium" for all five stages (today's hardcoded value); claude "high" for all five stages (deliberate upgrade over the CLI built-in medium; supersedes the (from issue) Defaults row for claude) | Copilot unchanged from today; claude's default is made explicit and always passed |
| 10  | Unsupported values | Saved without warning; the session fails at startup with the agent CLI's own error, no fallback | Mirrors the models behavior in #126 (from issue) |
| 11   | Invalid hand-edited values | Non-string effort entry treated as absent; corrupt settings file fails closed like the `models` read | Sessions never fail because of a bad settings shape; only a well-formed but unsupported effort string reaches the CLI |
| 12   | Wizard input | Free text per stage and per model, current value shown as default, no validation at setup; per stage one input for the stage effort plus one input for the effort of the model resolved for that stage | Valid levels differ per agent and model, so a fixed list would mislead (from issue); mirrors the models-list section |
| 13  | Stage keys and scope | The five overnight stages (implement, summarize, review, fix, verify), same keys as `models`; plan-pipeline steps are not configurable | Only sessions yaawn spawns itself can be configured |
| 14  | Value type | Efficiency | Cheaper, faster low-stakes stages; deeper thinking where quality pays (from issue) |
| 15  | Delivery | One story, no split | The 4-slice SPIDER proposal was declined, mirroring #126 (from issue) |

### Files to Change

- `packages/workflow/agents/lib/yaawn-effort-defaults.json`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.ts`
- `packages/workflow/cli/src/config/effort-defaults.ts`
- `packages/workflow/cli/src/config/wizard.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/wizard/build.ts`
- `packages/workflow/cli/src/wizard/items.ts`
- `packages/workflow/cli/src/wizard/section.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/wizard/wizard.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/wizard/items.test.ts`
- `packages/workflow/cli/src/wizard/prompts.test.ts`
- `packages/workflow/cli/src/cli/install.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/README.md`

### LLM Plan

1. **[Agent payload]** Vertical slice: add `packages/workflow/agents/lib/yaawn-effort-defaults.json` (copilot "medium" and claude "high" for each of the five stage keys, no vibe section) and rework `agent.ts` — replace the hardcoded `copilotEffort` with a `sessionEffort(agent, kind)` that reads `.yaawn/yaawn-settings.json` at session start and resolves `effort[kind].models[sessionModel(agent, kind)]` ?? `effort[kind].default` ?? the defaults-file entry (fail closed on a missing default; non-string entries treated as absent; the value is never validated); pass `--effort <resolved>` in `copilotArgs` and `claudeArgs`, nothing in `vibeArgs`; one `agent.test.ts` case proves a configured `effort.review.models[<model>]` reaches the copilot `--effort` argument — green before any further test is written.
2. **[Agent payload]** Extend `agent.test.ts` to cover the spawn paths: precedence model-effort > stage default > defaults-file default, claude receives `--effort`, the per-model key uses the resolved model name, vibe args stay unchanged, and a changed setting reaches only newly started sessions.
3. **[Agent payload]** Update the effort documentation in `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`: the hardcoded `--effort medium` line now reads "default from `yaawn-effort-defaults.json`, overridable per stage and per model within a stage via `effort` in `.yaawn/yaawn-settings.json`".
4. **[CLI]** In `config/agents.ts` add `SETTING_EFFORT = "effort"`, extend `ProjectSettings` with `effort?: EffortSetting`, allow-list it on read, and add `allowListedEffort`/`readEffortSetting`/`writeEffortSetting` with strict validation (five known stage keys; each stage value an object with optional string `default` and optional `models` record of strings; unknown keys and empty values dropped; atomic temp+rename write); add `config/effort-defaults.ts` decoding `yaawn-effort-defaults.json` for the wizard; expose `previousEffort`/`saveEffort`/`effortDefaults` in `config/config.ts`; cover the round-trip and validation in `config/config.test.ts`.
5. **[CLI]** Add the `effort-list` section kind in `config/wizard.ts`, the section in `config/wizard.json` (per stage one free-text input for the stage effort plus one for the resolved model of that stage, current values shown as defaults), and the flow in `wizard/build.ts`, `wizard/section.ts`, `wizard/items.ts`, `wizard/prompts.ts`, `wizard/wizard.ts`, wired through `cli/install.ts` so re-running setup shows saved values as current; cover decode, prompting, and saving in the `wizard/*.test.ts` files.
6. **[CLI]** Document the new wizard section and the `effort` settings key in `packages/workflow/README.md`.
7. **[Package]** Run `npm run sync:self` so the payload changes land in `.yaawn/` (the sync is guarded by its existing test), then run the repo's verification commands.

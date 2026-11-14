<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want to choose the thinking effort for every session yaawn starts on my behalf — per stage of an issue run, and per model within a stage — when I set up yaawn, so that each session spends the reasoning depth that fits the work: deep thinking where quality matters most, and lower effort where faster, cheaper responses are enough.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I am setting up yaawn in my project
  - [ ] **When** I go through the setup wizard
    - [ ] **then** I can pick a thinking effort for each session stage and for a model within a stage, with the effort yaawn uses today shown as the default for each
    - [ ] **then** my choices are saved in my project's local settings, which are not committed to git
- [ ] **Given** I pick a thinking effort an agent doesn't support during setup
  - [ ] **When** the setup wizard saves my choice
    - [ ] **then** the choice is saved without a warning, and a session for that agent fails at startup with the agent CLI's own error
- [ ] **Given** yaawn is set up with my chosen thinking efforts
  - [ ] **When** a new agent session starts
    - [ ] **then** that session's agent runs with the effort chosen for that stage's model, else the effort chosen for the stage, else the effort it uses today
- [ ] **Given** the agent running a session cannot take a thinking effort per session (Vibe today)
  - [ ] **When** a session starts
    - [ ] **then** it runs exactly as it does today, unchanged by my choices
- [ ] **Given** the settings are hand-edited with an effort an agent doesn't support
  - [ ] **When** a session for that stage starts
    - [ ] **then** the session fails with the agent CLI's own error instead of falling back to the default
- [ ] **Given** yaawn is already set up and I re-run the setup
  - [ ] **When** the wizard shows the thinking effort choices
    - [ ] **then** my previous choices are shown as the current values
- [ ] **Given** I change a thinking effort in the settings
  - [ ] **When** a new session starts
    - [ ] **then** it uses the updated effort, while sessions already running keep the effort they started with

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today yaawn hardcodes `--effort medium` for every Copilot session and lets Claude fall back to its built-in default. After this change, the thinking effort — how much reasoning an agent spends per session — is chosen during setup: one effort per session stage of an issue run (implement, summarize, review, fix, verify) and optionally one per model within a stage. The choices are saved under one `effort` key in the project's local settings file, which is not committed to git.

#### How the pieces fit together

The build has two halves that share no code: the CLI package owns the setup wizard and the settings write; the agent payload — the part of yaawn that starts agent sessions — owns the defaults and the moment each session starts. They connect only through two files: the local settings file, and a defaults file that `npm run sync:self` copies into the payload.

```mermaid
flowchart LR
  subgraph CLI["CLI package — setup"]
    W["Setup wizard: effort per stage and per model"] --> S["Local settings file (not committed to git)"]
  end
  subgraph Payload["Agent payload — session spawn"]
    D["Defaults file (synced in by npm run sync:self)"]
    R["Resolve the effort when a session starts"]
  end
  S --> R
  D --> R
  R --> G["Spawn copilot or claude with the chosen effort"]
```

#### From today to the new state

After this change the effort is no longer hardcoded. At session start the payload resolves it from the settings and passes it as `--effort <level>` to copilot and claude; Vibe sessions spawn exactly as today. A well-formed but unsupported value is passed through as-is, so the session fails at startup with the agent CLI's own error instead of silently falling back. A changed setting reaches only sessions started afterwards; running sessions keep the effort they started with.

```mermaid
flowchart TD
  A["A new agent session starts"] --> B["Read the local settings file"]
  B --> C{"Effort set for this exact model?"}
  C -- "yes" --> F["Use that effort"]
  C -- "no" --> D{"Effort set for the whole stage?"}
  D -- "yes" --> F
  D -- "no" --> E["Use the defaults-file entry"]
  E --> F
  F --> G["Pass it as --effort to copilot / claude; vibe unchanged"]
```

#### Verification

Tests prove each spawn path — the precedence order, claude receiving the flag, the per-model key using the resolved model name, Vibe args staying unchanged, and changed settings reaching only newly started sessions — plus the settings round-trip and validation and the wizard's prompting and saving. Finally `npm run sync:self` lands the payload changes into `.yaawn/`, and the repo's verification commands run.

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

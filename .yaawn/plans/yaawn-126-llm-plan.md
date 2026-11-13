# #126 — Make each agent model configurable during setup

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the model each agent runs on is hardcoded in the code, so every overnight stage session uses a fixed model no matter what the work needs. After this change, the developer picks a model for each of the five stages (implement, summarize, review, fix, verify) during setup. The choices are saved in the project's local, git-ignored settings file, and every new agent session starts on the chosen model.

#### How the pieces fit together

Two halves of the package cooperate through files, not shared code: the installer CLI writes the choices, the agent payload reads them when it starts a session.

```mermaid
flowchart LR
  subgraph cli["Installer CLI package"]
    wizard["Setup wizard: one input per stage"]
    write["Saves the models record"]
  end
  subgraph payload["Agent payload, synced into .yaawn/"]
    spawn["Session spawn reads the saved models"]
    defaults["yaawn-model-defaults.json"]
  end
  settings[".yaawn/yaawn-settings.json, git-ignored"]
  wizard --> write --> settings --> spawn
  defaults --> spawn
```

#### From today to the new state

At session start the spawn code looks up the agent and stage in the saved `models` record. A saved value goes to the agent: copilot and claude get it as a `--model` flag, vibe gets it through the `VIBE_ACTIVE_MODEL` environment variable. No saved value — or a non-string entry — falls back to the default in the defaults JSON, which holds the models that were hardcoded before. A missing default fails closed instead of guessing. There is no model-name check along the way: an unsupported name is passed through and the agent CLI reports its own error at startup. Sessions already running keep the model they started with; only new sessions see a changed setting.

```mermaid
flowchart TD
  start([Session starts]) --> read["Read models from yaawn-settings.json"]
  read --> saved{"Saved string for this agent and stage?"}
  saved -- yes --> pass["Pass the model to the agent CLI"]
  saved -- no --> def["Look up the default in yaawn-model-defaults.json"]
  def --> defOk{"Default exists?"}
  defOk -- no --> fail([Fail closed])
  defOk -- yes --> pass
  pass --> flag["copilot / claude: --model flag"]
  pass --> env["vibe: VIBE_ACTIVE_MODEL env var"]
```

#### Verification

Tests prove each link: a configured stage model reaches the agent CLI's `--model` argument, the verify stage maps to the `verify` key, vibe sessions receive the env var, and the CLI round-trips the `models` record through the settings file while dropping unknown keys. The repo's verification commands then run after the payload changes are synced into `.yaawn/`.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How each agent CLI accepts a model override and how the session spawn reads the configured model per agent? | /yaawn-grill-design | copilot/claude get `--model <name>`; vibe gets the model via the `VIBE_ACTIVE_MODEL` env var at spawn; `agent.ts` reads `models` from `.yaawn/yaawn-settings.json` at spawn and falls back per agent+stage to `.yaawn/lib/yaawn-model-defaults.json` |
| 2   | The exact settings file, its schema, and how the wizard validates a model name against what an agent supports? | /yaawn-grill-design | `.yaawn/yaawn-settings.json`, flat `models` record with the five stage keys (`implement`, `summarize`, `review`, `fix`, `verify`) and string values; no model-name validation — any string is accepted and an unsupported name fails at session start with the CLI's own error; the CLI allow-lists `models` with the five known keys and drops unknown keys on write |
| 3   | Reword acceptance criteria #2 and #5 of issue #126 to match the decided no-validation behavior (unsupported model fails at spawn instead of warning/falling back)? | @markusfalk | Yes — reword AC #2 and #5 to match the decided no-validation behavior (unsupported model fails at spawn with the CLI's own error) |
| 4   | Promote the storage/models-schema decision (marked `[ADR]` in the issue) to an ADR in `.yaawn/adr/installer/`? | @markusfalk | Yes — promote to an ADR as yaawn-0004 in .yaawn/adr/installer/ |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | No feature-flag mechanism exists in the repo; a settings file without `models` behaves exactly like today because the defaults JSON supplies every stage, so flag-off equals today automatically; rollback is installing the previous package version; no data migration — old settings files simply lack the key |
| 2   | Domain access | CLI package owns the wizard section and the settings write; agent payload owns the defaults JSON and the spawn-time read; the contract is the git-ignored `.yaawn/yaawn-settings.json` `models` key plus `.yaawn/lib/yaawn-model-defaults.json` | The CLI writes settings, the skill scripts read them; no code is imported across the two; the payload syncs from `packages/workflow/agents/` to `.yaawn/` via `npm run sync:self` |
| 3   | Persona | Developer | Serves the role from .yaawn/roles/developer.role.md, whose goal is developing software with an ai agent without compromise in quality (from issue) |
| 4   | Scope | Only the overnight stage sessions yaawn spawns itself are configurable — five stage keys; the plan workflow steps are not configured (supersedes the issue's "five plan workflow steps and five overnight run stage agents") | Plan steps run in the developer's own agent session, where yaawn cannot change the model of a running session; only background sessions that start their own session are configured |
| 5   | Problem | Per-stage model mismatch: some stages need the strongest model, others a cheaper/faster one; models are hardcoded in code today | Both cost and quality hurt, depending on the stage (from issue) |
| 6   | Storage | Choices saved in the project's local, git-ignored `.yaawn/yaawn-settings.json`, per developer, as a flat `models` record; changeable via the installer wizard or by hand [ADR] | The wizard's existence advertises the options; the file stays local and is not committed or shared (from issue, schema decided in grill) |
| 7   | Defaults | The previously hardcoded per-stage models move into `packages/workflow/agents/lib/yaawn-model-defaults.json` (synced to `.yaawn/lib/`); no hardcoded models remain in code; when no default exists for an agent+stage, fail closed | Installer config is data read at runtime (ADR installer-0002); re-running setup shows saved or default values as current; nothing changes unless the developer actively picks something else |
| 8   | Model-name validation | None — the wizard accepts any string and an unsupported model fails at session start with the CLI's own error (supersedes the issue's "wizard warns and keeps the default") | Decided in grill round 2; the issue's acceptance criteria #2 and #5 must be reworded (open question #3) |
| 9   | Invalid hand-edited value | Non-string entry → treated as absent, stage default applies; corrupt/unreadable settings file → fail closed like the existing `agent` read; unsupported name string → passed through, CLI errors at spawn | Sessions never fail because of a bad settings shape; only a well-formed but unsupported model name reaches the CLI |
| 10  | Unconfigured or future agents | Run on the default from the defaults JSON; a stage key added later needs no setup change | New stages added later are covered by the defaults JSON entry (from issue, mechanism updated) |
| 11  | Mid-run changes | Sessions already running keep their model; only sessions started after the change use the updated model | A run in progress is not disturbed by a settings change (from issue) |
| 12  | Spawn mechanism | copilot/claude sessions get `--model <configured>`; vibe sessions get `VIBE_ACTIVE_MODEL=<configured>` in the spawn environment; absent key falls back to the defaults JSON | copilot/claude already take `--model` in `agent.ts`; vibe has no `--model` flag, only the env override |
| 13  | Verify mapping | The `verify` key wins: verify-stage fix sessions run on the `verify` model via a new `verify` session kind; fix-stage sessions keep `fix` | The five keys map one-to-one to the five overnight stages |
| 14  | Vibe default | `mistral-large-latest` for all five stages in the vibe section of the defaults JSON | Concrete Mistral model pinned because the user's vibe config sets no active model to copy |
| 15  | Wizard UX | One new wizard section kind (`models-list`) with one free-text input per stage, each showing its default model; saved as `models`; re-running setup shows saved values as current | Single place where the options are discovered; free text because there is no validation |
| 16  | Settings write strictness | The CLI validates `models` as a record whose keys are the five known stages and whose values are strings; unknown stage keys are dropped on wizard rewrite | Matches the installer's fail-closed allow-list pattern (ADR installer-0002) |
| 17  | Benefit | Each session runs each agent on the model that best fits the work — full quality where it matters, lower cost and faster responses where a simpler model is enough | Confirmed by the developer as the so-that clause (from issue) |
| 18  | Value type | Efficiency | Saves money and time on every run by matching model strength to the stage (from issue) |
| 19  | Cost of ownership | Accepted: every future agent needs a defaults entry; setup and settings must be documented and supported | Value is saved on every run, worth the permanent cost (from issue) |

### Files to Change

- `packages/workflow/agents/lib/yaawn-model-defaults.json`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/verify-stage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.ts`
- `packages/workflow/cli/src/config/wizard.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/wizard/build.ts`
- `packages/workflow/cli/src/wizard/items.ts`
- `packages/workflow/cli/src/wizard/section.ts`
- `packages/workflow/cli/src/wizard/wizard.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/wizard/items.test.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/wizard/prompts.test.ts`
- `packages/workflow/cli/src/cli/install.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/README.md`

### LLM Plan

1. **[Agent payload]** Vertical slice: add `packages/workflow/agents/lib/yaawn-model-defaults.json` (per-agent sections `copilot`/`claude` seeded from today's hardcoded values, `vibe` with `mistral-large-latest`, each with the five stage keys) and rework `agent.ts` to resolve the model per agent+kind from `.yaawn/yaawn-settings.json` `models` with fallback to the defaults JSON (absent/non-string entry → default; corrupt settings → fail closed; missing defaults entry → fail closed); remove the hardcoded `copilotModels`/`claudeModels` maps; one `agent.test.ts` case proves a configured `models.review` reaches `agentCli`'s `--model` argument — green before anything else.
2. **[Agent payload]** Add `"verify"` to `SessionKind`; point `verifyFixSession` in `session-specs.ts` at kind `"verify"`; in `sessions.ts` pass `VIBE_ACTIVE_MODEL=<resolved model>` in the spawn environment for vibe (copilot/claude keep `--model` in the args); cover the verify-kind mapping and the vibe env in `sessions.test.ts` / `verify-stage.test.ts`.
3. **[Agent payload]** Update the model documentation in `yaawn-implement-plan/SKILL.md`: the per-stage model table now reads "default from `yaawn-model-defaults.json`, overridable per stage via `models` in `.yaawn/yaawn-settings.json`".
4. **[CLI]** In `config/agents.ts` add `SETTING_MODELS`, extend `ProjectSettings` with `models?: Record<stage, string>`, allow-list it in `readProjectSettings`/`orderedSettings`, and add `readModelsSetting`/`writeModelsSetting` with strict validation (five known stage keys, string values, unknown keys dropped on write); cover the round-trip in `config/config.test.ts`.
5. **[CLI]** Add the `models-list` section kind in `config/wizard.ts`, the section in `config/wizard.json` (one free-text input per stage, default = the defaults JSON value for the preselected overnight agent), and the flow in `wizard/section.ts`, `wizard/items.ts`, `wizard/prompts.ts`, `wizard/build.ts` (previous saved values shown as current), wired in `cli/install.ts` through `Config.previousModels`/`saveModels` in `config/config.ts`; cover decode, prompting, and saving in the `wizard/*.test.ts` files.
6. **[CLI]** Document the new wizard step and the `models` settings key in `packages/workflow/README.md`.
7. **[Package]** Run `npm run sync:self` so the payload changes land in `.yaawn/` (guarded by `scripts/sync-self.test.ts`), then run the repo's verification commands.

## Acceptance Criteria

Numbered by the overnight run: AC-1 to AC-8, in issue order. Map every one in the progress log.

- [ ] **Given** I am setting up yaawn in my project
  - [ ] **When** I go through the setup wizard
    - [ ] **AC-1** **then** I can pick a model for each agent, with the current model shown as the default for each
    - [ ] **AC-2** **then** my choices are saved in my project's local settings, which are not committed to git
- [ ] **Given** I pick a model an agent doesn't support during setup
  - [ ] **When** the setup wizard saves my choice
    - [ ] **AC-3** **then** the choice is saved without a warning, and a session for that agent fails at startup with the agent CLI's own error
- [ ] **Given** yaawn is set up with my chosen models
  - [ ] **When** a new agent session starts
    - [ ] **AC-4** **then** that session's agent runs on the model I chose for it
- [ ] **Given** an agent has no configured model (never configured, or added to yaawn later)
  - [ ] **When** a session for that agent starts
    - [ ] **AC-5** **then** it runs on the default model
- [ ] **Given** the settings are hand-edited with a model an agent doesn't support
  - [ ] **When** a session for that agent starts
    - [ ] **AC-6** **then** the session fails with the agent CLI's own error instead of falling back to the default model
- [ ] **Given** yaawn is already set up and I re-run the setup
  - [ ] **When** the wizard shows the model choices
    - [ ] **AC-7** **then** my previous choices are shown as the current values
- [ ] **Given** I change an agent's model in the settings
  - [ ] **When** a new session starts
    - [ ] **AC-8** **then** it uses the updated model, while sessions already running keep the model they started with

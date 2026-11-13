# Progress: #126 — Make each agent model configurable during setup

## Steps

- [x] Step 1 — added agents/lib/yaawn-model-defaults.json (copilot/claude seeded from old hardcoded maps, verify = fix model; vibe mistral-large-latest) and exported `sessionModel(agent, kind)` in agent.ts (settings `models[kind]` string → else defaults JSON); hardcoded maps removed
  - `sessionModel` reads settings + defaults at every call (agentCli), so only new sessions see a change (AC-8); unreadable/corrupt settings or missing/unreadable default → throws (fail closed); non-string entry → default; `Object.hasOwn` lookups guard against prototype keys
  - defaults JSON loaded via `new URL("../../../lib/yaawn-model-defaults.json", import.meta.url)` — same relative layout in packages/workflow/agents and synced .yaawn/
  - shared `readSettings()`/`ownValue()` now back both `settingsAgent` and the model read
  - model name passed as a separate arg after `--model` (argument array, no shell); not validated per plan decision 8; vibe gets no model yet (Step 2 adds VIBE_ACTIVE_MODEL via `sessionModel`)
  - red confirmed: agent.test.ts#runs a session on the model configured for its stage failed with expected 'gpt-5.3-codex' to be 'my-review-model' (hardcoded model)
- [x] Step 2 — added "verify" SessionKind (verifyFixSession now kind "verify"); AgentCommand gained `env`, vibe gets `VIBE_ACTIVE_MODEL` from `sessionModel("vibe", kind)`, sessions.ts spawns with `{ ...process.env, ...command.env }`
  - copilot/claude return `env: {}`; the configured model overrides any VIBE_ACTIVE_MODEL inherited from the parent env
  - env value is passed via spawn options (no shell), unvalidated per decision 8
  - sessions.test.ts now mocks child_process spawn, ./prompts.js and ./session-usage.js and runs runSession in a temp cwd with a real settings file
  - red confirmed: sessions.test.ts#gives a vibe session the model configured for its stage through VIBE_ACTIVE_MODEL failed with expected undefined to be 'my-vibe-model' (no env passed)
  - red confirmed: verify-stage.test.ts#runs a fix session on the model configured for the verify stage failed with expected 'fix-model' to be 'verify-model' (verify fix used kind fix)
- [x] Step 3 — yaawn-implement-plan/SKILL.md: new `### Models` section (defaults from `yaawn-model-defaults.json`, per-stage override via `models` in `.yaawn/yaawn-settings.json`, per-agent default table, read at session start, no name check, fail closed); stage bullets name their `summarize`/`review`/`fix`/`verify` model; Claude/Vibe lines and Copilot `--model` flag row now point to Models
  - added `### Agent command lines` heading before the Claude/Vibe/flag paragraphs (existing `#coding-agent` anchor unchanged); doc-only, no test; `.yaawn/` copy synced in Step 7
- [x] Step 4 — cli config/agents.ts: `SETTING_MODELS`, `MODEL_STAGES` (implement/summarize/review/fix/verify), `ModelStage`/`ModelsSetting` types, `ProjectSettings.models`, allow-listed in `allowListed`/`orderedSettings`; `readModelsSetting`/`writeModelsSetting` exported via config/index.ts; tests in config/config.test.ts `models setting`
  - read: only own known-stage keys with non-empty string values survive (prototype keys guarded by `Object.hasOwn`); no valid stage left → `models` absent (fail safe like the other non-strict readers)
  - write: replaces the whole saved `models` record (wizard writes all five), keeps other choices; non-string stage value → TypeError before any write; unknown keys and empty names dropped; empty result → key omitted
  - empty string treated as absent (secure default: never passes `--model ""`); model names otherwise unvalidated per decision 8
  - `updateProjectSettings` split into read-merge + `writeProjectSettings` so the models write can replace instead of merge
  - red confirmed: config.test.ts#models setting (round-trips a model for every stage etc.) failed with expected undefined to deeply equal the saved models (stub readModelsSetting/writeModelsSetting)
- [x] Step 5 — wizard `models-list` section ("Overnight Models", after "Overnight Agent" in config/wizard.json): one free-text input per stage, current = typed this run → saved → overnight agent's default from agents/lib/yaawn-model-defaults.json; saved via Config.saveModels in cli/install.ts after setup completes; new config/model-defaults.ts decodes the defaults strictly
  - saving rule: only stages differing from the overnight agent's default are saved (defaults keep following the package); a kept saved model stays saved
  - defaults switch to the overnight agent chosen earlier in the same run (`applySelectedAgent`) just before the model prompts; empty answer keeps current, any other name trimmed and saved unchecked (decision 8)
  - missing/unreadable/invalid defaults file (missing agent/stage, empty model, unknown keys) → LoadError/ValidationError (fail closed); unreadable settings → previousModels undefined; Object.hasOwn lookups
  - wizard/items.ts needed no change; run.test-harness.ts now copies the defaults file into the test package (also lands as .yaawn/lib/… in the test project — uninstall tests not run, check them in verification)
  - phase-1 agent ran `npm ci` at repo root to restore missing @clack/prompts (lockfile unchanged); phase-2 agent ran the touched test files + CLI tsc (pass) — beyond the red-first rule
  - red confirmed: config/config.test.ts#loads the bundled models-list section right after the agent section failed with kind 'text-list' instead of 'models-list'; invalid models-list configs failed with "unknown kind"; models round-trip failed with settings file not written; model defaults read failed with "not implemented"; fail-closed defaults cases failed with plain Error instead of LoadError/ValidationError
  - red confirmed: wizard/section.test.ts#Section models (5 cases) failed with '' / {} instead of expected values (stubs)
  - red confirmed: wizard/prompts.test.ts#clackPrompts.input shows the default and returns it when the answer is empty failed with '' instead of 'gpt-5.3-codex'
  - red confirmed: wizard/wizard.test.ts#models section cases (builds after agent section, one input per stage with overnight agent's default, saved models shown as current, any name unchecked) failed with no models section/prompts
  - red confirmed: cli/run-install.test.ts#run: models choice saves the typed models in the settings file failed with settings text missing "models"
- [x] Step 6 — packages/workflow/README.md: new "Overnight models" setup step (after Overnight agent: five stages, current = typed → saved → agent default, any name unchecked, only non-default stages saved as `models`, hand-edit rules, new sessions only, `--model` vs `VIBE_ACTIVE_MODEL`), `models-list` added to the wizard.json kinds, `lib/yaawn-model-defaults.json` added to the install tree
  - doc-only, no test; hand-edit wording says "missing or not a string → default" because agent.ts passes an empty string through (only the CLI drops empty names)
- [x] Step 7 — ran `npm run sync:self`: SKILL.md, agent.ts/test, session-specs.ts, sessions.ts/test, verify-stage.test.ts and new lib/yaawn-model-defaults.json copied to .yaawn/
  - the plan's "then run the repo's verification commands" was not run: the overnight rules forbid tests/builds/lint outside red-first — left to /yaawn-verify-executed-plan (incl. scripts/sync-self.test.ts)
  - last step: AC-5 and AC-8 have no dedicated test → recorded as manual checks; AC-6 mapped to the agent.test.ts case that passes an arbitrary model name unchanged (no fallback)

## AC → tests

- AC-1 ← packages/workflow/cli/src/wizard/wizard.test.ts#asks one model per stage showing the default of the overnight agent chosen before
- AC-2 ← packages/workflow/cli/src/config/config.test.ts#models setting > round-trips a model for every stage, packages/workflow/cli/src/cli/run-install.test.ts#run: models choice > saves the typed models in the settings file
- AC-3 ← packages/workflow/cli/src/config/config.test.ts#models setting > saves any model name without checking it, packages/workflow/cli/src/wizard/wizard.test.ts#returns any typed model name unchecked as the chosen models
- AC-4 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#runs a session on the model configured for its stage, packages/workflow/agents/skills/yaawn-implement-plan/scripts/sessions.test.ts#gives a vibe session the model configured for its stage through VIBE_ACTIVE_MODEL, packages/workflow/agents/skills/yaawn-implement-plan/scripts/verify-stage.test.ts#runs a fix session on the model configured for the verify stage
- AC-6 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#runs a session on the model configured for its stage (arbitrary name reaches `--model` unchanged, no fallback to default)
- AC-7 ← packages/workflow/cli/src/wizard/wizard.test.ts#shows the previously saved models as current and keeps them on enter

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done) — the setup wizard gained a models section; run the installer and eyeball it
- AC-5: with no `models` key in .yaawn/yaawn-settings.json, start an overnight session and confirm the agent runs on the default from .yaawn/lib/yaawn-model-defaults.json (no dedicated test)
- AC-6: hand-edit an unsupported model into `models` and confirm the session fails with the agent CLI's own error instead of falling back
- AC-8: change a stage's model in the settings while a session runs; confirm the next new session uses the new model and the running one keeps its model (no dedicated test; agent.ts reads settings at every session start)
- Run the repo's verification commands (tests incl. scripts/sync-self.test.ts, tsc, lint) — Step 7 of the plan, skipped by the overnight no-tests rule

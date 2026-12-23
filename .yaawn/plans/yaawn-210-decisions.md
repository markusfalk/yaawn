# Decisions: #210 — Remove legacy per-model thinking effort settings

## Decisions

- Goal: One saved effort per stage; per-model entries removed from settings format, effort resolution, and wizard save-preservation — One outcome, not three bundled refactors (from issue)
- Why now: Land right after #209 while the effort-resolution logic is fresh — Keeps the resolution path simple; waiting leaves dead code nothing produces (from issue)
- Done means: Settings files a current release can write behave exactly as before; per-model entries in leftover v0.11.x files no longer honored — Verifiable without the code plan; no behavior change for users (from issue)
- Backwards compatibility [ADR]: No backwards compatibility for per-model entries in v0.11.x settings files — No current release can write them; honoring them would keep the dead branch alive (from issue)
- Value type: Efficiency — One settings shape and a shorter resolution path to maintain and test (from issue)
- Rollout flag: flag: no — Pure internal cleanup with no user-visible behavior change; a flag would have nothing to toggle, rollback is a revert (from issue)
- Rollout strategy: ship directly — Pure internal cleanup with no user-visible behavior change; a flag would have nothing to toggle, rollback is a revert (from issue)
- Seam exploration: n/a — ship directly, no feature flag
- Backwards compatibility: no compatibility or migration of older files until 1.0.0; the settings reader only understands the current shape, leftover per-model entries are treated as unknown — settled by yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0.adr.md (from ADR)

## Questions

- Does this cleanup land before or after #209? #209's saved plan pins the per-model resolution precedence in its tests, so landing first means a small plan update there. — owner: product owner (from issue) — answer: After #209 — #209's plan stays as is and reflects what the code does today; this cleanup lands separately afterwards (product owner decision)

## Decisions

- Settings shape: a stage's effort keeps the object shape `effort.<stage>.default`; only the `models` key is removed from the format, resolution, and wizard saves — today's files (which a current release writes as `{ default }`) keep working byte-for-byte; flattening to a plain string would need a permanent dual-shape reader or break Done means
- Backwards compatibility ADR: per-model effort entries are not honored and a stage's effort keeps the `effort.<stage>.default` object shape, leftover `models` keys treated as unknown — settled by yaawn-0005-no-backwards-compatibility-for-per-model-effort-entries.adr.md, written this session with the user's confirmation (from ADR)

## Decisions

- Domain boundaries: settings format owned by the CLI config module (cli/src/config/agents.ts + config.ts + index.ts), effort resolution owned by the agent payload (agents/skills/yaawn-implement/scripts/agent.ts + antigravity-warnings.ts, edited only in packages/workflow/agents/ and synced at verify), wizard save-preservation owned by the CLI wizard module (cli/src/wizard/section.ts + wiring) — the three edits land atomically in this one issue, no new shared API, the payload keeps its independent raw read of the settings file
- Docs scope: the three README sentences documenting per-model effort behavior are updated in this issue — docs must not describe removed behavior; wizard.json prompt texts already describe one effort per stage and need no change
- Security (A02/A05): settings reading stays allow-list based — unknown keys (including leftover `models`) are dropped, never merged into prototypes or executed; the payload reads only named keys via ownValue; the removal shrinks the parsed input surface and adds no new input path

## Decisions

- Edge cases (derived from the settled allow-list semantics): a v0.11.x stage with `default` + `models` keeps its `default`, `models` ignored; a stage with only `models` loses its effort entirely and falls back to the defaults file; the next wizard save drops leftover `models` keys (writeProjectSettings drops non-allow-listed keys); a corrupt settings file keeps today's behavior (CLI reads undefined, payload session stops) — all intended per the no-compat decision
- Interfaces: the settings file keeps `effort.<stage>.default` and drops `models` (settled shape); `StageEffort` loses its `models` field and payload `configuredEffort(model, kind)` loses its now-unused `model` parameter — both internal to the package/payload with no external callers, all in-repo callers updated atomically in this issue; code-level shape details (type mirroring, parameter removal) are /yaawn-implement's clean-code call
- Effort defaults file: n/a — `yaawn-effort-defaults.json` already holds one effort per agent and stage, no per-model entries, unchanged
- wizard.json prompt texts: n/a — already describe one effort per stage, unchanged
- Metrics and yaawn-verify settings readers: n/a — they read contextLimitTokens and verificationOpensPullRequest only, never the effort key
- Verification: proven at the existing unit-test boundaries (cli config tests, wizard section tests, payload agent tests, install/run harness) — existing per-model cases updated or replaced, new cases assert leftover `models` keys are ignored on read and dropped on save; no new test files
- Final check: no settled decision re-opened — grill frontier empty, plan written next (bulk)
- Payload edit rule: edit the agent payload only in `packages/workflow/agents/` and sync once the change is complete — in a pipeline run the sync happens only at the end of /yaawn-verify — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
## Facts: Domain

- Issue text: `gh` denied by sandbox policy; read via .yaawn/plans/yaawn-210-decisions.md (goal/done/ADR quotes) and yaawn-209-body.md (introduced today's "legacy per-model entry" state). Scope: drop per-model effort entries from (a) settings format, (b) effort resolution, (c) wizard save-preservation.
- Settings file: `<project>/.yaawn/yaawn-settings.json` (gitignored); name from packages/workflow/config/settings.json `settingsFileName`; payload constant `settingsPath` (packages/workflow/agents/lib/yaawn-paths.ts:5). cli/src/config/settings.ts is a DIFFERENT file (package config/settings.json) — not this issue.

Bounded contexts / owners:
1. Settings format, types, validation — packages/workflow/cli/src/config/agents.ts: SETTING_EFFORT (L131), MODEL_STAGES (L157), StageEffort (L174), EffortSetting (L180), ProjectSettings (L186); read: readEffortSetting (L236)/readProjectSettings (L303) -> allowListedEffort (L398) -> allowListedStageEffort (L412) -> allowListedModelEfforts (L432); write: writeEffortSetting (L632) -> assertEffortShape/assertStageEffortShape (L643/L655) -> writeProjectSettings (L741, read-modify-write, drops non-allow-listed keys) -> orderedSettings (L753). Facade Config in cli/src/config/config.ts: agentSettingsPath (L171), previousEffort (L272), saveEffort (L285), effortDefaults (L340); re-exported via cli/src/config/index.ts. Defaults file (stays): cli/src/config/effort-defaults.ts + agents/lib/yaawn-effort-defaults.json.
2. Effort resolution — payload packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts (NOT cli): readSettings/settingsOrThrow (L382) JSON.parse of main copy's settings, no allow-list; configuredEffortIn (L438) = effort[stage].models[model] ?? effort[stage].default; effortFrom (L460) = configured ?? defaults file; sessionEffort (L475) keys per-model by resolved model (modelFrom L427). Consumers: launch args claude --effort (L629), vibe (L654/L678), codex model_reasoning_effort (L716), antigravity antigravityEffortArgs (L744, slugEffort L740 wins); agentTag/tagEffort (L495-519) stage lines (parallel.ts); configuredEffort (L453) in antigravity-warnings.ts, surfaced by preflight.ts; sessions.ts uses agentCli.
3. Wizard save-preservation — packages/workflow/cli/src/wizard/section.ts: SectionEffort (L161), currentEffort (L452: typed ?? saved models[currentModel] ?? saved stage default ?? agent default), chosenEffort (L487) -> chosenStageEffort (L498) -> otherModelEfforts (L509: re-saves saved per-model entries except the stage's current model). Wired by wizard/build.ts (BuildInput.effort L68, newStageChoices L241), wizard/wizard.ts (WizardResult.effort L42 <- chosenEffort() L232), wizard/prompts.ts askStageEffort (L554); driven by cli/src/cli/install.ts (effort input L136-139, config.saveEffort L268); public API via cli/src/wizard/index.ts.

Per-model entry shape today: "effort": { "<stage>": { "default": "<effort>", "models": { "<modelName>": "<effort>" } } } — stages = MODEL_STAGES; models keys arbitrary model names, non-empty string efforts; cli allow-list keeps them in a null-prototype record (__proto__-safe). Still honored by: payload resolution (agent.ts configuredEffortIn -> sessionEffort/configuredEffort/agentTag), cli allow-list read (-> Config.previousEffort), wizard currentEffort + otherModelEfforts re-save, writeEffortSetting round-trip.

Tests: cli/src/config/config.test.ts (describe 'effort setting' L1486: per-model round-trip L1506, keeps other choices L1528, drops unknown keys, rejects malformed shapes; 'no extra one per model' L298); cli/src/wizard/section.test.ts ('Section effort' L448, 'Section saved model and effort per stage agent' L585: L507/L535/L540/L557/L567); cli/src/wizard/wizard.test.ts, prompts.test.ts, screen-prompts.test.ts; cli/src/cli/run-install.test.ts L210-368 + run.test-harness.ts; payload agent.test.ts L116-196 (per-model precedence), antigravity-warnings.test.ts, preflight.test.ts, parallel.test.ts.

Cross-module API: cli/src/config/index.ts exports StageEffort/EffortSetting/SETTING_EFFORT/readEffortSetting/writeEffortSetting/EffortDefaults/Config — consumed by cli/src/cli/install.ts and cli/src/wizard/*; cli/src/wizard/index.ts exports SectionEffort/buildWizard/WizardResult — consumed by install.ts. Payload shares no code with the CLI: it reads the same settings file and defaults JSON independently (agents/lib/yaawn-paths.ts + readDefaults/defaultIn), so the change needs coordinated edits in cli/src/config/agents.ts (+config.ts, index.ts), cli/src/wizard/section.ts (+build.ts, wizard.ts, prompts.ts), cli/src/cli/install.ts, and payload agent.ts (+antigravity-warnings.ts).

Other readers/writers of the settings file outside cli/src/config and cli/src/wizard (whole packages/workflow tree searched): cli/src/cli/install.ts (effort via Config); payload yaawn-implement/scripts/agent.ts + antigravity-warnings.ts/preflight.ts/parallel.ts/sessions.ts; payload yaawn-verify/scripts/settings.ts (verificationOpensPullRequest only); cli/src/metrics/* (readContextLimitSetting only); fixtures cli/src/cli/run*.test.ts, cli/src/sync/sync.test.ts; docs/data packages/workflow/README.md L26-41/L72-74, packages/workflow/config/wizard.json (stage-choices section, effortPrompt/effortKeepHint L241-242), packages/workflow/config/settings.json. Nothing else reads or writes the effort key.
<!-- end Domain -->

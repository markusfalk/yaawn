# Progress: #210 — Remove legacy per-model thinking effort settings

## Steps

- [x] Step 1 — payload effort resolution reads only `effort.<stage>.default`; `configuredEffort(kind)`, `effortFrom`/`sessionEffort`/`tagEffort` lose model keying; per-model test cases rewritten
  - tagEffort keeps its `model` param: the agy slug's own effort still needs it; only the effortFrom call dropped it
  - preflight.test.ts and parallel.test.ts pin only stage `default` efforts — no change needed
  - rewrote non-string/empty-effort cases to put the bad value in `default` (they now fall back to the defaults file `high`); added a case: stage with only `models` falls back to the defaults file; split vibe's `--thinking`/no-`--effort` asserts into two tests
  - the worktree had no node_modules: ran `npm ci` at the repo root so vitest could run the red-first check
  - red confirmed: agent.test.ts#ignores a leftover per-model effort for the session's model and passes the stage's effort failed with Expected "low", Received "xhigh" (per-model lookup still wins)
- [x] Step 2 — wizard `currentEffort` reads only the stage's saved `default` (typed → saved for the kept agent → default); `chosenEffort` writes only `{ default }` per stage, so leftover `models` keys are dropped on save; `otherModelEfforts`, `chosenStageEffort` and the `ownEntry` helper deleted
  - the per-model lookup in `currentEffort` used to ignore `keepsSavedAgent`; now only the agent-guarded `savedEffort` remains, so a stage with only `models` shows the agent default and saves nothing
  - dropped the section test "ignores a saved model effort for a model named like an Object member": no model-keyed lookup is left to guard
  - prompts.test.ts, screen-prompts.test.ts, run-install.test.ts and run.test-harness.ts pin no per-model efforts — no change needed; only section.test.ts and wizard.test.ts were rewritten
  - red confirmed: section.test.ts#shows the stage's saved effort and ignores a leftover per-model effort failed with Expected "low", Received "xhigh" (per-model lookup still wins in currentEffort)
- [x] Step 3 — settings format: `StageEffort` holds only `default`; `allowListedStageEffort` reads only `default` (a stage with only `models` reads as absent), `allowListedModelEfforts` deleted, `assertStageEffortShape` no longer checks `models`, so a write drops any `models` key — malformed or not — instead of throwing
  - config.test.ts: per-model round-trip → stage-only round-trip; new test reads a leftover `models` as ignored and drops it on the next save (via writeAgentsSetting); `only per-model efforts` added to the reads-no-effort cases; the two `rejects a non-object models record / non-string model effort` cases removed (a `models` value is now dropped, never asserted — covered in the drop-on-write test); `keeps a model named __proto__` test deleted (no model-keyed record left); Config `saveEffort` round-trip now uses `{ default: 'xhigh' }`
  - security: the removal only shrinks the allow-listed read surface (A05); the prototype-less record that guarded `__proto__` model names went with it
  - red confirmed: config.test.ts#ignores a leftover per-model effort on read and drops it on the next save failed with the read effort still holding `models: { "gpt-5.3-codex": "xhigh" }` (allowListedStageEffort still reads models)
- [x] Step 4 — README line 72 rewritten to one saved effort per stage: shown current effort is the stage's saved one, a leftover per-model `models` key is ignored and dropped on the next save, a session runs with its stage's effort, else the default
  - changelog history and index.html left untouched as planned; no test (docs only); security lens: no routing match for a docs-only change
- [x] Fix 1 — section.test.ts passes `models` in typed EffortSetting literals — excess-property type errors — added a `leftoverEffort(value: unknown): EffortSetting` helper; the three leftover v0.11.x literals now go through it, assertions unchanged [correctness c1]
- [x] Fix 2 — wizard.test.ts passes `models` in a typed SectionEffort.previous literal — excess-property type error — added a local `leftoverEffort` helper (same as section.test.ts) and imported `EffortSetting`; the leftover `previous` value goes through it, assertions unchanged [correctness c1]
- [x] Fix 3 — No stage-tag test with a leftover per-model effort — the vibe `agentTag` test now saves a leftover `models: { 'mistral-large-latest': 'max' }` next to `default: 'medium'` and still expects `[vibe / mistral-large-latest / medium]`; title states the ignored per-model effort (test-only, no OWASP routing match) [correctness c1]
- [x] Fix 4 — New config test checks read and save in one test, with an act between the asserts — split into `ignores a leftover per-model effort on read` and `drops a leftover per-model effort on the next save`, sharing a `leftoverPerModelEffort` settings-file constant; assertions unchanged (test-only, no OWASP routing match) [maintainability c1]
- [x] Fix 5 — Section effort tests mix display and save asserts, and act between asserts — split each into two one-behaviour tests in `section.test.ts`: saved stage effort / effort kept after `setModel` (now in arrange), and default effort shown / nothing saved for a stage with only per-model efforts; assertions unchanged (test-only, no OWASP routing match) [maintainability c1]
- [x] Fix 6 — `leftoverEffort` test helper is duplicated in two test files — moved it to the new `packages/workflow/cli/src/wizard/effort.test-harness.ts` (build-excluded `*.test-harness.ts` convention); `section.test.ts` and `wizard.test.ts` import it, local copies and the now-unused `EffortSetting` import in `wizard.test.ts` removed [maintainability c1]
- [x] Fix 7 — Renamed vibe effort test keeps the `--effort` check apart but still checks only one flag — renamed the test to `never passes vibe its effort as --effort`, body unchanged (test-only, no OWASP routing match) [maintainability c1]

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test — run the setup wizard against a settings file holding a stage `default` plus a leftover per-model `models` entry: the same setup questions show, the stage's saved effort is shown as current, and the save drops the `models` key

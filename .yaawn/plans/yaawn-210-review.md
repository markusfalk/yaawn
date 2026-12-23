# Review: #210

## Verdict

blocking: 2
findings: 7

- Correctness & robustness, cycle 1, part 1 of 1: The runtime changes follow plan steps 1–4 and Design Decisions 3, 4, 7 and 8: resolution, wizard save and settings format drop `models` correctly, and the README sentences are rewritten. But test fixtures in this part still pass `models` inside typed `EffortSetting` literals after `StageEffort` lost the key, so the type check fails.
- Security & privacy, cycle 1, part 1 of 1: The change only removes the per-model effort branch: settings reads still go through own-key lookups and an allow-list, and every effort still passes the per-agent plain-word checks before it reaches an agent CLI. The dropped model-keyed record shrinks the attack surface (no user-named keys are read any more). Good enough to ship from a security view.
- API & contract design, cycle 1, part 1 of 1: The settings-format change keeps the `effort.<stage>.default` shape and treats leftover `models` like any unknown key on read and write, as Design Decisions 3, 4 and 7 and ADR 0005 settle. The exported `configuredEffort(kind)` and `StageEffort` changes have every caller updated, and the README states the new contract accurately. Good enough to ship from a contract view.
- Performance & scalability, cycle 1, part 1 of 1: The change only removes work: `sessionEffort` no longer resolves the session's model (the `modelFrom` call is gone), and the per-model allow-listing, shape checks and wizard merges are dropped. Nothing new runs per session or per stage. Good to ship from this perspective.
- Accessibility, cycle 1, part 1 of 1: The only user-facing changes are the README's effort wording and the setup wizard's current-effort value. No prompt label, terminal message, color or keyboard flow changes, and the removed shape errors add no new output. Good enough to ship from this perspective.
- Maintainability & clean code, cycle 1, part 1 of 1: The removal is clean: dead helpers (`allowListedModelEfforts`, `ownEntry`, `otherModelEfforts`, `chosenStageEffort`) are gone, nothing unused is left, and names and comments match the new behavior. A few new tests check two behaviors in one test, and one test helper is duplicated. Good enough to ship.

## Blocking findings

### 1. section.test.ts passes `models` in typed EffortSetting literals — excess-property type errors

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/section.test.ts:509`
- **What is wrong:** Plan step 3 removes `models` from `StageEffort` (`packages/workflow/cli/src/config/agents.ts:174`), and `EffortSetting` is `Partial<Record<ModelStage, StageEffort>>`. `effortSection(previous?: EffortSetting)` gets fresh object literals that still hold `models`: lines 509, 550 and 560–561 (`{ review: { default: 'low', models: {...} } }`, `{ review: { models: {...} } }`, `{ review: { models: ... }, fix: { default: 'low', models: ... } }`). TypeScript checks excess properties in nested fresh literals, so each one fails with "'models' does not exist in type 'StageEffort'". The root `tsconfig.json` includes `packages/workflow/cli/src/**/*.ts`, test files too, so `npm run typecheck` breaks. Vitest does not type-check, so the tests still pass and the error stays hidden until the type check runs. I could not run `tsc` under the read-only contract. The finding rests on TypeScript's documented excess-property rule.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.test.ts`, build the leftover v0.11.x shapes as untyped data and cast them at the call: for example `effortSection({ review: { default: 'low', models: { ... } } } as unknown as EffortSetting)`, or use a small helper `legacyEffort(value: unknown): EffortSetting`. The test then still shows that a leftover `models` key the type no longer allows is ignored.
- **Action:** fixed — the three leftover v0.11.x effort literals now go through a `leftoverEffort(value: unknown): EffortSetting` helper, assertions unchanged, `packages/workflow/cli/src/wizard/section.test.ts`

### 2. wizard.test.ts passes `models` in a typed SectionEffort.previous literal — excess-property type error

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:1540`
- **What is wrong:** `wizardWithAllSections(models?, effort?: SectionEffort, ...)` gets `previous: { review: { default: 'low', models: { 'saved-review': 'xhigh', other: 'max' } }, ... }` as a fresh literal. Since plan step 3 removed `models` from `StageEffort`, this is an excess-property error under `npm run typecheck`, the same as finding 1.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, cast the leftover-shaped `previous` value (for example `as unknown as EffortSetting`) or build it through a helper typed `unknown`. Keep the test's intent: a leftover per-model entry is shown as the stage's effort and dropped on save.
- **Action:** fixed — the leftover `previous` effort value now goes through a local `leftoverEffort` helper (with an `EffortSetting` import), assertions unchanged, `packages/workflow/cli/src/wizard/wizard.test.ts`

## Non-blocking findings

### 3. No stage-tag test with a leftover per-model effort

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:449`
- **What is wrong:** `tagEffort` in `agent.ts:541` lost its model keying, but its rewritten test (`names the effort saved for the vibe session's stage`) now saves only `{ default: 'medium' }`. Nothing proves that the `[agent / model / effort]` tag ignores a leftover `models` entry for the tagged model. Only `agentCli` has a test for that. A regression that put per-model lookup back into the tag path alone would pass every test in this part.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, give the vibe `agentTag` case a leftover entry: `effort: { fix: { default: 'medium', models: { 'mistral-large-latest': 'max' } } }`, and keep the expected tag `[vibe / mistral-large-latest / medium]`.
- **Action:** fixed — the vibe `agentTag` test saves a leftover per-model `models` entry (`max`) beside the stage `default` (`medium`) and still expects the `medium` tag, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`

### 4. New config test checks read and save in one test, with an act between the asserts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:1520`
- **What is wrong:** `ignores a leftover per-model effort on read and drops it on the next save` reads, asserts, then saves and asserts again. That is two behaviors in one test and Arrange-Act-Assert-Act-Assert. It breaks the "One assert per test" and "AAA pattern" testing rules in `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`. When the read assert fails, the save behavior is never checked.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, split it into two tests that share the same leftover settings file: `ignores a leftover per-model effort on read` (asserts `readEffortSetting`) and `drops a leftover per-model effort on the next save` (calls `writeAgentsSetting` and asserts the file text).
- **Action:** fixed — split into `ignores a leftover per-model effort on read` and `drops a leftover per-model effort on the next save`, sharing a `leftoverPerModelEffort` settings-file constant, `packages/workflow/cli/src/config/config.test.ts`

### 5. Section effort tests mix display and save asserts, and act between asserts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/section.test.ts:512`
- **What is wrong:** `shows the stage's saved effort and ignores a leftover per-model effort` asserts `currentEffort`, then calls `setModel`, then asserts again (AAA broken). `shows the default effort for a stage with only per-model efforts and saves nothing for it` (line 555) asserts both `currentEffort` and `chosenEffort`, so two behaviors in one test. Both break the "One assert per test" and AAA rules in `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.test.ts`, split each into two tests. For line 512: one for the saved stage effort, one for the stage effort after a model switch (call `setModel` in the arrange step). For line 555: one for `currentEffort` falling back to the default, one for `chosenEffort` saving nothing.
- **Action:** fixed — split each test into two one-behaviour tests (`setModel` now in the arrange step; default effort shown and nothing saved checked apart), `packages/workflow/cli/src/wizard/section.test.ts`

### 6. `leftoverEffort` test helper is duplicated in two test files

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:1125`
- **What is wrong:** The same `leftoverEffort(value: unknown): EffortSetting` helper, with the same doc comment, is defined in `wizard.test.ts:1125` and `section.test.ts:449`. This is small, but it duplicates the one place that says how the tests build a pre-v0.12 settings shape, which goes against DRY in `.yaawn/instructions/yaawn-clean-code.typescript.instructions.md`.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, import the helper from one shared test module instead of defining it again. For example, export it from a small wizard test-helper file next to the tests, and use it in both `wizard.test.ts` and `section.test.ts`. Keeping both copies is also acceptable if the project wants no shared test module for a two-line helper.
- **Action:** fixed — `leftoverEffort` moved to the new `packages/workflow/cli/src/wizard/effort.test-harness.ts` and imported by `wizard.test.ts` and `section.test.ts`; both local copies removed

### 7. Renamed vibe effort test keeps the `--effort` check apart but still checks only one flag

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:202`
- **What is wrong:** `passes vibe its effort as --thinking, never as --effort` says two things in its name (`--thinking` and not `--effort`), but it asserts only `not.toContain('--effort')`. The `--thinking` part is covered by the test above it. So the name promises more than the test checks, which makes it harder to read ("descriptive test names that explain the behavior being tested").
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, rename the test to `never passes vibe its effort as --effort`, so the name matches its one assert.
- **Action:** fixed — renamed the test to `never passes vibe its effort as --effort`, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`

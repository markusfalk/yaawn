# Review: #210 — Correctness & robustness, part 1 of 1

## Verdict

blocking: 2
findings: 3
judged: yes
reviewed: all

The runtime changes follow plan steps 1–4 and Design Decisions 3, 4, 7 and 8: resolution, wizard save and settings format drop `models` correctly, and the README sentences are rewritten. But test fixtures in this part still pass `models` inside typed `EffortSetting` literals after `StageEffort` lost the key, so the type check fails.

## Findings

### 1. section.test.ts passes `models` in typed EffortSetting literals — excess-property type errors

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/section.test.ts:509`
- **What is wrong:** Plan step 3 removes `models` from `StageEffort` (`packages/workflow/cli/src/config/agents.ts:174`), and `EffortSetting` is `Partial<Record<ModelStage, StageEffort>>`. `effortSection(previous?: EffortSetting)` gets fresh object literals that still hold `models`: lines 509, 550 and 560–561 (`{ review: { default: 'low', models: {...} } }`, `{ review: { models: {...} } }`, `{ review: { models: ... }, fix: { default: 'low', models: ... } }`). TypeScript checks excess properties in nested fresh literals, so each one fails with "'models' does not exist in type 'StageEffort'". The root `tsconfig.json` includes `packages/workflow/cli/src/**/*.ts`, test files too, so `npm run typecheck` breaks. Vitest does not type-check, so the tests still pass and the error stays hidden until the type check runs. I could not run `tsc` under the read-only contract. The finding rests on TypeScript's documented excess-property rule.
- **Suggested change:** In `packages/workflow/cli/src/wizard/section.test.ts`, build the leftover v0.11.x shapes as untyped data and cast them at the call: for example `effortSection({ review: { default: 'low', models: { ... } } } as unknown as EffortSetting)`, or use a small helper `legacyEffort(value: unknown): EffortSetting`. The test then still shows that a leftover `models` key the type no longer allows is ignored.

### 2. wizard.test.ts passes `models` in a typed SectionEffort.previous literal — excess-property type error

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:1540`
- **What is wrong:** `wizardWithAllSections(models?, effort?: SectionEffort, ...)` gets `previous: { review: { default: 'low', models: { 'saved-review': 'xhigh', other: 'max' } }, ... }` as a fresh literal. Since plan step 3 removed `models` from `StageEffort`, this is an excess-property error under `npm run typecheck`, the same as finding 1.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, cast the leftover-shaped `previous` value (for example `as unknown as EffortSetting`) or build it through a helper typed `unknown`. Keep the test's intent: a leftover per-model entry is shown as the stage's effort and dropped on save.

### 3. No stage-tag test with a leftover per-model effort

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:449`
- **What is wrong:** `tagEffort` in `agent.ts:541` lost its model keying, but its rewritten test (`names the effort saved for the vibe session's stage`) now saves only `{ default: 'medium' }`. Nothing proves that the `[agent / model / effort]` tag ignores a leftover `models` entry for the tagged model. Only `agentCli` has a test for that. A regression that put per-model lookup back into the tag path alone would pass every test in this part.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, give the vibe `agentTag` case a leftover entry: `effort: { fix: { default: 'medium', models: { 'mistral-large-latest': 'max' } } }`, and keep the expected tag `[vibe / mistral-large-latest / medium]`.

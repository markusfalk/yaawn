# Progress: #188 — Setup wizard suggests opus as the model for codex stages instead of codex own defaults

## Steps

- [x] Step 1 — `currentModel` uses the saved model only via new private `savedModel(stage)`, gated by `keepsSavedAgent(stage)` (saved agent set and === `stageAgent(stage)`); reuse `keepsSavedAgent` for effort in step 2
  - worktree had no `node_modules`; ran `npm ci --ignore-scripts` to run vitest
  - security lens: no new input or trust boundary — nothing to mitigate
  - red confirmed: section.test.ts#suggests the new agent's default instead of a model saved for another agent, and does not save the stale model failed with expected 'opus' to be 'c-implement'
- [x] Step 2 — `currentEffort` uses the saved stage-level effort (`default`) only via new private `savedEffort(stage)`, gated by `keepsSavedAgent(stage)`; `chosenEffort` drops the stale value automatically
  - per-model efforts (`models`) stay ungated: they are keyed by model name, so they already apply only to that model, and other models' saved efforts are still kept on save (test asserts `{ review: { models: { other: 'high' } } }`)
  - security lens: no new input or trust boundary — nothing to mitigate
  - red confirmed: section.test.ts#suggests the new agent's default instead of a stage effort saved for another agent, and does not save the stale effort failed with expected 'low' to be 'medium'
- [x] Step 3 — edge tests in new `describe('Section saved model and effort per stage agent')` (section.test.ts): unchanged agent, switch away and back, no saved agent, re-typed model/effort wins and saved unchecked
  - no production code: steps 1–2 already implement the behaviour, so the 4 tests pass at once; proved they bite by mutating `keepsSavedAgent` (section.ts restored byte-identical): `return true` failed "switch away and back" + "no saved agent", `return false` failed "unchanged agent" + "switch away and back"
  - no `red confirmed:` line — the step writes tests only, no code that makes a failing test pass
  - helper `savedClaudeSection(previousAgents: AgentsSetting = …)` typed via `AgentsSetting` (added to the test's config import) so `{}` type-checks
  - security lens: tests only, no new input or trust boundary — nothing to mitigate
- [x] Fix 1 — Remove redundant helper comments — removed the what-comments on `savedModel`, `keepsSavedAgent`, `savedEffort` in section.ts; names kept, no behaviour change [maintainability c1]
- [x] Fix 2 — Separate independent behaviors in the new tests — split the 6 new multi-assert tests in section.test.ts into 22 one-assert tests in nested describes with per-condition factories (switch away and switch back separated); all original expectations kept [maintainability c1]

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test — run the setup wizard again on a project with a saved Claude stage model, switch the stage to Codex, and check the model prompt suggests Codex's own default for that stage

## Verification fixes

- verify-fix-1 — `npm test` — four wizard tests still expected a saved stage model or effort to apply without a matching saved stage agent, the behaviour the plan's agent-match rule (Design Decision 3) removes; their fixtures now save the stage agent the value was saved for. The three subprocess timeouts in the log (main-update-conflict.test.ts, verify-stage.test.ts) pass alone (~3–4 s) and in a full `npm test` rerun, so they came from suite load and were left unchanged. Security lens: test fixtures only, no new input or trust boundary — nothing to mitigate; changed tests: packages/workflow/cli/src/wizard/wizard.test.ts — "shows the previously saved models as current…", "asks one effort per stage…", "shows the effort saved for the stage's model…" now save the codex stage agent alongside the saved review/fix values; "prefills each stage from the saved agents, models and efforts…" now proves a saved model is prefilled for the unchanged implement agent (claude) and that review, saved under vibe and now codex, gets codex's default instead of the stale 'saved-review'
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/cli/src/wizard/wizard.test.ts`

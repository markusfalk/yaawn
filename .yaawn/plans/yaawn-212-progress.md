# Progress: #212 — Vibe stages default to mistral-large-latest instead of Mistral 5 Flash

## Steps

- [x] Step 1 — vibe defaults in yaawn-model-defaults.json set to mistral-5-0-flash for all five stages; agentTag vibe assertions (agent.test.ts lines 446, 454) now expect mistral-5-0-flash
  - worktree had no node_modules; ran `npm ci --ignore-scripts` (gitignored) so vitest could run
  - security lens: static default model ID only — no OWASP routing match, no mitigation needed
  - red confirmed: agent.test.ts#agentTag: vibe (both tests) failed with AssertionError — received `[vibe / mistral-large-latest / …]`, expected `mistral-5-0-flash`
- [x] Step 2 — agent.test.ts fixtures (lines 193, 451) now key the leftover per-model effort on `mistral-5-0-flash`
  - why it matters: after step 1 the old `mistral-large-latest` key no longer matched the default model, so both "ignoring a leftover per-model effort" tests passed vacuously; keyed on the real default they prove the ignore again
  - no new test written → no red-first line; security lens: test-fixture string only, no OWASP routing match
- [x] Step 3 — Vibe column of the Models defaults table in packages/workflow/agents/skills/yaawn-implement/SKILL.md now reads mistral-5-0-flash for all five stages
  - column re-padded to the shorter value to keep the prettier table alignment; no `.yaawn/` copy touched (sync only at end of /yaawn-verify)
  - no new test written → no red-first line; security lens: doc text only, no OWASP routing match
- [x] Step 4 — index.html line 998 Vibe default mention now reads `mistral-5-0-flash`
  - only the model `<code>` swapped; surrounding effort text left as is (out of scope); line got shorter, so prettier wrapping is unchanged
  - no new test written → no red-first line; security lens: static website text only, no OWASP routing match
  - last plan step: plan file has no `## Acceptance Criteria` section, so AC → tests keeps its single n/a line

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done) — applies: step 4 changes the website `index.html`; check the Vibe default mention renders correctly

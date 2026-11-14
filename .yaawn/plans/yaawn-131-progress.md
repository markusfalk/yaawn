# Progress: #131 — Make thinking effort configurable per session stage during setup

## Steps

- [x] Step 1 — added `agents/lib/yaawn-effort-defaults.json` (copilot medium, claude high, no vibe) and `sessionEffort(agent, kind)` in agent.ts; `--effort` now passed to copilot and claude, vibe args untouched
  - red confirmed: agent.test.ts#passes the effort configured for the session's model to copilot failed with expected 'medium' to be 'xhigh' (hardcoded copilotEffort)
  - `defaultModel` generalised into `defaultFor(url, setting, agent, kind)` shared by model and effort defaults; settings read via `settingsOrThrow()` (corrupt file fails closed, same as models)
  - claude's `--effort` sits right after `--model`; per-model key uses `sessionModel(agent, kind)`
  - test not run green this session (session rules forbid runs beyond red-first) — verify in /yaawn-verify-executed-plan
  - security: value spawned as a separate argv entry, never a shell; read via `Object.hasOwn`; not validated by design (Decision 10)
  - README tree line for the new defaults file left for Step 6
- [x] Step 2 — extended agent.test.ts: precedence (model > stage > defaults file), non-string entry absent, unsupported value passed through, claude `--effort`, per-model key = resolved model, vibe unchanged, changed setting only for new sessions
  - no `red confirmed:` line: the step writes tests only, no production code (behaviour shipped in Step 1); tests not run this session (session rules) — verify in /yaawn-verify-executed-plan
  - vibe test compares the whole AgentCommand (args + env) with and without `effort` settings
- [x] Step 3 — SKILL.md: flag-table row now `--effort <level>`, claude command line gains `--effort <level>`, new `### Thinking effort` section (defaults file, per-stage/per-model override, precedence, read at session start, no validation, Vibe unchanged)
  - added a dedicated section instead of only rewording the table row, so the row stays short and the table's column widths unchanged
- [x] Step 4 — CLI config: `SETTING_EFFORT`, `StageEffort`/`EffortSetting`, `readEffortSetting`/`writeEffortSetting` + allow-list in agents.ts; new `config/effort-defaults.ts` (`EFFORT_DEFAULTS_FILE`, `EFFORT_AGENTS` = copilot+claude, `isEffortAgent`, `decodeEffortDefaults`); `Config.previousEffort`/`saveEffort`/`effortDefaults`; exports in index.ts; tests in config.test.ts
  - red confirmed: config.test.ts#round-trips a stage effort and a per-model effort failed with expected undefined to equal the saved effort (stub readEffortSetting/writeEffortSetting)
  - read is lenient (wrong types/empty strings/unknown keys dropped, like `models`); write throws TypeError on wrong types before writing, then drops unknown keys and empty values; empty result removes the `effort` key
  - per-model records are built with `Object.create(null)` so a model named `__proto__` stays a plain entry (security: no prototype pollution); defaults decoder is strict and rejects a `vibe` section
  - Step 5 wizard should use `EFFORT_AGENTS`/`isEffortAgent` to skip the effort section for vibe, and `effortDefaults(packageRoot)[agent][stage]` as the shown default
  - tests and tsc not run this session (session rules; `npx tsc` not installed at root) — verify in /yaawn-verify-executed-plan
- [x] Step 5 — wizard `effort-list` section after models-list in wizard.json (stage effort + resolved-model effort per stage, saved value else defaults file shown), flow in section/build/prompts/wizard.ts, wired in install.ts via previousEffort/saveEffort; tests in wizard/section/config/run-install tests
  - red confirmed: packages/workflow/cli/src/wizard/wizard.test.ts#asks one effort per stage and per resolved model and returns the typed efforts failed with expected the effort prompt defaults [ 'medium', 'high', … ] but got [ undefined × 5 ] (no effort section asked yet)
  - resolved model = typed in models section this run, else saved, else agent default; model input defaults to the stage's current effort (mirrors spawn precedence)
  - only values differing from defaults saved; saved efforts of other models kept; vibe (not `isEffortAgent`) skips the section with no note and keeps saved efforts
  - step counter counts only asked sections; wizard.json section indices in config.test.ts shifted by one; `ownModel` helper renamed `ownStageValue`; `typingModelPrompts` test helper now types only into model prompts
  - `run.test-harness.ts` copies the effort defaults file into the fake package; items.ts/prompts.test.ts/items.test.ts needed no change
  - ran `npm ci` at root for the red run (node_modules was empty); other tests/tsc not run — verify in /yaawn-verify-executed-plan
  - security: input trimmed, never validated or shelled; per-model lookups guard Object members (test: ignores a saved model effort for a model named like an Object member)
- [x] Step 6 — README: tree line for `lib/yaawn-effort-defaults.json`, new setup step "Overnight thinking effort" after "Overnight models" (two inputs per stage, current/default, no check, only differing efforts saved as `effort` with example, spawn precedence, hand edits, new sessions only, Vibe skips), `effort-list` added to the wizard.json kind list
  - docs only: no test, no `red confirmed:` line; security lens: nothing to mitigate (no code)
- [x] Step 7 — ran `npm run sync:self`: SKILL.md, scripts/agent.ts, scripts/agent.test.ts and new lib/yaawn-effort-defaults.json copied into `.yaawn/`
  - repo verification commands (tests, tsc, lint, sync guard test) not run: session rules forbid runs beyond red-first — left to /yaawn-verify-executed-plan (recorded under Manual checks)
  - all AC-1..AC-8 already mapped in AC → tests; none added
- [x] Fix 1 — Wizard help text contradicts the settled “no Vibe note” decision — removed the "Copilot and Claude Code only" note from the effort paragraph of `messages.help` in packages/workflow/config/wizard.json (plan Q3); help text only, no security route matched

## AC → tests

- AC-1 ← packages/workflow/cli/src/wizard/wizard.test.ts#asks one effort per stage and per resolved model and returns the typed efforts, packages/workflow/cli/src/wizard/wizard.test.ts#keys the model effort by the model typed in the models section, packages/workflow/cli/src/wizard/section.test.ts#shows the overnight agent's default effort for the stage and its model
- AC-2 ← packages/workflow/cli/src/config/config.test.ts#round-trips a stage effort and a per-model effort, packages/workflow/cli/src/config/config.test.ts#round-trips the saved effort, replacing the earlier one, packages/workflow/cli/src/wizard/section.test.ts#chooses only the efforts that differ from the defaults and keeps other models' saved efforts, packages/workflow/cli/src/cli/run-install.test.ts#saves the typed efforts and shows them as current on the next run
- AC-3 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#passes an unsupported effort through unchanged, packages/workflow/cli/src/config/config.test.ts#saves an unsupported effort without checking it, packages/workflow/cli/src/wizard/section.test.ts#keeps the current effort on an empty answer and takes any other level unchecked
- AC-4 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#passes the effort configured for the session's model to copilot, packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#falls back to the stage's effort when the session's model has none, packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#falls back to the defaults file when no effort is configured, packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#passes the effort configured for the stage to claude, packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#keys the per-model effort by the model resolved for the session, packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#treats a non-string effort entry as absent
- AC-5 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#starts vibe unchanged by configured efforts, packages/workflow/cli/src/cli/run-install.test.ts#skips the effort section and keeps the saved efforts for vibe
- AC-6 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#passes an unsupported effort through unchanged
- AC-7 ← packages/workflow/cli/src/config/config.test.ts#round-trips the saved effort, replacing the earlier one, packages/workflow/cli/src/wizard/wizard.test.ts#shows the saved efforts as current and keeps them on enter, packages/workflow/cli/src/wizard/section.test.ts#shows the saved efforts as current, keyed by the resolved model, packages/workflow/cli/src/cli/run-install.test.ts#saves the typed efforts and shows them as current on the next run
- AC-8 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.test.ts#gives a changed effort only to sessions started afterwards

## Manual checks (for the human, after the run)

- manual ui test — the setup wizard gains a thinking-effort section (Definition of Done)
- run the repo's verification commands (tests incl. the sync:self guard test, tsc, lint) — plan Step 7, not run overnight per session rules

## Verification fixes

- verify-fix-1 — `npm test` — own — the new wizard effort test expected the verify model-effort prompt to default to "medium" after "turbo" was typed as the verify stage effort, contradicting the designed fallback (model effort → stage current effort) that the same test already asserts for implement; code unchanged, security lens: test-only change, no risk; changed tests: packages/workflow/cli/src/wizard/wizard.test.ts — last effort-prompt default corrected to "turbo"
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/cli/src/wizard/wizard.test.ts`

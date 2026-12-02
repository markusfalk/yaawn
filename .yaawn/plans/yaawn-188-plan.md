### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Why does the shown model suggestion follow the previously saved agent (opus) after the stage's agent is switched to codex, while the saved result and the overnight run resolve the codex default? | /yaawn-grill-design | The settings models are keyed by stage only, and `Section.currentModel` preferred the saved stage model over the current agent's default — fixed by the agent-match rule below |
| 2 | Does the wrong suggestion also appear when codex is the only checked agent in the setup? | /yaawn-grill-design | Yes — the saved stage model applied regardless of the options offered; the fix covers this case too |
| 3 | If the shown opus suggestion is submitted as typed text, is it saved as the codex stage's model and rejected by the codex CLI at session start? | /yaawn-grill-design | Yes — typed models are saved unchecked and the codex CLI reports an unsupported model at session start; unchanged by design |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | The fix is a corrected suggestion in the setup wizard; no old path stays behind a flag (flag: no recorded in /yaawn-refine) |
| 2 | Domain access | Installer CLI wizard owns the change (`packages/workflow/cli/src/wizard`); the agent payload launcher is untouched | No cross-domain call; `sessionModel` in the agent payload already resolves saved model ?? agent default and stays as is |
| 3 | Saved-value applies rule | A saved per-stage model or effort applies only when the stage's saved agent is set and equals the agent chosen in this run | Stale values from a previous agent are no longer suggested and drop out on the next save; a re-typed value still wins, unchecked |
| 4 | Effort scope | The same agent-match rule applies to the saved stage effort | The stage-level saved effort had the same staleness shape; included in this fix |
| 5 | Migration | None — the settings file format is unchanged | Stale entries are ignored at suggestion time and replaced wholesale on the next save; nothing to roll back |
| 6 | Typed models | Unchecked — saved as typed; the agent CLI rejects an unsupported model at session start | Documented behavior of the settings readers; the issue only requires the suggestion to be right |
| 7 | Expected behavior | Codex stages suggest codex per-stage defaults (gpt-6.1-sol / gpt-6-luna / gpt-6.1-terra) | From the issue; matches the fresh-project behavior and the overnight run's resolution when no custom model is saved |
| 8 | ADR: interactive only | The installer requires a TTY for every command; no headless path exists to fix | Settled by yaawn-0001-terminal-input-only-from-interactive-installer.adr.md; the fix is only about the shown suggestion |
| 9 | ADR: runtime-read config | The per-agent per-stage model defaults ship as `yaawn-model-defaults.json` in the agent payload and are read at runtime — unchanged; the fix resolves against these defaults | Settled by yaawn-0002-installer-config-is-json-read-at-runtime.adr.md |

### Files to Change

- `packages/workflow/cli/src/wizard/section.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`

### LLM Plan

1. **[installer CLI wizard]** Vertical slice — make the saved model agent-aware in `Section.currentModel` in `packages/workflow/cli/src/wizard/section.ts`: a saved model for a stage counts only when `previousAgents[stage]` is set and equals `stageAgent(stage)`; otherwise resolve to `defaultModel(stage)`. Prove with a single test in `packages/workflow/cli/src/wizard/section.test.ts`: with a saved model and saved agent claude, after `setStageAgent(stage, 'codex')` the `currentModel` returns codex's default for the stage and `chosenModels()` omits that stage. Green before any further test is written.
2. **[installer CLI wizard]** Apply the same applies-rule to the saved stage effort in `currentEffort`/`chosenEffort` in `packages/workflow/cli/src/wizard/section.ts`, so a stale stage effort saved under the old agent is neither suggested nor re-saved; `chosenModels`/`chosenEffort` then drop stale entries automatically because the resolved value equals the new agent's default. Cover the effort cases in `packages/workflow/cli/src/wizard/section.test.ts`.
3. **[installer CLI wizard]** Edge tests in `packages/workflow/cli/src/wizard/section.test.ts`: an unchanged agent keeps its saved model/effort suggested and saved; switching away and back re-applies them; a stage with no saved agent gets the chosen agent's default; a re-typed model or effort still wins and is saved unchecked.

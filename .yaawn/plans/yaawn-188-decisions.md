# Decisions: #188 — Setup wizard suggests opus as the model for codex stages instead of codex own defaults

## Decisions

- Summary: Codex stage shows opus as the suggested model instead of codex's own default — One problem, plain words, no solution — wording approved as is (from issue)
- Steps to reproduce: Project with saved stage agents, several agents checked, codex picked per stage, full-screen wizard — Deterministic — happens every time in that project; a fresh project shows the correct defaults (from issue)
- Current behavior: Model prompt suggests opus for every codex stage; keeping it saved nothing and the run used the codex default — As reported by the developer (from issue)
- Expected behavior: Codex per-stage default models suggested (sol/luna/terra) — Matches the documented agent-default behavior and the fresh-project behavior (from issue)
- Environment: @yaawn/workflow 1.0.0 from npm, macOS, full-screen setup wizard — What the reported run used (from issue)
- Rollout flag: flag: no — The fix is a corrected suggestion in the setup wizard; no old path stays behind a flag (from issue)

## Questions

- Why does the shown model suggestion follow the previously saved agent (opus) after the stage's agent is switched to codex, while the saved result and the overnight run resolve the codex default? — owner: /yaawn-grill-design (from issue)
- Does the wrong suggestion also appear when codex is the only checked agent in the setup? — owner: /yaawn-grill-design (from issue)
- If the shown opus suggestion is submitted as typed text, is it saved as the codex stage's model and rejected by the codex CLI at session start? — owner: /yaawn-grill-design (from issue)
- Rollout strategy: ship directly (no flag) — The fix is a corrected suggestion in the setup wizard; no old path stays behind a flag (from issue Rollout flag row: flag: no)
- Seam exploration: n/a — ship directly uses no flag
- Installer ADR yaawn-0002: installer config is JSON files in config/ and the agent payload read at runtime, validated strictly on load — the per-agent per-stage model defaults ship as yaawn-model-defaults.json in the agent payload and are read at runtime — settled by yaawn-0002-installer-config-is-json-read-at-runtime.adr.md (from ADR)
- Installer ADR yaawn-0001: every command of the installer requires a TTY; no headless fallback — the setup wizard is interactive-only, so the fix is only about the shown suggestion — settled by yaawn-0001-terminal-input-only-from-interactive-installer.adr.md (from ADR)

## Decisions

- Stale saved model on agent switch: dropped — neither suggested nor re-saved when the stage's agent changes; only re-typing it explicitly saves it (taken unchecked, as today)
- Saved model applies rule: a saved model counts only when the stage's saved agent (previousAgents) equals the agent chosen in this run; otherwise the new agent's default is suggested
- Fix location: in Section (currentModel/chosenModels in packages/workflow/cli/src/wizard/section.ts), so the shown suggestion, the saved result, and the per-model effort lookup all resolve against the current agent's default
- Domain ownership: the installer CLI wizard (packages/workflow/cli/src/wizard) owns the change; the overnight launcher in the agent payload (agent.ts sessionModel) is untouched — no cross-domain call
- Effort scope: the same agent-match rule applies to the saved stage effort (stage default and per-model entries), so a stale effort from the old agent is neither suggested nor re-saved — currentEffort/chosenEffort resolve like the model
- Edge, no saved agent: with no saved agent for a stage the saved model never matches — the chosen agent's default is suggested (the applies rule requires a saved agent present and equal to the current one)
- Data migration: none — the settings format is unchanged; stale entries are ignored at suggestion time and replaced wholesale on the next save (writeModelsSetting replaces the whole models/effort keys); no install-time migration of consumer settings
- Typed models stay unchecked: a model typed for the new agent is saved as typed; the agent CLI reports an unsupported model at session start (documented in readModelsSetting); the fix only corrects the suggestion
- Issue Q1 answer: the suggestion followed the old agent because the settings models are keyed by stage only and Section.currentModel prefers the saved stage model over the current agent's default — resolved by the agent-match rule
- Issue Q2 answer: yes — the wrong suggestion also appears when codex is the only checked agent, same mechanism (previousModels applies regardless of the options offered); the fix covers it
- Issue Q3 answer: yes — a typed opus is saved as the stage's model override and the codex CLI rejects it at session start; typed models stay unchecked by design
- Switch-back edge: when the chosen agent equals the saved agent again in the same run, the saved model/effort apply again and are kept on save — the applies rule is evaluated per resolution, not latched for the run
- Verification level: unit tests in packages/workflow/cli/src/wizard/section.test.ts at the Section public API; prompts.ts and screen-prompts.ts unchanged and covered by their existing tests; step 1 is the vertical slice (one test, green before the rest)
- Scope: every part traces to issue #188 (the wrong suggestion) plus the grilled effort inclusion — nothing else
- Approach alternatives: re-keying the settings models by agent was rejected (would need a consumer-settings migration at 1.0.0); fixing only the prompt default was rejected (chosenModels would still re-save the stale value); the Section resolution was chosen
- Data flow / interfaces: no signature changes — currentModel/chosenModels/currentEffort/chosenEffort keep their signatures, only their resolution changes; callers in prompts.ts, screen-prompts.ts, wizard.ts, install.ts are untouched
- Failure/edge: unreadable settings read as absent (previousModels/previousAgents undefined) so defaults apply — unchanged; agent narrowed out of the options falls back to the chosen agent and the saved values drop with it; typed model/effort still wins and is saved unchecked
- Rollout migration question: no data migration, trivially reversible — nothing is migrated, stale entries are ignored until the next save replaces them
- Domain exploration: n/a — the domain (installer CLI wizard) was unambiguous and its facts were resolved by targeted reads in the main session (section.ts, agents.ts, prompts.ts, screen-prompts.ts, agent.ts, install.ts); installer ADRs read directly
- Security (A05/A02/A10): the fix only changes the wizard's suggestion/save resolution in Section — model strings still reach agent CLIs as separate argv values (codex -m, claude --model), codex effort stays TOML-guarded by plainWordPattern, settings readers fail closed; no new injection or config surface
- Plan symbols: the plan names Section.currentModel, Section.chosenModels, Section.currentEffort, Section.chosenEffort, Section.defaultModel, Section.stageAgent, Section.previousAgents, Section.previousModels, Section.setStageAgent and Section.setModel in packages/workflow/cli/src/wizard/section.ts — all exist there (verified against the codebase); the tests live in packages/workflow/cli/src/wizard/section.test.ts

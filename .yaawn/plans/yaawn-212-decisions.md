# Decisions: #212 — Vibe stages default to mistral-large-latest instead of Mistral 5 Flash

## Decisions

- Type: Bug — outdated default — The defaults were always meant to track the current Mistral model; they just weren't updated when Mistral 5 Flash was released (from issue)
- Scope: All five stages — All five Vibe stages (implement, summarize, review, fix, verify) should default to mistral-5-0-flash (from issue)
- Wizard/fallback sync: Keep in sync — Both the setup wizard's suggestion and the overnight run's fallback read from the same defaults file (from issue)
- Other agents: Only Vibe — Other coding agents have their own correct defaults (from issue)
- Model ID: mistral-5-0-flash — Use the versioned model ID as the default (from issue)
- Backward compatibility: Keep existing settings — Existing projects with saved model settings keep their settings; only new setups and unset stages get the new default (from issue)
- Reproducibility: Every time — The wrong default appears every time the wizard is run (from issue)
- Rollout flag: flag: no — Low risk (from issue)

## Questions
- Rollout strategy: ship directly — flag: no recorded in /yaawn-refine (Low risk); rollback means a revert
- Seam exploration: n/a — ship directly uses no flag

## Facts: Domain

- Owning bounded context: `workflow` package — the agent payload in `packages/workflow/agents/lib/` owns the per-agent, per-stage default models
- Source of truth: `packages/workflow/agents/lib/yaawn-model-defaults.json` — the `vibe` section holds all five stages (implement, summarize, review, fix, verify) as `mistral-large-latest`
- Consumers read the same file: the setup wizard (`packages/workflow/cli/src/config/config.ts` → `modelDefaults()`) and the overnight run (`packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` line 60-63, 473) — no cross-domain call, both read the payload's lib file
- Strict decoder: `packages/workflow/cli/src/config/model-defaults.ts` validates every agent and stage is a non-empty string; unknown keys rejected — schema unchanged by a value swap
- Documentation copies of the default: `packages/workflow/agents/skills/yaawn-implement/SKILL.md` lines 195-199 (defaults table) and `index.html` line 998 (website) both name `mistral-large-latest` for Vibe
- Tests reading the real defaults file that assert the old value: `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:446` (`agentTag('vibe','review')` → `[vibe / mistral-large-latest / max]`) and `:454` (`agentTag('vibe','fix')` → `[vibe / mistral-large-latest / medium]`)
- Test fixtures referencing the old model ID without depending on the defaults file: `agent.test.ts:193` and `:451` (per-model effort fixtures)
- Tests that auto-adapt (read bundled defaults, no hardcoded Vibe model ID): `packages/workflow/cli/src/wizard/wizard.test.ts:1692`, `packages/workflow/cli/src/config/config.test.ts` (asserts claude/codex defaults explicitly, NOT vibe model defaults)
- Effort defaults (`packages/workflow/agents/lib/yaawn-effort-defaults.json`) hold effort levels per stage, no model IDs — unaffected
- Accepted ADR in the workflow domain: `yaawn-0001-the-plan-skill-is-the-only-contact-point` — about the pipeline being the single user contact point; does not constrain this change
<!-- end Domain -->

## Decisions
- Security (A02): no misconfiguration risk — the strict decoder already rejects empty/unknown values; swapping a model ID string introduces no new config surface
- Security (A10): fail-closed already — an unsupported model ID reaches the agent CLI and the session fails at startup with the CLI's own error (documented in SKILL.md); no new error path introduced
- Domain exploration: done in main session (facts above) — small, well-defined change; no subagent needed
- Domain boundaries: workflow package's agent payload (packages/workflow/agents/lib/) owns the change; wizard and overnight run are consumers of the same file — no cross-domain call — confirmed by user
- Approach: value swap in yaawn-model-defaults.json — simplest solution, reuses the existing single-source-of-truth pattern; no new abstraction needed — schema and decoder unchanged
- Data flow and interfaces: no interface change — same JSON keys, new string values; strict decoder (model-defaults.ts) validates non-empty strings, unknown keys rejected — no caller breaks
- Failure and edge cases: fail-closed on invalid model ID is existing behavior (session fails at startup with the CLI's own error); existing saved settings in .yaawn/yaawn-settings.json keep their model (from issue); no new error path
- Verification: update the two breaking assertions in agent.test.ts (lines 446, 454) to expect mistral-5-0-flash; no new tests — wizard and config tests read the bundled file and auto-adapt — confirmed by user
- Scope (test fixtures): update the two stale fixtures in agent.test.ts (lines 193, 451) from mistral-large-latest to mistral-5-0-flash for consistency — confirmed by user
- Scope (docs): update both documentation copies — SKILL.md defaults table (yaawn-implement, lines 195-199) and index.html line 998 — confirmed by user
- Scope check: every change traces to the bug report — JSON default, doc copies, breaking tests, stale fixtures; nothing extra
- Review correction: new expected agentTag values after the default swap — `agentTag('vibe', 'review')` → `[vibe / mistral-5-0-flash / max]` and `agentTag('vibe', 'fix')` → `[vibe / mistral-5-0-flash / medium]` (derived from logged old values + logged new model ID; effort levels unchanged from yaawn-effort-defaults.json)

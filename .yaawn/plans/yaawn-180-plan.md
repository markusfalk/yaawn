### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision         | Choice                                                                                                                                                                                                                  | Rationale                                                                                                                            |
| --- | ---------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy | Ship directly (no flag)                                                                                                                                                                                                 | Pre-1.0 hard cut per ADR installer-0003; a toggle would be throwaway code (flag: no recorded in /yaawn-refine)                        |
| 2   | Domain access    | Each change stays in its bounded context: `packages/workflow/cli/src/**` + `packages/workflow/config/wizard.json` (installer), `packages/workflow/agents/**` (payload source of truth), `index.html` (website), package metadata | No cross-domain API changes; the agent-name contract is guarded by the contract test `config.test.ts:1076`                            |
| 3   | Agent registry   | Single source: new `packages/workflow/agents/lib/yaawn-agents.json` with `["claude", "vibe", "codex"]`; payload `yaawn-agents.ts` re-exports from it, CLI reads the same file at runtime via the `agents/lib` path            | Removes the duplicated list (CLI build cannot import payload TS: rootDir is cli/src); #181 later adds exactly one JSON entry           |
| 4   | Mention boundary | Strict: no Copilot mention in any shipped/user-facing surface; `research/`, the `index.html` changelog, ADRs and repo-internal `.agents/skills/` keep their mentions                                                       | Acceptance criterion plus the scope decision from /yaawn-refine (history keeps mentions)                                             |
| 5   | Picker default   | No default — ask when no agent is detected and none was saved (remove `DEFAULT_AGENT` and wizard.json `"default": "copilot"`; help text: "else you are asked")                                                            | (from issue)                                                                                                                          |
| 6   | Unsupported agent option | `--agent copilot` exits with the same unknown-agent error as any other value, naming the supported agents                                                                                                              | (from issue)                                                                                                                          |
| 7   | Stale saved settings | Keep current behavior: CLI drops non-allow-listed agents on read, payload fails closed naming the supported agents; no rewrite, fallback or migration                                                                    | Pre-1.0 per ADR installer-0003; settings and links are always updated together                                                        |
| 8   | Copilot code     | Remove all Copilot-specific machinery entirely (sessions, args, tokens, link group, preflight); historical metrics logs naming copilot still render (free-text agent field)                                                 | Hard cut; a leftover copilot process is no longer a yaawn agent                                                                       |

### Files to Change

- `index.html`
- `packages/workflow/README.md`
- `packages/workflow/agents/instructions/yaawn-codex.instructions.md`
- `packages/workflow/agents/lib/yaawn-agents.json` (new)
- `packages/workflow/agents/lib/yaawn-agents.ts`
- `packages/workflow/agents/lib/yaawn-effort-defaults.json`
- `packages/workflow/agents/lib/yaawn-model-defaults.json`
- `packages/workflow/agents/lib/yaawn-processes.test.ts`
- `packages/workflow/agents/lib/yaawn-tokens.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/implement-stage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/peak.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/peak.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/prompts.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-specs.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-session.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-session.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.test.ts`
- `packages/workflow/agents/skills/yaawn-instructions/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify/scripts/settings.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`
- `packages/workflow/agents/yaawn-grilling.md`
- `packages/workflow/cli/src/cli/run-install.test.ts`
- `packages/workflow/cli/src/cli/run-metrics.test-harness.ts`
- `packages/workflow/cli/src/cli/run-uninstall.test.ts`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/config/effort-defaults.ts`
- `packages/workflow/cli/src/config/index.ts`
- `packages/workflow/cli/src/link/link.test.ts`
- `packages/workflow/cli/src/link/linker.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `packages/workflow/cli/src/metrics/outcomes.test.ts`
- `packages/workflow/cli/src/sync/payload.test.ts`
- `packages/workflow/cli/src/wizard/screen-prompts.test.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/package.json`
- `packages/workflow/shipped-surfaces.test.ts` (new)
- `packages/workflow/yaawn/metrics/README.md`

### LLM Plan

1. **[package]** Vertical slice — single agent registry plus the unknown-agent boundary: create `packages/workflow/agents/lib/yaawn-agents.json` with `["claude", "vibe", "codex"]`; make `packages/workflow/agents/lib/yaawn-agents.ts` re-export `agentNames`/`AgentName` from it (resolveJsonModule), leaving all payload import sites unchanged; rewrite `packages/workflow/cli/src/config/agents.ts` to drop `AGENTS`/`AGENT_COPILOT`/`DEFAULT_AGENT` and read the same JSON through the existing `contain(packageRoot, "agents/lib", …)` runtime path with strict validation (unknown keys fail closed); update the contract test `packages/workflow/cli/src/config/config.test.ts:1076` and make the CLI boundary test green: `--agent copilot` exits 1 with the unknown-agent error naming claude, vibe, codex, and `--help` lists no copilot.
2. **[installer]** Wizard, picker default and links: remove the copilot option from the `agents` and `stage-choices` sections of `packages/workflow/config/wizard.json`, remove `"default": "copilot"`, and update the help and link-description text (no Copilot agent list, no Copilot link group, "else you are asked" instead of "else copilot"); make `agentDefault()` in `packages/workflow/cli/src/config/config.ts` return no default so the setup asks when nothing is detected and nothing is saved; remove the `LAYOUT[AGENT_COPILOT]` group (`.github/instructions/yaawn`, `.github/skills`) from `packages/workflow/cli/src/link/linker.ts`; update the CLI tests (run-install, run-uninstall, run-metrics.test-harness, wizard, section, screen-prompts, link, config, metrics index/outcomes, sync payload).
3. **[package]** Shipped defaults and tokens: remove the `copilot` key from `packages/workflow/agents/lib/yaawn-model-defaults.json` and `yaawn-effort-defaults.json` (the strict decoders key off `agents()` and reject unknown keys, so a leftover key fails closed); remove copilot from `EFFORT_AGENTS` in `packages/workflow/cli/src/config/effort-defaults.ts`; remove `copilotTokens()` from `packages/workflow/agents/lib/yaawn-tokens.ts` and its callers in the usage scripts.
4. **[workflow]** Overnight-run scripts: remove the Copilot-specific machinery — `copilotArgs`/`copilotSignInFailure`/copilot transcript and usage extensions in `agent.ts`, `CopilotSession`/`COPILOT_AGENT_SESSION_ID` in `step-session.ts`, and the copilot branches in `failure-causes.ts`, `implement-stage.ts`, `session-specs.ts`, `session-usage.ts`, `step-usage.ts`, `peak.ts`, `usage.ts` (`preflight` is driven by `agentNames` and needs no change; leftover-process detection needs no change either); switch all copilot fixtures in the payload `*.test.ts` files, including `preflight.test.ts`, to a supported agent.
5. **[payload text]** Strict mention removal: `packages/workflow/agents/skills/yaawn-implement/SKILL.md` (preflight list, settings example, model/effort tables), `packages/workflow/agents/skills/yaawn-instructions/SKILL.md` and `packages/workflow/agents/instructions/yaawn-codex.instructions.md` (the "every other agent must ignore" parentheticals), and `packages/workflow/agents/yaawn-grilling.md` (the "GitHub Copilot CLI"/"GitHub Copilot in VS Code" ask-tool table rows).
6. **[package meta and docs]** `packages/workflow/package.json` description, `packages/workflow/README.md` (--agent help, supported-agent lists, link descriptions), and `packages/workflow/yaawn/metrics/README.md` (example log lines and usage shapes switched to a supported agent; the log format itself is unchanged and keeps reading historical copilot entries).
7. **[website]** `index.html`: hero feature tab, feature heading ("Multi-agent: …"), overnight-flow default-models node, the prerequisites Copilot CLI card, the effort bullet, and the roadmap item "Drop support for Github Copilot"; the changelog history keeps its mentions.
8. **[package]** Mention guard: add `packages/workflow/shipped-surfaces.test.ts` at the package root, resolving paths from the repository root — it fails when `/copilot/i` appears in any file under `packages/workflow/agents/`, `packages/workflow/cli/src/`, `packages/workflow/config/`, `packages/workflow/yaawn/`, `packages/workflow/package.json` or `packages/workflow/README.md` (the `index.html` changelog section is the documented exception, checked in review).

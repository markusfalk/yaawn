### Questions

| #   | Questions                                                                                                                            | Owner         | Answer                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Which agy flag-level claims hold on the installed binary (version flag, output-format usage parsing, symlink discovery, ps detection, resume, parallel-lane concurrency)? | /yaawn-design | Unverified against an installed binary — agy is not installed in the design environment; ship experimental, probe at runtime in preflight, research watch-list in `research/yaawn-antigravity-integration.md` applies |
| 2   | Which documentation surfaces name Antigravity as experimental without advertising full support?                                      | /yaawn-design | `index.html` (multi-agent headline, prerequisites/setup sections, agent card, skill cells) and `packages/workflow/README.md` agent lists — every mention marked experimental                                  |
| 3   | Minimum agy version to require in setup given the documented version churn?                                                          | /yaawn-design | Pin the latest documented agy version; preflight only warns (never fails) when the runtime version probe (`agy --version`, fallback `--help` / npm metadata) reads below it                                   |

### Design Decisions

| #   | Decision            | Choice                                                                                                                                                              | Rationale                                                                                                                               |
| --- | ------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy    | Ship directly (no flag)                                                                                                                                             | Additive change, no old path, so no flag and no cleanup follow-up (recorded by `/yaawn-refine`)                                         |
| 2   | Domain access       | Registry and lanes in workflow; wizard/link/config in installer; payload sync in package; docs in website — the installer reads the registry from the package payload | One `yaawn-agents.json` entry propagates to installer, CLI and lanes                                                                    |
| 3   | Rollout status      | Experimental, visible in docs only                                                                                                                                  | Ship and collect user reports; never advertised as fully supported (from issue)                                                         |
| 4   | Agent name / binary | `antigravity` / `agy`                                                                                                                                                | Registry name pattern allows it; ps comm `agy` is detected automatically, no release-binary special case like codex                    |
| 5   | Install layout      | Share the codex layout: per-entry `.agents/skills/yaawn-*` symlinks plus root `AGENTS.md` file link; `.agents/skills.json` manifest documented as fallback only      | Antigravity reads `AGENTS.md` natively and the Agent Skills standard from `.agents/skills`; in-workspace symlink targets are permitted  |
| 6   | AGENTS.md bridge    | New `yaawn-antigravity.instructions.md` worded "Codex or Antigravity only" when both are checked; the codex file when codex is checked alone                         | `AGENTS.md` is one symlink with one target and Antigravity is the second agent reading it                                               |
| 7   | Lane invocation     | `agy -p <prompt> --output-format stream-json --dangerously-skip-permissions --model <slug> --effort <level> --print-timeout <t>`, plus yaawn's session-timeout watchdog | stream-json is transcript and usage in one stream; skip-permissions is reliable for all account types; two watchdogs                  |
| 8   | Resume              | Capture `conversation_id` per lane, resume with `--conversation <id>`, fallback `--continue`                                                                        | Resume only within the same lane; parallel lanes (one worktree each) share no mutable state                                             |
| 9   | Readiness           | PATH probe + cheap auth smoke in preflight, fail-fast mapping onto agentToolFailure/signInFailures; setup names exactly what is missing; `GEMINI_API_KEY`/`AGY_ADC_AUTH` documented for headless servers; version probe warns only | Headless must fail fast instead of hanging; no documented `--version` flag, so the pin cannot be enforced reliably                      |
| 10  | Quota               | Preflight tries agy's own quota signal when cheaply available, and overnight start always warns that Google AI plan rolling caps apply; mid-run quota errors classified clearly | No headless pre-run quota API exists; Pro/Ultra caps are rolling 5h/weekly                                                              |
| 11  | Metrics             | New `AntigravitySession` union member plus a stream-json usage parser; the metrics report accepts registry names automatically                                      | Token usage of agy runs appears in `npx @yaawn/workflow metrics` like other agents                                                       |
| 12  | Scope               | Full agent in one story (setup choice, skills/instructions discovery, overnight headless lanes)                                                                     | Same shape as Codex #134; no split (from issue)                                                                                         |
| 13  | Edge cases          | All unhappy paths in scope                                                                                                                                          | Fail-fast on missing auth, clear failure on expired auth, quota warning, parallel-lane safety, leftover-process detection, resume (from issue) |

### Files to Change

- `packages/workflow/agents/lib/yaawn-agents.json`
- `packages/workflow/agents/lib/yaawn-model-defaults.json`
- `packages/workflow/agents/lib/yaawn-effort-defaults.json`
- `packages/workflow/agents/lib/yaawn-tokens.ts`
- `packages/workflow/agents/lib/yaawn-tokens.test.ts`
- `packages/workflow/agents/lib/yaawn-agents.test.ts`
- `packages/workflow/agents/lib/yaawn-processes.test.ts`
- `packages/workflow/agents/instructions/yaawn-antigravity.instructions.md`
- `.gitattributes`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/effort-defaults.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/link/linker.ts`
- `packages/workflow/cli/src/link/link.test.ts`
- `packages/workflow/config/wizard.json`
- `packages/workflow/shipped-surfaces.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-session.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `index.html`
- `packages/workflow/README.md`

### LLM Plan

1. **[workflow]** Vertical slice: add `"antigravity"` to `packages/workflow/agents/lib/yaawn-agents.json` and the `AGENT_ANTIGRAVITY` link layout in `packages/workflow/cli/src/link/linker.ts` (`.agents/skills` entries plus the root `AGENTS.md` file link). The agent-enumerating contract tests (`config.test.ts` registry equality, `link.test.ts` layout==registry, `yaawn-agents.test.ts`, `yaawn-processes.test.ts`) turn green only when every per-agent table has its entry, proving the registry wiring end to end at a public boundary before any further step.
2. **[installer]** Offer Antigravity in setup: add its option to the agents multiselect and per-stage agent selects in `packages/workflow/config/wizard.json`, add the `AGENT_ANTIGRAVITY` constant in `packages/workflow/cli/src/config/agents.ts`, extend `EFFORT_AGENTS` in `packages/workflow/cli/src/config/effort-defaults.ts`, and add antigravity entries to `yaawn-model-defaults.json` (documented default model slug, verified via `agy models` at runtime) and `yaawn-effort-defaults.json`. Strict config validation must pass (installer ADR: JSON config fails closed). Verify manually in a scratch project via the `file:` dependency recipe (installer ADR-0004).
3. **[package]** Ship the instructions bridge: create `packages/workflow/agents/instructions/yaawn-antigravity.instructions.md` (copy of the codex bridge, worded "Codex or Antigravity only", skipping itself and the codex file), add its `.gitattributes` linguist-generated line, and make the linker point `AGENTS.md` at it when both codex and antigravity are checked (codex-only installs keep `yaawn-codex.instructions.md`).
4. **[workflow]** Lane invocation in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`: `antigravityArgs()` building `agy -p <prompt> --output-format stream-json --dangerously-skip-permissions --model <slug> --effort <level> --print-timeout <t>`, an `agentCommands` entry, a `transcriptExtensions` entry, and a `signInFailures` auth probe.
5. **[workflow]** Preflight and failure handling: `preflight.ts` probes binary presence on PATH plus a cheap auth smoke, maps missing-binary and auth-error exits onto `agentToolFailure`/`signInFailures` (fail fast, clear message, no hang), reads the version via `agy --version` with fallbacks and only warns below the pin; `overnight.ts` prints the Google AI plan quota warning before lanes start; `failure-causes.ts` gains clear remediation strings for expired auth and quota exhaustion.
6. **[workflow]** Sessions, resume, and metrics: add the `AntigravitySession` member to the `AgentSession` union in `step-session.ts` and `step-usage.ts` with session-home and env-var mapping, capture `conversation_id` per lane and resume with `--conversation <id>` (fallback `--continue`) only within the same lane, add the usage reader in `usage.ts`/`session-usage.ts`, the stream-json token parser in `yaawn-tokens.ts`, and the `sessionAgentOf` entry in `metrics.ts`; extend `parallel.test.ts` to prove distinct args and session files across parallel lanes.
7. **[workflow]** Unit tests for the new behavior: `antigravityArgs` in `agent.test.ts`, the stream-json usage parser in `yaawn-tokens.test.ts`, the preflight probe in `preflight.test.ts`, the linker layout in `link.test.ts`, and the "experimental" wording guard for the docs surfaces in `packages/workflow/shipped-surfaces.test.ts` (mirroring the copilot-removal guard).
8. **[website]** List Antigravity as experimental everywhere agents are named: the multi-agent headline, prerequisites and setup sections, agent card, and skill cells in `index.html`, and the agent lists in `packages/workflow/README.md` — always "Antigravity (experimental)", never fully supported.

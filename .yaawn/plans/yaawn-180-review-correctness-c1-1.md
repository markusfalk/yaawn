# Review: #180 — Correctness & robustness, part 1 of 3

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

Part 1 removes the Copilot machinery cleanly and follows plan steps 3–5 and 7 (AC-6, AC-7, AC-8, AC-9, AC-10 hold for these files). Unknown agents now fail closed at runtime with tests. Two tests are missing; neither blocks the merge.

## Findings

### 1. The fail-closed validation of yaawn-agents.json has no test

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-agents.ts:13`
- **What is wrong:** `validated()` is new behaviour. On load it rejects an empty list, a list that is not an array, a name that is not a string or breaks `^[a-z][a-z0-9-]{0,31}$`, and a duplicate name. These names end up in file paths, session labels, and process checks, so this guard protects them. No payload test covers any of these branches: there is no `yaawn-agents.test.ts`, and `config.test.ts` only imports `agentNames` to compare it with the CLI's own decoder. If a later edit loosens the pattern or drops the duplicate check, no test fails. The persona's subject includes missing tests for changed behaviour.
- **Suggested change:** in `packages/workflow/agents/lib/yaawn-agents.ts`, export `validated` (or a small `parseAgentList`) and add `packages/workflow/agents/lib/yaawn-agents.test.ts`. Cover each branch with a literal input: not an array, `[]`, a non-string entry, a name with an upper-case letter or `/`, a 33-character name, a duplicate. Also add one passing case that returns `["claude", "vibe", "codex"]` frozen.

### 2. Removing the Copilot classifier tests left live classifier patterns untested

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts:249`
- **What is wrong:** the `classifySession for copilot` block was the only coverage for several alternations that `session-retry.ts` still matches for every agent: `no authentication information found`, `authentication failed`, `authorization error` (expired login), `fetch failed` and `infrastructure error` (outage), and the classification of a reset stated as `on <date>`. Those regexes did not change (`session-retry.ts:143`, `:145`, `:147`), so they still decide whether a lane waits, retries, or stops. A later regex edit that breaks one of them now passes the suite. The patterns either still matter for the remaining agents, in which case they need tests, or they are Copilot-only leftovers that the plan's "remove the copilot branches" step meant to delete.
- **Suggested change:** in `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`, add neutral-fixture cases to the agent-agnostic `classifySession check order and limits` block (for example with `vibe`, whose evidence is its stderr). Cover one line per alternation listed above, each expecting `expiredLogin("vibe")` or `outage`, plus one rate-limit line with an `on November 28, 2026 at 3:05 PM` reset that expects `usageLimit(at(10, 28, 15, 5))`. If the patterns are Copilot-only, raise their removal from `session-retry.ts` with the part that owns that file instead.

## Digest

- Part 1 adds the single agent registry `packages/workflow/agents/lib/yaawn-agents.json` (`["claude","vibe","codex"]`). `yaawn-agents.ts` imports it with a JSON import attribute, validates it on load, and exports `agentNames`. `AgentName` is now plain `string`.
- Because `AgentName` is `string`, compile-time exhaustiveness is gone. Runtime guards now fail closed for unknown agents: `agentCli`, `transcriptExtension`, `usageExtension` and `agentToolFailure` in `agent.ts`, `sessionPeak` in `session-usage.ts`, and `expiredLoginText` in `failure-causes.ts`. Each guard has a "retired-agent" test.
- It removes the Copilot code paths: sign-in, args, the `--share` transcript, the usage JSON, session ids and names (`AgentSession`, `SessionSpec`), `copilotPeak`, `copilotEventsPath` and `copilotWindowPeak` from `peak.ts`, `copilotTokens` from `yaawn-tokens.ts`, and `CopilotSession`, `copilotSessions`, `copilotHome` and `COPILOT_AGENT_SESSION_ID` from `step-session.ts`.
- `sessions.ts` now always writes the transcript from stdout.
- The model and effort defaults JSON drop the `copilot` key (AC-10).
- The docs (README, the yaawn-implement SKILL.md, the codex instructions) and `index.html` drop Copilot outside the changelog (AC-6 to AC-9). The website file tree drops the `.github/instructions` and `.github/skills` links. `eslint.config.mjs` lints the new `shipped-surfaces.test.ts`.
- Payload test fixtures switch to supported agents. A retired agent is spelled `retired-agent` because the mention guard forbids the word "copilot" in the payload.
- What this part expects from the other parts:
  - The CLI reads the same `yaawn-agents.json` at runtime and rejects `--agent copilot` (AC-3).
  - `step-usage.ts` and `usage.ts` drop the `copilotHome` and `SessionHomes` and copilot usage readers to match the removed exports.
  - `tsconfig.json` adds `resolveJsonModule`; it is already on.
  - `shipped-surfaces.test.ts` guards every payload file.
  - Historical metrics logs that name copilot still render. The payload's `metrics.ts` already drops an unknown session agent rather than failing.

# Review: #180 — API & contract design, part 1 of 3

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The Copilot removal leaves the CLI docs, settings format and payload contracts consistent and ready to ship. Two non-blocking points: AgentName widened to string with no test of per-agent coverage, and uneven errors.

## Findings

### 1. AgentName widened to string drops the compile-time per-agent coverage with no test to replace it

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-agents.ts:8`
- **What is wrong:** The exported `AgentName` changed from the literal union `"copilot" | "claude" | "vibe" | "codex"` to plain `string`, because a JSON import cannot carry literal types (Design Decision 3). Every per-agent table keyed by it — `transcriptExtensions`, `usageExtensions`, `signInFailures` in `agent.ts`, `loginCommands` in `failure-causes.ts`, the `agentCli` branches, the `sessionPeak` switch in `session-usage.ts` — used to fail type-checking when an agent was missing. Now they compile with any entry missing and only throw at run time, mid-run. Decision 3 says #181 "adds exactly one JSON entry": with this contract, that one entry type-checks and passes `yaawn-agents.test.ts`, and the gap shows up only when an overnight session starts. The tests only check a made-up `retired-agent` (`agent.test.ts:306-328`, `:661`). No test runs every name in `agentNames` through these tables.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, add a contract test that runs `it.each(agentNames)` and checks that `transcriptExtension`, `usageExtension`, `agentCli` (with a minimal session) and `agentToolFailure` never return or throw the "no … for this agent" error for any shipped agent. Add a similar test for `loginCommands` and the peak reader in the parts that own them. In `yaawn-agents.ts`, extend the comment to say exhaustiveness is now checked by those tests, not by the type.

### 2. The new "unknown agent" errors do not name the agent, unlike the sibling error

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:294`
- **What is wrong:** The fail-closed errors added in this change are worded unevenly. `agentToolFailure` returns `no sign-in check for this agent`. `agentEntry` throws `no transcript extension for this agent` / `no usage extension for this agent` (`agent.ts:306`). `agentCli` throws `no command for this agent` (`agent.ts:568`). All three leave out the agent's name. Meanwhile `session-usage.ts:112` throws `no peak reader for the ${spec.agent} agent`, and the settings reader names the bad value and the allowed list. The name has already passed the allow-list, so echoing it is safe. Without it, a run log cannot tell which stage's agent lacks the entry.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, include the agent name in these messages, matching `session-usage.ts` (e.g. `no command for the ${agent} agent`). Update the expectations in `agent.test.ts:306-328` and `:661` to match.

## Digest

- Part 1 removes Copilot from the payload's agent registry, runtime scripts, defaults, docs, and website.
- New single registry `packages/workflow/agents/lib/yaawn-agents.json` (`["claude","vibe","codex"]`), validated on load by `checkedAgentNames` (non-empty, unique, `^[a-z][a-z0-9-]{0,31}$`, errors never echo names).
- `AgentName` is now `string`. Per-agent tables in `agent.ts`, `failure-causes.ts`, and `session-usage.ts` fail closed at run time for an agent they don't know.
- Removed exports: `copilotTokens`, `copilotPeak`, `copilotWindowPeak`, `copilotEventsPath`, `sessionName`. Removed fields: `AgentSession.name/transcriptPath/sessionId`, `AgentCommand.transcriptFromStdout`, `SessionSpec.nameSuffix/sessionId`. Every session's stdout is now its transcript.
- Model and effort defaults JSON drop the `copilot` key. README and SKILL.md drop Copilot link layout, flags, sign-in, and defaults. The settings examples now use `codex`.
- The root `package.json` test script and `eslint.config.mjs` add `packages/workflow/shipped-surfaces.test.ts` (part 3).
- Expects part 2 (CLI `config/agents.ts`) to read the same JSON at run time, with the CLI rejecting `--agent copilot` the same way as any unknown agent.
- Expects parts 2 and 3 (`step-usage.ts`, `usage.ts`, `step-session.ts`) to drop their Copilot branches in line with the removed fields and exports above.

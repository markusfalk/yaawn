# Review: #180 — Performance & scalability, part 1 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

This part mostly takes work away: no Copilot sign-in probe, no `randomUUID()` per session spec, no event-log scans. The new guards (`checkedAgentNames` runs once at module load over 3 names, plus O(1) `Object.hasOwn` lookups) cost almost nothing. Good enough to ship from a performance view.

## Findings

No findings.

## Digest

- Removes Copilot from the agent runtime. `yaawn-agents.ts` now loads its allow-list from the new `yaawn-agents.json` (`["claude","vibe","codex"]`) and checks it once at import with `checkedAgentNames`: a non-empty list of unique names matching `/^[a-z][a-z0-9-]{0,31}$/`, returned frozen. `AgentName` is now a plain `string`.
- `agent.ts`: drops the Copilot CLI args, the Copilot sign-in probe (env, config.json, `gh auth token`), and `AgentSession.name/transcriptPath/sessionId` and `AgentCommand.transcriptFromStdout`. `agentCli` throws for an unknown agent. `agentToolFailure` returns a failure for an agent with no sign-in check. Transcript and usage extension lookups throw for an unknown agent.
- `failure-causes.ts`: drops the Copilot login command and falls back to a fixed text that names no agent.
- `peak.ts`: drops `copilotPeak`, `copilotWindowPeak`, and `copilotEventsPath`. `session-specs.ts`: drops `nameSuffix`, `sessionId`, and `sessionName` along with its slug helpers.
- `yaawn-tokens.ts`: drops `copilotTokens`. Effort and model defaults JSON: drop the `copilot` entries.
- Tests: Copilot fixtures are switched to the remaining agents, and new registry contract tests run every `agentNames` entry through each per-agent table.
- Docs (README, SKILL.md, index.html, codex instructions) drop Copilot. Root `package.json` test script and `eslint.config.mjs` add `packages/workflow/shipped-surfaces.test.ts`.
- Offers the rest of the change: one JSON allow-list for the installer and CLI config to read (parts 2 and 3), and `checkedAgentNames` for validating it.
- Expects from the rest: callers no longer pass `sessionId`, `nameSuffix`, `name`, or `transcriptFromStdout` (`sessions.ts`, `step-session.ts`, `usage.ts`, `session-usage.ts`). Usage and session-usage tables cover every registry agent. The CLI reads `yaawn-agents.json` and does not keep its own copy of the list.

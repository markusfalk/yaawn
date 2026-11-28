# Review: #180 — Performance & scalability, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The part mostly deletes Copilot code paths: one fewer session home scanned per step, and one fewer branch on each usage and peak read. The new registry read in `config/agents.ts` happens lazily, once per process, and is cached, so `isAgent` and `agents()` stay cheap. Good enough to ship from a performance view.

## Findings

No findings.

## Digest

- `session-usage.ts`, `usage.ts`, `step-usage.ts`, `step-session.ts`: remove the Copilot peak, usage, window-usage and session-discovery readers. An agent without a reader now throws (fails closed) through a `default` case instead of falling through to Copilot.
- `step-session.ts`: `SessionHomes` drops `copilotHome`, so `allSessions` no longer scans `~/.copilot/session-state` on each step-usage record.
- `sessions.ts`: `agentCli` is no longer passed `name`, `transcriptPath` or `sessionId`. The transcript is always taken from stdout, which every remaining agent already did (`transcriptFromStdout: true` at the base).
- `cli/src/config/agents.ts`: the allowed agents now come from `agents/lib/yaawn-agents.json`, which is validated by `decodeAgentNames` (non-empty, unique, short plain names). It is read once on first use and cached. `Agent` widens to `string`, `DEFAULT_AGENT` is gone, and `AGENT_LIB_DIR` and `AGENTS_FILE` are exported.
- `cli/src/cli/install.ts`: without `--agent` and without linked agents, no repo agent is assumed any more (the old `config.agentDefault()` fallback is gone).
- `cli/src/cli/version.ts`: the help text fills `{agents}` from the registry.
- The tests swap their Copilot fixtures for vibe, claude or codex. A new `readPeakContext` test checks that every registry agent has a peak reader.
- Docs: `yaawn-grilling.md` and the `yaawn-instructions` skill description drop their Copilot mentions.
- What this part expects from the rest of the change: part 1 supplies `yaawn-agents.json` and `agentNames` in `lib/yaawn-agents.ts`, drops the Copilot `agentCli` and `copilotTokens` paths, and drops `copilotPeak`/`copilotWindowPeak` from `peak.ts`. Part 3 supplies `contain`, `readJsonDocument` and `readArray` in the config module, the `{agents}` placeholder in the help message, and the package `files` entry that ships `agents/lib/yaawn-agents.json`.

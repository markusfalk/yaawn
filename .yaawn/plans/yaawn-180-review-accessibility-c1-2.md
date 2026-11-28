# Review: #180 — Accessibility, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The user-facing changes in this part — the `--help` agent list now filled from the registry, the shorter agent-to-tool table in yaawn-grilling.md, the skill description, and the first-install agent question with nothing preselected — stay readable in the terminal and can still be used from the keyboard. Good enough to ship from the accessibility side.

## Findings

No findings.

## Digest

- Removes Copilot from the implement-lane scripts: session spawning (`sessions.ts`), peak and usage reading (`session-usage.ts`, `usage.ts`), and step session discovery and window usage (`step-session.ts`, `step-usage.ts`). Copilot homes, events logs, and token parsing are gone.
- Every agent now gets its stdout transcript written. An agent with no peak or usage reader now hits a runtime throw ("no peak/usage reader for the X agent") instead of a compile-time check.
- `cli/src/config/agents.ts` reads the agent list from `agents/lib/yaawn-agents.json` (the registry) and validates it so it fails closed. It drops `AGENT_COPILOT` and `DEFAULT_AGENT`, and `Agent` becomes `string`.
- `version.ts` fills `{agents}` in the help text from the registry. `install.ts` no longer falls back to a default agent: on a first install, or with a broken or retired saved agent, nothing is preselected and the setup asks.
- `yaawn-grilling.md` and the `yaawn-instructions` skill description no longer mention Copilot.
- The tests swap Copilot for claude, vibe, or codex. New tests cover: no preselection, `--agent copilot` rejected without naming Copilot, and the help listing exactly the registered agents.
- Expects from part 1: `yaawn-agents.json` and `AgentName` in `lib/yaawn-agents.ts`, plus peak and token helpers with the Copilot readers removed.
- Expects from part 3: `wizard.json`'s `help` message with the `{agents}` placeholder, the config index exports, and a wizard that handles an empty `repoAgents` preselection.

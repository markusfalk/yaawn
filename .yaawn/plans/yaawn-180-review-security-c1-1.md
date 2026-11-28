# Review: #180 — Security & privacy, part 1 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Good enough to ship from a security view. Agent names now come from validated JSON (pattern, unique, frozen) and the settings value is still checked against that list. Every per-agent lookup is guarded with Object.hasOwn and fails closed. Prompts still go to the agents as argv or stdin, never through a shell. The Copilot credential probing (token env names, config read, gh auth) is gone entirely.

## Findings

No findings.

## Digest

Part 1 removes Copilot from the runtime payload: the agent list moves to `lib/yaawn-agents.json` (`["claude","vibe","codex"]`), which `lib/yaawn-agents.ts` loads through `checkedAgentNames`. That function checks for a non-empty list of unique names matching `^[a-z][a-z0-9-]{0,31}$`, returns it frozen, and throws on a bad list without echoing the bad entry's text.
`AgentName` widens to `string`. To make up for the lost compile-time exhaustiveness, `agent.ts` (`agentToolFailure`, `transcriptExtension`, `usageExtension`, `agentCli`), `failure-causes.ts` (`expiredLoginText`) and `session-usage.ts` (`sessionPeak` default) now guard with Object.hasOwn or a default branch that throws.
Removed: Copilot argv building, the Copilot sign-in probe, `copilotTokens`, `copilotPeak`/`copilotWindowPeak`/`copilotEventsPath`, `sessionName` and the `sessionId`/`nameSuffix`/`transcriptPath` fields on sessions, and the copilot entries in the model and effort defaults. Every agent's stdout is now always written to its transcript.
Settings selection (`agents` per stage) is still validated through `isAgentName` against the loaded list, so an old `"copilot"` value is rejected as an unknown agent (fail closed).
Docs: README, SKILL.md, the codex instruction, and index.html drop Copilot. `package.json` and `eslint.config.mjs` add `packages/workflow/shipped-surfaces.test.ts`, which is in part 3.
This part expects the rest to work as follows:
- the installer (`cli/src/config/agents.ts`, part 2) reads the same `yaawn-agents.json` and validates it the same way.
- the link layout (part 2/3) fails closed for an agent that has no layout entry.
- `step-usage.ts` (part 2) keeps matching recorded agent names against `agentNames` only.

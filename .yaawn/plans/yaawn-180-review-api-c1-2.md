# Review: #180 — API & contract design, part 2 of 3

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

Good enough to ship from an API view. `--agent` and the settings file now accept only registry agents, the help text says "else you are asked" as plan decision 5 asks, and an agent without a link layout fails with a named `MissingLinkLayoutError`. The package ships only a bin, so removing the exported Copilot symbols breaks no public API. Two small contract gaps remain.

## Findings

### 1. `readSessionUsage` now ends in a generic runtime throw that does not name the agent

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts:171`
- **What is wrong:** The Copilot reader used to be the final fallback, and it is now `throw new Error("no usage reader for this agent")`. `AgentName` is now `string` (part 1), so the compiler no longer checks that every registry agent has a usage reader. Plan decision 3 says #181 adds "exactly one JSON entry". That entry would compile and pass the suite, and then every session of that agent would record "no usage from the … session: no usage reader for this agent" in the lane tail (`session-usage.ts:89`). The message does not say which agent has no reader, unlike the CLI's new `MissingLinkLayoutError` ("no link layout for coding agent X"). Part 1's API finding about the widened `AgentName` covers the payload tables in `agent.ts`, `session-usage.ts` and `failure-causes.ts`, but not this dispatch.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts`, name the agent in the error, e.g. ``throw new Error(`no usage reader for agent ${agent}`)``. The name has already passed the registry pattern, so it is safe to print. Include `readSessionUsage` in the payload's registry contract test, so a registry agent without a usage reader fails the suite.

### 2. The format rules of `yaawn-agents.json` are defined twice, and only the shipped file is checked for agreement

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/agents.ts:68`
- **What is wrong:** `yaawn-agents.json` is a new shared file format that both the installer and the payload read. The CLI decodes it with its own `AGENT_NAME_PATTERN` plus non-empty and duplicate checks in `decodeAgentNames`. The payload decodes it with a separate `namePattern` in `checkedAgentNames` (`agents/lib/yaawn-agents.ts`). The contract test at `config.test.ts:1076` only checks that both sides read the shipped file to the same list. It does not check that both sides accept and reject the same inputs. If one pattern is edited later, a registry entry could pass the installer (which links and saves it) and then fail the payload on load, or the other way round. The plan's goal is "both sides always agree on the same list". It is non-blocking because the two rule sets are identical today.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, add one table of edge inputs: `[]`, a non-array, a non-string, an upper-case name, a name with `/`, a 33-character name, a duplicate, and a valid list. For each input, assert that `decodeAgentNames` and the payload's `checkedAgentNames` either both accept it with the same result or both throw. That pins the shared format to one contract.

## Digest

- The part removes Copilot from the overnight usage scripts. `step-session.ts` loses `CopilotSession`, `copilotSessions`, `COPILOT_AGENT_SESSION_ID` and `SessionHomes.copilotHome`. `step-usage.ts` loses `copilotWindowUsage` and the `COPILOT_HOME` entry of `agentHomes`. `usage.ts` loses `copilotUsage`, and `readSessionUsage` now throws for an agent without a reader.
- Payload text: the `yaawn-instructions` skill description and the `yaawn-grilling.md` ask-tool table no longer list Copilot.
- CLI: `config/agents.ts` reads `agents/lib/yaawn-agents.json` lazily at runtime through `contain(packageRoot, AGENT_LIB_DIR, AGENTS_FILE)` and validates it with `decodeAgentNames` (non-empty, unique, `^[a-z][a-z0-9-]{0,31}$`). `Agent` is now `string`, and `agents()` and `isAgent()` read the registry.
- `AGENT_COPILOT`, `DEFAULT_AGENT`, `agentsMultiselectSection` and `Config.agentDefault()` are removed. `KIND_AGENTS_MULTISELECT` joins the kinds that must have an empty `default`. The installer's fallback is the requested agent, else the linked agents, else nothing, so the wizard asks.
- `EFFORT_AGENTS` is now claude and codex. `link/errors.ts` adds an exported `MissingLinkLayoutError` (it carries the agent name), and the `linkAgents` doc names it.
- Tests in this part switch Copilot fixtures to supported agents, and `config.test.ts` adds a contract test that the CLI and the payload read the shipped registry to the same list.
- It expects part 1 to provide `yaawn-agents.json`, `checkedAgentNames`/`agentNames`, and the defaults JSON without Copilot keys.
- It expects part 3 to provide the Copilot-free `wizard.json` (no agents default, which the decoder now requires), the help text, and the linker's `groupsOf`/`layoutAgents`, which throw `MissingLinkLayoutError`.

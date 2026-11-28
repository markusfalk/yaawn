# Review: #180 — Security & privacy, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Good enough to ship from a security view. The new agent registry is read only from the package root through `contain()`, accepts only names matching `^[a-z][a-z0-9-]{0,31}$`, and throws on errors instead of continuing. Removing Copilot leaves the symlink, UUID, and bounded-read guards for the other session logs in place, and their tests are kept.

## Findings

No findings.

## Digest

- This part removes Copilot from the usage and session-log readers (`step-session.ts`, `step-usage.ts`, `usage.ts`): no `COPILOT_HOME`, no `COPILOT_AGENT_SESSION_ID`, no events-log reader, and no Copilot usage-report parser.
- `readSessionUsage` now throws `no usage reader for this agent` for any agent other than claude, vibe, or codex. Its callers already treat a throw as "no data".
- `cli/src/config/agents.ts` changes `Agent` to `string`. The list of allowed agents now comes from `agents/lib/yaawn-agents.json`, decoded by `decodeAgentNames`: a non-empty list of unique names, 1 to 32 characters, lower-case letters, digits or dashes, starting with a letter. A broken registry throws a `ValidationError`. The registry is read once and cached.
- The registry path comes from the package root (taken from the module's location), never from the project, and is checked with `contain()`.
- `DEFAULT_AGENT`, `Config.agentDefault()`, and `agentsMultiselectSection` are removed. The agents-multiselect section has no default, so the setup asks when no agent is requested, linked, or saved. The non-interactive fallback `repoAgents` is empty when nothing is requested or linked.
- `EFFORT_AGENTS` is now claude and codex only.
- New `MissingLinkLayoutError` in `link/errors.ts`, exported from `link/index.ts`, for a registry agent without a link layout. `linkAgents` documents that it rejects.
- Docs: Copilot rows are removed from `yaawn-grilling.md` and the `yaawn-instructions` skill description.
- Tests switch their fixtures from copilot to claude, codex, or vibe. They keep the symlink-rejection cases for Claude transcripts, Codex rollouts, and the Vibe `export.json`, and add tests that a bad registry is rejected, including `../claude`.
- Expects from part 1: `agents/lib/yaawn-agents.json` ships and lists claude, vibe, and codex, and `AgentName` in the payload no longer includes copilot.
- Expects from part 3: `linker.ts` throws `MissingLinkLayoutError` for a registry agent without a layout, and the package `files` ship `agents/lib/yaawn-agents.json`.

# Review: #180 — Performance & scalability, part 3 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

This part only removes code paths and data (the Copilot layout, the "either" link mode, the agents default) and adds constant-time lookups over a three-entry layout; nothing adds work per item, per request, or on a hot path. Good enough to ship from a performance view.

## Findings

No findings.

## Digest

- Removes Copilot from the CLI config and link layers: `EFFORT_AGENTS` is now claude and codex, `config/index.ts` re-exports `AGENTS_FILE` and `decodeAgentNames` (defined in `config/agents.ts`, part 2) and stops exporting `DEFAULT_AGENT` and `agentsMultiselectSection`.
- `config.ts` drops `Config.agentDefault()` and imports `AGENT_LIB_DIR` from `agents.ts` rather than defining it locally.
- `wizard.ts` adds the agents-multiselect kind to the no-default kinds; `wizard.json` drops the Copilot options and the `"default": "copilot"`; `wizard/build.ts` no longer falls back to a default agent, so with no agent requested, linked, or saved, the setup asks.
- The help text now uses an `{agents}` placeholder for the `--agent` values, which the CLI must fill in (part 2, `cli/`).
- `link/linker.ts` drops the Copilot layout and the "either" mode. `LAYOUT` becomes a `Partial` record, and `groupsOf` throws the new `MissingLinkLayoutError` (exported from `link/index.ts`) for an agent that has no own layout entry. `layoutAgents()` lets tests compare the layout with the runtime registry.
- The tests swap Copilot for claude, vibe, or codex, or for a `retired-agent` placeholder in metrics. They add a decode-contract test that checks the CLI and payload agree on `decodeAgentNames` and `checkedAgentNames`, plus link-layout tests.
- The new untracked `shipped-surfaces.test.ts` (added to `tsconfig.json`) scans the shipped folders and files for "copilot". It allows only three rejection tests to name it.
- `package.json` and `yaawn/metrics/README.md` drop the Copilot wording.
- Expects from the rest of the change: a registry file `agents/lib/yaawn-agents.json` listing claude, vibe, and codex; `decodeAgentNames` and `AGENT_LIB_DIR` in `config/agents.ts`; `checkedAgentNames` in the payload's `yaawn-agents.ts`; and model and effort default JSONs with no Copilot entry.

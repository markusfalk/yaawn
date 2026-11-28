# Review: #180 — Accessibility, part 3 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

This part changes terminal output: the `--help` text, the agent options and the no-default Coding agents step. An empty submit still shows the "none selected" warning on screen and is rejected inline, and the key help line still names space and enter. The help text keeps its width under 80 columns. Good enough to ship from an accessibility view.

## Findings

No findings.

## Digest

- Removes Copilot from the wizard config (`config/wizard.json`): the agent options in the Coding agents and stage-choices sections, and the agents section's `default`.
- The `--help` text now names the agents through a `{agents}` placeholder and says "else you are asked" when no agent is requested, linked or saved. It drops the Copilot link description.
- `wizard/build.ts` and `config/wizard.ts` make the agents multiselect a no-default kind, so a fresh setup checks no agent. The required check in both prompt UIs (`noneSelected` warning, clack `required`) makes the user check one.
- `config/config.ts` drops `agentDefault()` and imports `AGENT_LIB_DIR` from `agents.ts`. `config/index.ts` re-exports `AGENTS_FILE` and `decodeAgentNames` in place of `DEFAULT_AGENT` and `AGENT_COPILOT`. `effort-defaults.ts` lists only Claude and Codex.
- `link/linker.ts` drops the Copilot layout and the "either" link mode. The layout is now partial and is looked up by own keys. An agent without a layout throws the new `MissingLinkLayoutError` (`link/errors.ts`, exported from `link/index.ts`), and `layoutAgents()` is exposed for the tests.
- The package description and `yaawn/metrics/README.md` drop Copilot. The README says old log lines may name a retired agent and the report shows them as recorded.
- `tsconfig.json` adds the new `shipped-surfaces.test.ts`. The tests in this part switch the Copilot fixtures to Claude, Vibe or Codex.
- It expects from the rest: `agents()` in `config/agents.ts` (part 2) to read the registry and fill `{agents}` (version.ts, part 2). It also expects the registry to list exactly the agents in the link layout.

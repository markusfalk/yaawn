# Review: #180 — API & contract design, part 3 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Good enough to ship from an API view. The CLI contract (`--agent` help, no default agent, "else you are asked"), the wizard.json format (agents section without `default`, which the loader accepts), the package description and the metrics log docs all match plan steps 2, 6 and 8 and design decisions 5, 6 and 9. The log format is unchanged, and old lines that name copilot still read.

## Findings

No findings.

## Digest

- Part 3 removes Copilot from the installer's link layout, the wizard config, the help text, the package metadata, the metrics README and the CLI tests. It also adds the mention guard `packages/workflow/shipped-surfaces.test.ts` and lists it in `tsconfig.json`.
- `linker.ts` drops the Copilot group and the "either" link mode. `LAYOUT` becomes `Partial<Record<Agent, …>>`. A new exported `layoutAgents()` lets tests compare the layout with the registry, and `groupsOf()` throws `MissingLinkLayoutError` (own keys only) for an agent that has no layout.
- `wizard.json` removes the copilot option from the agents and stage-choices sections, and removes `"default": "copilot"`. `build.ts` no longer falls back to a default, so with no requested, linked or saved agent the setup checks none and asks.
- The `--agent` help lists claude, vibe and codex, and says "else you are asked". The link description no longer names Copilot links.
- The metrics README switches its examples to claude. It documents the usage shapes as mainAgent/subagents for Claude and allAgents for Vibe and Codex, which matches `usage.ts`. It notes that old lines may name an agent that is no longer supported and that the report shows them as recorded.
- What this part expects from the rest of the change: `agents()` and `AGENT_*` come from the shared `yaawn-agents.json` registry (part 2's `config/agents.ts`). `MissingLinkLayoutError` is defined in `link/errors.ts` and exported from `link/index.ts` (part 2). The wizard spec loader allows an agents-multiselect section with no default (part 2's `config/wizard.ts`). The root `test` script runs the guard (part 1's `package.json`).
- By design decision 9, links that an earlier Copilot install created are left for the user to delete.

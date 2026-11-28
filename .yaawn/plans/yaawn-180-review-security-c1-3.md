# Review: #180 — Security & privacy, part 3 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

From a security view, part 3 is ready to ship. The linker now looks up an agent's layout with own keys only (`Object.hasOwn`) and fails closed with `MissingLinkLayoutError`. The removed "either" mode takes away a link path and adds none. `removeLink` still rejects paths it does not manage. No secrets, personal data, or embedded instructions were found.

## Findings

No findings.

## Digest

- linker.ts drops the Copilot layout (`.github/instructions/yaawn`, `.github/skills`) and the "either" link mode that only Copilot used.
- `LAYOUT` is now `Partial<Record<Agent, …>>`. `groupsOf` reads own keys only and throws `MissingLinkLayoutError` (from part 2's errors.ts) for an agent with no layout. The exported `layoutAgents()` lets link.test.ts check the layout against the registry `agents()`.
- `managingAgent` no longer recognises old Copilot link paths, so `removeLink` (uninstall.ts, part 2) refuses them with `UnmanagedLinkError`. That fails closed, and plan decision 9 leaves those links for the user to delete.
- wizard/build.ts no longer falls back to a default agent: with nothing to preselect, the agents multiselect starts empty. wizard.json drops the Copilot options, the `copilot` default, and Copilot from the help text.
- package.json description, metrics README (example lines, the stageAgent and agent lists, and the env var `COPILOT_AGENT_SESSION_ID`), and the test fixtures no longer name Copilot. The metrics tests use "retired-agent" to show that older lines are still reported as recorded.
- shipped-surfaces.test.ts (new, added to tsconfig.json) scans the shipped folders and files for /copilot/i. It allows only three rejection tests, all in part 2, to name Copilot.
- Expects from the rest: a registry (part 1/2) listing exactly claude, vibe, and codex; a CLI decoder that rejects `copilot`; and the root `test` script running shipped-surfaces.test.ts (root package.json, part 1).

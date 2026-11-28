# Review: #181 — Security & privacy, part 3 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Good enough to ship from a security view: the new Antigravity link groups use fixed paths and sources, link ownership and removal still go through the existing own-link and contained-path checks, and shared links stay in place (fail closed) while any kept agent uses them. No secrets, personal data, or unsafe input handling was added.

## Findings

No findings.

## Digest

- `linker.ts` adds Antigravity to the link layout. It shares `.agents/skills` with Codex (`AGENTS_SKILLS`) and has its own root `AGENTS.md` group (`ANTIGRAVITY_AGENTS_FILE`) that points to `instructions/yaawn-antigravity.instructions.md`.
- Codex's `AGENTS.md` group `yieldsTo` Antigravity: while both are selected, only Antigravity's file is linked. `placesGroup` places each shared group once, using the first selected agent in layout order.
- `link(agent, selected)` and `unlink(agent, kept)` take the other selected or kept agents. A link that a kept agent shares is not removed.
- `managingAgents` (plural) replaces the old single-agent lookup. `managingAgent` remains as a wrapper that returns the first agent.
- `installed()` gives a shared `AGENTS.md` link to the agent whose `.yaawn` file it resolves to (`ownsFileLink`).
- A project's own `AGENTS.md` that still names the Codex pointer is now reported as `LINK_SUPERSEDED`, with `outdated` and `readers` set. Kept and referenced results now carry `readers` too.
- `uninstall.ts`: `findInstalledLinks` lists each shared path once. `linkedAgents(root, prefix, claimed)` uses the saved stage agents to tell Codex+Antigravity apart from Antigravity alone.
- `wizard.json` adds "Google Antigravity (experimental)" to the agent and stage choices. It also updates the help text and adds the message templates `linkReferenced`, `linkKept` and the new `linkSuperseded`, which take `{readers}` and `{outdated}`.
- Expects from the rest of the change:
  - the `AGENT_ANTIGRAVITY` registry entry in `yaawn-agents.json`;
  - the Antigravity instructions file;
  - install and report code (part 2) that passes `selected` and `kept` and renders `superseded`;
  - model and effort defaults for Antigravity.
- The tests cover linking, unlinking and listing the shared links, the wizard options, and a docs check that Antigravity is always marked "experimental".

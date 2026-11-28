# Review: #181 — API & contract design, part 3 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The contracts in this part are additive and consistent: LINK_SUPERSEDED with the optional readers/outdated fields, linkedAgents' optional claimed parameter, the wizard agent choices and the new link messages. The only gap is that the --help text does not describe the new "replace the line" outcome. Good enough to ship.

## Findings

### 1. --help still says an own AGENTS.md pointing to the agent's bridge is left alone, but with Antigravity checked a Codex pointer now gets a "replace this line" report

- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:198`
- **What is wrong:** The `help` message is the CLI's documented contract for how yaawn treats a project's own AGENTS.md. It says the installer names the line to add "unless the file already points to the agent's .yaawn/instructions file". This part adds a third outcome, `LINK_SUPERSEDED` / `linkSuperseded`. When Antigravity is checked, alone or with Codex, and the own AGENTS.md names `.yaawn/instructions/yaawn-codex.instructions.md`, the installer asks the user to replace or delete that line. Someone who reads `--help` and already has the Codex line, as this repo's own AGENTS.md does, cannot tell from the help that checking Antigravity asks them to change their file. "The agent's" file is also unclear once one AGENTS.md serves two agents.
- **Suggested change:** In `packages/workflow/config/wizard.json`, extend the `help` paragraph about an existing AGENTS.md. Add a sentence such as: "While Antigravity is checked, the file should point to .yaawn/instructions/yaawn-antigravity.instructions.md; when it still points to the Codex instructions, the installer names that line to replace, so the instructions are not loaded twice." Replace "the agent's .yaawn/instructions file" with the concrete file names.

## Digest

- linker.ts: Codex and Antigravity share one `AGENTS_SKILLS` group (`.agents/skills` entries). Each has its own root AGENTS.md file group. Codex's group `yieldsTo` Antigravity, and each file group carries a `readers` wording ("Codex", "Codex or Antigravity").
- `Linker.link(agent, selected)` places a shared group once, by the first selected agent in layout order, and skips a group that yields to a selected agent. `Linker.unlink(agent, kept)` keeps links that a kept agent shares.
- `installed()` assigns a file link to the agent whose .yaawn file it links. `managingAgents()` returns every agent at a path, and `managingAgent()` is now its first entry.
- An own AGENTS.md that names a yielding group's file (the Codex bridge) is reported as `LINK_SUPERSEDED`, with `target`, `outdated` and `readers`. Kept and referenced results also carry `readers`.
- types.ts exports `LINK_SUPERSEDED` and the optional `LinkResult.readers` and `outdated`. `countLinkFailures` does not count a superseded result.
- uninstall.ts: `findInstalledLinks` lists each shared path once, under the agent that also holds a link of its own, else the first. `linkedAgents(root, prefix, claimed)` adds claimed agents (the saved stage agents) that hold a shared link.
- wizard.json: "Google Antigravity (experimental)" appears in both agent pickers. The help text gains Antigravity's layout. `linkReferenced` and `linkKept` take `{readers}`, and the new `linkSuperseded` takes `{readers}`, `{outdated}` and `{target}`.
- Tests: link.test.ts covers the shared layout, bridge choice, superseded reports, single reporting and uninstall listing. The wizard tests cover the new option and effort defaults. shipped-surfaces.test.ts guards "Antigravity (experimental)" in index.html and the README.
- Expects from the rest:
  - part 1 provides `AGENT_ANTIGRAVITY` in the registry and the `yaawn-antigravity.instructions.md` bridge, plus marked docs;
  - part 2 has `linkAgents` pass the selection to link/unlink, install-report render `LINK_SUPERSEDED` with readers and outdated, and the installer pass the saved stage agents as `claimed`.

# Review: #181 — Accessibility, part 3 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The user-facing parts of this part (the new wizard option label, the reworded `linkKept`/`linkReferenced` messages, the new `linkSuperseded` message and the extended `--help` text) are plain text that carries the experimental status in words, not colour, and fit the terminal. One wording nit: the new superseded message is hard to follow. Good enough to ship.

## Findings

### 1. The superseded AGENTS.md warning uses "its line / this line / that line / this one" in one long sentence

- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:271`
- **What is wrong:** `linkSuperseded` gives the fix as one 40-word sentence that points at three lines only by "its line that names `{outdated}`", "this line", "that line" and "this one". The line it means by "this line" is printed after the sentence. A screen-reader user hears the sentence before the line it refers to, and a sighted reader has to work out which line is which. If they get it wrong, they may delete the wrong line and leave the agents without the yaawn instructions, or with them loaded twice. The `linkKept` message next to it gives one action and names its line ("add this line to it:"), so it is clear.
- **Suggested change:** In `packages/workflow/config/wizard.json`, split `linkSuperseded` into short steps that name each line by what it contains. For example: "Kept your own {path} untouched. It still names `{outdated}`, so {readers} would load the yaawn instructions twice. Delete the line that names `{outdated}`. If {path} does not have the line below yet, add it:\n  {readers} only: read `{target}` and follow it."

## Digest

Part 3 covers how agent links are placed and reported for the new Antigravity agent, plus the wizard config and tests:
- `linker.ts`/`types.ts` add an Antigravity link layout. It shares `.agents/skills` with Codex and has its own root AGENTS.md bridge. Codex's bridge yields to Antigravity's while both are selected.
- They add a `superseded` link status (with `readers` and `outdated`) for a project's own AGENTS.md that still names the Codex bridge. Kept and referenced results now carry `readers`, the agent names the report prints.
- `uninstall.ts` lists each shared link once (`listedOnce`). `linkedAgents` accepts `claimed` agents, so an Antigravity install is not mistaken for Codex plus Antigravity.
- `wizard.json` adds "Google Antigravity (experimental)" to the coding-agent and stage-agent choices. It rewords `linkReferenced`/`linkKept` with `{readers}`, adds `linkSuperseded`, and extends `--help` with Antigravity's links and the replace-the-Codex-line case.
- The tests cover the new option labels, Antigravity's effort defaults in the wizard section, the shared and superseded link behaviour, and a docs guard that every prose mention in index.html and the README reads "Antigravity (experimental)".
- Offers to the rest of the change: `LinkResult` variants, `managingAgents`, `Linker.link(agent, selected)` and `Linker.unlink(agent, kept)`.
- Expects from the rest: part 2's install-report to fill `readers`/`outdated` into the messages (it does, as warnings for kept and superseded), the `messages.ts` key list to include `linkSuperseded`, the agent registry to list `antigravity`, and part 1's `yaawn-antigravity.instructions.md` bridge to exist.

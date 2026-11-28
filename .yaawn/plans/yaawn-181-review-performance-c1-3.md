# Review: #181 — Performance & scalability, part 3 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The linker and uninstall changes run once per install or uninstall over a few dozen links and add no blocking cost; the only new scaling concern is a cubic scan in the uninstall listing, harmless at today's link count. Fine to ship from this perspective.

## Findings

### 1. listedOnce rescans every entry per entry per holder, so the link listing grows cubically with the shipped skills

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/uninstall.ts:88`
- **What is wrong:** `listedOnce` calls `listingAgent` for each of the n entries. `listingAgent` calls `holdersOf` (O(n)), then for each holder `holdsOwnLink` walks all n entries and calls `holdersOf` (O(n)) for each one. That makes it O(n³), and both `findInstalledLinks` and `linkedAgents` run it. n is about one link per skill per agent: Claude, Codex and Antigravity each link every skill, so n is about 75 today and grows three times as fast as the skill count. Today's cost is under a millisecond, but it grows cubically for no reason: the answer of `holdersOf` and of `holdsOwnLink` is the same for every entry and could be computed once.
- **Suggested change:** in `packages/workflow/cli/src/link/uninstall.ts`, build the holders once in `listedOnce`: a `Map<string, Agent[]>` from path to holding agents, and a `Set<Agent>` of agents that hold at least one path with a single holder. Then pick each path's listing agent from these two (`holders.find((agent) => soleHolders.has(agent)) ?? holders[0]`). `listingAgent` and `holdersOf` then only look things up instead of rescanning, and `listedOnce` runs in O(n).

## Digest

Part 3 adds Antigravity to the link layer and the wizard config. `linker.ts` gives Codex and Antigravity one shared `.agents/skills` group. Each agent gets its own root `AGENTS.md` file group, and Codex's yields to Antigravity's while both are selected. `link(agent, selected)` places a shared group only once, for the first selected agent in layout order. `unlink(agent, kept)` keeps links that a kept agent shares. `installed()` gives a shared `AGENTS.md` link to the agent whose .yaawn file it points at.
An own `AGENTS.md` is now reported as referenced, kept or superseded (new `LINK_SUPERSEDED`, `OwnFileResult` with `readers`/`outdated`). The report decides which pointer it names through `servingGroup`/`supersededPointers`.
`types.ts` splits `LinkResult` into placement results and own-file results. `uninstall.ts` lists each shared path once and gains a `claimed` parameter on `linkedAgents`, so saved stage agents count as linked.
`wizard.json` adds the "Google Antigravity (experimental)" option to both agent pickers, updates the `--help` text, and adds the `{readers}`-based `linkReferenced`/`linkKept`/`linkSuperseded` messages.
The tests cover the shared links, the AGENTS.md cases, the wizard options and effort defaults, and a docs guard that every Antigravity mention in README/index.html says "experimental".
Expects from the rest: the agent registry and `AGENT_ANTIGRAVITY` (part 1). The `yaawn-antigravity.instructions.md` bridge (part 1). The install report filling `{readers}`/`{outdated}`, and install/uninstall passing `selected`, `kept` and `claimed` (part 2). Model and effort defaults for antigravity (part 1).

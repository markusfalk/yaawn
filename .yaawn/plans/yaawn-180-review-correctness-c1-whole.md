# Review: #180 — Correctness & robustness, whole-change pass

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The parts fit together: the registry, the CLI decoder, the defaults files, the wizard, install.ts and the linker agree on claude, vibe and codex. AC-1 to AC-10 are met across parts, and the only Copilot mentions left in index.html sit in the changelog. The one gap that shows only across parts: the installer's link layout no longer fails closed for a registry agent it has no entry for.

## Findings

### 1. A registry agent without a link layout entry crashes every install, unguarded and untested

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:84`
- **What is wrong:** Part 1 makes `yaawn-agents.json` the one agent list and turns `AgentName` into `string`. Part 2 does the same for the CLI's `Agent`. Before, `LAYOUT: Record<Agent, …>` was keyed by the `AGENTS` union, so the compiler made every agent have a layout entry. Now it is `Record<string, …>` and nothing checks it. `link/install.ts:25` and `link/uninstall.ts:33` loop over `agents()`, which is the registry, and call `link`/`unlink`/`installed`. Those run `for (const group of LAYOUT[agent])` (`linker.ts:209`, `:226`). For a registry name with no layout entry, that throws `TypeError: … is not iterable` on every install and uninstall, even when the user never picked that agent. Part 1 added fail-closed guards with "retired-agent" tests for the payload (`agentCli`, `transcriptExtension`, `sessionPeak`, …). The CLI side got no matching guard and no contract test. Design decision 3 says "#181 later adds exactly one JSON entry", and with this code that one entry is enough to break the installer. Nothing breaks today: the registry and `LAYOUT` both hold exactly claude, vibe and codex. That is why this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/link/linker.ts`, type `LAYOUT` as `Readonly<Partial<Record<Agent, readonly LinkGroup[]>>>`. Replace `LAYOUT[agent]` in `link` and `installed` with a helper that throws a clear error naming the agent when the entry is missing. In `packages/workflow/cli/src/link/link.test.ts`, add a contract test that `Object.keys(LAYOUT)` (export it, or a `layoutAgents()` helper) equals `agents()`, so a registry entry with no layout fails the suite instead of failing at install time.

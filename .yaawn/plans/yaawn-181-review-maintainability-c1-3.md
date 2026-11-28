# Review: #181 — Maintainability & clean code, part 3 of 3

## Verdict

blocking: 0
findings: 5
judged: yes
reviewed: all

The linker, uninstall and type changes are well named, typed as discriminated unions and documented. Nothing blocks the merge. What is left is small debt: the shared-link ownership rule is split across two modules, the status union is declared twice, a new helper is skipped where it applies, a wrapper is left over, and the Antigravity tests are harder to read than they need to be.

## Findings

### 1. Which agent a shared link belongs to is decided in two modules, and uninstall relies on linker's filtering without saying so

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/uninstall.ts:77`
- **What is wrong:** `Linker.installed`/`ownsFileLink` (linker.ts:404–435) give the root AGENTS.md to one agent by its resolved target. `listedOnce`/`listingAgent` in uninstall.ts then give the shared `.agents/skills` links to "the holder that also holds a link no other agent holds". That heuristic only picks Antigravity because `installed()` has already removed AGENTS.md from Codex's entries. Nothing in either module states this dependency: change how `installed` lists file links and the skill-link listing silently flips. This is hidden coupling and low cohesion (clean-code: SRP, "keep related code together"; function-coupling instructions).
- **Suggested change:** in `packages/workflow/cli/src/link/uninstall.ts`, decide the owner of every shared path in one place. For example, let `Linker` expose an `owner(relative)` query (the agent whose file link is in place, else the first managing agent) and have `listedOnce` keep the entry whose agent equals that owner. Then drop the sole-holder heuristic, or at least name the dependency on `installed()` in `listedOnce`'s doc comment.

### 2. The link status set is now declared twice and can drift

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/types.ts:24`
- **What is wrong:** `LinkStatus` still lists all eight statuses by hand. The same statuses are now listed a second time across `LinkPlacementResult.status`, `OwnFileKeptResult.status` and `OwnFileSupersededResult.status` (types.ts:71–100). A new status has to be added in two places, and nothing checks that the two lists agree (DRY).
- **Suggested change:** in `packages/workflow/cli/src/link/types.ts`, replace the hand-written `LinkStatus` union with `export type LinkStatus = LinkResult["status"];`, declared after `LinkResult`.

### 3. `linkGroup` still builds the .yaawn pointer inline next to the new `pointerOf`

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:465`
- **What is wrong:** The change adds `pointerOf(group)` (linker.ts:298) for `${YAAWN_DIR}/${group.source}` and uses it in `keepOwnFile`, `ownFileResult` and `recordOwnFile`. `linkGroup` still writes the same template literal by hand (DRY).
- **Suggested change:** in `packages/workflow/cli/src/link/linker.ts`, change `relativeTarget(group.path, \`${YAAWN_DIR}/${group.source}\`)` to `relativeTarget(group.path, pointerOf(group))`.

### 4. `managingAgent` survives only as a wrapper for a single undefined check

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:253`
- **What is wrong:** After the switch to `managingAgents`, the exported `managingAgent` has one caller, `removeLink` in uninstall.ts:128, and that caller only tests it for `undefined`. "The first agent" no longer means anything now that links are shared. The wrapper is extra public surface that hides the plural nature of the lookup (dead-code / needless indirection).
- **Suggested change:** in `packages/workflow/cli/src/link/linker.ts`, remove `managingAgent`. In `packages/workflow/cli/src/link/uninstall.ts:128`, test `managingAgents(entry.path).length === 0` instead.

### 5. The Antigravity link tests mix result shapes, repeat literals and hold listing tests

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/link.test.ts:615`
- **What is wrong:** The test-readability rule (clean-code: readable, focused tests) is broken in four places:
  - The first test asserts a spread of `linksBelow` plus an inline `lstat(...).isSymbolicLink() ? ["AGENTS.md"] : []` ternary, which is hard to read.
  - Some tests use the `install()` Map and others use `linkAgents()` with an inline `results.filter((result) => result.path === "AGENTS.md")` (lines 639 and 675). The same filter exists as `agentsFileResults`, but only inside the nested describe (line 734).
  - The Antigravity bridge line is spelled out twice (lines 689 and 705), although `ANTIGRAVITY_LINE` holds it at line 719.
  - The `findInstalledLinks`/`linkedAgents` tests (lines 829–935) sit here rather than in the existing `findInstalledLinks, linkedAgents and removeLink` describe.
- **Suggested change:** in `packages/workflow/cli/src/link/link.test.ts`:
  - Hoist `agentsFileResults` and `ANTIGRAVITY_LINE` to the `linkAgents: Antigravity` describe and use them at lines 639, 675, 689 and 705.
  - Assert the first test with `expectResult` and `expectLink`, as the Codex test does.
  - Move the listing tests into the `findInstalledLinks, linkedAgents and removeLink` describe.

## Digest

This part holds the installer-side linking and the setup surfaces for Antigravity:
- **linker.ts:**
  - Adds an `AGENT_ANTIGRAVITY` layout that shares Codex's `.agents/skills` entries group.
  - Adds `FileLinkGroup`s for the root AGENTS.md: Codex's file has `yieldsTo: antigravity`, and the Antigravity bridge serves both agents.
  - `link(agent, selected)` places a shared group once, and `unlink(agent, kept)` keeps links a still-selected agent shares.
  - `installed` gives AGENTS.md to the agent whose .yaawn file it links.
  - An own AGENTS.md is reported as `referenced`, `kept` or the new `superseded` (with `readers` and `outdated`).
- **types.ts:** splits `LinkResult` into `LinkPlacementResult | OwnFileResult` and adds `LINK_SUPERSEDED`.
- **uninstall.ts:** lists each shared path once (`listedOnce`). `linkedAgents` takes `claimed` stage agents, so Codex is still reported next to Antigravity.
- **wizard.json:** adds the Antigravity option to both agent pickers, updates `--help`, and adds a `{readers}` placeholder to the `linkReferenced`/`linkKept` messages plus a new `linkSuperseded` message.
- **Tests:** wizard tests and fixtures cover the new option and effort defaults. `shipped-surfaces.test.ts` guards that index.html and the README name Antigravity only as "(experimental)".

What this part expects from the rest of the change:
- `AGENT_ANTIGRAVITY` in config/agents.ts and a registry entry in yaawn-agents.json.
- The `yaawn-antigravity.instructions.md` payload file.
- The install report (part 2) rendering `readers`, `outdated` and `LINK_SUPERSEDED`.
- `linkAgents`/install.ts passing the selected agents to `link`/`unlink`, and the caller of `linkedAgents` passing the saved stage agents as `claimed`.

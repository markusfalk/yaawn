# Review: #181 — Maintainability & clean code, whole-change pass

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The three parts fit together cleanly, and the main debt across parts — the agy home path, the warnings split, the link-owner rule — is already in the part reports. Two small cross-part issues remain: a constant name that clashes between the linker and the config barrel it imports, and a report that spreads `readers` by hand per case. Good enough to ship.

## Findings

### 1. linker.ts adds a local AGENTS_FILE = "AGENTS.md" while the config barrel it imports from exports AGENTS_FILE = "yaawn-agents.json"

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:110`
- **What is wrong:** Part 3 adds `const AGENTS_FILE = "AGENTS.md"` (the project's root instructions file) to linker.ts. linker.ts imports `AGENT_ANTIGRAVITY`, `Agent` and others from `../config/index.js`. That barrel also re-exports `AGENTS_FILE` from `config/agents.ts:16`, a part 2 file, where it means the agent registry `yaawn-agents.json`. The CLI now has two constants with the same name for two different files. A reader who searches for `AGENTS_FILE` finds both. Adding `AGENTS_FILE` to the linker's existing import from config would shadow one with the other or fail to compile. This breaks the clean-code naming rule "use intention-revealing names", because the same name means different things in two modules of one package. Neither part session could see both files.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, rename the local constant to say what it is, for example `ROOT_AGENTS_MD` or `ROOT_INSTRUCTIONS_FILE`. Update its uses in `CODEX_AGENTS_FILE`, `ANTIGRAVITY_AGENTS_FILE` and the doc comment above it.

### 2. The install report spreads `readers` by hand in three cases, although part 3's OwnFileFields gives every own-file result the field

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install-report.ts:138`
- **What is wrong:** Part 3 adds `readers` to every own-file result through the shared `OwnFileFields` and groups those results as `OwnFileResult` (`link/types.ts:81–106`). Part 2's `InstallReport.link` ignores that grouping. It repeats `{ ...values, readers: result.readers }` in the `LINK_REFERENCED`, `LINK_KEPT` and `LINK_SUPERSEDED` cases, and only the last case adds `outdated`. When an own-file status or placeholder is added, each case has to be edited the same way. The switch also gets harder to scan: four one-line cases sit next to three nested multi-line literals. This breaks DRY and "keep related code together" from the clean-code instructions.
- **Suggested change:** In `packages/workflow/cli/src/cli/install-report.ts`, build the shared values once for own-file results. For example, add a small `ownFileValues(result: OwnFileResult)` helper that returns `{ path, target, command, readers }`, plus `outdated` when the status is `LINK_SUPERSEDED`. Call `fill(message, ownFileValues(result))` in the three cases. Alternatively, merge `LINK_REFERENCED` and `LINK_KEPT` into one case and pick the message and reporter level from the status.

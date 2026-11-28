# Review: #180 — Correctness & robustness, part 3 of 3

## Verdict

blocking: 1
findings: 2
judged: yes
reviewed: all

The removal in this part is correct: the linker, wizard config, preselection and tests are consistent, and today no scanned file outside the allow-list mentions copilot. But the new mention guard never runs under `npm test`, and links left by earlier Copilot installs are no longer cleaned up.

## Findings

### 1. The mention guard is never run by `npm test` or the publish workflow

- **Severity:** blocking
- **Location:** `packages/workflow/shipped-surfaces.test.ts:47`
- **What is wrong:** The root `test` script is `vitest run packages/workflow/agents packages/workflow/cli packages/workflow/issue-templates scripts/sync-self`. Vitest treats these as path filters, and none of them matches `packages/workflow/shipped-surfaces.test.ts`. The publish workflow (`.github/workflows/publish-workflow.yml`) and the verify stage both run `npm test`, so the guard never executes. A later copilot mention in `agents/`, `cli/src/`, `config/`, `github/`, `yaawn/`, `package.json` or `README.md` would ship unnoticed. That makes plan step 8 ("it fails when `/copilot/i` appears…") ineffective. The progress log maps AC-6 and AC-10 to this test, so in practice neither criterion is guarded. Today `grep -rli copilot` over the scanned paths finds only the three allow-listed rejection tests, so the guard would pass if it ran.
- **Suggested change:** Add `packages/workflow/shipped-surfaces` to the root `package.json` `test` script, next to `packages/workflow/issue-templates`, so `npm test` and the publish workflow run the guard. Do not move the file into a scanned folder: it must stay outside them because it contains its own pattern.

### 2. Links from an earlier Copilot install are no longer found, removed, or listed on uninstall

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:84`
- **What is wrong:** `LAYOUT[AGENT_COPILOT]` is gone, so `findInstalledLinks`, `unlink` and `linkedAgents` no longer see `.github/instructions/yaawn` or `.github/skills` (or the per-skill links in a real `.github/skills/`). A project that had Copilot checked keeps these yaawn-created links after an update. An uninstall then deletes `.yaawn/` but leaves the links dangling, even though the help text promises uninstall "removes only the files and agent links yaawn installed". Design decisions 7 and 8 choose a hard cut without migration (pre-1.0, ADR installer-0003), so this may be accepted. Their rationale ("settings and links are always updated together") assumes the links get updated, but nothing removes these ones any more. Hence non-blocking: the human should confirm the leftover is intended.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, either keep a removal-only legacy list for `.github/instructions/yaawn` and `.github/skills` (and entries directly inside a real `.github/skills/` that are own links into `.yaawn`), which `findInstalledLinks` and the unlink of every install remove but never create, with a test in `link.test.ts`; or record in the plan's design decisions that leftover Copilot links are left for the user to delete.

## Digest

- Part 3 holds the installer side of the removal: `linker.ts` drops the Copilot link group and the "either" link mode only it used. `wizard.json` drops the copilot options from the agents and stage-choices sections and drops `"default": "copilot"`. `build.ts` stops falling back to a default agent, so the agents step starts unchecked (AC-1, AC-2, AC-5).
- The help text in `wizard.json` lists claude, vibe and codex and says "else you are asked" (AC-4). `package.json` and `yaawn/metrics/README.md` stop naming Copilot. The README notes that old log lines may name a retired agent, and that Codex usage uses the `allAgents` shape, which matches `usage.ts`.
- New `shipped-surfaces.test.ts` (added to `tsconfig.json`) scans the shipped folders for `/copilot/i` and allows only the three rejection tests (run-install, run, config) (AC-6, AC-10). It is not in the root `npm test` filter list, though.
- The tests (link, section, wizard, screen-prompts, metrics index/outcomes, sync payload) switch fixtures to supported agents or a "retired-agent" free-text value. The symlinked-folder test moves from Copilot to Claude. Wizard key sequences now check an agent first, because the agents step is required and starts empty.
- Expects from the other parts: `config/agents.ts` reads `agents/lib/yaawn-agents.json` and exports no `AGENT_COPILOT`. `config/wizard.ts` accepts an agents-multiselect section without a default. Install passes a fallback that never names copilot. The three allow-listed tests still mention copilot (`--agent copilot` rejection, help text).
- Offers to the rest: no agent name outside claude, vibe and codex remains in the CLI link layout or wizard config.

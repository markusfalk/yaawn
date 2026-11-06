# Decisions: #84 — Keep the computer awake during overnight runs on Linux

## Decisions

- Persona: Developer — the role that starts overnight runs, grounded in the repo's personas and existing stories (from issue)
- Problem: On Linux the overnight run stops right away because the platform has no keep-awake support; today overnight work is done on a Mac — the problem is real and current (from issue)
- Need: The run finishes unattended while the developer is away — keeping the machine awake is the means, so the story is framed around the finished run, not the awake machine (from issue)
- Scope: Linux only — Windows support would be its own story if ever wanted (from issue)
- Solution: The run keeps the machine awake by itself while it is active — beats a warning-only start and beats staying macOS-only (from issue)
- Battery: On battery the run starts with a warning that the machine may sleep; keep-awake applies when the machine is plugged in — matches the macOS AC-power-only behavior (from issue) (superseded)
- Tool-less machines: The run refuses at startup with a clear explanation — instead of failing obscurely later (from issue)
- Quick win: Ship as drafted — every acceptance criterion is cheap; nothing is cut (from issue)
- Cost of ownership: Accepted as insignificant — nothing would make the user regret the feature (from issue)
- Value type: Market value — Linux support opens overnight runs to another platform (from issue)
- Coverage: Both overnight flows (implementation and verification) share the keep-awake behavior — both get Linux support from this story (from issue)
- Website: The plan must update index.html in the same change — its prerequisites section documents the overnight keep-awake as macOS-only, and the concept changes for Linux users (per the repo's AGENTS.md) (from issue)

## Open questions

- Should the "Overnight run" entry in the project glossary be reworded to describe the keep-awake behavior platform-neutrally once Linux support lands? — owner: /yaawn-grill-design (from issue)

## Decisions

- Linux keep-awake tool: `systemd-inhibit --what=sleep:idle` — blocks idle sleep and lid-close suspend (AC #1, #2) on systemd Linux; ships with systemd, no npm dependency
- Module shape: rename `caffeinate.ts` to `keep-awake.ts` with a platform-neutral `keepAwakeWhileRunning()` dispatching on `process.platform` (darwin → caffeinate, linux → systemd-inhibit); update the import sites in implement `overnight.ts`, implement `parallel.ts`, verify `overnight.ts`
- Banner text: name the platform — macOS keeps "The Mac stays awake until the run ends." byte-identical (AC #7); Linux says the machine stays awake, e.g. "This Linux machine stays awake until the run ends." (AC #3)
- Battery: AC #4 removed by the developer (story change) — no battery check; on Linux the keep-awake inhibitor runs unconditionally (even on battery, so a laptop may drain overnight); the banner's "Plug it in" line stays on all platforms as advice — supersedes the settled Battery decision; Linux and macOS now diverge on battery (macOS caffeinate -s stays AC-only per AC #7)
- Security (A05/A10): keep-awake spawns tools with argument arrays only (no shell, no string-built commands); a missing tool or unsupported platform fails closed at startup with a clear explanation instead of an obscure spawn error

## Open questions

- Has AC #4 been removed from issue #84 and the Battery design decision revised to match (no battery warning, unconditional Linux keep-awake)? — owner: @markusfalk
- Inhibitor lifecycle (AC #6): on Linux spawn `systemd-inhibit --what=sleep:idle --who=yaawn --why=<reason> sleep infinity` detached and unref'd, with a process exit handler that kills it — the orchestrator's stop path (SIGTERM/SIGINT → exit) releases the inhibition, so a finished run and Ctrl+C both restore normal sleep; the macOS path keeps `caffeinate -w <pid>`, which self-releases
- Tool-less refusal (AC #5): both preflights check the platform's tool (`which caffeinate` on darwin, `which systemd-inhibit` on linux) with a platform-correct message, and the keep-awake module re-checks at run start — a missing tool or an unsupported platform (e.g. win32) stops the run before any session launches, with a clear explanation
- Rollout strategy: ship directly (no flag) — the change is additive (a new linux platform branch next to an untouched darwin path); the platform itself is the switch, so there is no old-vs-new runtime choice to flag; this repo has no feature-flag mechanism and a plan must not invent one; macOS behavior stays byte-identical (AC #7); rollback means a revert
- Seam exploration: n/a — ship directly uses no flag
## Facts: Domain

Bounded contexts and owning modules:
- Overnight implementation orchestration: `.agents/skills/yaawn-implement-plan/scripts/` — `overnight.ts` (single-lane entry, `lane` command), `parallel.ts` (multi-lane parent, preflight, pool), plus `agent.ts`, `targets.ts`, `worktrees.ts`, `processes.ts`, `stages.ts`, `groups.ts`.
- Overnight verification orchestration: `.agents/skills/yaawn-verify-executed-plan/scripts/` — `overnight.ts` (preflight/run/finish), `pull-request.ts`.
- Shared keep-awake module (planned rename target): `.agents/skills/yaawn-implement-plan/scripts/caffeinate.ts`.
- Docs/website: `yaawn-implement-plan/SKILL.md`, `yaawn-verify-executed-plan/SKILL.md`, `.agents/yaawn-glossary.md` (line 141, "Overnight run"), `index.html` (prereq card ~1401-1406, "macOS caffeinate").
- Packaging/install: published payload `packages/workflow/agents/` (listed in `packages/workflow/package.json` `files`, excludes `*.test.ts`), installed by CLI `packages/workflow/cli/src/link/install.ts` / `linker.ts`; dual-copy sync with `.agents/` is manual (AGENTS.md), currently in sync (`diff -rq` clean except unprefixed skills).

Public API of the keep-awake module (`caffeinate.ts`):
- `keepMacAwakeWhileRunning(): Promise<void>` — spawns `caffeinate -ims -w <pid>`, `stdio: "ignore"`, `unref()`'d; resolves on `spawn`, rejects on `error`.
- `printWalkAwayBanner(agent?: string): void` — 59-char box banner; header "overnight — staying awake" or "<agent> is working ..."; line 49 hardcodes "The Mac stays awake until the run ends."

Call sites (identical in both copies):
- implement `scripts/overnight.ts:28` imports both; calls at 659-660 in `run()`.
- implement `scripts/parallel.ts:24` imports both; calls at 1310-1311 in the multi-lane run; preflight gate at line 341: `toolFailure("caffeinate not installed", "which", ["caffeinate"])` inside `toolFailures()` (~339).
- verify `scripts/overnight.ts:15-16` imports both; calls at 325-326 in `run()`; preflight gate in `toolFailures()` (~103): `["caffeinate not installed", succeeds("which", ["caffeinate"])]`.

Cross-domain access:
- verify `scripts/overnight.ts` already imports across the skill boundary by relative path: `../../yaawn-implement-plan/scripts/caffeinate.js`, `targets.js`, `worktrees.js`. The keep-awake module is consumed via its file path, not a package export — renaming it means updating this cross-domain import too.
- verify `scripts/overnight.test.ts` mocks `targets.js` and `worktrees.js` (vi.mock) but not `caffeinate.js`; no test file references caffeinate/keepMacAwake/printWalkAwayBanner.

Other references to keep-awake behavior / banner / preflight:
- implement SKILL.md: lines 3 (frontmatter "kept awake with caffeinate"), 17, 121 ("banner appears only once `caffeinate` is active"), 150 ("`caffeinate -s` only prevents system sleep on AC power").
- verify SKILL.md: lines 3, 13, 48 ("checks `gh`, `caffeinate` ..."), 72, 98, 105, 119 ("the running suite and caffeinate end with it").
- glossary line 141: "Kept awake with `caffeinate -s` (AC power only)."
- index.html ~1401-1406: prerequisites card "macOS caffeinate — ... keep your Mac awake ... Ships with macOS".
- `processes.ts:133` mentions macOS only in a comment about `comm`; unrelated.
- No references in `packages/workflow/cli`, `config`, `npm`, or `yaawn/` payloads outside `agents/`.
<!-- end Domain -->
- Verification: new vitest suite `keep-awake.test.ts` (dual-copied) covers the platform dispatch, the exact spawn arguments per platform, the missing-tool/unsupported-platform refusal, and the per-platform banner wording; AC #1, #2, #6 are walked manually on a real Linux machine and recorded as manual checks; AC #7 is confirmed on a Mac as before
- Glossary: reword the "Overnight run" entry in yaawn's glossary (both copies) platform-neutrally, e.g. "Kept awake with `caffeinate` on macOS and `systemd-inhibit` on Linux (macOS: AC power only)." — resolves the open question from the issue (the entry lives in yaawn's glossary, not the project glossary)
- Domain boundaries: the keep-awake module stays owned by the overnight-implementation-orchestration context as `keep-awake.ts` in yaawn-implement-plan/scripts/; the verify orchestration consumes it through its public exports via the existing relative-import pattern (path updated for the rename); docs/website changes are their own context; no new shared location
- Domain ownership per change: keep-awake module, implement `overnight.ts` and `parallel.ts` → overnight implementation orchestration; verify `overnight.ts` → overnight verification orchestration; SKILL.md files, yaawn glossary, index.html → docs/website; `packages/workflow/agents/` mirrors → packaging (manual dual-copy sync per AGENTS.md)
- Domain access: verify → implement goes through the keep-awake module's public exports (`keepAwakeWhileRunning`, `printWalkAwayBanner`) — the existing cross-domain pattern (same as `targets.js`, `worktrees.js`); no API extension needed
- Data migration: n/a — the change touches no data

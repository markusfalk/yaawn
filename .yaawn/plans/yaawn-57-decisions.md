# Decisions: #57 — Make the recorded coding-agent choice local to each developer

## Facts (reconnaissance)
### Seam

Write path (Go CLI):
- `packages/agent-skills/cli/internal/config/agent.go` — `WriteAgentSetting(path, agent)` writes `{"agent":"<a>"}` to `<projectRoot>/.yaawn/yaawn-settings.json` (mode 0644, dir 0755); `Config.SaveAgent(projectRoot, agent)` resolves the path via `AgentSettingsPath` → `Contain(projectRoot, ".yaawn", cfg.Settings.SettingsFileName)` (`ProjectDir = ".yaawn"`, file name from `config/settings.json` → `settingsFileName: "yaawn-settings.json"`).
- Call chain: `cli/cmd/agent-skills/main.go` → `cli/internal/cli/run.go:Run` (builds `installer` with `projectRoot` from `INIT_CWD`/`Getwd`) → `cli/internal/cli/install.go:installer.install` line 147 `i.cfg.SaveAgent(i.projectRoot, agent)` — runs after sync apply, wizard writes, before `linkAgent`.
- Launcher: `packages/agent-skills/scripts/install.js` (npm bin `agent-skills`) spawns the per-platform Go binary with the package root.

Read path (Go CLI):
- `config/agent.go` — `ReadAgentSetting(path)` (tolerant: missing/unparsable/unknown → false), `Config.PreviousAgent`, `Config.ResolveAgent` (requested → previous → default).
- Callers: `cli/install.go:101` `ResolveAgent` in `prepare()` (unattended + interactive); `wizard/build.go:68` `PreviousAgent` preselects the agent section (`SetSelected([]string{previous, spec.Default})`).

Read path (TypeScript, overnight runner):
- `.agents/skills/yaawn-implement-plan/scripts/agent.ts:37` `settingsPath = ".yaawn/yaawn-settings.json"` (cwd-relative), `:93` `settingsAgent()` reads/parses it, `:123` `readAgent(null)` falls back to it; missing file → default `copilot`. Mirrored copy at `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/agent.ts` (dual-copy rule in AGENTS.md).

Uninstall path:
- `sync/uninstall.go` — `planSettings` lists `.yaawn/<settingsFileName>` if it exists as file/symlink (a directory of that name is kept); `removeSettings` deletes it in `ApplyUninstall` after links, before target entries. Plans dir `.yaawn/plans` is never removed (`KeptPlans`).

Candidate seams:
1. Settings file path resolution — `Config.AgentSettingsPath` in `config/agent.go`; single choke point for both write (`SaveAgent`) and read (`PreviousAgent`/`ResolveAgent`). Swapping the location (e.g. outside the repo, or git-ignored) changes here; `agent.ts:37` hardcodes the same relative path and must follow.
2. `.gitignore` management — none exists today: no `gitignore` string in any Go/TS/JSON under `packages/` or `.agents/`; no `exec.Command("git", …)` anywhere in the CLI. AGENTS.md states "The install script never touches `.gitignore`". This is greenfield: the installer would need new code to append `.yaawn/yaawn-settings.json` (or `.yaawn/`) to the project `.gitignore` during install.
3. Sync plan for `.yaawn/` — `packages/agent-skills/config/install-tasks.json`: target `.yaawn` (source `yaawn`) has `seedOnly: [yaawn-definition-of-done.md, yaawn-verification-commands.md, yaawn-user-roles.md, yaawn-project-glossary.md]` and `removeFirst: []`. `yaawn-settings.json` is NOT in seedOnly and NOT in the package source dir `packages/agent-skills/yaawn/` (only the 4 seed md files), so `sync/plan.go` never copies it and never removes it (removals only come from `removeFirst` patterns; `.yaawn` has none). Sync is already a no-op for the settings file — no sync change needed.
4. Install flow — `cli/internal/cli/install.go:install` (`SaveAgent` at line 147) is the only write site in the CLI; adding a gitignore-append step would slot in next to it. Uninstall (`sync/uninstall.go`) already removes the settings file; a gitignore line written by install would need matching cleanup or a keep decision.

Feature flags: none. The Go CLI has no flag/branching mechanism beyond CLI args (`cli/args.go`); the only env var read is `INIT_CWD` for project-root resolution (`run.go:31`). TypeScript scripts read no feature env vars. Any old/new behaviour switch would have to be introduced, or shipped as a straight cutover.

Repo state:
- Root `.gitignore` ignores only `.yaawn/plans` (line near end); `.yaawn/yaawn-settings.json` is tracked (`git ls-files` shows it; content `{"agent":"copilot"}`). Issue's done-means requires untracking it (`git rm --cached`) and ignoring it in this repo.
- Package payload `packages/agent-skills/yaawn/` contains no `.gitignore` and no settings file.

Tests touching the settings file:
- `config/config_test.go:89-180` — `SettingsFileName` value, `PreviousAgent` empty, `ResolveAgent` fallback chain, `SaveAgent` write content, `SaveAgent` rejects unknown agent (`ErrUnknownAgent`), `ReadAgentSetting` oversized/invalid inputs.
- `cli/run_test.go:315` (settings file written after install), `:348` (previous choice preselected), `:453,481` (uninstall removes `.yaawn/yaawn-settings.json`).
- `wizard/wizard_test.go:142` `TestBuildPreselectsPreviousAgent` — settings file preselects wizard agent; unknown/unparsable → copilot.
- `sync/sync_test.go` — uninstall tests (`TestPlanUninstallIsReadOnly`, `TestApplyUninstall`, …) but no test names the settings file directly; `planSettings`/`removeSettings` are exercised indirectly.
<!-- end Seam -->
### Domain

Bounded contexts:

1. Installer CLI — `packages/agent-skills/cli/` (Go module, binary `cmd/agent-skills/main.go`; npm shim `packages/agent-skills/scripts/install.js`, 65 ln, only locates the platform binary and passes `--package-root`).
   - Agent-choice API in `cli/internal/config/agent.go`: `Agents()`, `IsAgent()`, `ReadAgentSetting(path)`, `WriteAgentSetting(path, agent)`, `(*Config).AgentSettingsPath/PreviousAgent/ResolveAgent/SaveAgent/AgentDefault`; `ProjectDir = ".yaawn"`, allow-list copilot|claude|vibe, `DefaultAgent = copilot`. `agentSettings{Agent string}` is commented "the only contract between the installer and the overnight runner".
   - File name comes from package config `packages/agent-skills/config/settings.json` → `settingsFileName: "yaawn-settings.json"` (loaded by `config.Load(packageRoot)` from the shipped `config/` dir).
   - Flow: `cli/internal/cli/args.go` parses `--agent` → `cli/internal/cli/install.go:101` `ResolveAgent(projectRoot, requested)` (requested → previous → default) → `install.go:147` `SaveAgent` writes `.yaawn/yaawn-settings.json` (0644); `wizard/build.go:68` `PreviousAgent` preselects the remembered choice (wizard section id `agent` in `config/wizard.json`).

2. Overnight runner — `.agents/skills/yaawn-implement-plan/scripts/agent.ts`, dual-copy mirror `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/agent.ts` (byte-identical; root `npm test` = `vitest run packages/agent-skills/agents` tests the mirror).
   - Public API: `settingsPath = ".yaawn/yaawn-settings.json"` (hardcoded), `readAgent(agentOption)`, `agentArguments`, `agentToolCheck`, `agentCli`, `transcriptExtension`; types `AgentName`, `AgentChoice`.
   - Flow: `--agent` flag overrides the file; missing file → `copilot`; invalid JSON/unknown agent → pre-flight FAIL. `yaawn-implement-plan/SKILL.md` L127: the agent is read once in the main copy and passed as `--agent <name>` to every lane "because a lane's worktree may lack an uncommitted settings file" — once the file is untracked, lane worktrees will never contain it.

3. Sync/uninstall — `cli/internal/sync/` + `cli/internal/cli/uninstall.go`.
   - Sync (`plan.go`/`apply.go`) copies the shipped payload into `.agents/`, `.github/` etc.; it never reads or writes the settings file.
   - Uninstall (`sync/uninstall.go` `planSettings` L150, `removeSettings` L289) lists and removes `.yaawn/<settingsFileName>` when it exists as a file (`UninstallPlan.Settings`); keeps `.yaawn/plans/`. Pinned by `cli/run_test.go:453,481`.

4. Project configuration — `.yaawn/` runtime dir (`ProjectDir` in `agent.go`).
   - `git ls-files .yaawn/`: `yaawn-definition-of-done.md`, `yaawn-verification-commands.md`, `yaawn-user-roles.md`, `yaawn-project-glossary.md`, `yaawn-settings.json` — the settings file is tracked (committed in `f9aa35a feat: add vibe agent selection`, content `{"agent":"copilot"}`). Repo `.gitignore` ignores only `.yaawn/plans` (plus `packages/agent-skills/npm/`); `git check-ignore .yaawn/yaawn-settings.json` → not ignored.

Cross-domain access:
- Writers of `.yaawn/yaawn-settings.json`: only the installer (`WriteAgentSetting` via `SaveAgent`, `install.go:147`). The overnight runner never writes it.
- Readers: installer (`PreviousAgent` in `wizard/build.go:68`, `ResolveAgent` in `install.go:101`), overnight runner (`agent.ts` `settingsAgent()`), docs (`packages/agent-skills/README.md` L17/L46, `index.html` L1287, `yaawn-implement-plan/SKILL.md` L127), tests (`cli/run_test.go:315,348`, `config/config_test.go:109,134,173`, `wizard/wizard_test.go:157`).
- Contract installer ↔ runner: the JSON file `{"agent":"copilot"|"claude"|"vibe"}` at `.yaawn/yaawn-settings.json` (name from package `config/settings.json`; runner hardcodes the same path). Missing file means `copilot` on both sides.

.gitignore handling:
- The installer never touches `.gitignore`: zero references in `cli/` and `scripts/install.js`. AGENTS.md: "The install script never touches `.gitignore` — consumer projects decide themselves whether to track their plans."
- `packages/agent-skills/README.md` L96 states the current contract: "Tracked by git. The command never touches your `.gitignore` — `.yaawn/` is meant to be committed…" — the issue changes this for the settings file only. `config/wizard.json` `messages.outro` likewise tells users "Commit .agents/, .yaawn/ and .github/ — they're meant to be tracked".
- Consequence: this repo needs the settings file untracked (`git rm --cached`) and ignored; for consumers, keeping the record out of VCS without touching `.gitignore` points at `.git/info/exclude` (nothing references it today) — a design decision to settle in planning.

Website:
- `index.html` L1282–1287 lists `yaawn-settings.json` inside the `.yaawn/` tree; L1246–1257 describes setup creating `.yaawn/`. The website carries no tracked-vs-local wording (that claim lives only in the package README L96). Per AGENTS.md "Keep the website in sync", the concept change (per-developer choice, not shared) likely adds `index.html` to Files to Change.
<!-- end Domain -->

## Decisions
- Rollout strategy: Ship directly (no flag) — tooling/refactor change, no feature-flag mechanism exists, rollback is a revert
- Domain ownership: Installer CLI (Go) owns the gitignore/untrack management; overnight runner needs no change (already handles missing settings file)
- Approach: Create `.yaawn/.gitignore` containing `yaawn-settings.json` — a nested gitignore scoped to the `.yaawn/` directory, shipped as part of the sync payload. Does not touch the project root `.gitignore`.
- Mechanism: Ship `.yaawn/.gitignore` as a static file in the sync payload at `packages/agent-skills/yaawn/.gitignore` — the existing sync system copies it automatically on every install
- Migration: No auto-untracking — the installer does not run `git rm --cached`. The `.yaawn/.gitignore` prevents new files from being tracked. For this repo, `git rm --cached .yaawn/yaawn-settings.json` is done manually as part of the implementation. Consumer projects with already-tracked settings files handle untracking themselves.
- Uninstall: Remove `.yaawn/.gitignore` — add it to the uninstall plan alongside the settings file; no yaawn files left behind
- AGENTS.md: Remove the `.gitignore` rule sentence entirely ("The install script never touches `.gitignore` — consumer projects decide themselves whether to track their plans.")
- Docs: Update `packages/agent-skills/README.md` and `index.html` only; no new AGENTS.md content beyond the rule removal
- Edge cases: Accept all as-is — non-git projects get a harmless `.gitignore`; user modifications to `.yaawn/.gitignore` are overwritten (infrastructure, not user content); symlinked settings files are matched by path name
- Verification: Tests + manual git checks — (1) existing Go tests pass, (2) new sync test for `.yaawn/.gitignore` copy, (3) new uninstall test for `.yaawn/.gitignore` removal, (4) manual `git check-ignore .yaawn/yaawn-settings.json`, (5) manual `git ls-files .yaawn/yaawn-settings.json` empty after `git rm --cached`
- Scope: n/a — every change traces to the story (make the recorded agent choice local)
- Data flow: n/a — settings file write/read paths unchanged; new `.yaawn/.gitignore` in sync payload; uninstall removes it
- Uninstall implementation: Add `planGitignore`/`removeGitignore` functions in `sync/uninstall.go` alongside existing `planSettings`/`removeSettings`; add `.gitignore` entries to `UninstallPlan` struct and `Entries()`/`ApplyUninstall()`

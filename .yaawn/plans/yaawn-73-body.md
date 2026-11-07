<!-- Who and Why. Talk about this during Refinement. -->

As an OSS maintainer, I want to release yaawn's installer as a single npm package without a Go toolchain or platform-specific binaries, so that I can ship updates with one command, the installer works on any platform with Node.js, and users get a simpler, linear setup experience.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

### Installer behavior

- [ ] **Given** I run the installer in my project
  - [ ] **When** the installer starts
    - [ ] **then** I see a branded intro with the yaawn name and version
    - [ ] **then** the installer works on any platform with Node.js — no platform-specific binaries needed
  - [ ] **When** I am asked to choose my coding agent
    - [ ] **then** I see a single-select prompt with Copilot, Claude Code, and Mistral Vibe options
    - [ ] **then** my previous choice is preselected, or Copilot by default
  - [ ] **When** I am asked for my definition of done items
    - [ ] **then** I can type items one at a time, with existing items shown
    - [ ] **then** duplicate items are rejected with a clear message
    - [ ] **then** submitting an empty item moves to the next step
  - [ ] **When** I am asked for verification commands
    - [ ] **then** same text-entry behavior as definition of done
  - [ ] **When** I am asked for user roles
    - [ ] **then** same text-entry behavior
  - [ ] **When** I am asked for GitHub project names
    - [ ] **then** same text-entry behavior
  - [ ] **When** I am asked which languages my project uses
    - [ ] **then** I see a multi-select with detected languages preselected
  - [ ] **When** the setup is complete
    - [ ] **then** the installer shows progress with a spinner while syncing files
    - [ ] **then** I see a summary of what was installed (synced files, added items, linked paths)
    - [ ] **then** I see an outro with next steps
- [ ] **Given** yaawn is already installed in my project
  - [ ] **When** I run the installer interactively
    - [ ] **then** I am asked whether to install/update or uninstall
- [ ] **Given** I run the installer with the uninstall option
  - [ ] **When** yaawn files are found
    - [ ] **then** I see the list of files to be removed
    - [ ] **then** I am asked to confirm, with "No" preselected
    - [ ] **then** after confirmation, files are removed and a summary is shown
- [ ] **Given** I press Ctrl+C during any prompt
  - [ ] **When** the prompt is cancelled
    - [ ] **then** the installer exits without writing any files
- [ ] **Given** I run the installer without a terminal (piped input/output)
  - [ ] **When** the installer starts
    - [ ] **then** the installer exits with an error message — there is no non-interactive mode

### Release process

- [ ] **Given** I want to release a new version of yaawn
  - [ ] **When** I bump the version and publish
    - [ ] **then** a single npm publish ships the installer for all platforms
    - [ ] **then** no Go toolchain is required to build or release
    - [ ] **then** no platform-specific packages are published

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of the installer as a prefabricated garden shed. Today yaawn ships a different shed kit per operating system, and each kit contains a small custom-built engine — the Go binary — that only runs on that one system. This plan replaces the custom engine with a universal one written in TypeScript: one kit, built once, runs anywhere Node.js runs.

#### What changes

The Go installer (`packages/workflow/cli/`, about 30 Go files) is replaced by a TypeScript port with the same six parts, one module each:

- **cli** — the process contract: command-line flags, exit codes (0 = ok, 1 = error, 130 = Ctrl+C), the terminal check, and where the user's project root is.
- **config** — reads and strictly checks the three JSON files in `config/` (the setup steps, the messages, and what gets copied where) and remembers the chosen coding agent in `.yaawn/yaawn-settings.json`.
- **wizard** — the setup questions, now one prompt at a time instead of one big screen.
- **sync** — copies the bundled files into the project, and removes them again on uninstall.
- **link** — connects `.agents/` to the chosen coding agent (Copilot, Claude Code, or Mistral Vibe).
- **display** — the branded intro and outro, the spinner while files copy, and the summaries.

The prompts come from `@inquirer/prompts`, pinned to an exact version. The setup is linear: one question at a time, and an empty answer moves to the next step. The old full-screen keyboard controls (tab to switch steps, esc to finish early) are gone, and so is the `--yes` flag — without a terminal the installer now simply stops with an error.

#### How the pieces fit

```mermaid
flowchart LR
  npx["npx @yaawn/workflow"] --> bin["compiled installer (dist/)"]
  bin --> cli["cli · flags, exit codes, terminal check"]
  cli --> cfg["config · JSON files, agent settings"]
  cli --> wiz["wizard · linear prompts"]
  cli --> sync["sync · copy / remove payload"]
  cli --> link["link · agent integration"]
  cli --> disp["display · intro, spinner, summary"]
  sync --> proj["the user's project"]
```

#### Packaging and release

The Node shim (`scripts/install.js`) that hunted down the per-platform binary is deleted; the package's `bin` points straight at the compiled TypeScript in `dist/`. The five per-platform packages (`@yaawn/workflow-darwin-arm64` and friends) disappear from `optionalDependencies`. Releasing becomes one command: bump the version, `npm publish` — no Go toolchain, no cross-compiling, no platform packages. The publish workflow loses its Go setup and Go test steps, and gains the TypeScript build, the test run, and an `npm audit` of the new dependency.

#### Rollout

Ships directly with no feature flag. npm versions are immutable: if a release is broken, the fix is the next publish, or users pin the previous version. The five old platform packages stay on npm but nothing references them anymore; after the release they get deprecated (open question #1, answered: yes).

#### Testing

The 8 Go test files are ported one-to-one to vitest, next to the modules they cover. The interactive parts — the prompts, the spinner, Ctrl+C, the no-terminal error — are verified by hand in a scratch project against the acceptance criteria.

#### Files

23 entries: 8 new (the six module directories, the cli build config, the package lockfile), 6 deleted (the Go module, the shim, the release script), 9 changed (the package manifests, the wizard messages, the README, the repo tooling, the publish workflow, `.gitignore`, and the project glossary).

### Open Questions

| #   | Questions                                                                                                                | Owner      | Answer |
| --- | ------------------------------------------------------------------------------------------------------------------------ | ---------- | ------ |
| 1   | Should the five `@yaawn/workflow-<platform>` packages be deprecated on npm once a release no longer references them?   | @markusfalk | Yes — deprecate after the release |

### Design Decisions

| #   | Decision             | Choice                                                                                                                               | Rationale                                                                                                                                                                                                                                                                                                                            |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy     | Ship directly (no flag)                                                                                                              | npm versions are immutable, so rollback is a patch release restoring the previous installer or a user version pin; the installer is a dev-time CLI with no switch-off surface in the consumer's app; the acceptance criteria demand a single publish with no platform packages. No runtime switch-off: a broken release is fixed by the next publish. |
| 2   | Domain access        | 1:1 module boundaries under `packages/workflow/cli/src/` — cli, config, wizard, sync, link, display; cross-module calls go through each module's public API | The Go packages' ownership is proven; config stays the base module with no import cycles; the port is mechanical and reviewable.                                                                                                                                                                                                |
| 3   | Prompt library       | `@inquirer/prompts`, pinned to an exact version                                                                                       | Maintained; supports preselected choices and confirm defaults; its sequential model matches the linear setup flow.                                                                                                                                                                                                                   |
| 4   | Setup flow           | Linear, sequential prompts in `wizard.json` order                                                                                    | The story asks for a simpler, linear setup experience; the acceptance criteria describe step-by-step prompts; the Go TUI's tab/shift+tab/esc navigation is not ported.                                                                                                                                                                |
| 5   | Non-interactive mode | Dropped — `--yes` removed                                                                                                            | Literal acceptance criterion: without a terminal the installer exits with an error; there is no non-interactive mode. CI can no longer install non-interactively.                                                                                                                                                                    |
| 6   | Build & packaging    | tsc compiles to `packages/workflow/dist/`; `bin` points at the compiled entry; `packages/workflow/scripts/install.js` deleted; `--package-root` still accepted | The shim existed only to locate the platform binary; the compiled entry resolves the package root (config/ + payload) relative to its own location.                                                                                                                                                                                 |
| 7   | Release process      | Single `npm publish`; `packages/workflow/release/release-installer.mjs` and the platform packages deleted                             | One publish ships the installer for all platforms; no Go toolchain; no platform-specific packages.                                                                                                                                                                                                                                   |
| 8   | Behavior parity      | All README-documented behavior preserved except `--yes` and the TUI keyboard navigation                                               | The story changes the implementation and the setup flow only; exit codes, sync semantics, link/uninstall scope, and error posture are preserved.                                                                                                                                                                                      |
| 9   | Verification         | The 8 Go test files ported 1:1 to vitest, plus manual interactive verification against the acceptance-criteria checklist              | The Go tests encode the expected behavior; the prompts are verified manually in a scratch project.                                                                                                                                                                                                                                   |
| 10  | Security             | A03/A05/A10 mitigations baked in                                                                                                     | `@inquirer/prompts` pinned and audited before publish; deletes confined to shipped `yaawn-*` paths with the containment and symlink-escape guard ported; non-TTY, Ctrl+C, and config errors fail closed with nothing written.                                                                                                          |

### Files to Change

- `packages/workflow/cli/src/cli/`
- `packages/workflow/cli/src/config/`
- `packages/workflow/cli/src/wizard/`
- `packages/workflow/cli/src/sync/`
- `packages/workflow/cli/src/link/`
- `packages/workflow/cli/src/display/`
- `packages/workflow/cli/tsconfig.json`
- `packages/workflow/package-lock.json`
- `packages/workflow/cli/go.mod`
- `packages/workflow/cli/go.sum`
- `packages/workflow/cli/cmd/`
- `packages/workflow/cli/internal/`
- `packages/workflow/scripts/install.js`
- `packages/workflow/release/release-installer.mjs`
- `packages/workflow/package.json`
- `packages/workflow/config/wizard.json`
- `packages/workflow/README.md`
- `package.json`
- `tsconfig.json`
- `eslint.config.mjs`
- `.github/workflows/publish-workflow.yml`
- `.gitignore`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

1. **[cli]** Port the process contract to `packages/workflow/cli/src/cli/` — flag parsing (`--agent`, `--uninstall`, `-h/--help`, `-v/--version`, `--package-root` accepted for compatibility; `--yes` removed), exit codes 0/1/130, TTY check on stdin+stdout, project root from `INIT_CWD` else cwd, and a top-level safety net that prints one stderr line and exits 1 (replaces `packages/workflow/cli/internal/cli/`).
2. **[config]** Port config loading and strict validation to `packages/workflow/cli/src/config/` — the three bundled JSON config files (unknown keys rejected, path containment + symlink-escape guard), agent settings read/write for the consumer's .yaawn/yaawn-settings.json (64 KiB cap, fails safe), version read from the package manifest (replaces `packages/workflow/cli/internal/config/`).
3. **[display]** Port the renderer to `packages/workflow/cli/src/display/` — branded intro (yaawn name + version, brand color), outro with next steps, spinner while syncing, install summary, mode menu (install/update vs uninstall), uninstall file list + confirm with "No" preselected, all user-facing strings from the `wizard.json` messages (replaces `packages/workflow/cli/internal/display/`).
4. **[wizard]** Port the setup flow to `packages/workflow/cli/src/wizard/` as linear sequential `@inquirer/prompts` prompts in `wizard.json` order — agent single-select (previous choice preselected, Copilot default), text-list steps for definition of done, verification commands, user roles, and GitHub projects (existing items shown, duplicates rejected with a clear message, empty submit advances), languages multi-select with detected languages preselected (replaces `packages/workflow/cli/internal/wizard/`).
5. **[sync]** Port the payload sync to `packages/workflow/cli/src/sync/` — plan-then-apply copy of the bundled payload (agents/ → .agents/, yaawn/ → .yaawn/ with the gitignore → .gitignore rename, github/ → .github/), removeFirst deletes yaawn-* entries first, seed-only files never overwritten, language detection + implications + per-language instruction install/removal, GitHub project-name merge into the projects: line of the issue templates, uninstall plan/apply removing only shipped yaawn-* files, keeping .yaawn/plans/, pruning empty dirs (replaces `packages/workflow/cli/internal/sync/`).
6. **[link]** Port agent linking to `packages/workflow/cli/src/link/` — Copilot relative symlinks (.github/skills, .github/instructions), Claude .claude/skills + managed @-import block in .claude/CLAUDE.md, Vibe managed block in AGENTS.md; foreign files never overwritten; per-link failures reported with the manual command and the install exits 1 at the end; link and block removal on uninstall (replaces `packages/workflow/cli/internal/link/`).
7. **[cli]** Wire the entry point in `packages/workflow/cli/src/cli/` — non-TTY exits 1 at startup with an error (no non-interactive mode); Ctrl+C exits 130 with nothing written; all file writes happen only after the wizard completes; already-installed projects get the mode menu; `--uninstall` goes straight to the uninstall flow.
8. **[config]** Update `packages/workflow/config/wizard.json` messages — `help` drops `--yes` and the TUI keyboard controls; `noTerminal` and `uninstallNoTerminal` become plain errors; `setupSkipped` is removed; `keyHints`, `summaryKeyHints`, `modeKeyHints`, and `uninstallKeyHints` are updated or dropped for the linear prompts.
9. **[verification]** Port the 8 Go test files 1:1 to vitest, colocated with the modules they cover — cli flags/exit codes/TTY, config validation and containment, sync plan/apply/languages/uninstall, per-agent link/import blocks/removal, wizard items/sections/build.
10. **[packaging]** Rewire `packages/workflow/package.json` — delete `packages/workflow/scripts/install.js`; `bin` points at the compiled entry in the dist output directory (shebang preserved through tsc); `files` ships the dist output directory and drops the shim directory entry; remove `optionalDependencies`; add `@inquirer/prompts` pinned to an exact version as a dependency; commit the generated `packages/workflow/package-lock.json` so the tree is pinned and auditable; add `prepublishOnly` building via the root `build:workflow` script.
11. **[tooling]** Extend the repo tooling — add `packages/workflow/cli/tsconfig.json` (build config extending the root tsconfig: emits to the dist output directory, rootDir src, excludes test files); include the cli source in the root `tsconfig.json`; extend the root `package.json` test script to `vitest run packages/workflow/agents packages/workflow/cli`; add a root `build:workflow` script (`tsc -p packages/workflow/cli/tsconfig.json`); un-ignore `packages/workflow/cli/` in `eslint.config.mjs`.
12. **[release]** Rewire the release — delete the Go module (`packages/workflow/cli/go.mod`, `packages/workflow/cli/go.sum`, `packages/workflow/cli/cmd/`, `packages/workflow/cli/internal/`) and `packages/workflow/release/release-installer.mjs`; in `.github/workflows/publish-workflow.yml` remove the `setup-go` and `go test` steps, add a root `npm ci` + `npm test` step and an `npm audit` in packages/workflow before publish, and publish with a single `npm publish` (dry-run supported); keep the version bump, website deploy, and the commit + `workflow-v<version>` tag.
13. **[docs]** Update `packages/workflow/README.md` — the Options table drops `--yes`; the Behavior section drops the CI bullet and the TUI keyboard controls; the Supported platforms section is replaced with "any platform with Node.js"; the Development section uses the TypeScript build; the Releasing section describes the single publish; remove the obsolete release-output entry from `.gitignore` (`dist` is already ignored).
14. **[glossary]** Keep the `Installer` term in `.yaawn/yaawn-project-glossary.md` — added during planning; no further change.
15. **[verification]** Manually verify the interactive acceptance criteria in a scratch project — branded intro/outro, agent preselection, text-list behavior (existing items shown, duplicates rejected, empty submit advances), languages multi-select with detected languages preselected, spinner + summary, mode menu when already installed, uninstall list/confirm/remove, Ctrl+C writes nothing, non-TTY exits 1.

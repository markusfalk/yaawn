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

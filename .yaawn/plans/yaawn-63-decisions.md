# Decisions: #63 — Rename package from @yaawn/agent-skills to @yaawn/workflow

## Facts (reconnaissance)
### Seam
- 136 matches of "agent-skills" across 49 tracked files; 60+ of them are the scoped name "@yaawn/agent-skills".
- Package identity: `packages/agent-skills/package.json` — `name: "@yaawn/agent-skills"` (L2), description (L4), `repository.directory` (L9), `bin: {"agent-skills": "scripts/install.js"}` (L15), 5 `optionalDependencies` `@yaawn/agent-skills-<platform>` @ 0.3.1 (L29-33).
- `packages/agent-skills/scripts/install.js` — L38 builds platform package as `` `@yaawn/agent-skills-${platformKey}` `` (hardcoded prefix); L42 binary name `agent-skills`/`agent-skills.exe`; L27 error prefix `agent-skills: `; L5,8 header comments.
- `packages/agent-skills/release/release-installer.mjs` — L15 `BINARY_NAME = "agent-skills"`; L77 `go build ./cmd/agent-skills`; platform package names derived from `mainPackage.name` (`${mainPackage.name}-${platform.key}` in `writePlatformManifest` and `syncOptionalDependencies`) — renaming `package.json` name propagates automatically; L4 comment references workflow file.
- `packages/agent-skills/cli/internal/cli/version.go` — `readPackageName()` reads `name` from package.json; `uninstall.go:50` uses it for the `npm uninstall {package}` message — dynamic, follows package.json, no hardcode.
- `packages/agent-skills/cli/internal/cli/run_test.go` — L39 fixture hardcodes `{"name": "@yaawn/agent-skills"...}`; L245, L280 assert `npm uninstall @yaawn/agent-skills`.
- `packages/agent-skills/config/wizard.json` — L59 help text, L60 `version`, L63 `introSubtitle` all say `@yaawn/agent-skills v{version}` / `npx @yaawn/agent-skills`.
- `.github/workflows/publish-agent-skills.yml` — L1 name `Publish @yaawn/agent-skills`; L20 concurrency group `publish-agent-skills`; L32/46/47/59 paths `packages/agent-skills`; L85 tag `agent-skills-v<version>`; L90 commit msg `chore(agent-skills): release`.
- `index.html` — L808/833 `npm i @yaawn/agent-skills`, L842/867 `npx @yaawn/agent-skills`, L1311 version reference.
- `packages/agent-skills/README.md` — L1 title, L8-9, 71 (bin name), 76-78, 90, 94, 101-102, 122-128 (platform package table + error strings), 145-147, 154, 156, 158, 162, 167.
- `AGENTS.md` — L13-17 dual-copy table paths `packages/agent-skills/agents/...`; L20 published name + `npx @yaawn/agent-skills`.
- Skills, both copies (`.agents/skills/` and `packages/agent-skills/agents/skills/`): `yaawn-implement-plan/SKILL.md:96`, `yaawn-implement-plan/scripts/parallel.ts:457`, `yaawn-implement-plan/assets/fix-prompt.md:10`, `yaawn-verify-executed-plan/SKILL.md:63,73`, `yaawn-verify-executed-plan/scripts/overnight.ts:57`, `yaawn-create-plan/scripts/issue-templates.test.ts:8` (`packages/agent-skills/github/ISSUE_TEMPLATE`).
- `.agents/yaawn-worktrees.md:25` and `packages/agent-skills/agents/yaawn-worktrees.md:25` — "previous `@yaawn/agent-skills` version".
- Repo plumbing: root `package.json` test script `vitest run packages/agent-skills/agents`; `eslint.config.mjs:30-32` ignores; `tsconfig.json:17` include; `.gitignore:154` `packages/agent-skills/npm/`; `.yaawn/yaawn-verification-commands.md:9` `cd packages/agent-skills/cli && go test ./...`.
- Go module path: `packages/agent-skills/cli/go.mod` = `github.com/markusfalk/yaawn/packages/agent-skills/cli`; ~25 `cli/**/*.go` files import it; binary dir `packages/agent-skills/cli/cmd/agent-skills/`.
- Name-bearing paths: `packages/agent-skills/`, `packages/agent-skills/cli/cmd/agent-skills/`, `.github/workflows/publish-agent-skills.yml`, gitignored build dir `packages/agent-skills/npm/`.
- Feature flags: none exist. "feature flag" appears only as workflow vocabulary in `yaawn-create-plan/SKILL.md`, `yaawn-glossary.md`, `index.html` (rollout-strategy concept); `flag` in CLI code means CLI args only. No flag provider, no flag checks near any seam — n/a.
<!-- end Seam -->
### Domain
Bounded contexts (monorepo; `packages/agent-skills/` is the only package dir):
- npm package `packages/agent-skills/package.json`: name `@yaawn/agent-skills` v0.3.1; bin `agent-skills` -> `scripts/install.js`; optionalDependencies on five `@yaawn/agent-skills-<platform>` pkgs pinned 0.3.1; files whitelist scripts/, config/, agents/, yaawn/, github/; repository.directory `packages/agent-skills`.
- Go CLI `packages/agent-skills/cli/`: module `github.com/markusfalk/yaawn/packages/agent-skills/cli` (go.mod), binary built from `cmd/agent-skills`. Reads package.json at runtime: `internal/cli/version.go` `readPackageName`/`readVersion`; `uninstall.go:50` feeds the name into the `uninstallNpmHint` message ("npm uninstall {package}", `config/wizard.json:112`, rendered by `display/uninstall_report.go:83`). Hardcoded strings: `errors.go:14` "agent-skills: missing --package-root"; test fixtures `run_test.go:39,245,280` hardcode `@yaawn/agent-skills`.
- Install shim `scripts/install.js`: hardcodes `@yaawn/agent-skills-${platformKey}`, resolves that package's package.json, spawns `bin/agent-skills[.exe]` with `--package-root`.
- Release script `release/release-installer.mjs`: reads main package.json; derives platform pkg names `${name}-${platform}` and rewrites `optionalDependencies` from it (follows the rename automatically); BINARY_NAME `agent-skills` and `cmd/agent-skills` are separate; publishes only in GitHub Actions.
- CI `.github/workflows/publish-agent-skills.yml`: workflow name "Publish @yaawn/agent-skills", working-directory `packages/agent-skills`, go-version-file `packages/agent-skills/cli/go.mod`, tag `agent-skills-v<version>`, commit prefix `chore(agent-skills)`. `deploy-pages.yml` has no package-name references.
- Website `index.html:808,833,842,867,1311` (`npm i` / `npx @yaawn/agent-skills`); `styles.css` and root `README.md` have zero references.
- Package README `packages/agent-skills/README.md`: 24 matches (title, install/uninstall commands, platform package table, release + trusted-publisher docs for six packages).
- Skill payload, dual copy: `.agents/` (working copy) and `packages/agent-skills/agents/` (published payload); AGENTS.md requires identical edits in both, verified with `diff -r`. Name references in payload (both trees): `yaawn-worktrees.md`, `yaawn-implement-plan/SKILL.md` + `scripts/parallel.ts`, `yaawn-verify-executed-plan/SKILL.md` + `scripts/overnight.ts`; path refs to `packages/agent-skills/...` in `yaawn-create-plan/scripts/issue-templates.test.ts` and `yaawn-implement-plan/assets/fix-prompt.md`. `config/wizard.json:59-63` help/version/intro strings contain `npx @yaawn/agent-skills`.
- Root config: root `package.json` test script `vitest run packages/agent-skills/agents`; `tsconfig.json:17` includes `packages/agent-skills/agents/**/*.ts`; `eslint.config.mjs:30-32` un-ignores `packages/agent-skills/` and `agents/`; `.gitignore:154` ignores `packages/agent-skills/npm/`; `AGENTS.md` dual-copy table; `.yaawn/yaawn-verification-commands.md:9` runs `cd packages/agent-skills/cli && go test ./...`; `.github/skills` and `.github/instructions` are symlinks to `../.agents/`. Root `package-lock.json` does not reference the package.

Cross-context access the rename must keep consistent:
- CLI reads name/version from package.json at runtime -> uninstall hint and `--version` follow automatically; test fixtures hardcode the old name.
- install.js hardcoded `@yaawn/agent-skills-` prefix must match optionalDependencies and the platform packages published by release-installer.mjs.
- release-installer.mjs derives platform names + optionalDependencies from the main name -> automatic; bin/binary name `agent-skills` is a separate decision.
- Workflow file name, tag prefix `agent-skills-v`, commit prefix are independent strings, not derived from the package name.
- Payload edits must land in both `.agents/` and `packages/agent-skills/agents/` (same dual-copy pattern for `.yaawn/yaawn-*.md` -> `packages/agent-skills/yaawn/`, `.github/ISSUE_TEMPLATE/` -> `packages/agent-skills/github/ISSUE_TEMPLATE/`, `.yaawn/.gitignore` -> `packages/agent-skills/yaawn/gitignore`).
- AC 4 (deprecate the old name on the registry) is registry-side: publish a deprecated stub of `@yaawn/agent-skills` pointing to `@yaawn/workflow`; no repo file carries it.

Directory structure: `packages/agent-skills/` is the only directory under `packages/`. `.agents/` is the working copy agents use in this repo; `packages/agent-skills/agents/` is the payload bundled into the npm package whose installer copies it into consumer projects. No automated sync — manual dual edits per AGENTS.md.
<!-- end Domain -->

## Decisions
- Scope: full rename — npm package name, platform packages, bin name (`agent-skills` → `workflow`), directory (`packages/agent-skills/` → `packages/workflow/`), Go module path, workflow file (`publish-workflow.yml`), tag prefix (`workflow-v`), binary name, error prefix (`workflow:`), commit prefix (`chore(workflow):`) — all renamed to match — the package name should be consistent everywhere, not just on the registry
- Domain (install shim): `scripts/install.js` reads the package `name` from the sibling `package.json` at runtime and constructs the platform package as `@${name}-${platformKey}` — no hardcoded prefix, so a future rename only touches package.json
- Rollout strategy: ship directly (no flag) — this is a packaging rename, not a runtime behavior change; the old package stays on npm deprecated while the new one is published fresh; rollback means reverting the commit and republishing the old name
- Version: `@yaawn/workflow` starts at 0.3.1 — same version as the old package; the content is identical, only the name changed
- Deprecation message: "This package has been renamed to @yaawn/workflow. Run: npm uninstall @yaawn/agent-skills && npm install @yaawn/workflow && npx @yaawn/workflow" — tells users exactly what to do
- Platform packages: all five `@yaawn/agent-skills-<platform>` packages also deprecated on npm, pointing to `@yaawn/workflow-<platform>`
- Approach: big-bang rename — all changes in one PR; a rename can't be incremental, half-renamed state is broken (bulk)
- Data migration: n/a — no data migration needed; the rename is a registry-side operation (publish new, deprecate old); nothing in users' projects changes automatically (bulk)
- Failure (first publish): the first version of `@yaawn/workflow` and the five platform packages must be published manually with npm 2FA — trusted publishers can only be added to packages that already exist on npmjs.com; manual step owned by the developer (bulk)
- Failure (platform pkgs first): the release script already publishes platform packages before the main package; if a platform package fails, the main package isn't published — fail-closed (bulk)
- Verification: AC1 via `npm view @yaawn/workflow`; AC2 via running the installer in a scratch project and verifying files land; AC3 via `git grep '@yaawn/agent-skills'` returning zero matches; AC4 via `npm view @yaawn/agent-skills` showing the deprecation notice (bulk)
- Data flow: package.json `name` field is the single source of truth — the CLI reads it at runtime (`version.go` `readPackageName`), the install shim will read it at runtime (after change), the release script already derives platform names from it; no interface breaks
- Feature flags: n/a — this project has no feature-flag mechanism; "flag" in CLI code means CLI args only

## Open questions

- Q1: Has `@yaawn/workflow` v0.3.1 been published to npm? — owner: @markusfalk — **answered: yes, published**
- Q2: Have the five `@yaawn/workflow-<platform>` packages been published to npm? — owner: @markusfalk — **answered: yes, all five published**
- Q3: Have trusted publishers been configured for `@yaawn/workflow` and its platform packages on npmjs.com? — owner: @markusfalk — **answered: yes, all six configured**
- Q4: Has `@yaawn/agent-skills` been deprecated on npm with the migration message? — owner: @markusfalk — **open: not yet**
- Q5: Have the five `@yaawn/agent-skills-<platform>` packages been deprecated on npm? — owner: @markusfalk — **open: not yet**

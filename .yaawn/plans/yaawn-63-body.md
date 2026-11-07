<!-- Who and Why. Talk about this during Refinement. -->

As a Developer who installs yaawn's agent skills into their project, I want to install and reference the package under the name @yaawn/workflow, so that the package name matches the yaawn product and is easier to remember and type.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a developer searches the npm registry for yaawn's skills package
  - [ ] **When** they view the package listing
    - [ ] **then** the package is published under the name @yaawn/workflow
- [ ] **Given** a developer installs the package by its new name
  - [ ] **When** the installation finishes
    - [ ] **then** the same skills, instructions, and payload files land in their project as before
- [ ] **Given** a developer reads yaawn's website, package README, or in-product guidance
  - [ ] **When** they look for the package name
    - [ ] **then** every current reference shows @yaawn/workflow
- [ ] **Given** a developer installs or updates the old package name
  - [ ] **When** the registry responds
    - [ ] **then** the package is deprecated and the notice tells them to migrate to @yaawn/workflow

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of this like renaming a street. The street itself doesn't change — the houses, the people, the mailboxes all stay the same. But every sign, map, address book, and GPS pin needs to point to the new name. That's what this plan does: it renames the npm package from `@yaawn/agent-skills` to `@yaawn/workflow` and updates every place that mentions the old name.

#### What changes

The rename touches everything that carries the old name. The package itself gets a new name in `package.json`. The five platform packages (one per operating system) get new names too — they're like delivery trucks, one for each city, and each truck needs the new street name painted on it.

The folder `packages/agent-skills/` becomes `packages/workflow/`. Inside it, the Go installer's module path changes — that's the address the Go compiler uses to find the code. The command-line tool's binary name changes from `agent-skills` to `workflow`. Error messages that used to start with `agent-skills:` now start with `workflow:`.

The GitHub Actions workflow that publishes the package gets renamed from `publish-agent-skills.yml` to `publish-workflow.yml`. Git tags change from `agent-skills-v1.2.3` to `workflow-v1.2.3`. Commit messages from the release workflow change from `chore(agent-skills):` to `chore(workflow):`.

The website (`index.html`) shows install commands. Those change from `npm i @yaawn/agent-skills` to `npm i @yaawn/workflow`. The package README gets the same treatment — every command, table, and example updated.

The skill files that ship inside the package also mention the old name. Seven files in the working copy (`.agents/`) and their seven mirror copies (under `packages/workflow/agents/`) get updated. The repo keeps these two copies in sync by hand — that's a project rule.

Root config files that reference the old folder path get updated too: `package.json`, `eslint.config.mjs`, `tsconfig.json`, `.gitignore`, `.yaawn/yaawn-verification-commands.md`, and `AGENTS.md`.

#### What doesn't change

The installer's behavior stays the same. It still copies the same skills, instructions, and templates into a project. The version number stays at 0.3.1 — the content is identical, only the name changed. The install target (`.agents/` in the consumer's project) doesn't change.

One improvement: the install shim (`scripts/install.js`) used to hardcode the old package name to find its platform packages. After this change, it reads the name from `package.json` at runtime. A future rename then only needs to touch `package.json` — the shim follows automatically.

#### How it ships

This ships directly — no feature flag, no gradual rollout. It's a rename, not a behavior change. The old package stays on npm but gets a deprecation notice telling users to switch. The new package is published fresh.

#### Manual steps after the code change

Five things happen on the npm registry, not in the code:

1. Publish `@yaawn/workflow` v0.3.1 by hand (first version needs manual 2FA — trusted publishing can only be set up after a package exists).
2. Publish the five `@yaawn/workflow-<platform>` packages by hand, same reason.
3. Set up trusted publishers for all six new packages on npmjs.com.
4. Deprecate `@yaawn/agent-skills` with a message that tells users how to migrate.
5. Deprecate the five old `@yaawn/agent-skills-<platform>` packages.

#### How we know it worked

After the rename, searching the repo for `agent-skills` returns nothing. The Go tests pass. The TypeScript tests pass. Lint and typecheck are clean. On npm, `npm view @yaawn/workflow` shows the new package, and `npm view @yaawn/agent-skills` shows the deprecation notice.

```mermaid
flowchart TD
    A[Rename directory<br/>packages/agent-skills → packages/workflow] --> B[Update package.json<br/>name, bin, dependencies]
    A --> C[Update install shim<br/>read name from package.json]
    A --> D[Update release script<br/>binary name, build path]
    B --> E[Update Go CLI<br/>module path, 27 import paths]
    E --> F[Update config, README,<br/>CI workflow, website]
    F --> G[Update skill payload<br/>7 files × 2 copies]
    G --> H[Update root config<br/>package.json, eslint, tsconfig, etc.]
    H --> I[Verify: grep clean,<br/>tests pass, lint clean]
    I --> J[Manual: publish new packages,<br/>deprecate old ones on npm]
```

### Open Questions

| #   | Questions                                                                                          | Owner      | Answer |
| --- | -------------------------------------------------------------------------------------------------- | ---------- | ------ |
| 1   | Has `@yaawn/workflow` v0.3.1 been published to npm (first version, manual 2FA)?                     | @markusfalk | Yes    |
| 2   | Have the five `@yaawn/workflow-<platform>` packages been published to npm (first version, 2FA)?    | @markusfalk | Yes    |
| 3   | Have trusted publishers been configured for `@yaawn/workflow` and its platform packages on npmjs.com? | @markusfalk | Yes    |
| 4   | Has `@yaawn/agent-skills` been deprecated on npm with the migration message?                       | @markusfalk | No     |
| 5   | Have the five `@yaawn/agent-skills-<platform>` packages been deprecated on npm?                     | @markusfalk | No     |

### Design Decisions

| #   | Decision         | Choice                                                         | Rationale                                                                                          |
| --- | ---------------- | -------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                        | Packaging rename, not a runtime behavior change; old package stays deprecated on npm, new one published fresh; rollback means reverting the commit |
| 2   | Scope            | Full rename — all derived names change to match                | Package name, bin, directory, Go module path, workflow file, tag prefix, binary name, error prefix, commit prefix all become "workflow" |
| 3   | Version          | 0.3.1 (same as old package)                                    | Content is identical — only the name changed                                                       |
| 4   | Install shim     | Reads package `name` from `package.json` at runtime            | No hardcoded prefix — a future rename only touches package.json                                     |
| 5   | Domain access    | Each bounded context owns its files; no cross-domain API changes | The CLI and release script already read the name from package.json; the install shim will too      |

### Files to Change

- `packages/workflow/package.json`
- `packages/workflow/scripts/install.js`
- `packages/workflow/release/release-installer.mjs`
- `packages/workflow/config/wizard.json`
- `packages/workflow/README.md`
- `packages/workflow/cli/go.mod`
- `packages/workflow/cli/cmd/workflow/main.go`
- `packages/workflow/cli/internal/cli/args.go`
- `packages/workflow/cli/internal/cli/errors.go`
- `packages/workflow/cli/internal/cli/install.go`
- `packages/workflow/cli/internal/cli/run.go`
- `packages/workflow/cli/internal/cli/run_test.go`
- `packages/workflow/cli/internal/cli/uninstall.go`
- `packages/workflow/cli/internal/cli/version.go`
- `packages/workflow/cli/internal/display/display.go`
- `packages/workflow/cli/internal/display/screen.go`
- `packages/workflow/cli/internal/display/screen_install.go`
- `packages/workflow/cli/internal/display/sections.go`
- `packages/workflow/cli/internal/display/uninstall_report.go`
- `packages/workflow/cli/internal/link/imports.go`
- `packages/workflow/cli/internal/link/link.go`
- `packages/workflow/cli/internal/link/link_test.go`
- `packages/workflow/cli/internal/sync/languages.go`
- `packages/workflow/cli/internal/sync/plan.go`
- `packages/workflow/cli/internal/sync/projects.go`
- `packages/workflow/cli/internal/sync/sync_test.go`
- `packages/workflow/cli/internal/sync/uninstall.go`
- `packages/workflow/cli/internal/wizard/build.go`
- `packages/workflow/cli/internal/wizard/changes.go`
- `packages/workflow/cli/internal/wizard/section.go`
- `packages/workflow/cli/internal/wizard/section_test.go`
- `packages/workflow/cli/internal/wizard/wizard_test.go`
- `.github/workflows/publish-workflow.yml`
- `index.html`
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
- `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-create-plan/scripts/issue-templates.test.ts`
- `.agents/yaawn-worktrees.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-create-plan/scripts/issue-templates.test.ts`
- `packages/workflow/agents/yaawn-worktrees.md`
- `package.json`
- `eslint.config.mjs`
- `tsconfig.json`
- `.gitignore`
- `.yaawn/yaawn-verification-commands.md`
- `AGENTS.md`

### LLM Plan

1. **[npm package]** Rename `packages/agent-skills/` to `packages/workflow/` (`git mv`), then update `packages/workflow/package.json`: `name` to `@yaawn/workflow`, `bin` key to `workflow`, `optionalDependencies` keys to `@yaawn/workflow-<platform>`, `description` to reference `npx @yaawn/workflow`, `repository.directory` to `packages/workflow`.

2. **[npm package]** Update `packages/workflow/scripts/install.js`: read the package `name` from the sibling `package.json` at runtime and construct the platform package as `` `${name}-${platformKey}` `` (no hardcoded `@yaawn/agent-skills-` prefix); change the error prefix from `agent-skills:` to `workflow:`; change the binary file name from `agent-skills`/`agent-skills.exe` to `workflow`/`workflow.exe`; update header comments.

3. **[npm package]** Update `packages/workflow/release/release-installer.mjs`: change `BINARY_NAME` from `agent-skills` to `workflow`; change the `go build` target from `./cmd/agent-skills` to `./cmd/workflow`; update the comment referencing the workflow file.

4. **[Go CLI]** Rename `packages/workflow/cli/cmd/agent-skills/` to `packages/workflow/cli/cmd/workflow/` (`git mv`), then update `packages/workflow/cli/go.mod`: change the module path from `github.com/markusfalk/yaawn/packages/agent-skills/cli` to `github.com/markusfalk/yaawn/packages/workflow/cli`.

5. **[Go CLI]** Update all import paths in the 27 Go files under `packages/workflow/cli/` that import from the module: replace `github.com/markusfalk/yaawn/packages/agent-skills/cli` with `github.com/markusfalk/yaawn/packages/workflow/cli`.

6. **[Go CLI]** Update `packages/workflow/cli/internal/cli/errors.go`: change the error prefix from `agent-skills:` to `workflow:` in `fallbackMissingPackageRoot`.

7. **[Go CLI]** Update `packages/workflow/cli/internal/cli/run_test.go`: change test fixtures from `@yaawn/agent-skills` to `@yaawn/workflow` (package.json fixture on line 39, uninstall assertions on lines 245 and 280).

8. **[Go CLI]** Update `packages/workflow/cli/cmd/workflow/main.go`: update the comment from `Command agent-skills` to `Command workflow`.

9. **[Config]** Update `packages/workflow/config/wizard.json`: change `@yaawn/agent-skills` to `@yaawn/workflow` in the `help` text (line 59), `version` string (line 60), and `introSubtitle` (line 63).

10. **[Package README]** Update `packages/workflow/README.md`: replace all `@yaawn/agent-skills` with `@yaawn/workflow`, all `@yaawn/agent-skills-<platform>` with `@yaawn/workflow-<platform>`, `agent-skills` bin name with `workflow`, `agent-skills:` error prefix with `workflow:`, `agent-skills-v` tag prefix with `workflow-v`, `publish-agent-skills.yml` with `publish-workflow.yml`, and `packages/agent-skills` paths with `packages/workflow`.

11. **[CI]** Rename `.github/workflows/publish-agent-skills.yml` to `.github/workflows/publish-workflow.yml` (`git mv`), then update: workflow `name` to `Publish @yaawn/workflow`, concurrency `group` to `publish-workflow`, all `packages/agent-skills` paths to `packages/workflow`, tag prefix `agent-skills-v` to `workflow-v`, commit message prefix `chore(agent-skills):` to `chore(workflow):`.

12. **[Website]** Update `index.html`: change `npm i @yaawn/agent-skills` to `npm i @yaawn/workflow` (lines 808, 833), `npx @yaawn/agent-skills` to `npx @yaawn/workflow` (lines 842, 867), and the version reference `@yaawn/agent-skills` to `@yaawn/workflow` (line 1311).

13. **[Skill payload]** Update `.agents/skills/yaawn-implement-plan/SKILL.md` and `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`: change `@yaawn/agent-skills` to `@yaawn/workflow` (line 96).

14. **[Skill payload]** Update `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` and `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`: change `@yaawn/agent-skills` to `@yaawn/workflow` (line 457).

15. **[Skill payload]** Update `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md` and `packages/workflow/agents/skills/yaawn-implement-plan/assets/fix-prompt.md`: change `packages/agent-skills/agents/` to `packages/workflow/agents/` (line 10).

16. **[Skill payload]** Update `.agents/skills/yaawn-verify-executed-plan/SKILL.md` and `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`: change `npx @yaawn/agent-skills` to `npx @yaawn/workflow` (lines 63, 73).

17. **[Skill payload]** Update `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts` and `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`: change `npx @yaawn/agent-skills` to `npx @yaawn/workflow` (line 57).

18. **[Skill payload]** Update `.agents/skills/yaawn-create-plan/scripts/issue-templates.test.ts` and `packages/workflow/agents/skills/yaawn-create-plan/scripts/issue-templates.test.ts`: change `packages/agent-skills/github/ISSUE_TEMPLATE` to `packages/workflow/github/ISSUE_TEMPLATE` (line 8).

19. **[Skill payload]** Update `.agents/yaawn-worktrees.md` and `packages/workflow/agents/yaawn-worktrees.md`: change `@yaawn/agent-skills` to `@yaawn/workflow` (line 25).

20. **[Root config]** Update `package.json`: change the test script path from `packages/agent-skills/agents` to `packages/workflow/agents`.

21. **[Root config]** Update `eslint.config.mjs`: change `packages/agent-skills/` ignore patterns to `packages/workflow/` (lines 30-32).

22. **[Root config]** Update `tsconfig.json`: change the include path from `packages/agent-skills/agents/**/*.ts` to `packages/workflow/agents/**/*.ts` (line 17).

23. **[Root config]** Update `.gitignore`: change `packages/agent-skills/npm/` to `packages/workflow/npm/` (line 154).

24. **[Root config]** Update `.yaawn/yaawn-verification-commands.md`: change `cd packages/agent-skills/cli` to `cd packages/workflow/cli` (line 9).

25. **[Root config]** Update `AGENTS.md`: change all `packages/agent-skills/` paths to `packages/workflow/` (dual-copy table lines 13-17, rule text line 24, diff commands lines 29-33, notes lines 40-41), and `@yaawn/agent-skills` to `@yaawn/workflow` (line 20).

26. **[Verification]** Run `git grep -n "@yaawn/agent-skills"` and `git grep -n "agent-skills"` — both must return zero matches (excluding `package-lock.json` and this plan file). Run `cd packages/workflow/cli && go test ./...` — all tests must pass. Run `npm run test` — all vitest tests must pass. Run `npm run lint` — no errors. Run `npm run typecheck` — no errors.


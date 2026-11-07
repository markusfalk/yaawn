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

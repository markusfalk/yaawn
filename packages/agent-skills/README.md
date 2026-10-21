# @yaawn/agent-skills

Installs `.agents/` skill files (skills, instructions, output-styles), agent personas, the shared `.yaawn/yaawn-definition-of-done.md`, `.yaawn/yaawn-verification-commands.md`, `.yaawn/yaawn-user-roles.md` and `.yaawn/yaawn-project-glossary.md`, and the `yaawn-*` issue templates into your project.

## Usage

```bash
npm install @yaawn/agent-skills
npx @yaawn/agent-skills
```

### Options

| Flag                            | Effect                                                                                                                                                                                    |
| ------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `-y`, `--yes`                   | Skip the interactive setup (with `--uninstall`: remove without asking)                                                                                                                    |
| `--agent copilot\|claude\|vibe` | Coding agent to set up; saved to `.yaawn/yaawn-settings.json`, which is local to each developer (gitignored). Omitted: the previous choice, else `copilot`. Other values exit with code 1 |
| `--uninstall`                   | Remove the yaawn files from your project instead of installing                                                                                                                            |
| `-v`, `--version`               | Print the version                                                                                                                                                                         |
| `-h`, `--help`                  | Show help                                                                                                                                                                                 |

The install command syncs the bundled payload to your project root:

```
your-project/
├── .agents/
│   ├── instructions/
│   ├── output-styles/
│   ├── personas/
│   └── skills/
├── .github/
│   └── ISSUE_TEMPLATE/
│       ├── yaawn-bug-report.md
│       ├── yaawn-refactor.md
│       ├── yaawn-spike.md
│       └── yaawn-story.md
└── .yaawn/
    ├── .gitignore
    ├── yaawn-definition-of-done.md
    ├── yaawn-project-glossary.md
    ├── yaawn-user-roles.md
    └── yaawn-verification-commands.md
```

In a terminal, the sync prints colored output with one line per synced directory. After syncing, the command runs a short keyboard-driven setup:

1. **Coding agent** — pick exactly one: GitHub Copilot, Claude Code, or Mistral Vibe. The choice is saved to `.yaawn/yaawn-settings.json` and preselected on the next run. The file is local to each developer — `.yaawn/.gitignore` keeps it out of git, so every teammate picks their own agent.
1. **Definition of done** — type the tasks your team requires before work counts as done. They are added as a checklist to `.yaawn/yaawn-definition-of-done.md`.
1. **Verification commands** — type the commands to run, in order. They are added in run order as a list to `.yaawn/yaawn-verification-commands.md`. `/yaawn-verify-executed-plan` runs exactly these commands and stops at the first failure, so list the cheap ones first.
1. **User roles** — type the roles your product's users have, the "As a …" of a user story (for example `Account Owner`). They are added as a plain list to `.yaawn/yaawn-user-roles.md`, and the story skills write stories from these roles. With no roles listed, stories are written for the Developer.
1. **GitHub projects** — type the names of the GitHub projects your team uses (for example `Team Board`). After the sync, they are written into the `projects:` line of every `yaawn-*` issue template in `.github/ISSUE_TEMPLATE/`, so new issues land on those project boards. Names already in the templates are kept and merged with the new ones (case-insensitive, no duplicates); with no names entered, the templates stay unchanged.
1. **Languages** — check the languages your project uses. Only the matching language-tagged instructions — `yaawn-*.<lang>.instructions.md` files in `.agents/instructions/` — are installed; instructions without a language tag always install.

After the sync, the command links `.agents/` where the chosen agent looks for it, with relative symlinks:

- **Copilot:** `.github/skills` → `../.agents/skills` and `.github/instructions` → `../.agents/instructions`.
- **Claude Code:** `.claude/skills` → `../.agents/skills`. Instructions are imported in `.claude/CLAUDE.md` with one `@../.agents/instructions/<file>` line per instruction file, inside a block between `<!-- yaawn:instructions:start -->` and `<!-- yaawn:instructions:end -->`. Only that block is written; the rest of the file stays yours.
- **Vibe:** no skill links — Vibe reads `.agents/skills` natively. Instructions are listed in the root `AGENTS.md`, inside a block between `<!-- yaawn:instructions:start -->` and `<!-- yaawn:instructions:end -->`: a note to read the instructions whose `applyTo` matches a file before editing it, followed by one `- .agents/instructions/<file>` line per instruction file. Only that block is written; text outside it stays yours.

If the folder already exists as a real folder, each `yaawn-*` skill or instruction is linked inside it one by one. Existing links into `.agents/` are kept, and anything else with the same name is skipped and left untouched. Each link is reported as created, already there, skipped, or failed; a failed link shows the `ln -s` command to create it by hand, the other links are still created, and the command exits with code 1. Switching agents keeps the old agent's links.

Keyboard controls in the setup wizard: `enter` adds the typed item to the current step (on an empty line it continues to the next step), `tab`/`shift+tab` switch to the next/previous step, `esc` finishes the setup from any step and installs (like `tab`, it keeps what you typed on the current step), `ctrl+c` cancels the install without writing anything. In the language step, `space` toggles the language under the cursor, `up`/`down` move, and `enter` confirms the selection and finishes the setup.

Existing answers are kept when you run it again — already-listed items show up pre-checked, selected languages show up pre-checked, and duplicates are skipped — and the setup is skipped when you pass `--yes`; then all language-tagged instructions install. Without a terminal (for example in CI) the command stops unless you pass `--yes`. You can also edit these files by hand. In the commands file, every `- ` bullet is one command, run through the shell from the repo root:

```markdown
- `npm run lint && npm test`
- `npm run e2e`
```

The command runs as an explicit step, not a lifecycle script, so it behaves the same in every package manager (npm, yarn, bun). With npm or yarn you can also invoke the bin directly: `npm exec agent-skills` or `yarn agent-skills`.

## Uninstall

```bash
npx @yaawn/agent-skills --uninstall        # list, confirm, remove
npx @yaawn/agent-skills --uninstall --yes  # remove without asking (CI)
npm uninstall @yaawn/agent-skills
```

When yaawn files are found, an interactive run first asks whether to **Install / update** or **Uninstall**; fresh projects skip this question. `--uninstall` skips the question and goes straight to uninstalling.

- **List, then confirm.** The command lists every file it will remove and asks before deleting anything. The answer defaults to "No"; declining or `ctrl+c` prints "Uninstall cancelled. Nothing was removed." and exits with code 130.
- **What is removed.** Every `yaawn-*` entry the current package ships that exists in your project — in `.agents/skills/`, `.agents/instructions/`, `.agents/output-styles/`, `.agents/personas/`, `.github/ISSUE_TEMPLATE/`, plus `.agents/yaawn-glossary.md`, `.agents/yaawn-grilling.md`, `.yaawn/yaawn-definition-of-done.md`, `.yaawn/yaawn-verification-commands.md`, `.yaawn/yaawn-user-roles.md`, `.yaawn/yaawn-project-glossary.md`, `.yaawn/yaawn-settings.json`, and `.yaawn/.gitignore`. Every agent link into `.agents/` is removed too, for every agent — `.github/skills`, `.github/instructions`, `.claude/skills`, the links inside those folders when they are real folders, and the yaawn import block in `.claude/CLAUDE.md`, and the yaawn instructions block in `AGENTS.md` (each file is deleted only when nothing else is left in it). Folders that become empty are removed too; `.agents/`, `.github/`, and `.yaawn/` themselves are kept, and so are folders that were already empty.
- **What is kept.** `.yaawn/plans/` (your team's plans and logs), your own files, and stale `yaawn-*` entries from older versions that the current package no longer ships.
- **Stays inside your project.** Symlinks are removed, never the files they point to. If a target folder points outside the project, the command stops before removing anything.
- **Stops at the first error.** Agent links are removed first, and every link is tried even if one fails. If a file cannot be removed, the command stops, shows what was already removed and the error, and exits with code 1. Nothing is restored.
- **Nothing to remove.** Without yaawn files the command says so and exits with code 0.
- **Without a terminal.** `--uninstall` without `--yes` exits with code 1 and removes nothing.
- **Package removal.** The summary ends with the command that removes the package itself: `npm uninstall @yaawn/agent-skills`.

## Behavior

- **Always overwrites, except your answers.** The package is the source of truth — after `npm update @yaawn/agent-skills`, re-run `npx @yaawn/agent-skills` to sync the latest versions into your project. The exceptions are `.yaawn/yaawn-definition-of-done.md`, `.yaawn/yaawn-verification-commands.md`, `.yaawn/yaawn-user-roles.md`, and `.yaawn/yaawn-project-glossary.md`: they are only written when missing, so your team's answers survive updates.
- **Deletes yaawn files first.** Before copying, the command deletes the `yaawn-*` entries in `.agents/skills/`, `.agents/instructions/`, `.agents/output-styles/`, `.agents/personas/`, and `.github/ISSUE_TEMPLATE/`, so skills and templates the package no longer ships disappear. Do not put your own changes into `yaawn-*` files — they are replaced on every sync. Everything else in those folders (your own skills, workflows, and templates) and everything in `.yaawn/` (your answers and plans) is left alone.
- **Language-tagged instructions.** Instruction files named `yaawn-*.<lang>.instructions.md` (for example `yaawn-clean-code.typescript.instructions.md`) install only for the languages selected in the setup. Unchecking a language on a later run removes its instructions again. With `--yes` or without a terminal, all language-tagged instructions install.
- **Tracked by git.** The command never touches your root `.gitignore` — `.yaawn/` is meant to be committed, so plans, logs, your definition of done, and your verification commands are shared with the team. The exception is `yaawn-settings.json`: the command writes `.yaawn/.gitignore` (replaced on every sync) to keep each developer's coding-agent choice out of git.
- **Non-destructive.** Existing `.yaawn/` and `.github/` folders are kept — only the shipped `yaawn-*` files are replaced in them, and missing folders are created.
- **Idempotent.** Running the install command multiple times produces the same result.
- **Non-blocking.** If the sync fails for any reason, the command reports the error but does not fail.
- **`--yes` in CI.** Without a terminal and without `--yes`, the command exits with code 1 and a message to rerun with `--yes`, and writes nothing. In CI, always run `npx @yaawn/agent-skills --yes`.
- **Native binary.** The installer is a Go binary shipped per platform; `npx @yaawn/agent-skills` runs a small Node.js shim that starts it. See [Supported platforms](#supported-platforms).

## What's included

- **Skills** — agent skill definitions with references and scripts
- **Instructions** — project-level instruction files
- **Output styles** — predefined output formatting styles
- **Agent personas** — `.agents/personas/yaawn-*.md`: Developer (default), Reviewer, and Product Owner. The always-on `yaawn-personas` instruction picks the persona per task; you never choose one
- **Issue templates** — `yaawn-*` templates for bugs, refactors, spikes, and stories; they no longer reference the Definition of Done
- **Definition of Done** — `.yaawn/yaawn-definition-of-done.md`, the standard checklist and its single source of truth; `/yaawn-implement-plan` and `/yaawn-verify-executed-plan` read it directly
- **Verification commands** — `.yaawn/yaawn-verification-commands.md`, the commands `/yaawn-verify-executed-plan` runs
- **User roles** — `.yaawn/yaawn-user-roles.md`, the roles the story skills write for; Developer when none are listed
- **Project glossary** — `.yaawn/yaawn-project-glossary.md`, the project's settled terms, written by `/yaawn-grill-design`; created once and kept across updates

## Supported platforms

The binary ships in one optional dependency per platform, and npm installs only the one matching your machine:

| Platform             | Package                            |
| -------------------- | ---------------------------------- |
| macOS, Apple silicon | `@yaawn/agent-skills-darwin-arm64` |
| macOS, Intel         | `@yaawn/agent-skills-darwin-x64`   |
| Linux, x64           | `@yaawn/agent-skills-linux-x64`    |
| Linux, arm64         | `@yaawn/agent-skills-linux-arm64`  |
| Windows, x64         | `@yaawn/agent-skills-win32-x64`    |

On any other platform, the command exits with code 1 and prints `agent-skills: unsupported platform <platform>/<arch> — supported: ...`. When the platform package is missing (for example after `npm install --omit=optional`, or from a stale `npx` cache), it prints `agent-skills: installer binary package @yaawn/agent-skills-<platform> is not installed — ...`.

## Configuration

The installer's content lives in three JSON files in `config/`. The binary reads them at every start, so editing them needs no rebuild:

- **`wizard.json`** — the setup steps in order (`id`, `title`, `description`, `kind` of `text-list` or `multiselect`, `targetFile`, `placeholder`) and every user-facing message under `messages`: help, version, intro, outro, key hints, and status and error lines. `{placeholders}` are filled in at runtime.
- **`settings.json`** — `brandColor`, the `filePrefix` of yaawn-owned files, the `outputFileNames` the text-list steps write to, the `languagePattern` that extracts the language tag from instruction file names, the `languageLabels` shown in the language step, and the `languageImplications` — tags whose files also install when a tag is selected (e.g. TypeScript also installs JavaScript, not the other way round).
- **`install-tasks.json`** — the `syncTargets`: which bundled `source` directory is copied to which project `target`, which files are only seeded when missing (`seedOnly`), which `removeFirst` globs are deleted before copying, which files are installed under a different name (`renames`, plain file names mapped source → target, e.g. `gitignore` → `.gitignore`, because npm drops `.gitignore` files from published packages), and which directory holds the language-tagged instructions (`languageInstructions`).

All three are validated strictly on load. An unknown key, a missing field, or a path that escapes the package root (sources) or the project directory (targets) stops the command with exit code 1 and a message naming the file and field — nothing is written.

## Development

The installer source is a Go module in `cli/`. Install the Go version pinned by the `toolchain` line in `cli/go.mod`, then:

```bash
cd packages/agent-skills/cli
go test ./...
go run ./cmd/agent-skills --package-root .. --yes
```

`--package-root` points the binary at the package directory holding `config/` and the payload; the shim passes it automatically. The local run syncs into the current directory (or `INIT_CWD` when set), so run it from a scratch project, not from this repository.

## Releasing

Publishing runs only in GitHub Actions ([`publish-agent-skills.yml`](../../.github/workflows/publish-agent-skills.yml)); the release script refuses to publish locally.

To release, open **Actions → Publish @yaawn/agent-skills → Run workflow** on `main`, pick the version bump (`patch`, `minor`, `major`), and uncheck **dry-run**.

The workflow runs the Go tests, bumps `version` in `package.json`, and runs `release/release-installer.mjs`. The script cross-compiles the binary for the five supported platforms into `npm/<platform>/` (gitignored), writes one package per platform at the new version, sets `optionalDependencies` to that version, publishes the platform packages, and then publishes `@yaawn/agent-skills`. After a successful publish, the workflow commits `package.json` to `main` and pushes the tag `agent-skills-v<version>`. Versions that are already on npm are skipped.

With **dry-run** checked, the workflow builds and runs `npm publish --dry-run` without committing or tagging. Locally, run `npm run release:dry-run` with Go installed.

Publishing uses [npm trusted publishing](https://docs.npmjs.com/trusted-publishers): npm authenticates the workflow via OIDC, so no long-lived token is stored. On npmjs.com, each of the six packages (`@yaawn/agent-skills` and `@yaawn/agent-skills-<platform>`) needs a trusted publisher with repository `markusfalk/yaawn`, workflow `publish-agent-skills.yml`, and environment `npm`.

Trusted publishers can only be added to packages that already exist. To bootstrap a new package, publish its first version once by hand with interactive 2FA, then add the trusted publisher. For the platform packages:

```bash
cd packages/agent-skills
npm login
npm run release:dry-run
for p in darwin-arm64 darwin-x64 linux-x64 linux-arm64 win32-x64; do
  (cd "npm/$p" && npm publish)
done
```

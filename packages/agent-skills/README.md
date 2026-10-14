# @yaawn/agent-skills

Installs `.agents/` skill files (skills, instructions, output-styles), the shared `.yaawn/yaawn-definition-of-done.md` and `.yaawn/yaawn-verification-commands.md`, and the `yaawn-*` issue templates into your project.

## Usage

```bash
npm install @yaawn/agent-skills
npx @yaawn/agent-skills
```

### Options

| Flag | Effect |
| --- | --- |
| `-y`, `--yes` | Skip the interactive setup |
| `--no-color` | Disable colored output (`NO_COLOR` is respected too) |
| `--no-motion` | Print a static summary instead of the animation |
| `-v`, `--version` | Print the version |
| `-h`, `--help` | Show help |

The install command syncs the bundled payload to your project root:

```
your-project/
├── .agents/
│   ├── instructions/
│   ├── output-styles/
│   └── skills/
├── .github/
│   └── ISSUE_TEMPLATE/
│       ├── yaawn-bug-report.md
│       ├── yaawn-refactor.md
│       ├── yaawn-spike.md
│       └── yaawn-story.md
└── .yaawn/
    ├── yaawn-definition-of-done.md
    └── yaawn-verification-commands.md
```

In a terminal, the sync is shown as the sleeping-dog animation from the yaawn landing page, with colored output throughout. After syncing, the command runs a short keyboard-driven setup:

1. **Definition of done** — type the tasks your team requires before work counts as done. They are added as a checklist to `.yaawn/yaawn-definition-of-done.md`.
2. **Verification commands** — type the commands to run, in order. They are added in run order as a list to `.yaawn/yaawn-verification-commands.md`. `/yaawn-verify-executed-plan` runs exactly these commands and stops at the first failure, so list the cheap ones first.
3. **Languages** — check the languages your project uses. Only the matching language-tagged instructions — `yaawn-*.<lang>.instructions.md` files in `.agents/instructions/` — are installed; instructions without a language tag always install.

Keyboard controls in the setup wizard: `enter` to add the typed item to the current step, `tab`/`shift+tab` to switch to the next/previous step (wrapping around), `esc` to finish the setup and save all items, `ctrl+c` to cancel the install without writing anything. Keyboard controls in the language step: `space` toggles the language under the cursor, `up`/`down` move, `enter` confirms the selection and continues.

Existing answers are kept when you run it again — already-listed items show up pre-checked, selected languages show up pre-checked, and duplicates are skipped — and the setup is skipped automatically when there is no terminal (for example in CI), or when you pass `--yes`; in both cases all language-tagged instructions install. You can also edit both files by hand. In the commands file, every `- ` bullet is one command, run through the shell from the repo root:

```markdown
- `npm run lint && npm test`
- `npm run e2e`
```

The command runs as an explicit step, not a lifecycle script, so it behaves the same in every package manager (npm, yarn, bun). With npm or yarn you can also invoke the bin directly: `npm exec agent-skills` or `yarn agent-skills`.

## Behavior

- **Always overwrites, except your answers.** The package is the source of truth — after `npm update @yaawn/agent-skills`, re-run `npx @yaawn/agent-skills` to sync the latest versions into your project. The exceptions are `.yaawn/yaawn-definition-of-done.md` and `.yaawn/yaawn-verification-commands.md`: they are only written when missing, so your team's answers survive updates.
- **Deletes yaawn files first.** Before copying, the command deletes the `yaawn-*` entries in `.agents/skills/`, `.agents/instructions/`, `.agents/output-styles/`, and `.github/ISSUE_TEMPLATE/`, so skills and templates the package no longer ships disappear. Do not put your own changes into `yaawn-*` files — they are replaced on every sync. Everything else in those folders (your own skills, workflows, and templates) and everything in `.yaawn/` (your answers and plans) is left alone.
- **Language-tagged instructions.** Instruction files named `yaawn-*.<lang>.instructions.md` (for example `yaawn-clean-code.typescript.instructions.md`) install only for the languages selected in the setup. Unchecking a language on a later run removes its instructions again. With `--yes` or without a terminal, all language-tagged instructions install.
- **Tracked by git.** The command never touches your `.gitignore` — `.yaawn/` is meant to be committed, so plans, logs, your definition of done, and your verification commands are shared with the team.
- **Non-destructive.** Existing `.yaawn/` and `.github/` folders are kept — only the shipped `yaawn-*` files are replaced in them, and missing folders are created.
- **Idempotent.** Running the install command multiple times produces the same result.
- **Non-blocking.** If the sync fails for any reason, the command reports the error but does not fail.
- **Plain in CI.** Without a terminal the command prints plain `[agent-skills] ...` lines and skips the setup, so CI logs stay readable. Colors are disabled automatically when output is piped; `NO_COLOR` and `FORCE_COLOR` are respected.
- **Zero dependencies.** The installer is plain Node.js with no runtime dependencies, so `npx @yaawn/agent-skills` stays fast and works on any Node.js version that supports `fs.cpSync` (16.7+).

## What's included

- **Skills** — agent skill definitions with references and scripts
- **Instructions** — project-level instruction files
- **Output styles** — predefined output formatting styles
- **Issue templates** — `yaawn-*` templates for bugs, refactors, spikes, and stories; all but the spike reference the Definition of Done
- **Definition of Done** — `.yaawn/yaawn-definition-of-done.md`, the standard checklist the issue templates link to
- **Verification commands** — `.yaawn/yaawn-verification-commands.md`, the commands `/yaawn-verify-executed-plan` runs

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
│       └── yaawn-story.md
└── .yaawn/
    ├── yaawn-definition-of-done.md
    └── yaawn-verification-commands.md
```

In a terminal, the sync is shown as the sleeping-dog animation from the yaawn landing page, with colored output throughout. After syncing, the command runs a short keyboard-driven setup:

1. **Definition of done** — pick common items from a checkbox list, then add your own tasks. They are added as a checklist to `.yaawn/yaawn-definition-of-done.md`.
2. **Verification commands** — the setup reads the scripts in your `package.json` (and detects the package manager from `packageManager` or the lockfile) and offers the matching commands as a checkbox list, cheap ones first; add custom commands afterwards. They are added in run order as a list to `.yaawn/yaawn-verification-commands.md`. `/yaawn-verify-executed-plan` runs exactly these commands and stops at the first failure, so list the cheap ones first.

Keyboard controls: `↑/↓` (or `k`/`j`) to move, `space` to toggle, `a`/`i` to toggle all/invert, `enter` to confirm, `esc` to skip the setup, `ctrl+c` to cancel the install.

Existing answers are kept when you run it again — already-listed items show up pre-checked and duplicates are skipped — and the setup is skipped automatically when there is no terminal (for example in CI), when you pass `--yes`, or when you abort with `esc`. You can also edit both files by hand. In the commands file, every `- ` bullet is one command, run through the shell from the repo root:

```markdown
- `npm run lint && npm test`
- `npm run e2e`
```

The command runs as an explicit step, not a lifecycle script, so it behaves the same in every package manager (npm, pnpm, yarn, bun). With pnpm or yarn you can also invoke the bin directly: `pnpm exec agent-skills` or `yarn agent-skills`.

## Behavior

- **Always overwrites, except your answers.** The package is the source of truth — after `npm update @yaawn/agent-skills`, re-run `npx @yaawn/agent-skills` to sync the latest versions into your project. The exceptions are `.yaawn/yaawn-definition-of-done.md` and `.yaawn/yaawn-verification-commands.md`: they are only written when missing, so your team's answers survive updates.
- **Tracked by git.** The command never touches your `.gitignore` — `.yaawn/` is meant to be committed, so plans, logs, your definition of done, and your verification commands are shared with the team.
- **Non-destructive.** Existing `.yaawn/` and `.github/` folders are kept as-is — only the shipped files are written into them, and missing folders are created.
- **Idempotent.** Running the install command multiple times produces the same result.
- **Non-blocking.** If the sync fails for any reason, the command reports the error but does not fail.
- **Plain in CI.** Without a terminal the command prints plain `[agent-skills] ...` lines and skips the setup, so CI logs stay readable. Colors are disabled automatically when output is piped; `NO_COLOR` and `FORCE_COLOR` are respected.
- **Zero dependencies.** The installer is plain Node.js with no runtime dependencies, so `npx @yaawn/agent-skills` stays fast and works on any Node.js version that supports `fs.cpSync` (16.7+).

## What's included

- **Skills** — agent skill definitions with references and scripts
- **Instructions** — project-level instruction files
- **Output styles** — predefined output formatting styles
- **Issue templates** — `yaawn-*` templates for bugs, refactors, and stories, which reference the Definition of Done
- **Definition of Done** — `.yaawn/yaawn-definition-of-done.md`, the standard checklist the issue templates link to
- **Verification commands** — `.yaawn/yaawn-verification-commands.md`, the commands `/yaawn-verify-executed-plan` runs

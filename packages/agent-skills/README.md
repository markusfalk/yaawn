# @yaawn/agent-skills

Installs `.agents/` skill files (skills, instructions, output-styles), the shared `.yaawn/yaawn-definition-of-done.md` and `.yaawn/yaawn-verification-commands.md`, and the `yaawn-*` issue templates into your project.

## Usage

```bash
npm install @yaawn/agent-skills
npx @yaawn/agent-skills
```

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

After syncing, the command runs a short interactive setup:

1. It asks for your team's definition-of-done tasks and adds them as a checklist to `.yaawn/yaawn-definition-of-done.md`.
2. It asks for the commands that verify your project — lint, typecheck, unit tests, e2e, whatever your repo uses — and adds them in run order as a list to `.yaawn/yaawn-verification-commands.md`. `/yaawn-verify-executed-plan` runs exactly these commands and stops at the first failure, so list the cheap ones first.

Existing answers are kept when you run it again — new entries are added to the end of the list — and the setup is skipped automatically when there is no terminal (for example in CI). You can also edit both files by hand. In the commands file, every `- ` bullet is one command, run through the shell from the repo root:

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

## What's included

- **Skills** — agent skill definitions with references and scripts
- **Instructions** — project-level instruction files
- **Output styles** — predefined output formatting styles
- **Issue templates** — `yaawn-*` templates for bugs, refactors, and stories, which reference the Definition of Done
- **Definition of Done** — `.yaawn/yaawn-definition-of-done.md`, the standard checklist the issue templates link to
- **Verification commands** — `.yaawn/yaawn-verification-commands.md`, the commands `/yaawn-verify-executed-plan` runs

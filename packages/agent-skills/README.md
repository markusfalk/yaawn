# @yaawn/agent-skills

Installs `.agents/` skill files (skills, instructions, output-styles), the shared `.yaawn/yaawn-definition-of-done.md`, and the `yaawn-*` issue templates into your project.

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
    └── yaawn-definition-of-done.md
```

After syncing, the command runs a short interactive setup: it asks for your team's definition-of-done tasks and adds them as a checklist to `.yaawn/yaawn-definition-of-done.md`. Existing answers are kept when you run it again, and the setup is skipped automatically when there is no terminal (for example in CI).

The command runs as an explicit step, not a lifecycle script, so it behaves the same in every package manager (npm, pnpm, yarn, bun). With pnpm or yarn you can also invoke the bin directly: `pnpm exec agent-skills` or `yarn agent-skills`.

## Behavior

- **Always overwrites, except the definition of done.** The package is the source of truth — after `npm update @yaawn/agent-skills`, re-run `npx @yaawn/agent-skills` to sync the latest versions into your project. The one exception is `.yaawn/yaawn-definition-of-done.md`: it is only written when missing, so your team's answers survive updates.
- **Gitignored.** The command adds `.yaawn/` to your project's `.gitignore` when missing — plans, logs, and your definition of done stay local to the machine.
- **Non-destructive.** Existing `.yaawn/` and `.github/` folders are kept as-is — only the shipped files are written into them, and missing folders are created.
- **Idempotent.** Running the install command multiple times produces the same result.
- **Non-blocking.** If the sync fails for any reason, the command reports the error but does not fail.

## What's included

- **Skills** — agent skill definitions with references and scripts
- **Instructions** — project-level instruction files
- **Output styles** — predefined output formatting styles
- **Issue templates** — `yaawn-*` templates for bugs, refactors, and stories, which reference the Definition of Done
- **Definition of Done** — `.yaawn/yaawn-definition-of-done.md`, the standard checklist the issue templates link to

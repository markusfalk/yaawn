# @yaawn/agent-skills

Installs `.agents/` skill files (skills, instructions, output-styles), the shared `docs/yaawn-definition-of-done.md`, and the `yaawn-*` issue templates into your project.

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
└── docs/
    └── yaawn-definition-of-done.md
```

The sync runs as an explicit command, not a lifecycle script, so it behaves the same in every package manager (npm, pnpm, yarn, bun). With pnpm or yarn you can also invoke the bin directly: `pnpm exec agent-skills` or `yarn agent-skills`.

## Behavior

- **Always overwrites.** The package is the source of truth — after `npm update @yaawn/agent-skills`, re-run `npx @yaawn/agent-skills` to sync the latest skill versions into your project.
- **Non-destructive.** Existing `docs/` and `.github/` folders are kept as-is — only the shipped files are written into them, and missing folders are created.
- **Idempotent.** Running the install command multiple times produces the same result.
- **Non-blocking.** If the sync fails for any reason, the command reports the error but does not fail.

## What's included

- **Skills** — agent skill definitions with references and scripts
- **Instructions** — project-level instruction files
- **Output styles** — predefined output formatting styles
- **Issue templates** — `yaawn-*` templates for bugs, refactors, and stories, which reference the Definition of Done
- **Definition of Done** — `docs/yaawn-definition-of-done.md`, the standard checklist the issue templates link to

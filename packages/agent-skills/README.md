# @yaawn/agent-skills

Installs `.agents/` skill files (skills, instructions, output-styles), the shared `docs/yaawn-definition-of-done.md`, and the `yaawn-*` issue templates into your project automatically on `npm install`.

## Usage

```bash
npm install @yaawn/agent-skills
```

On install, the package syncs its bundled payload to your project root:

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

## Behavior

- **Always overwrites.** The package is the source of truth — `npm update @yaawn/agent-skills` syncs the latest skill versions into your project.
- **Non-destructive.** Existing `docs/` and `.github/` folders are kept as-is — only the shipped files are written into them, and missing folders are created.
- **Idempotent.** Running `npm install` multiple times produces the same result.
- **Non-blocking.** If the sync fails for any reason, the install itself does not fail.

## Package manager notes

| Manager | postinstall runs? |
|---------|-------------------|
| npm     | Yes (default)     |
| yarn 1  | Yes (default)     |
| pnpm    | No — must be allowlisted in `pnpm.onlyBuiltDependencies` |
| yarn 2+ | No — must be allowlisted |

If your package manager blocks lifecycle scripts, run the copy manually:

```bash
node node_modules/@yaawn/agent-skills/scripts/postinstall.js
```

Or disable script blocking for this install:

```bash
# npm
npm install @yaawn/agent-skills --ignore-scripts=false

# pnpm — add to package.json first, then install
# "pnpm": { "onlyBuiltDependencies": ["@yaawn/agent-skills"] }
```

## What's included

- **Skills** — agent skill definitions with references and scripts
- **Instructions** — project-level instruction files
- **Output styles** — predefined output formatting styles
- **Issue templates** — `yaawn-*` templates for bugs, refactors, and stories, which reference the Definition of Done
- **Definition of Done** — `docs/yaawn-definition-of-done.md`, the standard checklist the issue templates link to

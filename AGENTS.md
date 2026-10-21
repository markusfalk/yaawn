# AGENTS.md

## Never commit, push, or rebase

Agents must never run `git commit`, `git push`, `git rebase`, or any other command that changes git history or the remote. Committing, pushing, and rebasing are always done manually by the developer. Make your changes in the working tree and stop there.

## Skills, instructions, and output styles live in two places — edit both

Every skill, instruction, and output style is stored in two copies, and every change must be applied to **both**:

| Content       | Working copy (this repo) | Published copy (npm package)                  |
| ------------- | ------------------------ | --------------------------------------------- |
| Skills        | `.agents/skills/`        | `packages/agent-skills/agents/skills/`        |
| Instructions  | `.agents/instructions/`  | `packages/agent-skills/agents/instructions/`  |
| Output styles | `.agents/output-styles/` | `packages/agent-skills/agents/output-styles/` |
| Personas      | `.agents/personas/`      | `packages/agent-skills/agents/personas/`      |
| Shared docs   | `.agents/yaawn-*.md`     | `packages/agent-skills/agents/yaawn-*.md`     |

- `.agents/` at the repository root is what agents use when working in this repo.
- `packages/agent-skills/agents/` is the payload bundled into the published `@yaawn/agent-skills` package. Its install script (`npx @yaawn/agent-skills`) copies it into consumer projects and overwrites whatever is there.

There is no automated sync between the two copies. Editing only one of them silently drifts the project: agents working here follow one version while published consumers get the other.

**Rule:** whenever you create, edit, rename, or delete a skill, instruction, output style, persona, or shared doc (e.g. `yaawn-glossary.md`) — including everything inside a skill directory (`references/`, `scripts/`, `assets/`) — apply the identical change under `packages/agent-skills/agents/`, preserving the directory structure.

After editing, verify the two trees are in sync:

```bash
diff -r .agents/skills packages/agent-skills/agents/skills
diff -r .agents/instructions packages/agent-skills/agents/instructions
diff -r .agents/output-styles packages/agent-skills/agents/output-styles
diff -r .agents/personas packages/agent-skills/agents/personas
for f in .agents/yaawn-*.md; do diff "$f" "packages/agent-skills/agents/${f#.agents/}"; done
```

The only expected output is `Only in .agents/skills: …` for skills without the `yaawn-` prefix (see Exemption).

Notes:

- `.agents/instructions/output-styles` is a symlink to `../output-styles`. Edit output styles in `.agents/output-styles/` and its package mirror. In the package the symlink exists as a real directory, so an output-style file has two copies there: `packages/agent-skills/agents/output-styles/` and `packages/agent-skills/agents/instructions/output-styles/` — update both.
- The same dual-copy pattern applies to the other payloads the package ships: `.yaawn/yaawn-definition-of-done.md` and `.yaawn/yaawn-verification-commands.md` (mirrored in `packages/agent-skills/yaawn/`) and the issue templates in `.github/ISSUE_TEMPLATE/` (mirrored in `packages/agent-skills/github/ISSUE_TEMPLATE/`). `.yaawn/.gitignore` is mirrored as `packages/agent-skills/yaawn/gitignore` — named without the dot because npm drops `.gitignore` files from published packages — and the installer writes it as `.yaawn/.gitignore`.
- `.yaawn/` is yaawn's runtime directory. Its config files (`yaawn-definition-of-done.md`, `yaawn-verification-commands.md`) are tracked by git; `.yaawn/plans/`, where the skills keep plans and logs, is gitignored in this repo. The installer writes `.yaawn/.gitignore` so `yaawn-settings.json` (the recorded coding-agent choice) stays local to each developer. It never touches the root `.gitignore` — consumer projects decide themselves whether to track their plans.

### Exemption

Skills that are not prefixed `yaawn-` do not need to be synced.

## Keep the website in sync

The website at the repository root (`index.html`, styled by `styles.css`) documents the workflow and the skills. This rule applies only in `/yaawn-create-plan`: whenever the concept of the workflow or a skill changes — what the user experiences, not how it is built — add `index.html` to the plan's `### Files to Change` so the implementation updates the website in the same change. Add `styles.css` only when the design is part of the issue. Under-the-hood changes that leave the concept untouched do not change the website. `/yaawn-implement-plan` never considers the website — the files list is fixed once the plan is saved.

## The plan skill is the only contact point

The contact point for users of this workflow is always only the `*-plan` skill. All other skills are used by them under the hood — pointing users at them directly is not intended, but not forbidden.

--- summary

#63 done
# Summary: #63 — Rename package from @yaawn/agent-skills to @yaawn/workflow

Think of it like a shop that changed its name. The shelves and the goods stay the same. Only the sign over the door, the business cards, and the map entries change. That is this change: the npm package (the bundle people download) is now called `@yaawn/workflow` instead of `@yaawn/agent-skills`. What it installs has not changed.

## What changed

- **The folder.** `packages/agent-skills/` is now `packages/workflow/`. The Go command folder `cli/cmd/agent-skills/` is now `cli/cmd/workflow/`.
- **The package name.** `package.json` now says `@yaawn/workflow`. The command is named `workflow`. The five per-platform packages (one per operating system) are now `@yaawn/workflow-<platform>`.
- **The launcher.** `scripts/install.js` is the small script that finds the right program for your computer. It used to have the old name written into it. Now it reads the name from `package.json`. So a future rename only has to change `package.json`. If the name is missing, it stops with a clear error.
- **The Go installer.** Its module path (the address Go uses to find the code) and every import now use `packages/workflow/cli`. Error messages now start with `workflow:`.
- **Releasing.** The GitHub workflow is now `.github/workflows/publish-workflow.yml`. Tags look like `workflow-v1.2.3`. Release commits start with `chore(workflow):`. The release script builds a program named `workflow`.
- **Docs and website.** The package README and `index.html` now show `npm i @yaawn/workflow` and `npx @yaawn/workflow`.
- **Skill files.** Seven files under `.agents/` and their seven copies under `packages/workflow/agents/` now use the new name. Both copies still match.
- **Root config.** `package.json`, `eslint.config.mjs`, `tsconfig.json`, `.gitignore`, `.yaawn/yaawn-verification-commands.md`, and `AGENTS.md` now point to the new folder.

A search of the working tree for `agent-skills` finds nothing.

## Manual checks for you

- **manual ui test** (Definition of Done): look at the install commands and the version text on the website (`index.html`).
- **Stage the moves yourself.** The folders were moved with plain `mv`, not `git mv`, because this run must not stage anything. Git sees deleted files plus new untracked files for now. Run `git add -A packages/ .github/workflows/`, and git will spot the renames. `git grep` only comes back clean after that.
- **Run the checks** from plan step 26: `cd packages/workflow/cli && go test ./...`, `npm run test`, `npm run lint`, `npm run typecheck`. This run did not run them.
- **npm:** deprecate `@yaawn/agent-skills` with a message that tells people how to switch. Open Question 4 says this is not done yet.
- **npm:** deprecate the five `@yaawn/agent-skills-<platform>` packages. Open Question 5 says this is not done yet.
- **Nothing to do here:** `.yaawn/yaawn-verification-commands.md` and its copy in the package were already different before this change. The repo copy has commands only for this repo, and the package copy is the template.
### Review

# Review: #63

## Verdict

blocking: 0

The working-tree changes align with the #63 LLM plan: the package rename to `@yaawn/workflow`, directory move to `packages/workflow`, workflow/tag/bin/module-path updates, and mirrored `.agents`/published payload edits are all present and consistent. I reviewed tracked diffs plus the new untracked `packages/workflow/**` and `.github/workflows/publish-workflow.yml`; no blocking or non-blocking issues were found against the plan, clean-code instructions, or OWASP security lens.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-63-rename-package-from-yaawn-agent-skills-t

branch: yaawn/63

--- summary

#57 done
# Summary: #57 — Make the recorded coding-agent choice local to each developer

## What changed, in plain words

Think of `.yaawn/yaawn-settings.json` as a sticky note on your own desk. It says which coding agent you use. It should not be shared with the whole team through git. Now git skips it.

- **A "do not share" list.** The installer now puts a file called `.yaawn/.gitignore` into every project. A `.gitignore` file is a list of files git should not track. This one names `yaawn-settings.json`.
- **A small detour.** npm, the tool that publishes the installer, quietly drops any file named `.gitignore`. So the package ships it as `packages/agent-skills/yaawn/gitignore`, without the dot. A new `"renames": {"gitignore": ".gitignore"}` setting in `packages/agent-skills/config/install-tasks.json` tells the installer to give the file its real name when it copies it. The installer only accepts plain file names here, so a rename can never write outside the target folder.
- **This repo too.** This repo now has its own `.yaawn/.gitignore` with the same line.
- **Clean uninstall.** Uninstall now lists `.yaawn/.gitignore` and removes it too. Like the other removals, it unlinks a symlink instead of following it. If a folder now has that name, uninstall leaves it alone.
- **Tests.** New Go tests check four things. Install writes `.yaawn/.gitignore`. Uninstall removes it. Uninstall keeps a folder with that name. Bad renames are rejected.
- **Docs.** `AGENTS.md`, `packages/agent-skills/README.md`, and `index.html` now say the agent choice belongs to each developer and stays out of git.

## Different from the plan

- The package file is named `gitignore`, not `.gitignore`, because npm would drop it otherwise.
- Step 3 (`git rm --cached`) was not run. It stages a change, and staging is your job.

## Manual checks for you

- Run `git rm --cached .yaawn/yaawn-settings.json` to stop git tracking the settings file (plan Step 3).
- manual ui test: look at `index.html` in a browser. Check the `.yaawn/` file tree and the new sentence that says the agent choice stays private.
- Confirm you are happy with the `gitignore` → `.gitignore` rename approach.
### Review

# Review: #57

## Verdict

blocking: 1

The implementation is close, but it does not yet achieve the issue goal because the settings file is still tracked by git, so the coding-agent choice is not actually local-only for each developer.

## Findings

### 1. Tracked settings file makes “local-only” claim incorrect

- **Severity:** blocking
- **Location:** `.yaawn/yaawn-settings.json:1`
- **What is wrong:** The implementation plan’s step 3 (`git rm --cached .yaawn/yaawn-settings.json`) was not applied: the file remains tracked. This violates the **implementation plan** axis and contradicts the new docs/website text that says the choice is private per developer. A `.gitignore` rule does not affect already tracked files.
- **Suggested change:** In `.yaawn/yaawn-settings.json`, remove this file from version control (untrack it) and keep it local-only so `.yaawn/.gitignore` can enforce per-developer agent choices.
- **Action:** unresolved — untracking requires `git rm --cached .yaawn/yaawn-settings.json`, which stages an index change; staging is reserved for the human under the working-tree rules. Listed under Manual checks in the progress log.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-57-make-the-recorded-coding-agent-choice-lo

branch: yaawn/57

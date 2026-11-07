# Progress: #57 — Make the recorded coding-agent choice local to each developer

## Steps
- [x] Step 1 — Payload ignore rule shipped as `packages/agent-skills/yaawn/gitignore` (content `yaawn-settings.json`); `npm pack` drops files named `.gitignore`, so the sync target got a validated `"renames": {"gitignore": ".gitignore"}` and installs it as `.yaawn/.gitignore`.
- [x] Step 2 — Added `.yaawn/.gitignore` (`yaawn-settings.json`) in this repo.
- [x] Step 3 — Not run by the agent: `git rm --cached` stages a change, and staging is the human's task under the working-tree rules. Moved to Manual checks.
- [x] Step 4 — `uninstall.go` plans and removes renamed destinations (`.yaawn/.gitignore`) with Lstat, containment re-check, symlink-unlink, directory left alone; listed before confirmation.
- [x] Step 5 — Tests in `sync_test.go` (install writes `.yaawn/.gitignore`, uninstall removes it, keeps a same-named directory) and `config_test.go` (rejects escaping/empty/path renames).
- [x] Step 6 — `AGENTS.md`: replaced the "never touches `.gitignore`" sentence; notes that `yaawn/gitignore` installs as `.yaawn/.gitignore`.
- [x] Step 7 — `README.md`: settings file local per developer, `.yaawn/.gitignore` in tree and uninstall list, "Tracked by git" bullet rewritten, `renames` field documented.
- [x] Step 8 — `index.html`: `.gitignore` added under `.yaawn/`, `yaawn-settings.json` marked local only, paragraph that the agent choice stays private.
- [x] Fix 1 — Tracked settings file makes “local-only” claim incorrect — not applied — finding is real (`git ls-files` still lists `.yaawn/yaawn-settings.json`), but untracking needs `git rm --cached`, which stages an index change; staging is the human's task under the working-tree rules. Deleting the file instead would destroy the developer's local choice. Left for the human (see Manual checks).

## Manual checks (for the human, after the run)
- Run `git rm --cached .yaawn/yaawn-settings.json` to untrack the settings file (plan Step 3; deferred because it stages a change).
- manual ui test — only `index.html` (website) changed in UI terms; eyeball the file tree and setup description.
- Confirm the deviation from the plan: payload file is `packages/agent-skills/yaawn/gitignore` (not `.gitignore`) and renamed on install, because npm strips `.gitignore` from published packages.

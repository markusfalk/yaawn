### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                           | Rationale |
| --- | ---------------- | ------------------------------------------------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag)                          | Tooling/refactor change; no feature-flag mechanism exists in this project; rollback is a revert |
| 2   | Domain access    | Installer CLI owns `.yaawn/.gitignore` lifecycle | The Go CLI is the only writer of the settings file; the overnight runner already handles a missing file |

### Files to Change

- `packages/agent-skills/yaawn/.gitignore`
- `.yaawn/.gitignore`
- `.yaawn/yaawn-settings.json`
- `packages/agent-skills/cli/internal/sync/uninstall.go`
- `packages/agent-skills/cli/internal/sync/sync_test.go`
- `packages/agent-skills/cli/internal/cli/run_test.go`
- `AGENTS.md`
- `packages/agent-skills/README.md`
- `index.html`

### LLM Plan

1. **[Installer CLI]** Add `packages/agent-skills/yaawn/.gitignore` containing `yaawn-settings.json` — the existing sync system copies it to `.yaawn/.gitignore` on every install, keeping the settings file out of version control for consumer projects.
2. **[Repo]** Add `.yaawn/.gitignore` with the same content — the installed copy in this repository, matching the payload source (dual-copy rule).
3. **[Repo]** Run `git rm --cached .yaawn/yaawn-settings.json` to untrack the settings file in this repository.
4. **[Installer CLI]** Update `packages/agent-skills/cli/internal/sync/uninstall.go` to also remove `.yaawn/.gitignore` on uninstall — add a `planGitignore`/`removeGitignore` alongside the existing `planSettings`/`removeSettings`.
5. **[Installer CLI]** Add tests: a sync test in `sync_test.go` verifying `.yaawn/.gitignore` is copied with correct content; an uninstall test in `run_test.go` (or `sync_test.go`) verifying `.yaawn/.gitignore` is removed.
6. **[Repo]** Update `AGENTS.md` — remove the sentence "The install script never touches `.gitignore` — consumer projects decide themselves whether to track their plans."
7. **[Package]** Update `packages/agent-skills/README.md` — document that `.yaawn/yaawn-settings.json` is local to each developer (gitignored via `.yaawn/.gitignore`), update the file tree to show `.yaawn/.gitignore`, update the Behavior section's "Tracked by git" bullet, and add `.yaawn/.gitignore` to the uninstall removal list.
8. **[Website]** Update `index.html` — mark `yaawn-settings.json` as local-only in the file tree and update the setup description to mention the choice is private to each developer.

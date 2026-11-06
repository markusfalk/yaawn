## Goal

The coding-agent choice recorded by setup is private to each developer's machine. It is still remembered from one setup run to the next, but it never travels through version control — so teammates on the same project can each use a different agent without one developer's choice reaching another's clone or being overwritten by a later setup run.

**Why now:** Today the record is committed with the project: on any multi-developer project, one developer's choice is pushed into every teammate's clone, and each teammate's setup run overwrites the shared record. Teams that mix agents hit this today — the cost of waiting is recurring overwritten choices and version-control noise on every such project.

**Done means:**

- Setup still records the chosen agent and still offers it as the remembered choice on the next run on the same machine.
- The record never travels through version control: one developer's setup run leaves no trace in a teammate's working copy, and a fresh clone contains no recorded choice — a new teammate starts from the default and picks their own agent.
- Records already committed — this repository's included — are no longer tracked by version control.
- No behavior change for users of the workflow: the installed skills, instructions, and commands are exactly what they are today, and the setup questions are unchanged.

**Value type:** Efficiency — the refactor smoothens other work: developers on mixed-agent teams stop overwriting each other's recorded choice and stop carrying version-control noise from a record that was never meant to be shared.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of `.yaawn/yaawn-settings.json` as a diary: it records your personal choices, so it should stay on your machine and never be shared through git. Right now it can accidentally get committed. This plan makes git ignore it automatically.

#### How it works

The installer CLI already copies files into `.yaawn/` on every install. The plan adds one more file to that copy list: a `.gitignore` that names `yaawn-settings.json`. From then on, git quietly skips the settings file — like a "do not disturb" sign on a hotel door.

```mermaid
flowchart LR
    A[Installer CLI] -->|copies on every install| B[.yaawn/.gitignore]
    B -->|tells git to skip| C[.yaawn/yaawn-settings.json]
    A -->|removes on uninstall| B
```

#### What changes

- **New ignore rule** — `packages/agent-skills/yaawn/.gitignore` ships with the installer and lists `yaawn-settings.json`. The existing sync copies it into consumer projects on install. This repo gets its own copy too, because the project keeps two copies of everything the installer ships.
- **Untrack the settings file** — `git rm --cached` removes `.yaawn/yaawn-settings.json` from git's memory in this repo, so it stops being tracked from now on.
- **Uninstall cleans up** — `uninstall.go` learns to delete `.yaawn/.gitignore` alongside the settings file it already removes, so nothing is left behind.
- **Tests** — a sync test checks the `.gitignore` arrives with the right content; an uninstall test checks it gets removed.
- **Docs** — `AGENTS.md`, the package `README.md`, and the website (`index.html`) all learn that the settings file is private to each developer.

#### Shipping

No feature flag, no gradual rollout. This is tooling and docs — you get the new behavior the next time the installer runs. If something goes wrong, reverting the commit puts the old behavior back.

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

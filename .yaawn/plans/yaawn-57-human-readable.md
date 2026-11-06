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

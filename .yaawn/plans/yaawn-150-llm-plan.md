# #150 — Vibe desktop app does not list yaawn skills after install

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the installer registers the yaawn skills by writing an entry into the Vibe config file. The Vibe CLI reads that entry against the project folder, so it finds the skills — but the Vibe desktop app reads it against its own working folder, so the skills silently never appear there. The fix removes the config entry entirely: the installer instead creates one folder link, `.vibe/skills` pointing at the project's real skills folder `.yaawn/skills`. Both apps discover skills through that standard project location, so both list the yaawn skills right after install, with no manual steps.

#### If the link cannot be created

When the `.vibe/skills` link is skipped or fails (for example on a system without symlink support), the install still succeeds. The install report keeps a warning line for that link and shows the manual `ln -s ../.yaawn/skills .vibe/skills` command, instead of failing the whole install. Link failures for other agents still fail the install as before.

#### Uninstall and existing installs

Uninstall (or deselecting Vibe in the installer) removes only the `.vibe/skills` link — the thing the installer now owns. Config entries written by older yaawn versions on existing installs are never migrated, rewritten, or removed; that is deliberate, since yaawn ships no backwards compatibility before 1.0. The config-editing code that used to write those entries is deleted along the way.

#### How it is verified

Tests prove the new behavior end to end: the link is created with the right target and no config file is written, re-running the installer is idempotent, and uninstall removes the link while leaving a legacy config file untouched. The README is updated to describe the link-based layout and the warn-instead-of-fail behavior.

```mermaid
flowchart LR
    A["yaawn install"] --> B["create .vibe/skills link to .yaawn/skills"]
    B -->|"link created"| C["skills listed in CLI and desktop app"]
    B -->|"link skipped or failed"| D["warn in report with manual ln -s command, install still succeeds"]
    E["yaawn uninstall / deselect Vibe"] --> F["remove the .vibe/skills link only"]
    F --> G["legacy config entries stay untouched"]
```

### Questions

| #   | Questions                                                                                                                                 | Owner               | Answer                                                                                                                                                                                                                                                          |
| --- | ----------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Does the project skills link alone (without any config entry) load the skills in both apps?                                               | /yaawn-grill-design | Verified yes on macOS with Vibe 3.1.5 during refine: a headless CLI run with only the link present listed all yaawn skills, a control run without the link listed none, and this repo's desktop session loads them via the link                                |
| 2   | Which other OSes and Vibe versions are affected by the missing skills in the desktop app?                                                 | /yaawn-grill-design | Only macOS + Vibe 3.1.5 confirmed; other OSes and Vibe versions unknown |
| 3   | What should happen to the legacy config entry on existing installs and on uninstall?                                                      | /yaawn-grill-design | It stays: never written on fresh installs, never migrated on update, never removed on uninstall or deselect — grilled in /yaawn-design; consistent with yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0                                          |

### Design Decisions

| #   | Decision              | Choice                                                                                              | Rationale                                                                                                                                                              |
| --- | --------------------- | --------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy      | Ship directly (no flag)                                                                             | Small, contained bug fix; `flag: no` recorded in /yaawn-refine; legacy entries need no migration pre-1.0 per yaawn-0003                                                |
| 2   | Domain access         | Link domain (`packages/workflow/cli/src/link/`) owns all code changes; no cross-domain calls        | LAYOUT[AGENT_VIBE] folder group + managingAgent for uninstall; sync and config domains untouched; LinkResult/KIND_SYMLINK and the report's symlink rendering exist     |
| 3   | Vibe wiring           | `.vibe/skills` → `../.yaawn/skills` folder link only; the `skill_paths` entry is no longer written   | The link alone was verified to load the skills in both the Vibe CLI and the desktop app on Vibe 3.1.5                                                                  |
| 4   | Link shape            | Folder link only (Linker folder mode); a non-missing, non-own `.vibe/skills` is skipped             | The user never edits the `.vibe` folder, so a real `.vibe/skills` holding foreign skills is not a supported scenario                                                  |
| 5   | Link failure handling | Warn and succeed: report with the manual `ln -s` command, do not fail the install                   | With no config entry left as fallback, a skip/failure is visible in the report; chosen over failing the install                                                         |
| 6   | Uninstall / deselect  | Remove the `.vibe/skills` link only; legacy `skill_paths` entries stay untouched                    | Answers issue Q3; uninstall removes what the installer now owns (the link), nothing else                                                                               |
| 7   | Legacy config entries | Existing consumers keep their config entry; no migration                                            | Settled by yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0 (from issue)                                                                                  |
| 8   | Problem scope         | One bug: yaawn skills silently missing in the Vibe desktop app after install or update; CLI unaffected | The installer registers the skills only through a config entry the desktop app resolves against the process working directory (from issue)                             |

### Files to Change

- `packages/workflow/cli/src/link/linker.ts`
- `packages/workflow/cli/src/link/install.ts`
- `packages/workflow/cli/src/link/uninstall.ts`
- `packages/workflow/cli/src/link/types.ts`
- `packages/workflow/cli/src/link/index.ts`
- `packages/workflow/cli/src/link/vibe.ts`
- `packages/workflow/cli/src/link/vibe-skill-paths.ts`
- `packages/workflow/cli/src/link/toml-scan.ts`
- `packages/workflow/cli/src/link/errors.ts`
- `packages/workflow/cli/src/cli/install-report.ts`
- `packages/workflow/cli/src/cli/uninstall.ts`
- `packages/workflow/cli/src/config/messages.ts`
- `packages/workflow/cli/src/link/link.test.ts`
- `packages/workflow/cli/src/cli/run-install.test.ts`
- `packages/workflow/cli/src/cli/run-uninstall.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/README.md`

### LLM Plan

1. **[link]** Vertical slice — in `packages/workflow/cli/src/link/linker.ts` add the Vibe group to `LAYOUT` (`{ path: ".vibe/skills", source: "skills", mode: "folder", entryIsDir: true, exclude: [] }`) and in `packages/workflow/cli/src/link/install.ts` remove the `skill_paths` branch, so `linkAgents(root, prefix, ["vibe"])` creates `.vibe/skills` → `../.yaawn/skills` and writes no `.vibe/config.toml`; prove it with one test in `packages/workflow/cli/src/link/link.test.ts` ("linkAgents: Vibe": symlink created with target `../.yaawn/skills`, `.vibe/config.toml` absent), green before any further test is written.
2. **[link]** Warn-and-succeed for Vibe links — a skipped/failed `.vibe/skills` result keeps its report line with `manualCommand` (`ln -s ../.yaawn/skills .vibe/skills`) but is excluded from the link-failure count in `packages/workflow/cli/src/link/types.ts` / `packages/workflow/cli/src/link/install.ts`, so the install does not fail; other agents' link failures still fail the install.
3. **[link]** Uninstall and deselect — in `packages/workflow/cli/src/link/uninstall.ts` drop the `KIND_CONFIG` entry (no more `hasSkillPath`/`removeSkillPath`), so uninstall removes only the `.vibe/skills` link via `managingAgent` → `Linker.removeOwn`; legacy `skill_paths` entries stay untouched. Remove the now-dead config editing: `packages/workflow/cli/src/link/vibe.ts`, `vibe-skill-paths.ts`, `toml-scan.ts`, `ConfigTooLargeError` in `packages/workflow/cli/src/link/errors.ts`, `KIND_CONFIG` in `packages/workflow/cli/src/link/types.ts`, the exports in `packages/workflow/cli/src/link/index.ts`, the `KIND_CONFIG` branch in `packages/workflow/cli/src/cli/install-report.ts` and `packages/workflow/cli/src/cli/uninstall.ts`, and the `configCreated`/`configExisted`/`configSkipped`/`configFailed`/`configRemoved` keys in `packages/workflow/cli/src/config/messages.ts`.
4. **[cli]** Update the CLI-level tests — `packages/workflow/cli/src/cli/run-install.test.ts` (fresh install with vibe creates `.vibe/skills` and no `config.toml`; re-run is idempotent; deselecting vibe removes the link and leaves a legacy `config.toml` untouched) and `packages/workflow/cli/src/cli/run-uninstall.test.ts` (uninstall removes `.vibe/skills` and prunes `.vibe` when empty, leaves a legacy `config.toml` in place); adjust `packages/workflow/cli/src/wizard/wizard.test.ts` for the link-based `linkedAgents`.
5. **[package]** Docs — `packages/workflow/README.md`: the layout tree (`.vibe/skills → ../.yaawn/skills` marked [Vibe] instead of the `config.toml` line), the "who reads what" table, the Vibe bullet, the uninstall/deselect bullets, and the "Windows without symlink support" known limitation (Vibe now relies on the link like the other agents; a failed link warns with the manual command instead of falling back to `skill_paths`).

<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want each user role to live in its own file in the roles folder at .yaawn/roles/, so that a role's name and its motivation are always kept apart and can never be misread, and reading a single role stays cheap as the role set grows.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I run the yaawn setup wizard and enter one or more user roles
  - [ ] **When** the wizard finishes
    - [ ] **then** each entered role is stored as its own file in the roles folder at .yaawn/roles/
    - [ ] **then** no combined roles file is created, seeded, or shipped anymore
- [ ] **Given** the setup wizard is run and no roles are entered
  - [ ] **When** it finishes
    - [ ] **then** no role files are created and the workflow falls back to the Developer role
- [ ] **Given** roles stored as individual files in the roles folder
  - [ ] **When** a story skill needs the product's roles
    - [ ] **then** it reads the individual role files
    - [ ] **then** a role name or motivation containing a dash separator is still read correctly, with name and motivation kept separate
- [ ] **Given** a stored role file
  - [ ] **When** new per-role information is added to it
    - [ ] **then** it can be added as its own section without changing how the role name and goals are read
- [ ] **Given** an existing project that still has the old combined roles file
  - [ ] **When** the current yaawn version runs there
    - [ ] **then** the old file is left untouched (not migrated, not deleted) and the workflow falls back to the Developer role

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### Today vs. new state

Today every user role lives in one combined file, `.yaawn/yaawn-user-roles.md`, where a dash separates a role's name from its motivation — two things that can easily be misread as one. After this change, each role gets its own file at `.yaawn/roles/<role-name>.role.md`: a `#` heading with the role name, a description paragraph, and a `## Goals` section. Story skills read the whole roles folder instead of the combined file. The old combined file is left untouched, and when no roles folder exists (or it is empty), everything falls back to the Developer role — exactly the current default.

#### How the implementation flows

The work moves in one direction: installer config first, then the CLI that reads it, then the agent payload that consumes the result, then docs.

1. **Installer config** — `settings.json` gains a directory-valued entry (`outputDirNames.userRoles = "roles"`) replacing the old file entry; `install-tasks.json` stops seeding the combined file; `wizard.json` turns the `user-roles` section into a new `roles-list` kind.
2. **CLI wizard** — the `roles-list` kind asks for name, description, and goals per role, slugifies the name into `<slug>.role.md`, and emits one file change per role into `.yaawn/roles/`. Entering zero roles writes nothing at all.
3. **CLI sync** — the sync path writes those N role files (creating the folder if needed) and can never touch the legacy combined file, so existing projects keep it as-is.
4. **Tests** — the vitest suites prove each behavior: per-role files, slug naming, dash-containing names and goals read correctly, zero roles means no files, legacy file untouched.
5. **Agent payload** — both maintained copies (`.agents/` and `packages/workflow/agents/`) get the same new read path: read every `.yaawn/roles/*.role.md`, take the name from the `#` heading and the goals from `## Goals`, ignore files without a name heading, never read the legacy file, fall back to Developer when the folder is missing or empty. The two copies are verified identical with `diff -r`.
6. **Repo roles** — this repo creates its own three role files (Maintainer, Product Owner, Developer) from the legacy content, which stays in place.
7. **Docs** — the README and the website describe the roles folder instead of the combined file.

#### Architecture at a glance

```mermaid
flowchart LR
    A["Setup wizard<br/>(roles-list prompts)"] --> B["One file change<br/>per role"]
    C["Install / sync"] --> B
    B --> D[".yaawn/roles/&lt;slug&gt;.role.md"]
    D --> E["Story skills read<br/>all role files"]
    E --> F["No roles folder →<br/>Developer fallback"]
    G["Legacy yaawn-user-roles.md"] -. "left untouched" .-> D
```

### Questions

| #   | Questions                                                                                                                                                              | Owner                 | Answer |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------- | ------ |
| 1   | Which config shape represents the roles directory in settings.json and install-tasks.json: a new directory-valued entry (e.g. `outputDirNames.userRoles = "roles"`, recommended) or a file-valued `outputFileNames` key relaxed to allow a directory? | /yaawn-implement-plan | New directory-valued entry: `outputDirNames.userRoles = "roles"` in settings.json (replaces the `outputFileNames.userRoles` file entry); `outputFileNames` stays file-only |

### Design Decisions

| #   | Decision            | Choice                                                                                                                                          | Rationale                                                                                                                                                                                              |
| --- | ------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy    | Ship directly (no flag)                                                                                                                         | Pre-1.0 package (ADR installer/yaawn-0003); no feature-flag mechanism exists in consumer projects; the legacy combined file is left untouched and readers fall back to Developer, so rollback means a revert |
| 2   | Domain access       | Each change stays in its owning context: CLI wizard/sync (`packages/workflow/cli`), installer config (`packages/workflow/config`), agent payload in both copies (`.agents/`, `packages/workflow/agents/`), docs (`packages/workflow/README.md`, `index.html`) | Confirmed against the domain brief; the only cross-copy rule is the hand-maintained payload pair (ADR package/yaawn-0001)                                                                             |
| 3   | Role storage        | One file per role at `.yaawn/roles/<role-name>.role.md` (slugified)                                                                             | Beats sections-in-one-file and keep-file-plus-parser because skills stop parsing a whole list (from issue)                                                                                             |
| 4   | Role file format    | `# <Role Name>` heading, a description paragraph, then a `## Goals` section                                                                     | Name and goals are structurally separate, so dash-containing text is never misread; new per-role information becomes its own `##` section without changing how name and goals are read                 |
| 5   | Role file naming    | Slugified role name + `.role.md` (e.g. `product-owner.role.md`)                                                                                  | Always a single safe path segment; resolves the issue's naming question                                                                                                                                |
| 6   | Wizard input        | New `roles-list` section kind: three prompts per role (name, description, goals), one FileChange per role; zero roles → no files written        | No ` - ` separator is parsed at input time                                                                                                                                                              |
| 7   | Read path           | Story skills read all `.yaawn/roles/*.role.md` (name from the `#` heading, goals from `## Goals`); the legacy combined file is never read; missing or empty roles folder → Developer fallback | Acceptance criteria 3 and 5; Developer fallback made explicit (from issue)                                                                                                                              |
| 8   | Legacy combined file | Left untouched as an unknown file                                                                                                               | ADR installer/yaawn-0003: no migration or deletion pre-1.0 (from issue)                                                                                                                                 |
| 9   | Missing name heading | A role file without its `#` name heading is ignored silently                                                                                    | Out of scope per the issue; resolves the issue's second open question                                                                                                                                   |
| 10  | Repo's own roles    | `.yaawn/roles/` is created for Maintainer, Product Owner, Developer in this repo                                                                | The legacy `.yaawn/yaawn-user-roles.md` stays untouched                                                                                                                                                |
| 11  | Security            | Role-name slug validated as a single path segment; control characters rejected; every write behind `contain()`                                  | OWASP A05/A01: wizard input can never traverse paths or escape via symlink                                                                                                                             |
| 12  | Verification        | vitest unit tests under `packages/workflow/cli` plus `diff -r` of the two payload copies                                                         | Proves each acceptance criterion at unit level; docs verified by review                                                                                                                                 |
| 13  | Cost of ownership   | Touchpoints across both payload copies, CLI wizard, installer config, tests, README, website accepted                                           | Worth the value; no compatibility shims pre-1.0 (from issue)                                                                                                                                          |

### Files to Change

- `packages/workflow/config/settings.json`
- `packages/workflow/config/wizard.json`
- `packages/workflow/config/install-tasks.json`
- `packages/workflow/yaawn/yaawn-user-roles.md`
- `packages/workflow/cli/src/config/settings.ts`
- `packages/workflow/cli/src/config/tasks.ts`
- `packages/workflow/cli/src/config/wizard.ts`
- `packages/workflow/cli/src/config/config.ts`
- `packages/workflow/cli/src/cli/install-report.ts`
- `packages/workflow/cli/src/display/report.ts`
- `packages/workflow/cli/src/wizard/items.ts`
- `packages/workflow/cli/src/wizard/section.ts`
- `packages/workflow/cli/src/wizard/wizard.ts`
- `packages/workflow/cli/src/wizard/build.ts`
- `packages/workflow/cli/src/wizard/prompts.ts`
- `packages/workflow/cli/src/sync/changes.ts`
- `packages/workflow/cli/src/sync/plan.ts`
- `packages/workflow/cli/src/wizard/items.test.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/sync/sync.test.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `.agents/yaawn-glossary.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `.agents/personas/yaawn-product-owner.md`
- `packages/workflow/agents/personas/yaawn-product-owner.md`
- `.agents/skills/yaawn-grill-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-story/SKILL.md`
- `.agents/skills/yaawn-grill-story/references/story-checklist.md`
- `packages/workflow/agents/skills/yaawn-grill-story/references/story-checklist.md`
- `.agents/skills/yaawn-grill-story/references/concept-challenge.md`
- `packages/workflow/agents/skills/yaawn-grill-story/references/concept-challenge.md`
- `.agents/skills/yaawn-write-user-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-write-user-story/SKILL.md`
- `.agents/skills/yaawn-split-story/SKILL.md`
- `packages/workflow/agents/skills/yaawn-split-story/SKILL.md`
- `.yaawn/roles/maintainer.role.md`
- `.yaawn/roles/product-owner.role.md`
- `.yaawn/roles/developer.role.md`
- `packages/workflow/README.md`
- `index.html`

### LLM Plan

1. **[installer config]** Resolve the open config-shape question, then rewire the roles target: in `packages/workflow/config/settings.json` replace the `userRoles` file entry with the roles-directory entry; remove `yaawn-user-roles.md` from `seedOnly` in `packages/workflow/config/install-tasks.json`; change the `user-roles` section in `packages/workflow/config/wizard.json` to the new `roles-list` kind (placeholder and help/outro messages updated); delete the seed `packages/workflow/yaawn/yaawn-user-roles.md`; update validation and lookup in `packages/workflow/cli/src/config/settings.ts`, `tasks.ts`, `wizard.ts`, `config.ts`, plus `cli/install-report.ts` and `display/report.ts` for the outro values.
2. **[cli wizard]** Implement the `roles-list` kind in `packages/workflow/cli/src/wizard/` (`section.ts`, `wizard.ts`, `build.ts`, `prompts.ts`, `items.ts`): per role, prompt name, then description, then goals; slugify the name to `<slug>.role.md`; render the file as `# <name>` + description paragraph + `## Goals`; emit one `FileChange` per role into `.yaawn/roles/`; zero roles entered → no changes and no directory; reject duplicate names by normalized slug and control characters as today.
3. **[cli sync]** Make `packages/workflow/cli/src/sync/changes.ts` and `sync/plan.ts` write the N contained role files (`mkdir -p .yaawn/roles/`) and keep the legacy `yaawn-user-roles.md` untouched — the `.yaawn` target has `removeFirst: []`, so no removal pattern can match it.
4. **[cli tests]** Extend the vitest suites (`wizard/items.test.ts`, `wizard/section.test.ts`, `wizard/wizard.test.ts`, `sync/sync.test.ts`, `config/config.test.ts`) to cover: per-role file writes, slug naming, dash-containing name/goals, zero roles → no files, legacy file untouched, and validation of the new config shape.
5. **[agent payload]** Update the read path identically in `.agents/` and `packages/workflow/agents/`: `yaawn-glossary.md` (User roles entry), `personas/yaawn-product-owner.md`, `skills/yaawn-grill-story/SKILL.md` with `references/story-checklist.md` and `references/concept-challenge.md`, `skills/yaawn-write-user-story/SKILL.md`, `skills/yaawn-split-story/SKILL.md` — read `.yaawn/roles/*.role.md` (name from the `#` heading, goals from `## Goals`; files without a name heading are ignored), never read the legacy combined file, Developer fallback when the folder is missing or empty; then verify the two copies with `diff -r`.
6. **[repo roles]** Create `.yaawn/roles/maintainer.role.md`, `.yaawn/roles/product-owner.role.md`, and `.yaawn/roles/developer.role.md` from the content of this repo's legacy `.yaawn/yaawn-user-roles.md`, which stays untouched.
7. **[docs]** Update `packages/workflow/README.md` (install file list, wizard prompt description, uninstall and seed-only lists, settings summary) and `index.html` (the `yaawn-user-roles.md` skill cell, the `.yaawn/` tree, the setup description) to describe `.yaawn/roles/` instead of the combined file.

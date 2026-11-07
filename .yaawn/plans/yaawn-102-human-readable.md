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

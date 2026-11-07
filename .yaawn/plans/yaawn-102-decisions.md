# Decisions: #102 — User roles live in one file per role under .yaawn/roles/

## Decisions

- Persona: Framed "As a Developer" (the fallback role) — All roles benefit since every consumer sets up roles (from issue)
- Problem: The dash separator between role name and motivation is a latent structural defect — It exists only in skill instructions; no code parses it (from issue)
- Need: Role name and motivation structurally separate and never confusable; cheap per-role reads — Per-role files is the chosen answer to this need, not the need itself (from issue)
- Solution: One file per role in the roles folder at .yaawn/roles/ [ADR] — Beats sections-in-one-file and keep-file-plus-parser because skills stop parsing a whole list (from issue)
- Legacy combined file: Left untouched as an unknown file; workflow falls back to Developer — Consistent with accepted ADR yaawn-0003; no migration or deletion pre-1.0 (from issue)
- Cost of ownership: Touchpoints across both agent-payload copies, CLI wizard, installer config, tests, README, website accepted — Worth the value; no compatibility shims pre-1.0 (from issue)
- Edge cases: In scope: dash-containing role text, zero roles at setup; out of scope: missing name heading in a role file — Settled in grill (from issue)
- Default role: Developer fallback, made explicit — Current skill behavior, kept (from issue)
- Value type: Customer value (reduced error-proneness) — Primary classification (from issue)
- INVEST: Passes all six, including Small — Confirmed in grill (from issue)
- Split: Declined — Write and read path is one atomic format change; legacy coexistence is part of the value (from issue)

## Questions

- Role file naming convention (slugified file names, extension)? — owner: /yaawn-create-plan design grill (from issue)
- Behavior when a role file lacks its name heading? — owner: /yaawn-create-plan design grill (from issue)
## Facts: CLI wizard (write path)
- packages/workflow/cli/src/wizard/items.ts:13 USER_ROLES_FILE_KEY="userRoles"; PlainFormat writes "- item" bullets; formatFor/parseItems/appendItems/normalize are the list API.
- wizard/build.ts readSeededFiles() reads the project file, falls back to the package seed; buildWizard() binds each text-list section via spec.targetFile. wizard/section.ts SectionFile + updatedContent()=appendItems(...). wizard/wizard.ts FileChange{fileName,path,content,added}; WizardResult.changes = one FileChange per text-list section.
- sync/changes.ts planFileChanges()/writeFileChanges(): each path contained in projectRoot (config/paths.ts contain), written only when added>0, mkdir -p dirname — today exactly one file per section.
- Tests referencing the file: cli/src/wizard/wizard.test.ts:137,159,300; cli/src/sync/sync.test.ts:58.
<!-- end CLI wizard (write path) -->
## Facts: Installer config & sync engine
- config/settings.json:7 outputFileNames.userRoles="yaawn-user-roles.md"; values must be plain file names (cli/src/config/settings.ts validateOutputFileNames, names.ts isFileName = single segment) — a roles/ directory needs a schema change or new key.
- config/wizard.json section id "user-roles", kind text-list, targetFile "userRoles", placeholder "<Role Name> - <Role Goal>"; messages.help/outro mention .yaawn/yaawn-user-roles.md. config/install-tasks.json target yaawn→.yaawn: seedOnly includes yaawn-user-roles.md (copied only when missing), removeFirst [], renames gitignore→.gitignore.
- cli/src/config/config.ts Config.outputFile(key)→OutputFile{sourcePath,destinationPath,displayPath}; userOwnedFiles()=outputFileNames values, protected from removal. tasks.ts SyncTarget{seedOnly,removeFirst,renames}, isSeedOnly(), installedName().
- sync/plan.ts planSync(): recursive source walk; seedOnly file kept when present (seedKept); isRemovable() skips seedOnly+userOwned; sync/apply.ts applies; sync/uninstall.ts planUninstall() lists shipped yaawn-* entries present in the project, keeps .yaawn/plans (PLANS_DIR), pruneEmptyDirs. Entry points: cli/run.ts Dispatcher, cli/install.ts Installer (planInstall read-only, applyInstall stages sync→projects→changes), cli/uninstall.ts Uninstaller.
<!-- end Installer config & sync engine -->
## Facts: Agent payload (read path, two copies)
- ADR package/yaawn-0001: payload in two hand-maintained copies verified by diff -r — .agents/ (live) and packages/workflow/agents/ (published).
- Readers of .yaawn/yaawn-user-roles.md (identical in both copies): yaawn-glossary.md:147; personas/yaawn-product-owner.md:8; skills/yaawn-grill-story/SKILL.md:9 + references/story-checklist.md:22 + references/concept-challenge.md:14; skills/yaawn-write-user-story/SKILL.md:47; skills/yaawn-split-story/SKILL.md:14.
- All split a bullet on the first " - " for name vs motivation — markdown convention only, no code parses it (issue decision #2); Developer fallback when file missing/empty. Seed packages/workflow/yaawn/yaawn-user-roles.md is just "# User Roles"; live .yaawn/yaawn-user-roles.md holds 3 roles.
<!-- end Agent payload (read path, two copies) -->
## Facts: Docs & website
- packages/workflow/README.md lines 3, 40, 50, 83, 93, 112: file list, wizard prompt, uninstall list, seed-only keep, settings summary.
- index.html:1798 skill-cell "yaawn-user-roles.md" and index.html:2246 .yaawn/ tree entry (website kept in sync per ADR website/yaawn-0002). Root README.md: no direct mention.
<!-- end Docs & website -->
## Facts: Cross-domain access this change needs
- Config schema: outputFileNames/seedOnly entries are plain file names, and Config.outputFile/isSeedOnly/userOwnedFiles plus sync planRemovals/planFile and the uninstall walk all key off them — per-role files under .yaawn/roles/ need a directory-aware entry or new key.
- Write path: wizard emits one FileChange per section; per-role files mean N changes through sync/changes.ts, each contained in projectRoot.
- Read path: skills in both payload copies must read .yaawn/roles/* instead; legacy combined file left untouched with Developer fallback (ADR installer/yaawn-0003: no migration pre-1.0).
<!-- end Cross-domain access this change needs -->
## Decisions
- Domain ownership: write path → packages/workflow/cli/src/wizard + cli/src/sync; installer config → packages/workflow/config/*.json; read path → agent payload in .agents/ and packages/workflow/agents/ (two copies); docs → packages/workflow/README.md + index.html — confirmed per domain brief
- Rollout strategy: Ship directly (no flag) — pre-1.0 package (ADR installer/yaawn-0003), no flag mechanism exists in consumer projects; legacy combined file left untouched with Developer fallback, so rollback means a revert
- Seam exploration: n/a — ship directly uses no flag
- Data migration: none — legacy combined file is left untouched, so nothing is migrated or deleted and the choice is trivially reversible; settled by ADR installer/yaawn-0003 and issue decision (from issue)
## Decisions
- Role file naming: `<role-name>.role.md` — one file per role in .yaawn/roles/, e.g. product-owner.role.md — resolves issue question 1 (from grill round 2)
- Role file format: `# <Role Name>` heading + a description paragraph + a `## Goals` section — name and goals structurally separate, so dash-containing text is never misread; new per-role information is added as its own `##` section without changing how name and goals are read (from grill round 2)
- Wizard input: three separate prompts per role — name, description, goals — then one file per role; no ` - ` separator is parsed at input time (from grill round 2)
- Missing name heading: a role file without its `#` name heading is ignored silently — contributes no role, no error — resolves issue question 2; consistent with the issue's edge-case decision that this case is out of scope (from grill round 2)
## Decisions
- Role file name slug: slugified role name (lowercase, unsafe path characters → dashes/stripped) + `.role.md`, e.g. product-owner.role.md — file name is always a single safe path segment (from grill round 3)
- Wizard section: new section kind "roles-list" bound to the roles directory; collects each role as name + description + goals via three prompts and emits one FileChange per role; zero roles entered → no files written, no directory created (from grill round 3)
- Repo's own roles: hand-write .yaawn/roles/maintainer.role.md, product-owner.role.md, developer.role.md in this repo; the legacy .yaawn/yaawn-user-roles.md stays untouched per acceptance criterion 5 (from grill round 3)
- Read path: story skills read all .yaawn/roles/*.role.md files (name from the `#` heading, goals from the `## Goals` section); the legacy combined yaawn-user-roles.md is never read; missing or empty roles folder → Developer fallback (from acceptance criteria 3 and 5)
- Security (A05/A01): role names enter as wizard input and become file names — the slug must produce a single path segment (validated like config/names.ts isFileName), control characters stay rejected (wizard/section.ts), and every write stays behind contain() in config/paths.ts, so no path traversal or symlink escape is possible
- Concurrency: n/a — single-user interactive CLI installer; no concurrent access to .yaawn/roles/
- Scope: every planned change traces to an acceptance criterion or a settled issue decision; website (index.html) is in scope per ADR website/yaawn-0002 because this changes a user-facing concept
- Approach alternatives: settled in the issue — one file per role beats sections-in-one-file and keep-file-plus-parser (from issue)

## Questions
- Config schema for the roles directory in settings.json / install-tasks.json / wizard.json (directory-valued entry vs keeping a file-valued key) — owner: /yaawn-implement-plan — recommendation: directory-valued key (e.g. outputDirNames.userRoles = "roles"), remove yaawn-user-roles.md from outputFileNames and seedOnly, delete the package seed file (user answered "don't know" in grill round 3)
## Decisions
- Verification: vitest unit tests under packages/workflow/cli (roles-list section, per-role FileChanges, slug naming, dash-containing text, zero roles → no files, legacy file untouched, new config validation, sync changes) plus `diff -r` between the two agent-payload copies; README and index.html verified by review (from grill round 4)
- ADR for one-file-per-role: not written this session — user chose decision log only; the [ADR] candidate stays marked in the log for later promotion (from grill round 4)
- Duplicate roles: rejected by normalized slug of the name at input, reusing today's normalize() semantics (from grill round 4)
- Failure/edge summary: zero roles at setup → no role files, Developer fallback; legacy combined file → untouched, Developer fallback; dash-containing name/goals → structurally separate, never misread; role file without `#` name heading → ignored silently; control characters in input → rejected as today (settled from issue + grill rounds 2-3)
<!-- end Domain -->

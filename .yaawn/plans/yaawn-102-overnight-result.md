--- summary

#102 done
# Summary: #102 — User roles live in one file per role under `.yaawn/roles/`

## The big idea

Think of a team roster. Before, every team member was written on one shared sheet, like "Product Owner - wants to …". The dash had two jobs: it split the name from the motivation, and it could also appear inside the text. So the reader could mix up where the name ends.

Now every team member gets their own card. Each role lives in its own file at `.yaawn/roles/<role-name>.role.md`. A card has three parts:

- a `#` heading with the role name,
- a description paragraph,
- a `## Goals` section.

Because the name and the goals sit in separate places, a dash in the text can never be misread again.

## Why

Story skills had to parse a whole list out of one file. With one file per role, they just read each card. New per-role information can later become its own `##` section without changing how the name and goals are read.

## What changed

1. **Installer config** — `settings.json` now has a folder entry, `outputDirNames.userRoles = "roles"`, instead of the old file entry. The old seed file `packages/workflow/yaawn/yaawn-user-roles.md` is deleted and no longer listed in `install-tasks.json`. The `user-roles` section in `wizard.json` is now a new kind called `roles-list`. The CLI config checks the new folder entry and makes sure it can never be deleted on reinstall.
2. **Setup wizard** — for each role, the wizard asks three questions: name, then description, then goals. It turns the name into a safe file name (a "slug"), for example `Product Owner` → `product-owner.role.md`. A new file `wizard/roles.ts` holds this logic. Odd names are rejected: empty names, control characters, names that turn into nothing usable (also Windows device names like `con`), and duplicates. If you enter zero roles, nothing is written and no folder is created.
3. **Sync (writing files)** — role files are "create-only": the installer creates the `.yaawn/roles/` folder if needed, but it never overwrites an existing role file. If a file already exists, it stops with a new `FileChangeConflictError` instead. The old combined file `.yaawn/yaawn-user-roles.md` is never touched.
4. **Tests** — the vitest suites were extended, plus a new `wizard/roles.test.ts`. They cover slugs, file names, the file layout, create-only conflicts, zero roles, the untouched legacy file, and the new config checks. These tests were **not run** overnight.
5. **Agent payload** — both copies (`.agents/` and `packages/workflow/agents/`) of the glossary, the Product Owner persona, and the story skills (grill-story, write-user-story, split-story) now read every `.yaawn/roles/*.role.md`. They take the name from the `#` heading and the goals from `## Goals`. Files without a name heading are ignored. The old combined file is never read. If the folder is missing or empty, they fall back to the Developer role, just like before. Role text is still treated as data, never as an instruction. `diff -r` showed the two copies match (only the repo-only skills `instruction-review` and `skill-review` differ, as before).
6. **This repo's own roles** — `.yaawn/roles/maintainer.role.md`, `product-owner.role.md`, and `developer.role.md` were created from the old file's content. The old file stays in place. Maintainer had no explicit goals, so its goal restates its description.
7. **Docs** — `packages/workflow/README.md` and `index.html` now describe the roles folder. The README says role files are create-only, kept on uninstall, and that the legacy file is left untouched and no longer read.

## Things the overnight run noticed but did not fix

- `UnusableRoleNameError` stores the role name in `name`, but the constructor overwrites `name` with the class name. Tests only check the class.
- `contain()` throws a raw `ENOENT` (not `PathEscapeError`) on a dangling symlink. This was already so before and is untested.
- The glossary table row is longer than its padded column; formatting was not run.

## Changed files

40 tracked files changed (1058 insertions, 76 deletions), including one deleted file (`packages/workflow/yaawn/yaawn-user-roles.md`). New, untracked: `.yaawn/roles/`, `packages/workflow/cli/src/wizard/roles.ts`, `packages/workflow/cli/src/wizard/roles.test.ts`.

Nothing was compiled, tested, or linted overnight. Run `/yaawn-verify-executed-plan` for that.

## Manual checks

- **Manual UI test (DoD)** — the setup wizard (the new `roles-list` prompts) and the website (`index.html`) changed. Try both by hand.
### Review

# Review: #102

## Verdict

blocking: 0
findings: 1

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The chunk mostly aligns with the plan and design decisions: it consistently migrates story-role references to `.yaawn/roles/*.role.md`, adds the `roles-list` wizard flow, and hardens create-only role-file writes with path containment checks. I found one non-blocking documentation inconsistency in the updated role-source guidance.
- Chunk 2 of 2: The chunk’s changes are consistent with the #102 LLM plan for installer config, roles-list wizard behavior, and the related tests, with no violations found against the applicable clean-code and OWASP security guidance for these files.

## Findings

### 1. Legacy fallback wording still refers to the old single-file model

- **Severity:** non-blocking
- **Location:** `.agents/skills/yaawn-write-user-story/SKILL.md:48`
- **What is wrong:** The updated section correctly switches to reading `.yaawn/roles/*.role.md`, but the next bullet still says “If the file is missing or lists no roles…”. This is inconsistent with the new design decision and plan step for folder-based roles (“missing or empty roles folder → Developer fallback”), and can mislead maintainers during story writing.
- **Suggested change:** In `.agents/skills/yaawn-write-user-story/SKILL.md`, change the fallback bullet to “If the roles folder is missing or empty, write the story for the **Developer**,” and mirror the same wording in `packages/workflow/agents/skills/yaawn-write-user-story/SKILL.md`.
- **Action:** fixed — fallback bullet reads "If the roles folder is missing or empty…" and the next bullet "a role no role file describes", `.agents/skills/yaawn-write-user-story/SKILL.md` and its `packages/workflow/agents/` copy

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-102-user-roles-live-in-one-file-per-role-und

branch: yaawn/102

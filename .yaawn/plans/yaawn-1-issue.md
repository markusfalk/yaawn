# Issue #1: UX: setup script

State: OPEN
Labels: none

<!-- Who and Why. Talk about this during Refinement. -->

As a developer, I want to run through a setup script on terminal, so that the workflow is setup without any manual copy paste work.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** the yaawn package is installed correctly
  - [ ] **When** the developer starts the setup script
    - [ ] **then** she is greeted by the little dog logo from the website
    - [ ] **then** she is interactivly prompted for a list of tasks for the definition of done
  - [ ] **When** the definition of done list is complete
    - [ ] **then** the setup script writes them to the defintion of done markdown in docs

<!--
  Implementation details, architecture decisions, API contracts, constraints,
  relevant files, and context for implementors or AI agents.
  Optional during refinement — fill during planning or work.
-->

## Implementation Plan

### Human Readable

Think of it like a welcome mat for your project. Installing `@yaawn/agent-skills` already copies the skill files into your project. What is missing is a friendly way to set up the one file your team actually edits: the definition of done.

So we add a setup command, `npx yaawn-setup`. Run it, and a little sleeping dog greets you — the same dog from the website. The script then asks you to type the tasks that belong in your team's definition of done, one per line, and finish with an empty line. It writes your tasks into `docs/definition-of-done.md` as a checklist.

One fix comes with it. Today the install script rewrites `docs/definition-of-done.md` on every `npm update`, which would throw your answers away. After this change the install script only creates the file if it is missing — your answers survive updates.

```mermaid
flowchart TD
  install["npm install @yaawn/agent-skills"] --> sync["postinstall.js syncs skills and issue templates"]
  install --> dod["creates docs/definition-of-done.md only if missing"]
  setup["npx yaawn-setup"] --> script["setup.js prints the dog logo and asks for your tasks"]
  script --> write["writes your tasks into docs/definition-of-done.md"]
  dod -. "npm update never overwrites it" .-> write
```

### Open Questions

| #   | Questions                                                                                          | Owner      | Answer                                    |
| --- | -------------------------------------------------------------------------------------------------- | ---------- | ----------------------------------------- |
| 1   | Has `@yaawn/agent-skills` been published to npm with the setup script (version bumped to 0.1.0)?   | @markusfalk | Not published yet — will be done manually later. |

### Design Decisions

| Decision         | Choice                                                                                          | Rationale                                                                                                                                                                                            |
| ---------------- | ----------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Seam             | `packages/agent-skills/scripts/setup.js` exposed via `"bin": { "yaawn-setup": ... }` → `npx yaawn-setup` | New standalone command; bin works on npm/pnpm/yarn regardless of lifecycle-script blocking; `scripts/` already in the `files` allowlist                                                             |
| Feature flag     | None                                                                                            | The repo has no flag mechanism (no WorkOS, `authStore.featureFlags()`, or `hasFeatureFlag()` anywhere); the change adds a new command rather than swapping behaviour, so there is no old/new branch to gate; release gating is via npm versioning |
| Domain access    | All changes in the `agent-skills` package area (`packages/agent-skills/`); website area read-only | The package is the shippable unit; `index.html` is only the reference for the logo art; no `api/` libraries exist, so no cross-domain routing is needed                                            |
| Prompt           | Freeform task entry via built-in `node:readline` (one per line, empty line to finish)             | User's choice; zero new dependencies — the package stays lean                                                                                                                                       |
| DoD file ownership | `postinstall.js` writes `docs/definition-of-done.md` only if missing; the setup script customizes it | `npm update`/`npm rebuild` must not clobber the developer's customized DoD (the story's benefit); skills and issue templates stay always-overwrite                                                  |
| Dog logo         | 4-line ASCII art duplicated into `scripts/setup.js` with a keep-in-sync comment                   | The logo exists only inline in `index.html`; the website is a static site with no build step, so a shared asset would force an async fetch there                                                    |
| Tests            | Manual verification only; no e2e affected                                                        | The repo has no test infrastructure and the story does not ask for tests                                                                                                                             |
| Docs artifacts   | No CONTEXT.md / ADR created                                                                      | User's choice; decisions are recorded in this issue and the package README                                                                                                                           |

### LLM Plan

1. **[agent-skills package]** Create `packages/agent-skills/scripts/setup.js` — the interactive setup script: print the sleeping-dog ASCII art (4 lines copied from the hero art in `index.html` ~line 710, with a keep-in-sync comment), then prompt with built-in `node:readline` for definition-of-done tasks (one per line, empty line to finish), and write `docs/definition-of-done.md` under the invocation directory (`process.cwd()`), preserving the file's `# Definition of Done` title + intro line with one `- [ ] <task>` per entered task. Empty input writes nothing and says so; Ctrl+C aborts without writing.
2. **[agent-skills package]** Expose the script as a command — add `"bin": { "yaawn-setup": "./scripts/setup.js" }` to `packages/agent-skills/package.json`; `scripts/` is already in the `files` allowlist, so it ships with no packaging change. Developer runs `npx yaawn-setup`.
3. **[agent-skills package]** Change `packages/agent-skills/scripts/postinstall.js` to write `docs/definition-of-done.md` only if missing (first install creates the default; later `npm update`/`npm rebuild` never clobber a customized file). The `agents/` and `github/` syncs keep `force: true`.
4. **[agent-skills package]** Update `packages/agent-skills/README.md` — document `npx yaawn-setup` in Usage and adjust the "Always overwrites" wording to state that `docs/definition-of-done.md` is written only if missing.
5. **[agent-skills package]** Bump the version `0.0.1` → `0.1.0` in `packages/agent-skills/package.json` (new feature).
6. **[verification]** Manual verification (the repo has no test infrastructure): (a) in a scratch consumer project, pipe tasks into `npx yaawn-setup` and assert `docs/definition-of-done.md` contains the title, intro, and one `- [ ]` per entered task; (b) run postinstall twice in a scratch project with a customized DoD and assert the file survives; (c) `npm pack --dry-run` in `packages/agent-skills` and assert `scripts/setup.js` is in the tarball; (d) eyeball the printed dog logo.

E2E tests: none affected — the repo has no `apps/playwright-e2e/`, `apps/additional-e2e/`, or `apps/smoke-tests/` directories, no test files or test runner anywhere, and the only CI workflow is the GitHub Pages deploy. Search terms used: `*.test.*`/`*.spec.*` finds, `find -type d -iname '*e2e*'`, `grep -rniE 'playwright|vitest|jest|mocha|cypress'`, `grep -rni 'definition-of-done'`, `grep -rni 'postinstall'`.

Follow-up (separate issue): none — no feature flag was introduced and no old implementation path exists to remove. Optional future work: mention `npx yaawn-setup` on the website's prerequisites card.

#### Definition of Done

- [ ] [Clean Code](https://gpcoder.gitbook.io/clean-code)



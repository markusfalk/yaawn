# AGENTS.md

Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.

## Delegate comma- or semicolon-separated tasks to subagents

When a prompt contains multiple tasks separated by commas or semicolons, delegate each task to a newly spawned subagent instead of handling them in the main session. Subagents keep the main transcript small, which saves tokens — the main agent only collects their short results.

## Edit the agent payload only in `packages/workflow/agents/`

Skills, instructions, output styles, personas, `lib/`, and the shared `yaawn-*.md` docs are edited only in `packages/workflow/agents/`. Never edit their copies in `.yaawn/` — the next sync overwrites them. Copy a change over with `npm run sync:self` only once the change is complete, never in between — see the next section. `npm test` does not compare the copies; `npm run check:sync` lists every missing, extra, or differing file and fails while the two copies differ, and the publish workflow runs it before every release.

## Sync `.yaawn/` only at the end of `/yaawn-verify`

A yaawn run in this repo executes its own code from the issue worktree's `.yaawn/`: every `/yaawn-implement` lane runs its orchestrator, stage prompts, and helper scripts from there, one target after another. A sync during the run swaps that code midway and breaks the run.

- Never run `npm run sync:self` in a `/yaawn-implement` session — implement, summarize, review, fix, verify-fix, conflict, or repair review. The lane's verify stage passes without it.
- In `/yaawn-verify`, sync once the developer answered **All checks hold** in step 5: run `npm run sync:self --prefix <worktree>` for the issue's worktree, right before step 6 records the usage. The recorder's step-end commit then carries the copy into the pull request. This sync is the one write this repo adds to `/yaawn-verify`'s scope. A failed or stopped verification does not sync.
- Outside the pipeline — a payload change made directly in a session — sync once, after the last edit.

## Never review, test, or lint the `.yaawn/` copy

`packages/workflow/agents/` is the only source of truth; the payload in `.yaawn/` is a generated copy of it. In this repo, every review — a diff, a pull request, or a review stage of an overnight run — reviews the payload only in `packages/workflow/agents/` and skips every synced copy in `.yaawn/`: a finding there duplicates one in `packages/` or gets lost on the next sync. Report each finding once, against its `packages/workflow/agents/` path. Never run tests, linters, type checks, or formatters on the copy, and never start one because a copy changed.

The setup enforces it:

- `.gitattributes` marks every copy `-diff linguist-generated=true`: git shows no content for it, and GitHub collapses it in pull requests. A new top-level payload entry needs its line there — `npm test` fails until it has one.
- The overnight review and the repair review leave the installed payload out of the files and diffs they review (`installedPayloadPaths` in `packages/workflow/agents/lib/yaawn-paths.ts`).
- The copy holds no tests or fixtures — `npm run sync:self` leaves them out, as the package does — and `vitest.config.mjs` excludes `.yaawn/`. `eslint.config.mjs`, `tsconfig.json`, and `.prettierignore` skip it too.

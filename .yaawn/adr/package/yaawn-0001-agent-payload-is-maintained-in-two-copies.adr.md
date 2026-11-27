---
status: accepted
date: 2026-11-27
---

# The agent payload is maintained in two copies

## Context and Problem Statement

yaawn's agent files — skills, instructions, output styles, personas, and shared docs — must exist in two places at once: `.yaawn/` at the repository root (`skills/`, `lib/` (helpers shared by the skill scripts), `instructions/`, `output-styles/`, `personas/` and the shared `yaawn-*.md` docs, next to the team state in `adr/`, `plans/`, `roles/` and `metrics/`), which is what agents use when working in this repo through the same links a consumer project gets, and `packages/workflow/agents/`, the payload bundled into the published `@yaawn/workflow` package whose install script copies it into consumer projects. The same dual-copy pattern applies to the `.yaawn/` config docs (`yaawn-definition-of-done.md`, `yaawn-verification-commands.md`, and the glossary) mirrored in `packages/workflow/yaawn/`, and to the issue templates in `.github/ISSUE_TEMPLATE/` mirrored in `packages/workflow/github/ISSUE_TEMPLATE/`. One exception: the glossary. Install delivers what is in the packages folder verbatim, so `packages/workflow/yaawn/yaawn-project-glossary.md` is curated to only the terms a fresh install needs rather than kept identical to the live copy. Another exception: the `youtube-transcribe` skill. It is not delivered with the package — it stays out of `packages/workflow/agents/` and lives in `.agents/skills/youtube-transcribe/` — so wherever it is needed it has to be copied to `.agents/skills/` by hand. The question is how the two copies are kept identical, as stated in `AGENTS.md`.

## Considered Options

- Single source of truth with a build or install-time copy step that generates the other location
- Two copies maintained by hand, with a `diff -r` verification after every change
- `packages/workflow/agents/` as the edited source, copied to `.yaawn/` by an npm script and guarded by a check
- Only the published copy, with the repo working from the package

## Decision Outcome

Chosen option: "`packages/workflow/agents/` as the edited source, copied to `.yaawn/` by an npm script and guarded by a check", because the working copy must be directly usable in this repo with no build step, and the published package must carry plain files that npm can ship (including a `gitignore` file renamed without the dot, since npm drops `.gitignore` files from packages). Hand-maintained copies had already drifted (Prettier ran on one copy only).

Edit the payload only in `packages/workflow/agents/`, then run `npm run sync:self` (`scripts/sync-self.mjs`, plain Node, no other tools). It replaces every top-level entry of `packages/workflow/agents/` — `skills/`, `lib/`, `instructions/`, `output-styles/`, `personas/` and the shared `yaawn-*.md` docs, and any entry added later — in `.yaawn/` with the source's copy — without the tests and fixtures, which the package does not ship either — and refuses an entry named like the team state (`adr`, `plans`, `roles`, `metrics`, `yaawn-settings.json`, `.gitignore`). `npm run check:sync` (the same script with `--check`) fails on any missing, extra or differing payload file in `.yaawn/`, and the publish workflow runs it before every release. Sync only once a change is complete. In a yaawn run, that is the end of `/yaawn-verify`, right before step 6 records the usage: every `/yaawn-implement` lane runs its orchestrator, stage prompts and helper scripts from its worktree's `.yaawn/`, so a sync during the run swaps that code midway and broke runs. That is why `npm test` does not compare the copies — the lane's verify stage must pass while the copy lags. The package is the only source of truth: the copy is never reviewed, tested, linted or formatted. `.gitattributes` marks it `-diff linguist-generated=true`, the overnight review and repair review leave the installed payload (`installedPayloadPaths`) out, and vitest, ESLint, tsc and Prettier ignore `.yaawn/`.

### Consequences

- Good, because `.yaawn/` in this repo works as-is and the published package needs no generation step.
- Good, because drift is caught by `npm run check:sync` and fixed with one command, `npm run sync:self`.
- Good, because a run never changes the code it is running: the worktree's `.yaawn/` stays as the lane found it until `/yaawn-verify` ends.
- Good, because a synced copy never costs a review, a test run or a lint: each finding is reported once, against `packages/workflow/agents/`.
- Bad, because `git diff` shows no content for the copy; `npm run check:sync` names the files that differ.
- Bad, because the sync at the end of `/yaawn-verify` is an instruction in `AGENTS.md`, not code: a missed sync reaches the default branch and is caught only by `npm run check:sync`, at the latest when the publish workflow runs.
- Bad, because the copy is still committed twice — an edit made directly in `.yaawn/` is overwritten by the next sync, and the sync must be run before committing.
- Bad, because the payload shares `.yaawn/` with the team state, so the sync must only touch payload entries: `.yaawn/` also holds `adr`, `plans`, `roles`, `metrics`, the seeded docs and the settings files, which `npm run sync:self` never changes. Like `plans/`, `metrics` is team state, not payload: `.yaawn/metrics/` holds the committed per-issue run-metrics logs `runs/yaawn-<issue>.jsonl` (one JSON line per finished lane, appended by `/yaawn-implement`, and one per finished refine, design, document or verify step, appended by those skills through the step recorder; the recorder's git-ignored start markers live in `.yaawn/metrics/step-markers/`) plus its `README.md` documenting the line format. The repo's own skills that are not prefixed `yaawn-` live in `.agents/skills/` and are not part of the payload — `youtube-transcribe` is the named exception: it is not shipped with the package and must be copied to `.agents/skills/` manually.
- The glossary is exempt too: install delivers the packages folder verbatim, so `packages/workflow/yaawn/yaawn-project-glossary.md` ships only the terms a fresh install needs (currently GitHub project, Issue template, Language-tagged instruction, Projects field) and intentionally differs from `.yaawn/yaawn-project-glossary.md`. `npm run sync:self` covers only `packages/workflow/agents/`; the seeded `.yaawn/` config docs and the issue templates in `.github/ISSUE_TEMPLATE/` are still kept in line with their `packages/workflow/` copies by hand.

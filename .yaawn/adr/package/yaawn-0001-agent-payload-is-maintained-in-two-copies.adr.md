---
status: accepted
date: 2026-11-06
---

# The agent payload is maintained in two copies

## Context and Problem Statement

yaawn's agent files — skills, instructions, output styles, personas, and shared docs — must exist in two places at once: `.yaawn/` at the repository root (`skills/`, `instructions/`, `output-styles/`, `personas/` and the shared `yaawn-*.md` docs, next to the team state in `adr/`, `plans/`, `roles/` and `metrics/`), which is what agents use when working in this repo through the same links a consumer project gets, and `packages/workflow/agents/`, the payload bundled into the published `@yaawn/workflow` package whose install script copies it into consumer projects. The same dual-copy pattern applies to the `.yaawn/` config docs (`yaawn-definition-of-done.md`, `yaawn-verification-commands.md`, and the glossary) mirrored in `packages/workflow/yaawn/`, and to the issue templates in `.github/ISSUE_TEMPLATE/` mirrored in `packages/workflow/github/ISSUE_TEMPLATE/`. One exception: the glossary. Install delivers what is in the packages folder verbatim, so `packages/workflow/yaawn/yaawn-project-glossary.md` is curated to only the terms a fresh install needs rather than kept identical to the live copy. Another exception: the `youtube-transcribe` skill. It is not delivered with the package — it stays out of `packages/workflow/agents/` and lives in `.agents/skills/youtube-transcribe/` — so wherever it is needed it has to be copied to `.agents/skills/` by hand. The question is how the two copies are kept identical, as stated in `AGENTS.md`.

## Considered Options

- Single source of truth with a build or install-time copy step that generates the other location
- Two copies maintained by hand, with a `diff -r` verification after every change
- Only the published copy, with the repo working from the package

## Decision Outcome

Chosen option: "Two copies maintained by hand, verified with `diff -r` after every change", because the working copy must be directly usable in this repo with no build step, and the published package must carry plain files that npm can ship (including a `gitignore` file renamed without the dot, since npm drops `.gitignore` files from packages).

### Consequences

- Good, because `.yaawn/` in this repo works as-is and the published package needs no generation step.
- Bad, because there is no automated sync — editing only one copy silently drifts the project, so the diff verification after each change is mandatory.
- Bad, because the payload shares `.yaawn/` with the team state, so the expected diff output must be known: `diff -r packages/workflow/agents .yaawn` lists only `Only in .yaawn: …` lines for `adr`, `plans`, `roles`, `metrics`, the seeded docs and the settings files. Like `plans/`, `metrics` is team state, not payload: `.yaawn/metrics/` holds the committed run-metrics log `yaawn-runs.jsonl` (one JSON line per finished lane, appended by `/yaawn-implement-plan`, and one per finished prepare, create, save or verify step, appended by those skills through the step recorder; the recorder's git-ignored start markers live in `.yaawn/metrics/step-markers/`) plus its `README.md` documenting the line format. The repo's own skills that are not prefixed `yaawn-` live in `.agents/skills/` and are not part of the payload — `youtube-transcribe` is the named exception: it is not shipped with the package and must be copied to `.agents/skills/` manually.
- The glossary is exempt too: install delivers the packages folder verbatim, so `packages/workflow/yaawn/yaawn-project-glossary.md` ships only the terms a fresh install needs (currently GitHub project, Issue template, Language-tagged instruction, Projects field) and intentionally differs from `.yaawn/yaawn-project-glossary.md` — the `diff -r` verification expects that difference.

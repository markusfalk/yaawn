---
status: accepted
date: 2026-10-31
---

# The agent payload is maintained in two copies

## Context and Problem Statement

yaawn's agent files — skills, instructions, output styles, personas, and shared docs — must exist in two places at once: `.agents/` at the repository root, which is what agents use when working in this repo, and `packages/workflow/agents/`, the payload bundled into the published `@yaawn/workflow` package whose install script copies it into consumer projects. The same dual-copy pattern applies to the `.yaawn/` config docs (`yaawn-definition-of-done.md`, `yaawn-verification-commands.md`, and the glossary) mirrored in `packages/workflow/yaawn/`, and to the issue templates in `.github/ISSUE_TEMPLATE/` mirrored in `packages/workflow/github/ISSUE_TEMPLATE/`. One exception: the glossary. Install delivers what is in the packages folder verbatim, so `packages/workflow/yaawn/yaawn-project-glossary.md` is curated to only the terms a fresh install needs rather than kept identical to the live copy. The question is how the two copies are kept identical, as stated in `AGENTS.md`.

## Considered Options

- Single source of truth with a build or install-time copy step that generates the other location
- Two copies maintained by hand, with a `diff -r` verification after every change
- Only the published copy, with the repo working from the package

## Decision Outcome

Chosen option: "Two copies maintained by hand, verified with `diff -r` after every change", because the working copy must be directly usable in this repo with no build step, and the published package must carry plain files that npm can ship (including a `gitignore` file renamed without the dot, since npm drops `.gitignore` files from packages).

### Consequences

- Good, because `.agents/` in this repo works as-is and the published package needs no generation step.
- Bad, because there is no automated sync — editing only one copy silently drifts the project, so the diff verification after each change is mandatory.
- Bad, because skills not prefixed `yaawn-` are exempt, so the expected diff output must be known (`Only in .agents/skills: …`).
- The glossary is exempt too: install delivers the packages folder verbatim, so `packages/workflow/yaawn/yaawn-project-glossary.md` ships only the terms a fresh install needs (currently GitHub project, Issue template, Language-tagged instruction, Projects field) and intentionally differs from `.yaawn/yaawn-project-glossary.md` — the `diff -r` verification expects that difference.

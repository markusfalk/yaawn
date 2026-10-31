---
status: accepted
date: 2026-10-31
---

# Issue worktrees live inside the project folder

## Context and Problem Statement

`/yaawn-implement-plan` runs every issue in its own git worktree on the issue's own branch (`yaawn/<issue>`). The question is where those worktrees are created. The layout is specified in `.agents/yaawn-worktrees.md`: the project root holds a bare `.git` repository, the main working copy is a checkout at `<project>/main`, and every issue worktree is a sibling of it at `<project>/yaawn-<issue>-<slug>`. Previously, worktrees were created next to the project in its parent folder.

## Considered Options

- Worktrees next to the project in the parent folder: keeps the project folder clean, but scatters project-related directories across the parent folder
- Bare repository as the project root with the main copy and all issue worktrees inside the project folder: everything lives in one place
- One working copy with branch switching or stashes: simplest layout, but concurrent lanes cannot run in parallel

## Decision Outcome

Chosen option: "Bare repository as the project root with the main copy and all issue worktrees inside the project folder", because the project folder becomes self-contained — nothing is created next to it in its parent folder — and no `.gitignore` entry is needed since the worktrees are not inside any working copy.

### Consequences

- Good, because all git state (bare repo, main copy, issue worktrees) lives under one project folder.
- Good, because parallel issue lanes each get their own worktree without disturbing the main copy.
- Bad, because existing projects must be converted once with the documented migration procedure; pre-flight fails closed until the project uses this layout.

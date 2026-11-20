---
status: accepted
date: 2026-11-20
---

# Issue worktrees live inside the project folder

## Context and Problem Statement

`/yaawn-implement` runs every issue in its own git worktree on the issue's own branch (`yaawn/<issue>-<slug>`). The question is where those worktrees are created. The layout is specified in `.yaawn/yaawn-worktrees.md`: the project root holds a bare `.git` repository, the main working copy is a checkout at `<project>/main`, and every issue worktree is a sibling of it at `<project>/yaawn-<issue>-<slug>`. Branch and folder share one name, built from the issue number and the title slug: the branch `yaawn/<issue>-<slug>` carries a slash where the folder `yaawn-<issue>-<slug>` has a dash, because a folder name cannot contain a slash. Previously, worktrees were created next to the project in its parent folder, and the branch was the slugless `yaawn/<issue>`.

## Considered Options

- Worktrees next to the project in the parent folder: keeps the project folder clean, but scatters project-related directories across the parent folder
- Bare repository as the project root with the main copy and all issue worktrees inside the project folder: everything lives in one place
- One working copy with branch switching or stashes: simplest layout, but concurrent lanes cannot run in parallel

## Decision Outcome

Chosen option: "Bare repository as the project root with the main copy and all issue worktrees inside the project folder", because the project folder becomes self-contained — nothing is created next to it in its parent folder — and no `.gitignore` entry is needed since the worktrees are not inside any working copy.

### Consequences

- Good, because all git state (bare repo, main copy, issue worktrees) lives under one project folder.
- Good, because parallel issue lanes each get their own worktree without disturbing the main copy.
- Good, because one shared name identifies the branch, the worktree folder, and the pull request's source branch; it is fixed at creation, since renaming would break pushed branches and open pull requests.
- Bad, because old-style `yaawn/<issue>` branches are no longer looked up and must be finished by hand — accepted before the 1.0 release; cleanup still removes their worktrees, because it deletes the branch the worktree has checked out.
- Bad, because existing projects must be converted once with the documented migration procedure; pre-flight fails closed until the project uses this layout.

---
status: accepted
date: 2026-11-01
---

# No backwards compatibility or migration of older files until 1.0.0

## Context and Problem Statement

`npx @yaawn/workflow` installs and updates yaawn files in consumer projects: it overwrites the files the package ships, keeps user-owned files, and removes stale `yaawn-*` entries that the current package no longer ships. The package is currently at 0.x, so its file layout, config format, and shipped file names have already changed between releases. The question is whether the installer must stay backwards compatible with, or migrate, files written by older versions before 1.0.0.

## Considered Options

- Full backwards compatibility: the installer detects every older file layout and config format and keeps supporting them forever
- Migration on install: the installer detects older files and migrates them in place to the current layout on the next run
- No compatibility or migration until 1.0.0: the installer only understands the current layout; older files are treated like any other stale or unknown file

## Decision Outcome

Chosen option: "No compatibility or migration until 1.0.0", because the package is pre-1.0 and its layout is still moving; every compatibility shim or migration path would be throwaway code that must be maintained and eventually removed, and consumers can always re-run the installer to get the current files. Starting with 1.0.0, backwards compatibility and migration of older files become a requirement.

### Consequences

- Good, because the installer stays simple: one current layout, no version detection, no migration code paths to test.
- Good, because breaking changes pre-1.0 are cheap — consumers re-run `npx @yaawn/workflow` and get the current files.
- Bad, because consumers on older pre-1.0 files may lose hand-edits in files that are now treated as stale or unknown instead of migrated.
- Bad, because at 1.0.0 the installer must start carrying compatibility and migration logic; this decision must be revisited before that release.

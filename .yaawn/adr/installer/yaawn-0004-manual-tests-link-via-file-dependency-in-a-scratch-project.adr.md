---
status: accepted
date: 2026-11-19
---

# Manual tests link the package via a `file:` dependency in a scratch project

## Context and Problem Statement

To manually test an unmerged change to the `@yaawn/workflow` installer (a lane worktree such as `yaawn-<issue>-...`), we need `npx @yaawn/workflow` in a scratch project to run that worktree's build instead of the published one. Global `npm link` plus a bare `node_modules` symlink repeatedly failed: plain `npx @yaawn/workflow` resolved to the npx cache or the npm registry — both hold the latest published release, and an unmerged worktree carries the same `version` in its `package.json` as that release, so the shadowing copy is indistinguishable by version number and still runs the old installer — and the next `npm install` pruned the bare symlink as extraneous because `package.json` still pointed at a deleted worktree. The question is which linking setup makes `npx` reliably run the worktree build, at any version.

## Considered Options

- Global `npm link` from the worktree's `packages/workflow`, optionally plus a symlink in npm's global root: the `workflow` bin shim works, but `npx @yaawn/workflow` (a package spec) does not consult the global link — it resolves local `node_modules`, then the npx cache (`~/.npm/_npx`), then the registry, so it still runs the last published build
- Bare `ln -s` into the scratch project's `node_modules/@yaawn/workflow`: works until any `npm install` prunes it as extraneous when `package.json` does not record it
- `file:` dependency in the scratch project's `package.json` plus `npm install`: npm creates the symlink itself and keeps it, and local `node_modules` wins over the npx cache and registry

## Decision Outcome

Chosen option: "`file:` dependency in the scratch project's `package.json` plus `npm install`", because it is the only setup where `npx @yaawn/workflow` provably runs the linked build — local `node_modules` is resolved first — and it survives later `npm install` runs. The recipe:

1. In the scratch project (e.g. `<projects>/yaawn-test`), set `"@yaawn/workflow": "file:../yaawn/<worktree>/packages/workflow"` (or `file:../yaawn/main/packages/workflow` for merged changes) and run `npm install`.
2. Build the linked worktree first if needed: `npm ci` and `npm run build:workflow` at its repo root (`dist/` is gitignored; a stale `dist` runs old code or fails config validation).
3. Verify, never assume: `readlink -f node_modules/@yaawn/workflow` must name the intended worktree or `main`, and the build that runs must match the linked source — diff `npx @yaawn/workflow --help` from the scratch project against `node <linked-package>/dist/cli/main.js --help` run directly, and confirm a change expected from the worktree (a new question, message, or command in its `cli/src` and `config/`) is present.
4. Undo by removing the dependency and running `npm install` again.

### Consequences

- Good, because the link is recorded in `package.json`, so it survives `npm install` and `npx` resolves it before the cache and registry.
- Good, because verification is one `readlink -f` plus one `--help` diff against the linked build, which catches old-build shadowing at any version.
- Bad, because the scratch project needs its own `node_modules` and the `file:` path is relative, so moving the scratch project breaks the link until `npm install` is re-run.

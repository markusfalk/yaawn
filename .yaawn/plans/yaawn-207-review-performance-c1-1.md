# Review: #207 — Performance & scalability, part 1 of 2

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The installed-file watcher can repeatedly block all lanes on work proportional to unrelated files in a project-owned skills directory.

## Findings

### 1. Synchronous snapshots repeatedly hash unrelated skill dependencies

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts:744`
- **What is wrong:** The path list includes all of `.vibe/skills`, including a pre-existing real directory, and `filesAt` includes ignored files. Each writing session snapshots it twice and `snapshotOf` synchronously hashes every regular file. A project with large skill dependencies or caches there therefore rereads all their contents for every session. Because the Git calls and file operations are synchronous, this also stalls the event loop and other concurrently running lanes, so the cost grows with both directory size and session count.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`, avoid recursively hashing a pre-existing project-owned `.vibe/skills` directory when watching the installed link, and perform any remaining potentially large snapshot work asynchronously so other lanes can progress while preserving detection of installed-file changes.

## Digest

This part defines installed-payload paths, adds the writing-session rule block, and detects and reports installed-file changes and yaawn defects.
It supplies path matching, snapshots, repair verdict handling, prompts, and result formatting to the rest of the run.
It expects the remaining stages to invoke the watcher and propagate defects and checks into their lane outcomes.

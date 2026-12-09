# Review: #207 — Security & privacy, part 1 of 2

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The installed-file watcher can persist ignored sensitive files in the repository's object database. This privacy issue should be fixed before merging.

## Findings

### 1. Avoid storing ignored installed files in Git objects

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts:640`
- **What is wrong:** The new watcher enumerates ignored files beneath installed paths and passes them to `treeOf`, whose `git update-index` writes their contents as blobs into the repository's shared object database. Removing the temporary index does not remove those blobs. For example, an ignored credentials file inside an installed skill directory is retained in `.git/objects` even after the file is deleted, exposing it to anyone who can read or copy the repository database. This violates the security lens's protection of sensitive data.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`, compare installed paths using hashes and metadata without writing their contents into the repository object database, or isolate any temporary object storage and remove it after the comparison.

## Digest

This part defines installed payload paths and adds instructions for writing sessions to leave them unchanged.
It watches writing sessions for changes and reports installed-file defects and detected changes in the result.
It expects the other part to connect the session definitions, verification flow, and lane outcomes to these mechanisms.

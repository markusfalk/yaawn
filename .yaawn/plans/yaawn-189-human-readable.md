#### What changes

Today, the verify stage builds a fingerprint of the working tree — a hash that records which files changed — by asking git to stage everything except the excluded yaawn directories. When a project gitignores its plans directory, that staging command refuses to run, because an exclude that names a gitignored path makes git exit with an error. The verify stage then dies with "no record written". The fix swaps that staging command for a different mechanism that git accepts on every version: list the files, drop the excluded ones in our own code, and stage the rest into a temporary index.

#### How the new staging flow works

```mermaid
flowchart LR
    A["List every file in the worktree"] --> B{"Inside an excluded yaawn directory?"}
    B -- "yes" --> C["Leave it out"]
    B -- "no" --> D["Stage it into a temporary index"]
    D --> E["Write the tree and return its hash"]
```

#### How the pieces fit together

All of this lives in one function, `workingTreeFingerprint`, in the workflow's verification library. Its signature does not change, so the verify stage and the other callers keep working without modification — they call it exactly as before and get the same kind of hash back. The temporary index is still cleaned up afterwards, just as today.

#### From today to the new state

In a project that gitignores its plans directory, the old code crashes before it can write the run record; the new code completes and writes it. In projects that ignore nothing, the new mechanism produces hashes identical to the old command, so nothing else changes. The filter is generic, so a gitignored metrics directory is covered the same way.

#### How it is verified

A new regression test at the exported function proves the fix: in a repository whose ignore file lists the plans directory, the fingerprint no longer throws and ignores plans content. Further tests cover a gitignored metrics directory and show that in such a repo a source edit still changes the hash while a plans edit does not. The five existing test cases stay green unchanged, which proves the semantics did not move.

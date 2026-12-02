# #189 — Verify stage fails with no record written when the plans directory is gitignored

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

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

### Questions

| #   | Questions                                                                                                                       | Owner              | Answer                                                                                                                                                                                                                                          |
| --- | ------------------------------------------------------------------------------------------------------------------------------- | ------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Which git versions reject an exclude that names a gitignored path (only 2.51 was tested)?                                       | /yaawn-grill-design | Not 2.51-specific: git add has exited 1 on any pathspec naming a gitignored path since long before 2.51 (reproduced on 2.51.0); the fix avoids add pathspec excludes on every version                                                            |
| 2   | Does the manual verify skill crash the same way in a project that ignores the plans directory, or only the overnight run's verify stage? | /yaawn-grill-design | Only the overnight stage crashes ("no record written", verify-stage.ts:409); the manual skill fails closed in overnightRecordMatches and runs the commands live                                                                                  |
| 3   | Would ignoring other internal yaawn directories crash the same way, and should the fix generalize beyond the plans directory?   | /yaawn-grill-design | The fix filters every fingerprintExclusions entry generically, so an ignored .yaawn/metrics is covered too; trigger scope stays plans-only                                                                                                       |
| 4   | Is "projects may ignore the plans directory" documented anywhere in yaawn; if not, should the fix document it?                  | /yaawn-grill-design | Yes — packages/workflow/README.md:166 documents adding `.yaawn/plans/` to the project's own .gitignore; no doc change needed                                                                                                                     |

### Design Decisions

| #   | Decision               | Choice                                                              | Rationale                                                                                                                                                              |
| --- | ---------------------- | ------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy       | Ship directly (no flag)                                             | Tooling fix in the workflow's verify stage; a revert is the rollback (flag: no recorded in /yaawn-refine)                                                              |
| 2   | Fix mechanism          | ls-files + update-index                                             | Replaces `git add -A -- . :(exclude)…` with `git ls-files -z --others --exclude-standard -- .`, a JS filter over fingerprintExclusions, and `git update-index --add -z --stdin`; verified on git 2.51.0 to give byte-identical tree hashes to the old command and to work on every git version |
| 3   | Domain access          | packages/workflow/agents/lib — `workingTreeFingerprint`, signature unchanged | Single owning module; verify-stage.ts, verify.ts and target-run.ts need no changes; no cross-domain access; .yaawn/ copies are installer-generated                  |
| 4   | Trigger scope          | Ignored plans directory only                                        | The other excluded directory (metrics) worked fine in the same repo, and the mechanism covers it generically anyway (from issue)                                        |
| 5   | Supported configuration | Ignoring the plans directory is a supported project setup          | Verify must work in that configuration; documented in packages/workflow/README.md:166 (from issue)                                                                     |
| 6   | Expected behavior      | Verify completes and writes its run record; nothing else changes   | Promised behavior, not new functionality — this stays a bug report (from issue)                                                                                         |

### Files to Change

- `packages/workflow/agents/lib/yaawn-verification.ts`
- `packages/workflow/agents/lib/yaawn-verification.test.ts`

### LLM Plan

1. **[workflow lib]** Vertical slice — rework `workingTreeFingerprint` in `packages/workflow/agents/lib/yaawn-verification.ts` to stage the working tree without `git add` pathspec excludes: list the worktree files with `git ls-files -z --others --exclude-standard -- .`, drop entries under `fingerprintExclusions` (`.yaawn/plans`, `.yaawn/metrics`) in JS, stage the rest into the temporary index (`GIT_INDEX_FILE`, cleaned up in `finally` as today) with `git update-index --add -z --stdin`, and return `git write-tree` — proven by a single new regression test at the exported `workingTreeFingerprint` boundary going green before any further test is written: in a repo whose `.gitignore` ignores `.yaawn/plans/`, the fingerprint does not throw and ignores plans content (`packages/workflow/agents/lib/yaawn-verification.test.ts`).
2. **[workflow lib]** Add the remaining regression tests to the existing `describe('workingTreeFingerprint')` block in `packages/workflow/agents/lib/yaawn-verification.test.ts`: a gitignored `.yaawn/metrics` behaves the same, and in a plans-gitignored repo a src edit still changes the hash while a plans edit does not; the five existing cases stay green unchanged, proving unchanged semantics.

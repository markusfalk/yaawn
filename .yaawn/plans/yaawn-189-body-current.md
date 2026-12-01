## Summary

In a yaawn project that keeps its internal plans directory out of version control through an ignore-file entry, every verify run fails before it can write its run record. The verify stage reports "no record written" and the work item's lane is stuck at a failed verify — even when all verification checks pass. Relaunching does not help: the verify stage fails the same way again.

## Steps to reproduce

1. Use a yaawn-registered project whose ignore file lists the plans directory (`.yaawn/plans`).
2. Run a work item through the pipeline until its lane reaches the verify stage, with all earlier stages passed.
3. Let the verification checks run — they all pass.
4. The verify stage fails with "no record written" instead of completing and writing its run record.

## What is the current behavior?

Every verify run in such a project fails at the step that records the run: staging the working tree is refused because the exclude names the ignored plans directory, the staging command exits nonzero, and the verify stage reports "no record written". The lane ends with verify failed and no run record on disk. Relaunching reruns only the verify stage and fails identically. There is no workaround short of removing the ignore entry.

## What is the expected behavior?

The verify stage completes and writes its run record in a project that ignores the plans directory, exactly as it does in projects that do not. Nothing else changes about what verify checks or records.

## Relevant logs and/or screenshots

Pasted output of the failed lane in the dytab repo, kept verbatim:

```
Yaawn

Summary: #6265 — Set document versions on initial import
Import documents with a starting version and continue versioning from there.
Stages
Stage	State
implement	passed
summarize	passed
review	passed — 7 finding(s), 7 blocking; all fixed
fix	passed — all fixed
verify	failed
Last output lines. The earlier lines are the verification fix session's raw stream-json and are left out; all of them are in the lane's result file.

verification failed: no record written: Command failed: git add -A -- . :(exclude).yaawn/plans :(exclude).yaawn/metrics
Die folgenden Pfade werden durch eine Ihrer ".gitignore" Dateien ignoriert:
.yaawn/plans
Hinweis: Verwenden Sie -f, wenn Sie diese wirklich hinzufügen möchten.
run result: 0 done, 1 failed (#6265), 0 skipped
Why it failed
* All 6 commands passed: ci, lint, test, build, typecheck and typecheck-spec. It took all 3 fix sessions to get there: lint errors, then excluded files keeping an initialVersion they should have dropped, then a TS2322 error in a spec.
* The crash: workingTreeFingerprint in yaawn-verification.ts:179 runs git add -A with :(exclude).yaawn/plans. Git 2.51 treats that exclude as naming a gitignored path and exits 1. I reproduced it in the worktree with a temporary index; without that exclude it succeeds.
* Relaunching won't help yet: a relaunch would rerun only the verify stage and crash the same way. The record is written only after all commands have run again.
```

## Environment

- System: macOS
- App-Version: current yaawn release
- OS: macOS
- Browser:
- Browser-Version:
- Screen Resolution:
- Git: 2.51 (observed, German locale)
- Seen in: dytab repo, issue #6265's lane

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Which git versions reject an exclude that names a gitignored path (only 2.51 was tested)? | /yaawn-grill-design |        |
| 2   | Does the manual verify skill crash the same way in a project that ignores the plans directory, or only the overnight run's verify stage? | /yaawn-grill-design |        |
| 3   | Would ignoring other internal yaawn directories crash the same way, and should the fix generalize beyond the plans directory? | /yaawn-grill-design |        |
| 4   | Is "projects may ignore the plans directory" documented anywhere in yaawn; if not, should the fix document it? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Summary scope | One problem only: the verify crash | The lane's other findings (lint, leftover initialVersion, spec type error) were already fixed and are out of scope |
| 2   | Rollout flag | flag: no | Tooling fix in the workflow's verify stage; a revert is the rollback |
| 3   | Trigger scope | Ignored plans directory only | The other excluded directory (metrics) worked fine in the same repo |
| 4   | Supported configuration | Ignoring the plans directory is a supported project setup | Verify must work in that configuration |
| 5   | Reproducibility | Deterministic — every verify run in such a project fails | Even a verify that would skip the checks fails while computing the code fingerprint |
| 6   | Expected behavior | Verify completes and writes its run record; nothing else changes | Promised behavior, not new functionality — this stays a bug report |
| 7   | Workaround | None — the lane is fully blocked | Relaunching fails identically; only removing the ignore entry escapes, which the project does not want |
| 8   | Environment | macOS, git 2.51, current yaawn release, dytab issue #6265 lane | As observed; exact yaawn release not pinned |
| 9   | Logs | Keep the pasted lane output verbatim | Pasted logs are given text, kept unedited |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

## Summary

If an issue is renamed after its worktree was created, the workflow steps no longer use that worktree. Its overnight run fails within seconds, before any stage runs, and suggests a relaunch that fails the same way, so the issue is stuck until someone finds the cause by hand.

## Steps to reproduce

1. Refine, design, and document an issue. Its worktree and branch are created when refine ends, with names taken from the issue's title.
2. On GitHub, rename the issue so the start of its title changes — the part its branch name was built from. For example, #201 went from "…on native Windows" to "…on Windows through WSL2".
3. Launch the overnight implement run for that issue.
4. Wait a few seconds for the lane to end.
5. Relaunch the run, as the result suggests.

## What is the current behavior?

- Pre-flight passes, and the walk-away banner and the "started" line print.
- About seven seconds later the lane fails with "the lane ended without a result before its first stage — relaunch the lane". Every stage reads "not run".
- Neither the terminal nor the result names the reason, and the run metrics record the cause as unknown.
- Every relaunch fails the same way. The only ways out are to move the worktree by hand to a name that matches the new title, or to rename the issue back.

## What is the expected behavior?

- After a rename, every workflow step — refine, design, document, the overnight run, and verify — keeps working in the issue's existing worktree and branch, under their names from before the rename.
- If the issue's branch exists on the remote but has no worktree on this machine, the step opens one from that branch under its old name, so earlier work is never left behind.
- If a step finds more than one worktree or branch for the issue, it stops and names them all so the developer picks one; it never guesses.
- If an overnight lane can't use the issue's worktree, pre-flight skips that issue before the walk-away banner, with one line naming the reason and what the developer must do; the other issues launch, and it never suggests a relaunch that would fail the same way.

## Relevant logs and/or screenshots

## Environment

- System: yaawn workflow steps (refine, design, document, overnight implement run, verify), bare-repo worktree layout
- App-Version: @yaawn/workflow 1.0.1
- OS: macOS 26.7.3
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Do design, document, verify, and the step recorders also miss the worktree after a rename today? Settle it by trying the steps. | /yaawn-grill-design |  |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Scope | Every workflow step that opens an issue's existing worktree, not only the overnight lane | A renamed issue must keep working end to end |
| 2 | Steps to reproduce | Start from a refined, designed, and documented issue; the worktree is created when refine ends | The overnight run only picks up a planned issue |
| 3 | Already-stuck issues | No migration; issues stuck today are fixed by hand | The developer already fixed the older runs |
| 4 | Names after a rename | Branch and worktree keep their names from before the rename | Settled by ADR git-0001: the name is fixed at creation |
| 5 | Missing local worktree | A step opens a worktree from the existing remote branch under its old name | Earlier work is never left behind |
| 6 | Two matches | A step stops and names every worktree or branch it found for the issue | Nothing is guessed |
| 7 | Unusable worktree at launch | Pre-flight skips that issue with one line naming the reason and what to do, before the walk-away banner; the other issues launch | The developer learns it while still at the keyboard, like a blocked issue |
| 8 | Title and Summary | Widened from the overnight lane to all workflow steps | They match the wider scope |
| 9 | Step 2 wording | The rename changes the start of the title, the part the branch name was built from (bulk) | States exactly what triggers the bug |
| 10 | Environment | System lists all workflow steps; version 1.0.1 and macOS 26.7.3 stay (bulk) | Matches the wider scope |
| 11 | Reproducibility | Reproduces every time (bulk) | Every relaunch fails the same way |
| 12 | Rollout flag | flag: no | Bug fix, revert is enough |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

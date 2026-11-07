# Resume

How `/yaawn-create-plan` picks up where a previous session stopped. Read it in step 1, after the issue's worktree is open and before creating any file in `<worktree>/.yaawn/plans/`.

Check which files a previous session left behind in `<worktree>/.yaawn/plans/`:

- **Neither the log nor the plan file:** fresh start. Continue with step 2.
- **Only the decision log:** a previous session was interrupted before writing the plan. Read the log, tell the user in a few lines which decisions are already recorded, and resume:
  - Continue the grill (step 2) from the log. Do not re-ask anything the log already resolves, including `n/a` entries.
  - Run only missing explorations, and only once the discussion needs them (see [exploration.md](./exploration.md)). A brief is present if its end marker (`<!-- end Domain -->` or `<!-- end Seam -->`) is in the log; an exploration with an `n/a` entry was skipped on purpose and never runs again.
- **Both, and the plan file is newer than the log** (`test <worktree>/.yaawn/plans/yaawn-<issue>-plan.md -nt <worktree>/.yaawn/plans/yaawn-<issue>-decisions.md`): a previous session wrote the plan. Ask **one** question: review the existing plan (go to step 4), continue grilling (resume as above, then rewrite the plan), or start fresh (delete both files, create a new log as in step 1, and continue with step 2).
- **Both, and the log is newer:** the session was interrupted after the plan was written but while the log was still being changed, for example during the review or a later change request. Resume as for "only the decision log"; step 3 rewrites the plan.
- **Only the plan file:** there is no log to resume from. Tell the user and start fresh; step 3 overwrites the plan file.

When resuming, check whether the logged facts are stale — only for briefs that exist in the log: run `git log --oneline -- <paths>` on the files named in the `## Facts: Domain` and `## Facts: Seam` briefs and look for commits newer than the log (`stat` the log's modification time). If any exist, re-read those files and append corrections as decisions (see [decision-log.md](./decision-log.md)), marked `(re-verified)`.

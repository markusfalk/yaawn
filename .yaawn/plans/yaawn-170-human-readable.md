Today only overnight lanes try to catch up with main, and only by a fast-forward. A fast-forward moves the branch forward to main and works only while the branch has no commits of its own; otherwise a note asks the Developer to merge main by hand. Design and document do not update the worktree at all. After this change, one shared update routine, `updateWorktreeFromMain` in the new `lib/yaawn-worktree-update.ts`, brings the issue's worktree up to date with the remote main branch, and every step runs it before any other work.

```mermaid
flowchart TD
  A["Fetch remote main"] -->|unreachable| U["Report: main not reachable"]
  A --> B{"Worktree behind main?"}
  B -->|no| N["Nothing changes, nothing printed"]
  B -->|yes| C["Commit uncommitted changes"]
  C --> D{"Branch has own commits?"}
  D -->|no| F["Fast-forward to main"]
  D -->|yes| M["Merge main"]
  M -->|no clash| OK["Updated"]
  M -->|clash| S["Conflict session settles the clashing files"]
  S --> K{"Settled cleanly?"}
  K -->|yes| R["Commit the merge with one note per file"]
  K -->|no| X["Undo the whole update"]
```

Uncommitted changes are committed first, so a clash with them becomes an ordinary merge clash. The conflict session is a headless agent session: it may edit only the clashing files, runs no git writes, and writes one line per file on how it settled it. "Settled cleanly" means no conflict marker is left, no other file changed, and the merge commit succeeds. Undo puts the worktree back exactly as it was, uncommitted changes included.

```mermaid
flowchart LR
  subgraph Attended["Developer at the computer"]
    DS["/yaawn-design"]
    DC["/yaawn-document"]
  end
  subgraph Unattended["Overnight launcher"]
    PL["Before launch: every existing lane"]
    LS["Right before each lane starts"]
  end
  DS --> CMD["issue-worktree.ts --update"]
  DC --> CMD
  PL -->|separate process| CMD
  LS -->|separate process| CMD
  CMD --> LIB["Shared update routine"]
  LIB -->|clash| CS["Conflict session"]
```

The callers differ in what they do when the update cannot finish. Design and document stop with a `FAIL` line on an unsettled clash, an unreachable remote, an unfinished git operation, or an overnight run that is active on the issue. The launcher runs the update a second time right before each lane starts, so a lane that starts hours after the launch still begins on main as it is then. Before launch, an unsettled clash keeps only that one lane from launching. At a lane's start, nothing stops the lane: it starts on the base it has, its result says it is still behind main and why, and verify's existing main merge brings main in before the pull request.

Settled clashes are reported, not asked about. The per-file lines go into the merge commit's message and into a small note in the worktree's git folder. At the end of design or document, the usage recorder prints them as `main: <file> — <how>` and deletes the note; in an overnight run they are added to the lane's result.

Two smaller changes support this. The step-end push now rebases with `--rebase-merges`, so the main merge commit survives when the remote issue branch moved ahead; a plain rebase would flatten it and copy main's commits onto the issue branch. The old fast-forward-only helper and its "merge by hand" note are removed.

Each slice is proven with tests on temporary git repositories: a remote main that moves ahead, a branch with its own commits, uncommitted changes, a stand-in conflict session that settles a clash, leaves markers, or edits another file, and the launcher dropping a lane or still starting it.

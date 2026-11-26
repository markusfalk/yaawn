Today only the launch inside `/yaawn-implement` updates the main copy (the checkout at `<project>/main`). After this change, every workflow step (refine, design, document, implement, verify) starts with one new script, `main-copy-sync.ts`. It runs before anything else: before the usage meter starts, before any code is read, before a worktree is opened, and before the issue is changed. When all is well, it prints nothing and the step goes on. When the update is not safe, it prints `FAIL <reason>` and the step stops without changing anything.

The script hands the work to the existing `syncMainCopy()` in the shared `lib/` folder, which learns a few new things. It always works on the main copy, even when the session runs in another folder. It stops when the project does not use the bare-repo layout, or when the main copy is on a branch other than the default branch. Its download from the remote (the fetch) can no longer wait for a password or ssh prompt, and it gives up after 2 minutes. Its stop messages no longer talk about "the launch", because every step now uses them.

```mermaid
flowchart TD
  S[Step starts] --> C{Bare-repo layout and on the default branch?}
  C -- no --> F[Stop: say what to fix]
  C -- yes --> K{Another step updating?}
  K -- yes --> W[Wait, up to 3 minutes] --> K
  K -- no --> G{Fetch the remote: how does main compare?}
  G -- "up to date or only local commits" --> GO[Step goes on, silently]
  G -- diverged --> F
  G -- "unreachable or no upstream" --> F
  G -- behind --> D{Uncommitted changes?}
  D -- yes --> F
  D -- no --> FF[Fast-forward the main copy] --> GO
```

Two steps can start at the same time. A lock file in the main copy's git folder makes sure only one of them updates at a time. The second step checks the lock about every half second and waits up to 3 minutes. A lock left behind by a step that crashed, or one older than 3 minutes, is taken over. The lock is built with Node's own file functions, because yaawn's scripts run without extra packages in other projects. The launch and its pre-flight check use the same lock.

`/yaawn-implement` now updates at its start too, before it asks questions or edits the issue. The launch still updates again later. That second update usually finds nothing to do, but it catches commits pushed while the questions were being answered.

Tests use real git repositories. They cover each case: behind and clean, up to date, only local commits, uncommitted changes, diverged, wrong branch, detached HEAD, no upstream, unreachable remote, and the wrong layout. Separate tests cover the lock (waiting, taking over a stale lock, giving up after the wait) and the script's output: silent on success, `FAIL` and exit code 1 on a stop.

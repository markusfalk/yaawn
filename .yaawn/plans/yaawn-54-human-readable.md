Think of the main copy as the master recipe book, and every issue worktree as a photocopy of that book you hand to a chef. Today, if the recipe book is out of date — someone else added new recipes upstream — the photocopies start from the stale version. This change makes the kitchen update the master book from the supplier before any photocopy is made.

## What changes

**`worktrees.ts`** gets new helpers that talk to git. `fetchMainCopy()` downloads the latest recipe updates from the remote (like checking the supplier's catalog). `syncMainCopy()` then slides the master book forward to include those updates — but only if it can do so cleanly, like a straight insertion with no torn pages. A pure helper, `classifyMainCopyState()`, reads git's report and sorts the situation into one of four buckets: behind (needs an update), up to date (nothing to do), ahead (the local book has extra recipes — that's fine, photocopies start from it), or diverged (both sides changed — a human must sort it out). Another helper, `parseAheadBehind()`, reads git's raw numbers and turns them into those buckets.

**`parallel.ts`** wires those helpers into the two commands that launch overnight runs. The `preflight` command now also fetches and reports how far behind the main copy is — "3 commits behind — the launch will bring it up to date" — and when there are uncommitted local edits, it lists them and asks "continue anyway?" before proceeding. The `run` command calls `syncMainCopy()` after all pre-flight checks pass but before any worktree is created. If the sync can't happen — the book has diverged, the supplier is unreachable, or local edits block the update — the run stops with a clear message and creates nothing.

**`worktrees.test.ts`** gets tests for the pure helpers — feeding them sample git output and checking the classification comes out right. No git commands are mocked; the tests only exercise the sorting and formatting logic.

All changes are mirrored to the published package under `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/`, and the website (`index.html`) is updated to mention the new sync step.

## How it fits together

```mermaid
flowchart TD
    A[Overnight run launched] --> B{Preflight or Run?}
    B -->|preflight| C[Fetch remote state]
    C --> D[Report ahead/behind counts]
    D --> E{Uncommitted changes?}
    E -->|yes| F[List them, ask to continue]
    E -->|no| G[Done]
    F --> G
    B -->|run| H{All checks pass?}
    H -->|no| I[Stop with FAIL]
    H -->|yes| J[Sync main copy: fetch + fast-forward]
    J --> K{Can sync?}
    K -->|up to date| L[Start lanes]
    K -->|behind, clean| M[Fast-forward main copy]
    M --> L
    K -->|ahead| L
    K -->|diverged / unreachable / blocked| N[Stop with FAIL, nothing created]
    L --> O[Create worktrees from synced HEAD]
```

The key idea: the main copy is updated once, up front, before any worktree branches from it. Every lane then starts from the same fresh state.

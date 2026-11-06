<!-- Who and Why. Talk about this during Refinement. -->

As a developer launching an overnight run, I want the main copy up to date before any issue worktree is created, so that no overnight run builds on a stale main copy — a stale start can waste the whole run and turn into conflicts when the pull request opens.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** the main copy is behind the remote
  - [ ] **When** I launch an overnight run — first time or relaunch
    - [ ] **then** the main copy is up to date before the first issue worktree is created
    - [ ] **then** every issue worktree starts from the latest state

- [ ] **Given** the main copy is already up to date
  - [ ] **When** I launch an overnight run
    - [ ] **then** the run starts without changing the main copy

- [ ] **Given** the main copy cannot be brought up to date — it has diverged from the remote, uncommitted changes stand in the way, or the remote is unreachable
  - [ ] **When** I launch an overnight run
    - [ ] **then** the launch stops before creating anything and tells me what to fix

- [ ] **Given** the main copy is ahead of the remote
  - [ ] **When** I launch an overnight run
    - [ ] **then** the issue worktrees start from it — it is the latest state

- [ ] **Given** I run the pre-flight checks for an overnight run
  - [ ] **When** the main copy is behind the remote
    - [ ] **then** the checks tell me how far behind it is and that the launch will bring it up to date

- [ ] **Given** the main copy has uncommitted changes
  - [ ] **When** I run the pre-flight checks
    - [ ] **then** the changes are listed, I am asked whether to continue, and they never end up inside an issue worktree

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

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

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision         | Choice                                                          | Rationale                                                                                                                              |
| --- | ---------------- | --------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                         | CLI orchestrator scripts; no feature-flag mechanism exists in the project; rollback means reverting the commit                         |
| 2   | Sync mechanism   | `git fetch` + `git merge --ff-only`                             | Explicit two-step makes diverged vs unreachable distinguishable in error messages                                                      |
| 3   | Domain access    | `worktrees.ts` public API for main-copy sync; `parallel.ts` for orchestration | Git plumbing lives in the worktree/layout module; launch orchestration lives in parallel.ts                                            |
| 4   | Sync placement   | `runMany` after `checkedLanes` passes, before `runPool` starts lanes | Preflight never syncs; sync happens once before any lane starts                                                                        |
| 5   | Uncommitted changes | Block sync only when behind; prompt in preflight only          | Uncommitted changes stand in the way of a fast-forward; if the main copy is current, they stay in the main copy and never enter worktrees |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `index.html`
- `styles.css`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

1. **[worktrees.ts]** Add main-copy state classification and sync functions to `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts` — pure parsing helpers (`parseAheadBehind` for `git rev-list --left-right --count HEAD...@{u}` output, `classifyMainCopyState` for behind/ahead/diverged/up-to-date/ahead states) plus git-calling wrappers (`fetchMainCopy`, `syncMainCopy`) that run `git fetch` then `git merge --ff-only` in the process cwd (the main copy); export a `MainCopyState` type
2. **[parallel.ts]** Integrate main-copy sync into the preflight path in `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` — add a `mainCopyFailures()` check next to `bareLayoutFailures()` in `checkedLanes()` that fetches and reports ahead/behind counts with an action message (e.g. "main copy is 3 commits behind — the launch will bring it up to date"); in `preflightMany()`, after `checkedLanes` returns, prompt "continue anyway? [y/N]" when uncommitted changes exist and wait for input
3. **[parallel.ts]** Integrate main-copy sync into the run path in `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` — in `runMany()`, after `checkedLanes()` passes and before `runPool()` starts lanes, call `syncMainCopy()`; on failure (diverged, unreachable, or uncommitted changes blocking when behind), print a `FAIL` line with the specific reason and exit non-zero before any worktree is created; update `printUncommittedChanges()` header text to reflect the new behavior
4. **[worktrees.test.ts]** Add pure-function tests to `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts` — test `parseAheadBehind` with fixture `rev-list` output strings, test `classifyMainCopyState` across all state combinations (behind, ahead, diverged, up-to-date), and test preflight message formatting
5. **[dual-copy]** Mirror all changes from steps 1–4 to `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/` (worktrees.ts, parallel.ts, worktrees.test.ts) — the AGENTS.md dual-copy rule requires both trees to stay in sync; verify with `diff -r`
6. **[website]** Update `index.html` to document that overnight runs sync the main copy before creating worktrees (the launch workflow now includes a main-copy update step); update `styles.css` if the new content needs styling changes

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

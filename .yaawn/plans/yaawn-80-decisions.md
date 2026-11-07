# Decisions: #80 — /yaawn-verify-executed-plan works from any worktree, like /yaawn-save-plan

## Decisions

- Persona: the story is written for the Developer who runs the plan pipeline — grounded in the repo's developer persona and existing yaawn stories, not a generic "user" (from issue)
- Goal: run `/yaawn-verify-executed-plan` from any worktree (the main copy or another issue's worktree) — matching save-plan, which already works from anywhere; the original ask named only the main copy (from issue)
- Benefit: the developer verifies from where they already work, the main copy where plan, grill, and save sessions run — the session switch itself is not the point (from issue)
- Acceptance criteria: four Given/When/Then criteria covering start from any worktree, checking the issue's own worktree, the no-worktree warning, and opening the pull request from any worktree — each an observable outcome a non-developer can verify (from issue)
- Edge cases: uncommitted changes in the issue's worktree are listed for the developer to decide on, and a verification already running stops the pre-flight — both keep working exactly as today (from issue)
- Value type: Efficiency — the change smoothens the developer's own workflow (from issue)
- Rollout strategy: Ship directly (no flag) — tooling change to yaawn's own workflow skills; no feature flag infrastructure exists in yaawn itself; rollback means reverting the commit or reinstalling the previous package version
- Domain boundaries: Keep the worktree resolution logic in `worktrees.ts` (yaawn-implement-plan's domain) — worktrees.ts already owns worktree layout and resolution; verify-executed-plan already imports from it; extend its public API rather than duplicating
- Seam exploration: n/a — ship directly uses no flag
- Domain exploration: n/a — facts gathered by direct reads in the main session (worktrees.ts, overnight.ts, pull-request.ts, save-plan.ts, targets.ts)
- Approach: chdir to the target worktree — resolve the issue's worktree path at preflight; process.chdir there for preflight, run, and finish; relative paths and git commands resolve to the issue's worktree
- Interface: Add resolved path to WorktreeCheck — change WorktreeCheck to {status: ok|warn, path, message}; path is the issue's worktree or main copy; no more fail from location mismatch
- Edge cases: Fail with a clear message — any unresolvable target (locked worktree, stale path, git failure) is a FAIL naming the problem; the developer fixes it and reruns
- Check later: Resolve the issue's worktree — resolve the issue's worktree (or main copy) the same way preflight does; read the summary from there
- Scope: Confirmed complete and minimal — every acceptance criterion is covered; nothing in the design is unneeded by the story
- Verification: Unit + integration tests — update classifyWorktree tests for the new path return; add tests that preflight/run/finish resolve and chdir; test finish uses the issue's branch
- Migration: n/a — tooling change, no data migration
- Security (A10): Fail closed when the target worktree can't be resolved — any unresolvable target is a FAIL naming the problem; the developer fixes it and reruns

## Open questions

## Decisions

- Key symbols: `WorktreeCheck`, `WorktreeLayout`, `classifyWorktree`, `checkWorktree` in `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`; `worktreeCheckPasses`, `preflight`, `run`, `finish` in `.agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts`; `currentBranch`, `defaultBranch`, `createPullRequest`, `openPullRequestUrl` in `.agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts` — verified by direct reads
- `checkWorktree` has exactly one caller: `worktreeCheckPasses` in overnight.ts (grep-verified); implement-plan uses `isPrototype`, `runsInOwnWorktree`, `worktreePath` from worktrees.ts but not `checkWorktree`

# Progress: #137 — Auto-commit metrics changes at the end of each workflow step

## Steps

- [x] Step 1 — metrics-commit.ts `commitMetricsChanges(worktree, step, issue?, mainCopyOf = mainCopy)` + hook in finishStep after appendIssueRunMetric (passes `() => context.mainCopy`) + e2e test in step-usage.test.ts (green)
  - red confirmed: step-usage.test.ts#commits the appended run line as a metrics-only commit in the issue worktree failed with HEAD message 'init' instead of the chore(yaawn) commit (no auto-commit yet)
  - 4th param `mainCopyOf` is the test seam; finishStep passes the context's main copy. Paths compared via realpath (macOS /var → /private/var).
  - Commit uses pathspec: `git commit -q -m … [-m refs #n] -- .yaawn/metrics` (--only semantics), and `diff --cached --quiet -- .yaawn/metrics`, so the human's already-staged non-metrics changes are never swept in (AC-2).
  - Main copy → silent return (no warning). Every other skip/failure → one line `metrics-commit: auto-commit skipped (<reason>)` via `gitErrorReason` (redacted first stderr line); never throws.
  - Security (A05): step must match /^[a-z]+$/, issue /^[1-9][0-9]{0,8}$/ before entering the message; git via execFileSync arg arrays (`gitUnattended`, GIT_TERMINAL_PROMPT=0).
  - Security (A06/A10): fails closed — if `git rev-parse --show-toplevel` of the worktree ≠ the worktree itself (folder nested in another repo), warn "not a worktree root" and never commit; if mainCopy() throws, warn and never commit.
  - On a failed commit the metrics files stay staged (deliberately no `git reset` rollback — it could unstage the human's own staged metrics).
  - Existing step-usage tests use non-git temp worktrees: they now print the skip warning to stderr (noise only; the toHaveBeenCalledTimes(2) test throws in append before the hook).
- [x] Step 2 — new metrics-commit.test.ts (9 tests, real temp git repos): no changes, main copy, rejecting commit-msg hook, index.lock race, no issue, ignored step markers, human's staged/unstaged/untracked changes, nested folder, invalid step; metrics-commit.ts unchanged
  - red confirmed: metrics-commit.test.ts#keeps the human's other changes, staged or not, out of the commit failed with draft.md swept into the commit when the helper was temporarily mutated to `git add -A` / commit without the metrics pathspec (step 1 already implemented the behaviour, so red came from a mutation run; helper restored byte-identical, the other 8 tests passed in that run)
  - Hook failure test uses a commit-msg hook, not an unset identity (unset identity is unreliable: global config/EMAIL env leak in). initRepo sets local core.hooksPath to the repo's own .git/hooks so a developer's global hooksPath never runs.
  - Failure warnings asserted as exactly one line `metrics-commit: auto-commit skipped (<reason>)` (A10: no stack trace); invalid step with an embedded trailer is rejected before reaching the message (A05).
- [x] Step 3 — exported `commitLaneMetrics(runs, mainCopyOf = mainCopy)` in parallel.ts (implement step, one commit per lane worktree), called in runMany after runPool (only when not stopping) and in the stop path after stopLane, before printSummary/process.exit; 3 tests in parallel.test.ts (green)
  - red confirmed: parallel.test.ts#commits each lane's run line as an implement commit in the lane's own worktree failed with HEAD message 'init' (commitLaneMetrics was a no-op stub)
  - Lanes whose worktree does not exist are filtered out with existsSync (quiet — recordRunMetric already reports them); commitMetricsChanges never throws, so one lane's failure can't block the others or process.exit (A10).
  - runMany commits only when `!shutdown.stopping`; the stop path owns the commit otherwise (covers lanes finished before the signal too), so there is no double commit.
  - The runMany/stop-path wiring is not tested directly (spawns lanes, signals); tests target the exported helper with real temp git repos.
- [x] Step 4 — `npm run sync:self` mirrored metrics-commit.ts/.test.ts, step-usage.ts/.test.ts, parallel.ts/.test.ts into .yaawn/skills/yaawn-implement-plan/scripts/; `diff -r` of the two scripts folders is identical and `findDrift` reports no drift
  - Before syncing, `findDrift` showed only this issue's six files plus the git-ignored Vitest cache (`scripts/node_modules/.vite`), so the full-payload sync overwrote nothing else; the cache was mirrored too (ignored by git, keeps `diff -r` clean).
  - Last step: all of AC-1 to AC-6 already have AC → tests lines; nothing added.
- [x] Fix 1 — Git display settings can silently suppress metrics commits — status pre-check in metrics-commit.ts now passes `--untracked-files=normal` (ignored step markers still hidden); regression test "commits a new metrics log even when the repo hides untracked files" in metrics-commit.test.ts; both mirrored into `.yaawn/`, `diff -r` clean
  - Security (A05/A10): git stays an argument array; the never-throw, fail-closed error path is unchanged.
- [x] Fix 2 — The step-usage test inherits the developer's global Git hooks — `initRepo` in step-usage.test.ts now sets local `core.hooksPath` to the repo's own `.git/hooks` before the initial commit, matching the other fixtures; mirrored into `.yaawn/`, `diff -r` clean
- [x] Fix 3 — Temporary-Git test plumbing is duplicated across suites — new shared `temp-git.fixture.ts` (`gitIn`, `initGitRepo(repo, seedFiles)`, `head`, `lastMessage`, `committedFiles`, `warnings`) replaces the copies in parallel/metrics-commit/step-usage tests; seed files stay per suite; mirrored into `.yaawn/`, `diff -r` clean
  - Security (A02/A05): `packages/workflow/package.json` `files` gains `!agents/**/*.fixture.ts` so the test-only fixture is never published to consumers; git stays an `execFileSync` argument array; hook/identity/signing isolation now lives in one place.

## AC → tests

- AC-1 ← step-usage.test.ts#commits the appended run line as a metrics-only commit in the issue worktree; parallel.test.ts#commits each lane's run line as an implement commit in the lane's own worktree
- AC-2 ← step-usage.test.ts#commits the appended run line as a metrics-only commit in the issue worktree; metrics-commit.test.ts#keeps the human's other changes, staged or not, out of the commit; metrics-commit.test.ts#never stages the git-ignored step markers
- AC-3 ← metrics-commit.test.ts#creates no commit and prints nothing when the metrics folder has no changes
- AC-4 ← metrics-commit.test.ts#never commits in the main copy and stays quiet about it; parallel.test.ts#never commits in the main copy
- AC-5 ← step-usage.test.ts#commits the appended run line as a metrics-only commit in the issue worktree; metrics-commit.test.ts#leaves both references out of the message when the run has no issue
- AC-6 ← metrics-commit.test.ts#warns once and never throws when a commit-msg hook rejects the commit; metrics-commit.test.ts#warns once and never throws when another run holds the index lock

## Manual checks (for the human, after the run)

- manual ui test — condition does not apply: this plan changes only workflow scripts, no UI changed; confirm.
- Risk found in step 1 (not in the plan, left unchanged): `fastForwardWorktree` in `packages/workflow/agents/lib/yaawn-worktrees.ts` only fast-forwards an issue worktree whose branch has "no commits of its own". Metrics commits from prepare/create now land on `yaawn/<issue>` before launch, so the pre-launch fast-forward will report "its branch has commits of its own" and the worktree stays on its base. Decide whether metrics-only commits should be exempt (follow-up).

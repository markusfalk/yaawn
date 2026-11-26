# Overnight runs that repair themselves: findings

Date: 2026-11-26
Method: analysis of the failed overnight run for #156 (launched together with #150 on 2026-11-25), plus a look at the repository (worktree update in `agents/lib/yaawn-worktrees.ts`, lane start in `skills/yaawn-implement/scripts/parallel.ts`, verify loop in `scripts/verify-stage.ts`, fix-session prompt in `assets/verify-fix-prompt.md`) and the run metrics under `.yaawn/metrics/runs/`.
Status: findings only. Nothing has been built yet. Next step: `/yaawn-refine` into one bug (merge main at lane start) and one story (verify stage keeps fixing).

## Goal

An overnight run should finish the work. Too often the human comes back in the morning to a failed lane that has a correct diagnosis but no fix, and has to repair it by hand and launch again — which costs a whole night. The run should repair what it can, stop only on causes that are really out of its reach, and name the exact human action when it does stop.

## The incident: #156

- #150 passed all stages. #156 passed implement, summarize, review, and fix, then failed in verify: `npm test` (command 4 of 5), 1 of 2130 tests failed.
- The failing test: `metrics-commit.test.ts` › "warns once and never throws when another run holds the index lock". It expects git's English `fatal: … index.lock`; git on this machine runs in German and printed `Schwerwiegend: Konnte '…/index.lock' nicht erstellen`.
- The fix session `verify-fix-1` judged the cause `foreign` (correct: #156 never touched that test), changed no code as its prompt demands, and even named the fix (`LC_ALL=C`) as a follow-up for the human.
- That fix was **already on main**: `metrics-commit.test.ts:111–112` sets `vi.stubEnv("LC_ALL", "C")`. #150's worktree had it and passed. #156's worktree did not, because it was never brought up to date with main.
- The launch printed the reason: `#156: worktree not brought up to date — its branch has commits of its own — it stays on its base; merge the main copy into it by hand if it needs newer commits`.
- The reporting step of `/yaawn-implement` (step 6) is read-only by design ("never start, stop, or relaunch the run, never edit the issue or the plan"), so the session that reported the result did not merge main either — it asked. The fix was a one-line `git merge` plus a relaunch.

## Facts established

### Cause 1 — lane worktrees no longer get main's newer commits (bug)

- `fastForwardWorktree` in `agents/lib/yaawn-worktrees.ts` brings a lane's worktree up to date only by `git merge --ff-only`, and only when the branch has **no commits of its own** and no uncommitted changes outside `.yaawn/plans` and `.yaawn/metrics`. Otherwise the worktree stays on its base and `parallel.ts` (`bringWorktreeUpToDate`) logs a note; it is never fatal.
- The rule rests on an assumption written in its comment: planning files and metrics "are the only changes a worktree has before its lane implements anything".
- #151 ("automatically commit and push issue work", merged 2026-11-25 as PR #157) broke that assumption: the planning steps now **commit** to the issue branch. #156's branch had four such commits before the run — `chore(yaawn): design step for #156`, `record value class outcome`, `document step`, `record implement usage`.
- So since #151 every planned issue has commits of its own, and **no lane is brought up to date with main any more**. Every lane runs on the main of the day its planning started.
- A narrower exception ("commits that only touch planning paths don't count") would not have been enough: the design-step commit also changed `.yaawn/yaawn-project-glossary.md`.

### Cause 2 — a `foreign` verdict ends the verify stage

- `assets/verify-fix-prompt.md`: "On `foreign`, stop here: change no code". `foreign` covers "a broken tool or environment, a flaky external service, or code the issue never touched that already failed before it".
- `verifyWithFixes` in `scripts/verify-stage.ts` fails the target as soon as a fix session returns `foreign`. A tool error (cannot start, exit 126/127) is `foreign` without a session (`stopBeforeFix`).
- The budget is a fixed count: `verifyFixBudget = 3` sessions per lane run, whether or not each session made progress.
- Result: a failure that is outside the issue but inside the repo — fixable in a few lines, or already fixed on main — ends the lane exactly like a missing tool or an expired login.

### Cause 3 — failures can't be measured from the metrics

- The run-metrics lines record `state` (`done`, `failed`, `stopped`) and `stage` for stopped lanes, but not **why** a lane failed. Across the logs: 103 `done`, 1 `failed`, 4 `stopped` lane lines — the failures the human remembers are not visible there.
- Commit `4779ee6` ("chore: add metrics", 2026-11-25) left unresolved stash conflict markers (`<<<<<<< Updated upstream` … `>>>>>>> Stashed changes`) in 35 of the `.yaawn/metrics/runs/*.jsonl` files, so those lines don't parse and the counts above are not reliable. (A separate cleanup task is proposed.)

## Proposed changes

### 1. Merge main at lane start (bug)

- Replace the fast-forward-only rule with a real `git merge` of the main copy's HEAD whenever the worktree has no uncommitted changes outside `.yaawn/plans` and `.yaawn/metrics` — commits of its own no longer block it.
- On a merge conflict: abort the merge and run a short agent session that resolves it (same guardrails as the fix sessions); fail the lane with the reason only if that session cannot.
- This alone would have made #156 pass.

### 2. `foreign` becomes a series of fallbacks, not a stop (story)

- **The branch is behind main** → merge main, rerun from command 1. (Covers a stale base even if change 1 is skipped or main moved during planning.)
- **The cause is in the repo but outside the issue** (a test, a script, config) → fix it anyway, recorded as `foreign-fixed` in the progress log's `## Verification fixes` and in the lane result, so the pull request review sees the out-of-scope change.
- **The cause is outside the repo** (missing tool, expired login, network, disk) → only these stop the lane.

### 3. Progress-based fix budget (story)

- Keep fixing while each session makes progress: fewer failing tests, or a later command failing than before.
- Stop after 2 sessions in a row without progress.
- A hard cap (around 10 sessions) stays as a cost guard. A truly unlimited loop is not recommended: a test that can't pass because the plan is wrong would burn tokens all night.

### 4. Every remaining failure names the human action (story)

- A lane that still fails ends with one line in its result saying exactly what the human must do — e.g. `run \`codex login\``, `install <tool>`, `merge main into the branch`.
- Other fail-closed points get one retry in a fresh session before failing: an implement session that checks no step, a missing or malformed review chunk report.

### 5. Record the failure cause in the run metrics (story)

- Add the failing stage and cause (`own`, `foreign`, `foreign-fixed`, `tool-error`, `budget`, `no-progress`) to the lane's metrics line, so `npx @yaawn/workflow metrics` can show which failures happen most and whether changes 1–4 reduce them.

## Open questions for grilling

- Merge or rebase at lane start? A merge keeps pushed branches safe to update; a rebase rewrites history that #151 may already have pushed.
- Merge the main copy's HEAD only, or fetch `origin/main` first?
- Conflict-resolution session: its own stage in the result table and metrics, or part of `started`?
- `foreign-fixed` changes: in the issue's pull request, or a separate branch/PR? In the same PR they widen the diff past the plan's `### Files to Change`.
- Two parallel lanes fixing the same foreign failure will conflict when merged. Accept that (the second merge is trivial), or detect it?
- How is "progress" measured for commands that are not test runners (lint, build, type check)?
- Does the reporting step of `/yaawn-implement` stay read-only, or may it apply a clear mechanical fix (like merging main) and relaunch?

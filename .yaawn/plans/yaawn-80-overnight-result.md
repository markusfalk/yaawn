--- summary

#80 done
# Summary: #80 — /yaawn-verify-executed-plan works from any worktree

Think of a courier who used to deliver only if you met them at one depot. Now the courier looks up where the package lives and goes there.

A worktree is a separate checkout of the repo, one per issue. Before, `/yaawn-verify-executed-plan` refused to run unless you started it inside the issue's worktree. Now it finds the right place on its own and moves there.

## What changed

- `checkWorktree` in `worktrees.ts` now returns `{status, path, message}`.
  - `ok`: the issue has its own worktree. The path points to it.
  - `warn`: the issue has no worktree. The path points to the main copy.
  - `fail`: the target cannot be found. Examples: the worktree is locked or stale, the main copy is missing, or git reports an error. The message names the problem.
- `worktreeCheckPasses` in `overnight.ts` prints the message and moves (`process.chdir`) into that path. Preflight, run, and finish all do this first.
- `run` now moves before it touches the summary, the suites, or the logs. So every file lands in the issue's worktree.
- `.yaawn/plans` used to be created in the folder you started from. It is now created after the move.
- Tests: `worktrees.test.ts` covers the new return values. A new `overnight.test.ts` checks the move and the preflight failure message.
- `SKILL.md` explains the new behaviour. `index.html` has a new bullet in the Verify stage.
- All skill files are copied to `packages/workflow/agents/skills/`. The two copies are identical.

## Manual checks for you

- Manual UI test (Definition of Done): open `index.html` and look at the new bullet in the Verify stage.
- Run the tests. Root `npm test` finds tests only under `packages/workflow`, so `overnight.test.ts` runs from the copy there.
- Run `/yaawn-verify-executed-plan` from the main copy and from another issue's worktree. Check that it moves to the right worktree. Check that finish opens the PR for the issue's branch.
### Review

# Review: #80

## Verdict

blocking: 0

The working-tree changes implement the `yaawn-80-llm-plan.md` scope and design decisions across both `.agents` and mirrored `packages/workflow/agents` files, including the new overnight tests and the website bullet update. I reviewed the full tracked diff plus both untracked test files and found no blocking or non-blocking issues against the implementation-plan, clean-code/instruction, and OWASP-security axes.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-80-yaawn-verify-executed-plan-works-from-an

branch: yaawn/80

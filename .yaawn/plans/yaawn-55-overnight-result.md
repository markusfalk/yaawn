--- summary

#55 done
# Summary: #55 — Save plan finds the plan file's worktree by itself

Think of a mail carrier who used to check only the mailbox right next to them. Now they know which other mailboxes to check, and in what order.

## What was done

- **The search.** `save-plan.ts` is the script that saves a plan to the GitHub issue. It now looks for the plan file in three places, in order. A worktree is a separate checkout of the project in its own folder.
  1. The worktree you are in.
  2. The issue's own worktree, the one on branch `yaawn/<issue>`.
  3. The main copy.
- **When things go wrong.**
  - Several worktrees have the plan, and you are in none of them: the script stops and lists them. It never picks one by itself.
  - No worktree has the plan: it tells you to run `/yaawn-create-plan` first.
  - Git does not answer: it looks only in the current folder, like before.
- **Guessing the issue.** A new `find [issue]` command finds the issue number when you leave it out. It checks the same places.
- **Where files go.** The plain-language summary is saved next to the plan file. The before/after copies of the issue text stay in the worktree you are in.
- **Shared helper.** `worktrees.ts` lists the project's worktrees. It now also lets other scripts use `currentToplevel`, `listPorcelain` and `defaultBranches`.
- **Safety.** Issue numbers must be positive whole numbers, so input like `../` is turned away. Plan file names are checked against the expected pattern. Git is called without a shell.
- **Docs and tests.** `SKILL.md` describes the new search. The new `save-plan.test.ts` covers all six search cases and the issue guessing, using fake data instead of real git.
- **Package copy.** Every changed file is copied unchanged to `packages/agent-skills/agents/skills/`.
- **Changed behavior.** The script now runs only when you start it directly, not when another file imports it. This lets the tests import it.

## Manual checks for you

- **manual ui test**: this change probably does not need it. It changes only a command-line script and `SKILL.md`, with no UI. Please confirm.
- **End-to-end test:** run save-plan from a different worktree than the one holding `.yaawn/plans/yaawn-<issue>-plan.md`. Check that it finds the plan, writes the summary next to it, and keeps the temporary files in your current worktree.
- **Not checked yet:** no tests, builds or lint ran. Run `/yaawn-verify-executed-plan`.
### Review

# Review: #55

## Verdict

blocking: 1

The worktree-aware plan lookup and mirrored file updates are mostly aligned with the plan, but one required behavior from the LLM plan is not implemented correctly in issue inference. Review coverage is complete for all changed and untracked files outside `.yaawn/plans/`.

## Findings

### 1. Issue inference can silently choose the wrong issue when multiple candidate worktrees contain plan files

- **Severity:** blocking
- **Location:** `.agents/skills/yaawn-save-plan/scripts/save-plan.ts:170`
- **What is wrong:** This violates the **implementation plan axis** (LLM Plan step 4: scan candidate worktrees and if several matches exist, ask which issue). In `inferIssue`, `plans` is restricted to the current worktree whenever `local.length > 0`, so plan files in other candidate worktrees are ignored. That can silently pick one issue instead of returning the required “several matches” prompt.
- **Suggested change:** In `.agents/skills/yaawn-save-plan/scripts/save-plan.ts`, change `inferIssue` to collect plan matches from **all** candidate worktrees before deciding: return the issue only when exactly one unique issue exists globally, return the “several plan files found” error when more than one exists, and keep the “none found” error otherwise. Apply the identical change in `packages/agent-skills/agents/skills/yaawn-save-plan/scripts/save-plan.ts`.
- **Action:** fixed — `inferIssue` now scans all candidate worktrees together and asks when several issues are found, `.agents/skills/yaawn-save-plan/scripts/save-plan.ts` (plus test and SKILL.md inference sentence, mirrored under `packages/agent-skills/`)

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-55-save-plan-finds-the-plan-file-s-worktree

branch: yaawn/55

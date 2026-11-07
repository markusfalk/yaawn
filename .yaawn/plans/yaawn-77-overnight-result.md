--- summary

#77 done
# Summary: #77 — Overnight run does not detect leftover agent sessions

## What changed, in plain words

Think of a shared workshop with several workbenches. Before yaawn opens the benches (the parallel lanes), a bouncer now checks if someone from an earlier session is still sitting at one of them.

- "Someone still sitting there" means a running `copilot`, `claude`, or `vibe` program whose working folder is inside a lane's worktree. A worktree is a separate checkout of the repo where one lane does its work.
- If the bouncer finds anyone, it lists them: process number (PID), which agent, which folder, which worktree.
- Then it asks you: stop them, or refuse to start. Anything other than "stop" means refuse.
- With no terminal to ask, it refuses to start. It never kills anything on its own.
- "Stop them" sends a polite stop signal (SIGTERM) to the agent and everything it started. It waits up to 5 seconds. If anyone is still there, it says who and refuses to start.
- If it cannot read a process's folder, it lists it anyway. When in doubt, it asks instead of staying quiet.

## Where

- `agent.ts` — shares the list of agent names.
- `processes.ts` — finds leftovers (`findLeftoverAgentSessions`) and stops a process group (`killProcessGroupByPid`).
- `parallel.ts` — runs the check inside `checkedLanes`, used by both `preflight` and `run`.
- `processes.test.ts` — new unit tests.
- All four files are mirrored in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/`. The two copies are identical.

## One choice made during the run

The check runs last, after every other pre-flight check passed and printed. The plan said "before printing". Running it last means sessions of another active run, whose lanes already fail, are never offered for stopping.

## Something odd happened during the run

Funny enough, this run hit the very bug it fixes. An old `copilot` session from an earlier #77 run was still working in the same worktree. Both sessions edited the same files at once. The old session's version was kept, the duplicate code was removed, and the two copies were checked again: identical. Printed folder names now have control characters replaced, so a weird folder name cannot mess up your terminal.

## Manual checks for you

- manual ui test (from Definition of Done) — no web UI changed. Try the terminal prompt: start a parallel run while a `copilot`/`claude`/`vibe` process sits inside a lane worktree. Check the list, both choices ("stop them", "refuse to start"), and the refusal with no terminal.
- Confirm you are fine with the check running after the other pre-flight checks, not before printing.
- Tests, build, and lint were not run. Run `/yaawn-verify-executed-plan`.
- Look over `git diff` for stray duplicate code left by the two sessions editing at once.
### Review

# Review: #77

## Verdict

blocking: 1

The working-tree changes implement most of the planned leftover-session detection flow and keep the dual-copy files in sync, but one plan-step ordering requirement is not met. Review is complete for all changes outside `.yaawn/plans/`.

## Findings

### 1. Leftover-session check is placed after preflight printing

- **Severity:** blocking
- **Location:** `.agents/skills/yaawn-implement-plan/scripts/parallel.ts:801-811`
- **What is wrong:** **Implementation plan axis** — the LLM Plan step 3 requires the leftover-session scan in `checkedLanes` **after resolving lanes and before printing results**. The current code prints lane/preflight output first and only then runs `leftoverSessionsCleared`, which deviates from the specified step order.
- **Suggested change:** In `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` (and mirrored `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`), move the `leftoverSessionsCleared(lanes)` call to immediately after lane resolution (and before `printLanes(...)` / other preflight printing), while preserving the existing fail-closed behavior.
- **Action:** fixed — leftover scan/prompt moved before `printLanes` in `checkedLanes` (runs only when the other checks pass; refusal still returns null), `parallel.ts` in both copies

### 2. One test case asserts two separate outcomes

- **Severity:** non-blocking
- **Location:** `.agents/skills/yaawn-implement-plan/scripts/processes.test.ts:120-124`
- **What is wrong:** **Clean-code axis** — this test checks both "throws invalid pid" and "does not call process.kill" in one case, which goes against the project’s clean-test guidance ("one assert / one concept per test") from `yaawn-clean-code.typescript.instructions.md` and `unit-tests.md`.
- **Suggested change:** In `.agents/skills/yaawn-implement-plan/scripts/processes.test.ts` (and mirrored `packages/workflow/agents/skills/yaawn-implement-plan/scripts/processes.test.ts`), split this into two focused tests: one for the thrown error and one for the side-effect assertion.

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-77-overnight-run-does-not-detect-leftover-a

branch: yaawn/77

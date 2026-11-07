--- summary

#60 done
# Summary: #60 — launching session never posts the overnight result unasked

## What was wrong

Think of a parent waiting for a pizza. They went to sleep and hoped the doorbell would wake them. Sometimes the bell never rang. So nobody said the pizza had arrived.

Here, the "parent" is the agent that starts the overnight run. It ended its turn and hoped the harness (the program hosting the agent, like Copilot CLI) would wake it when the run finished. That wake-up is not guaranteed. Also, a leftover open connection could keep the run's process alive, so the "finished" signal might never fire.

## What changed

- **The run now quits on purpose.** After `run` and `lane` have printed and written their result, `overnight.ts` waits for its output to flush, then exits with code 0 or 1. Stopping it with a signal still exits with 143.
- **New `wait` command.** `overnight.ts wait <args>` takes the same arguments as `run`. It looks at the process list (via `ps`, started without a shell) for a matching `overnight.ts run`. It checks every 10 seconds. It returns after at most 9 minutes:
  - exit 0 = the run ended
  - exit 2 = still running
  - exit 1 = error (an error is never mistaken for "ended")
  
  At the end of each call it prints one line per lane, e.g. `#57 — stage implement, 3/7 steps done`.
- **The agent now stays up and checks.** `SKILL.md` §5 tells the agent to keep calling `wait`, post each progress line, and answer the human in between. After 3 errors in a row, it stops waiting and checks the run the same way as when you ask about it later. §6 now posts the final result when `wait` returns exit 0.
- **Tests.** `wait.test.ts` covers process matching, the three exit codes, the progress lines, and rejecting bad input.
- **Package copy.** All four files are mirrored under `packages/agent-skills/agents/skills/yaawn-implement-plan/`. The two copies match.

## Files

- `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/scripts/wait.ts` (new)
- `.agents/skills/yaawn-implement-plan/scripts/wait.test.ts` (new)
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- the same four files under `packages/agent-skills/agents/skills/yaawn-implement-plan/`

Nothing was tested, built, or linted. That is for `/yaawn-verify-executed-plan`.

## Manual checks for you

- **Manual UI test (Definition of Done):** no UI changed (only a CLI script and skill docs). Confirm that this check does not apply.
- **Copilot CLI:** do a one-issue launch with a stub or real agent. Confirm that progress lines appear while the agent waits. Confirm that the final result appears without you asking when the run ends. Claude Code and Vibe are covered only by the design and the unit tests.
- **`wait --ready`:** it only lists lanes whose result file says "running" when `wait` starts. Queued lanes are left out. A result file left over from an earlier run can wrongly show `ended` or `stopped in <stage>`. Confirm that this is acceptable.
### Review

# Review: #60

## Verdict

blocking: 0

The working-tree changes align with the #60 implementation plan (including mirrored package updates), follow the applicable clean-code/instruction rules for the changed TypeScript files, and include the planned security controls (notably injection-safe process listing and fail-closed error handling for wait-state detection).

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-60-bug-launching-session-never-posts-the-ov

branch: yaawn/60

--- summary

#51 done
# Summary: #51 — overnight run looks finished while still running, and a stopped run leaves no trace

Think of the overnight run as a foreman with a crew. The **parent** (`overnight.ts run`) is the foreman. It hires one worker per issue, called a **lane**. Each lane uses tools one after another: the agent **sessions** for implement, review, and fix.

Before this change, the foreman only said "started" and "finished". If the job was cut short, nothing got written down.

## What changed

1. **Workers call out their stage.** Before each session, a lane prints one fixed line: `yaawn-stage: <issue> implement|review|fix`. The parent only accepts that exact line, and only for that lane's issue. Session output never reaches this stream, so a session can't fake the line. The terminal now shows `started → implement → review → fix → done | failed | stopped`.
2. **The result file is a live whiteboard.** `.yaawn/plans/yaawn-<issue>-overnight-result.md` says `#<issue> running — stage <stage>` while work goes on. On Ctrl+C, a closed terminal (SIGHUP), or SIGTERM, the parent writes `#<issue> stopped in <stage>` right away. It then prints the summary and exits with code 143. The `run result:` line now counts stopped lanes too, e.g. `run result: 1 done, 0 failed, 1 stopped (#51 in review)`.
3. **Nothing is left running.** Each session gets its own **process group**, a bundle of the session plus everything it started. The whole bundle is cleared when the session ends. The 5-second output timer that could linger is now cancelled. If the parent dies, the lane notices that its input pipe (stdin) has closed. It then stops its session and exits.
4. **The skill text explains the new endings.** `SKILL.md` now covers done, failed, and stopped results. A leftover `running` after the process is gone means the run was killed hard in that stage.

The new helpers live in `stages.ts` and `processes.ts`, with unit tests. Every file is copied to the package mirror under `packages/agent-skills/`.

One choice made without asking: lanes still waiting in the queue when you stop the run also get `stopped in started`. That way every lane leaves a trace.

## Manual checks for you

- manual ui test: this probably does not apply, because no website UI changed, only the orchestrator's terminal output. Please confirm.
- From a launching agent session that stays open: a full run posts the result unasked.
- Ctrl+C posts `stopped in <stage>` unasked.
- Closing the run's terminal posts `stopped in <stage>` unasked.
- The terminal shows `implement`, `review`, and `fix` lines per lane.
- No agent session process remains after a stop (`pgrep`).
- Record the outcome of these checks as the answer to Open Question 1.
- Confirm that queued lanes which never started get `stopped in started` on a stop.
- Run vitest and the type check. `stages.test.ts` and `processes.test.ts` were written but never run. `/yaawn-verify-executed-plan` does this.
### Review

# Review: #51

## Verdict

blocking: 0

The working-tree changes match the implementation plan scope and design decisions, including stage markers, live/stopped lane results, signal handling, process-group cleanup, and mirrored package updates. I reviewed all tracked diffs plus all untracked files outside `.yaawn/plans/`, and found no blocking or non-blocking issues against the requested clean-code and OWASP axes.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-51-bug-overnight-yaawn-implement-plan-run-l

branch: yaawn/51

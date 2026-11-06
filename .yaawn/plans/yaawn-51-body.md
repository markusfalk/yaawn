## Summary

The agent session that launched an overnight `/yaawn-implement-plan` run is not told when the run ends. While the run is in its review or fix stage, nothing shows that it is still going, so it looks finished.

## Steps to reproduce

1. In the main copy, start an agent session and run `/yaawn-implement-plan` on one issue with a saved plan — or on several issues, or with `--ready`.
2. Wait for the start message. The agent ends its turn and waits for the run. Keep that session open.
3. Let the run end in any way: every issue done, a stage failing, or the run stopped with Ctrl+C or by closing its terminal.

## What is the current behavior?

- The launching session is not told that the run ended. No message appears until the developer asks.
- Until the run ends, the terminal shows only that each issue's lane started. A run whose steps are all checked off looks finished while its review or fix stage is still running.

## What is the expected behavior?

- Whenever the run ends, whatever ended it, the launching session is told and the agent posts the result without being asked. The result says how the run ended: done, failed, or stopped, and if stopped, in which stage.
- This holds for every run: a single issue, several issues, or `--ready`.
- The developer does not open another agent session: the launching session stays open and receives the result.
- Until the run ends, its terminal shows which stage each issue is in: implement, review, or fix.
- Out of scope: closing the launching session itself, because a closed session can't be told anything.

## Relevant logs and/or screenshots

Timeline of the #47 run (2026-10-20, local time):

- 19:40:24 — run launched from the main copy
- 19:48 — summary written; every progress step checked off
- 19:50:41 — review reported 2 blocking findings
- 19:50:46 — fix stage started
- 19:51:57 — launching session closed; the fix stage was cut off
- No result was written in either copy, and the developer took the run as finished.

Note: the launching session closed at 19:51:57, before the run ended, so this timeline shows the stage gap, not the missing notice. See #36 for runs that ended without the launching session being told.

## Environment

- System: any coding agent
- App-Version: any
- OS: any
- Browser: n/a
- Browser-Version: n/a
- Screen Resolution: n/a

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of the overnight run as a foreman with a crew. The foreman is the **parent** process (`overnight.ts run`). It hires one worker per issue, the **lane** (`overnight.ts lane <issue>`). Each worker uses tools one after another: the agent **sessions** for implement, review, and fix.

Today the foreman only says "started" and "finished". When the job is cut short, nobody writes anything down. The fix changes four things.

**1. Workers call out their stage.** Before each session, the lane prints one fixed line: `yaawn-stage: <issue> implement|review|fix`. The parent listens for that exact line from its own lane only. It prints the stage in the terminal and writes it into the lane's result file. A session can't fake the line, because session output never reaches that stream.

**2. The result file is always current.** The result file (`.yaawn/plans/yaawn-<issue>-overnight-result.md`) works like a whiteboard. It says `running — stage review` while the work goes on. When the run is stopped (Ctrl+C, terminal closed, killed), the parent writes `stopped in review` and prints the summary before it exits. If it is killed so hard it can't react, the whiteboard still shows the last stage.

**3. Nothing is left running.** Each session gets its own process group, a bundle of the session and everything it started. The bundle is cleared as a whole, so stray helpers can't keep the run "open" and delay the end notice. A forgotten 5-second timer is also cancelled. If the parent dies, each lane notices (its input pipe closes) and stops its session.

**4. The skill text explains the new endings.** `SKILL.md` tells the agent how to report done, failed, and stopped runs. A leftover `running` after the process is gone means the run was killed in that stage.

```mermaid
flowchart LR
  A[Agent session] -->|launches| P[Parent: overnight.ts run]
  P -->|stdin pipe| L[Lane per issue]
  L -->|own process group| S[Sessions: implement → review → fix]
  L -->|stage line| P
  P -->|live result file| R[(yaawn-issue-overnight-result.md)]
  P -->|exits promptly| A
```

The new helpers live in two small modules with unit tests (`stages.ts`, `processes.ts`). Every change is copied to the package mirror. No feature flag: rolling back means reverting the change.

### Open Questions

| #   | Questions                                                                                                                                                                                         | Owner        | Answer |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------ | ------ |
| 1   | Once the orchestrator exits promptly on every path, does the launching session receive the harness notice and post the result unasked (manual check; the #36 root cause was never proven)?       | @markusfalk  | Yes. |
| 2   | Has a follow-up issue been opened for `/yaawn-verify-executed-plan`'s identical run-end notice and SIGHUP gap?                                                                                    | @markusfalk  | Yes, opened #52. |

### Design Decisions

| #   | Decision               | Choice                                                                                                                                                                      | Rationale                                                                                                                         |
| --- | ---------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy       | `Ship directly (no flag)`                                                                                                                                                   | Orchestrator tooling for an unattended run; the project has no feature-flag mechanism; rollback is a revert                      |
| 2   | Scope / domain         | implement-plan orchestrator (`parallel.ts` parent, `overnight.ts` lane/session) and its `SKILL.md` contract only                                                            | The issue scopes `/yaawn-implement-plan`; verify-executed-plan goes to a follow-up issue                                          |
| 3   | Run-end visibility     | Exit promptly on every path: sessions in their own process group, killed as a group; losing drain timer aborted; SIGHUP handled like SIGINT/SIGTERM                         | The harness notice fires on process exit, which today is delayed by orphans and timers or skipped on terminal close              |
| 4   | Stage display          | Lane child prints `yaawn-stage: <issue> <implement\|review\|fix>`; the parent accepts only an exact match with the lane's issue and logs `<ISO> #<issue> <stage>`         | Session output never reaches the lane's stdout, so a session cannot spoof a marker                                               |
| 5   | Terminal sequence      | started → implement → review → fix (only if blocking > 0) → done \| failed \| stopped                                                                                       | Shows which stage each issue is in until the run ends                                                                            |
| 6   | Stopped result         | Live result file `#<issue> running — stage <stage>` written at lane start and every stage; on a signal → `#<issue> stopped in <stage>`                                     | Every end, even SIGKILL, leaves a result naming the last stage                                                                   |
| 7   | run result line        | Adds `N stopped (#x in <stage>)`, e.g. `run result: 1 done, 0 failed, 1 stopped (#51 in review)`; `all N lanes done` unchanged                                             | The result says how the run ended and in which stage                                                                             |
| 8   | Parent stop handler    | SIGINT/SIGTERM/SIGHUP: SIGTERM every lane child, write stopped results synchronously, print summary, exit 143 — no waiting                                                  | The terminal may be closing; files must be on disk first                                                                         |
| 9   | Orphaned sessions      | Parent spawns each lane child with a stdin pipe; when it closes, the lane child kills its session process group and exits 143; the lane writes no main-copy result         | No session outlives a hard-killed parent; the parent owns results                                                                |
| 10  | SKILL.md step 6        | After exit, a result still saying `running` means killed hard in that stage; on a later question pgrep stays first and an active run reports its live stage                | The agent always knows how and where the run ended                                                                               |
| 11  | Testability            | Pure helpers in new `stages.ts`; process helpers (`drainOutput`, `killProcessGroup`) in new `processes.ts`, shared by both orchestrators                                    | Removes the duplicated `drainOutput` and lets vitest cover them without importing the CLI modules                                |
| 12  | Verification           | vitest unit tests + manual end-to-end checks                                                                                                                                | Signal and harness behaviour cannot be unit-tested reliably                                                                       |
| 13  | Website                | n/a                                                                                                                                                                         | `index.html` describes the skill structure, not terminal output or stop behaviour                                                |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/stages.ts`
- `.agents/skills/yaawn-implement-plan/scripts/stages.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/processes.ts`
- `.agents/skills/yaawn-implement-plan/scripts/processes.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/stages.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/stages.test.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/processes.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/processes.test.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/SKILL.md`

### LLM Plan

1. **[implement-plan orchestrator]** Write failing tests first in `.agents/skills/yaawn-implement-plan/scripts/stages.test.ts`. Cover: the stage marker format (`yaawn-stage: <issue> <implement|review|fix>`); marker parsing, which accepts only an exact match with the expected issue number and rejects other issues, extra text, and unknown stages; the live result text `#<issue> running — stage <stage>`; the stopped result `#<issue> stopped in <stage>`; and the run result line — `all N lanes done` unchanged, and `run result: X done, Y failed (#..), Z stopped (#<issue> in <stage>)` when lanes stopped. Then implement the pure helpers in `.agents/skills/yaawn-implement-plan/scripts/stages.ts`.
2. **[implement-plan orchestrator]** Write failing tests in `.agents/skills/yaawn-implement-plan/scripts/processes.test.ts` (no timer left pending after streams close; process-group kill ignores ESRCH and rethrows other errors). Then create `.agents/skills/yaawn-implement-plan/scripts/processes.ts` with:
   - `drainOutput`, where the losing `node:timers/promises` delay is aborted through an `AbortController` signal.
   - `killProcessGroup(child, signal)` using `process.kill(-pid, signal)`.

   Replace the duplicated `drainOutput` in `overnight.ts` and `parallel.ts` with this module.
3. **[implement-plan orchestrator]** In `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`:
   - Spawn every agent session with `detached: true` (`startSession`) and call `killProcessGroup` after each session exits, which cleans up leftover grandchildren.
   - Print the stage marker from `stages.ts` before the implement, review, and fix sessions in `runTarget`.
   - Extend `stopSessionOnSignal` to SIGHUP, and also trigger it when stdin ends (the parent died). It kills the session's process group and exits 143. The lane writes no main-copy result.
4. **[implement-plan orchestrator]** In `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`:
   - Spawn lane children with a stdin pipe (`startLaneProcess`).
   - Add a stage line reader next to `keepTail` that parses markers with the `stages.ts` parser for the lane's own issue. It updates `run.stage`, logs `<ISO> #<issue> <stage>` via `logState`, and rewrites the live result through `saveLaneResult`.
   - Write the live result when the lane starts in `runLane`. `finishLane` replaces it on done or failed, as today.
   - Extend `LaneState` with `stopped` and the stages.
   - Use the `stages.ts` run result line in `runResultLine`.
5. **[implement-plan orchestrator]** Replace `stopChildrenOnSignal` in `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` with a stop handler for SIGINT, SIGTERM, and SIGHUP. It must:
   - Send SIGTERM to every lane child.
   - Write `#<issue> stopped in <stage>` synchronously for each unfinished lane (worktree and branch lines, last output lines).
   - Print `--- summary` with the run result line.
   - Exit 143 without waiting for children.

   Lanes already done or failed keep their result.
6. **[implement-plan contract]** Update `.agents/skills/yaawn-implement-plan/SKILL.md`:
   - Line 19: the terminal shows started → implement → review → fix → done/failed/stopped, and Ctrl+C or closing the terminal writes a stopped result naming the stage.
   - Step 4 gotcha on closing the editor or terminal: the run stops and records its stage.
   - The start message's Stop line: every lane stops and its result says in which stage.
   - Step 6: post the result for done, failed, and stopped lanes. After the process exits, a result that still says `running — stage X` means the run was killed hard in stage X; say so, and that launching again resumes it. A missing result file keeps today's wording. On a later question, pgrep stays first, and an active run reports each lane's live stage from its result file instead of refusing to show it.
7. **[implement-plan orchestrator]** Apply every change identically to the package mirror: `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/stages.ts`, `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/stages.test.ts`, `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/processes.ts`, `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/processes.test.ts`, `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/overnight.ts`, `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/parallel.ts`, and `packages/agent-skills/agents/skills/yaawn-implement-plan/SKILL.md`. Then check that `diff -r .agents/skills packages/agent-skills/agents/skills` shows no difference for `yaawn-implement-plan`.
8. **[implement-plan contract]** List these manual checks for the human in the summary. Run them from a launching agent session that stays open:
   - A full run posts the result unasked.
   - Ctrl+C posts `stopped in <stage>` unasked.
   - Closing the run's terminal posts `stopped in <stage>` unasked.
   - The terminal shows `implement`, `review`, and `fix` lines per lane.
   - No agent session process remains after a stop (`pgrep`).

   Record the outcome as the answer to Open Question 1.


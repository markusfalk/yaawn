## Summary

After an overnight `/yaawn-implement-plan` run ends, the agent session that launched it stays silent. The developer only gets the result after asking for it. The fix in #51 did not change this.

## Steps to reproduce

1. On a Mac plugged into power, open an agent session (Copilot CLI, Claude Code, or Vibe) in the main copy and run `/yaawn-implement-plan` on one issue with a saved plan.
2. Wait for the start message. The agent ends its turn.
3. Leave the session alone until the run ends, with the lid open or closed.
4. Look at the session without typing anything.

## What is the current behavior?

- The run has finished and its result is written, but the session still shows only the start message.
- The result appears only after the developer asks, for example "progress?".
- It happens every time, with the lid open or closed.
- Earlier versions of the workflow (about a week ago) posted the result without being asked.

## What is the expected behavior?

- Whenever the run ends (done, failed, or stopped), the launching session posts the result without being asked.
- This holds in Copilot CLI, Claude Code, and Vibe alike, with the lid open or closed.

## Relevant logs and/or screenshots

Run for #57 on 2026-10-21: the run finished at 02:11 with "all 1 targets done" and its result was written. The launching session showed nothing until the developer asked in the morning.

Related: #51 (made the run end cleanly on every path; did not help), #36.

## Environment

- System: GitHub Copilot CLI or Mistral Vibe (unclear which for #57); expected to hold for Claude Code too
- App-Version: @yaawn/agent-skills 0.3.1
- OS: macOS, on power
- Browser: n/a
- Browser-Version: n/a
- Screen Resolution: n/a

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of a parent waiting for a pizza. Today they go to sleep and hope the doorbell wakes them. Sometimes the bell never rings, so nobody hears the pizza has arrived. After the fix, the parent stays up and checks the door every few minutes. They also say how far along the pizza is.

#### What changes

- **The run ends cleanly.** When the overnight run has written its result, the launcher process (the program the agent started) now quits on purpose. Before, a leftover open connection could keep it alive. Then the agent never got its "it's finished" signal. That may be what went wrong in #60.
- **New `wait` command.** `overnight.ts wait <args>` takes the same arguments as `run`. It checks whether the run's process is still alive. It returns once the run has ended, or after at most 9 minutes (Claude Code stops any single command after 10). Each time it prints one line per lane, for example `#57 — stage implement, 3/7 steps done`. It lists processes without a shell and accepts issue numbers only. An error is never mistaken for "the run ended".
- **The agent keeps waiting instead of going idle.** After the start message, the agent no longer ends its turn. It calls `wait` again and again and posts each progress line. If you write a message while it waits, it answers you and keeps waiting. When `wait` says the run ended, it posts the final result without being asked.
- Every change is also copied to the published package copy (`packages/agent-skills/`).

```mermaid
flowchart LR
  A[Agent session] -->|starts| R[overnight.ts run]
  R --> L[lanes + agent sessions]
  L -->|write| F[result + progress files]
  R -->|exits explicitly when done| X((ended))
  A -->|loops, max 9 min per call| W[overnight.ts wait]
  W -->|reads| F
  W -->|progress lines / run ended| A
  A -->|posts the result unasked| U[Developer]
```

#### How we check it

Unit tests cover `wait`: which processes it matches, how it decides the run ended, the 9-minute limit, errors, and the progress lines. One manual test run in Copilot CLI checks that the result appears without being asked. Claude Code and Vibe are covered only by the design and the unit tests. `/yaawn-verify-executed-plan` stays in #52.

### Open Questions

| #   | Questions                                                                                 | Owner        | Answer |
| --- | ----------------------------------------------------------------------------------------- | ------------ | ------ |
| 1   | Does the manual fake-agent run in Copilot CLI post the result unasked? | @markusfalk |        |

### Design Decisions

| #   | Decision            | Choice                                                                                                                           | Rationale                                                                                                                                                  |
| --- | ------------------- | -------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy    | `Ship directly (no flag)`                                                                                                        | Workflow tooling and skill docs; the repo has no runtime flag mechanism; rollback is a revert or the previous package version                              |
| 2   | Domain access       | implement-plan skill only (`.agents/skills/yaawn-implement-plan/` + package mirror)                                              | No cross-domain call; shared `processes.ts`/`caffeinate.ts` (also used by verify-executed-plan) stay unchanged                                             |
| 3   | Run-end detection   | Active wait: the launching agent stays in its turn and calls `overnight.ts wait <args>` until the run ended, then posts the result | Harness wake-up on background exit is not guaranteed in Copilot CLI, Claude Code, and Vibe; this works in all three                                        |
| 4   | Exit guard          | Launcher (`run` parent and `lane` child) exits explicitly after the final result is printed and written; codes 0/1 unchanged, 143 on signal | `drainOutput` only stops waiting on timeout; a stray pipe holder can keep the process and `caffeinate -w` alive, so no exit notice ever fires (plausible root cause) |
| 5   | `wait` end signal   | No live `overnight.ts run` process whose args match these issues (same rule as SKILL §6, incl. `--ready`)                         | Covers done, failed, stopped, and hard kill                                                                                                                |
| 6   | `wait` bound        | At most 9 minutes per call; exit 0 = run ended, exit 2 = still running, exit 1 = error                                           | Fits Claude Code's 10-minute Bash cap                                                                                                                      |
| 7   | Progress output     | After every call `wait` prints one line per lane, e.g. `#57 — stage implement, 3/7 steps done`; the agent relays it verbatim       | User wants progress while polling anyway; script owns the wording                                                                                         |
| 8   | Lanes and worktrees | Explicit issue numbers as given; `--ready` lanes read once from the main-copy result files; worktree via `git worktree list --porcelain` (branch `yaawn/<n>`) | No GitHub call overnight; missing worktree or progress log prints the stage only                                                                          |
| 9   | Errors and interrupts | 3 `wait` errors in a row: stop waiting and use the "asked later" path; a human message: answer, then resume `wait` unless told to stop | Fails closed; keeps the unasked post guaranteed                                                                                                           |
| 10  | Security            | Process list via `ps` spawned with an argument array (no shell); numeric-only issue matching; `wait` args validated like `run`; a listing error is never treated as "run ended" | A05 injection, A10 fail closed                                                                                                                             |
| 11  | Scope               | `/yaawn-verify-executed-plan` stays in #52 (linked to #60 by comment); website `index.html` unchanged                              | #60 names only implement-plan; the user-facing concept is unchanged                                                                                       |

### Files to Change

- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/scripts/wait.ts`
- `.agents/skills/yaawn-implement-plan/scripts/wait.test.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/wait.ts`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/wait.test.ts`

### LLM Plan

1. **[implement-plan orchestrator]** Exit guard: in `main` dispatch, after `runMany` (`run`) and `runLaneCommand` (`lane`) resolve, call `process.exit` with the computed code (0/1) instead of only setting `process.exitCode`, so no leftover stream or handle keeps the process (and `caffeinate -w`) alive after the final result is printed and written; signal paths keep exit 143 — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
2. **[implement-plan orchestrator]** New `wait` module: validate arguments like `run` (numeric issues, `--ready`, `--max-parallel <n>`); list processes by spawning `ps` with an argument array (no shell), parse each command line, and match live `overnight.ts run` processes to the issues (issue anywhere after `run`, value after `--max-parallel` excluded, `--ready` runs match) — same rule as SKILL §6; resolve lanes (explicit numbers, or for `--ready` the main-copy `resultPath` files read once at start); find each lane's worktree via `git worktree list --porcelain` (branch `yaawn/<n>`) and count `- [x]`/`- [ ]` in its `progressPath`; loop with an injectable process lister, clock, and sleep until no matching run process is left (exit 0) or 9 minutes passed (exit 2); print one line per lane, e.g. `#57 — stage implement, 3/7 steps done` (stage only when worktree or progress log is missing); any listing error prints the reason and exits 1, never "ended" — `.agents/skills/yaawn-implement-plan/scripts/wait.ts`
3. **[implement-plan orchestrator]** Wire `wait` into the CLI: add it to the `usage` text and the `main` dispatch next to `questions|preflight|run` — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
4. **[implement-plan orchestrator]** Vitest unit tests with injected process lister and clock: process matching (explicit issues, issue not first, `--max-parallel` value not an issue, `--ready`, unrelated processes ignored), exit 0 when the run process is gone, exit 2 at the 9-minute bound, exit 1 on a listing error, progress line with and without progress log / worktree, argument validation rejects non-numeric input — `.agents/skills/yaawn-implement-plan/scripts/wait.test.ts`
5. **[implement-plan skill contract]** SKILL §5 Start message: replace "end your turn and wait … the harness notifies you" with the active-wait loop. After the start message, call `NO_COLOR=1 npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts wait <args>` (same args as `run`), synchronously, with a tool timeout of at least 10 minutes. After each call, post its progress lines verbatim. Exit 2 or a call the harness cuts short: call again. Exit 1: call again, and after 3 errors in a row stop waiting and use the "asked later" path. A human message while waiting: answer it, then resume `wait` unless told to stop. Exit 0: go to §6. Keep the sentence "I will post the final result here when the run ends" — `.agents/skills/yaawn-implement-plan/SKILL.md`
6. **[implement-plan skill contract]** SKILL §6 Final result: change the trigger from "the harness notifies you that the background process exited" to "`wait` reports the run ended (exit 0)"; keep the result-posting rules, the hard-kill and missing-file cases, and the "asked later" path unchanged — `.agents/skills/yaawn-implement-plan/SKILL.md`
7. **[package mirror]** Apply steps 1–6 identically under `packages/agent-skills/agents/skills/yaawn-implement-plan/` (`SKILL.md`, `scripts/overnight.ts`, `scripts/wait.ts`, `scripts/wait.test.ts`) and confirm with `diff -r .agents/skills packages/agent-skills/agents/skills` — `packages/agent-skills/agents/skills/yaawn-implement-plan/SKILL.md`
8. **[implement-plan skill contract]** Manual check for the developer, listed in the summary: run a one-issue launch with a stub agent in Copilot CLI (Claude Code and Vibe are covered by design and unit tests only) and confirm that progress lines appear and the final result is posted unasked when the run ends — `yaawn-implement-plan run summary (Manual checks)`

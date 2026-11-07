## Summary

The overnight run does not detect leftover agent sessions from a previous run. When a run is killed without a graceful shutdown, the coding-agent sessions it started keep running in the background. The next run starts without warning, and the leftover sessions and the new sessions edit the same files at the same time — corrupting the work, failing reviews, and stopping lanes. This affects the developer who starts the overnight run and expects the lanes to finish.

## Steps to reproduce

1. Start an overnight run for one or more issues.
2. While the run is in progress, kill the run's orchestrator process forcefully — for example, by killing the process directly or by closing the terminal in a way that does not send a graceful stop signal.
3. Notice that the coding-agent sessions are still running — they survive because they run independently of the orchestrator.
4. Start a new overnight run for the same issues.
5. The pre-flight check passes — it only looks for active orchestrator processes, not leftover agent sessions.
6. The new run reuses the existing worktrees and starts new agent sessions.
7. The leftover sessions and the new sessions edit the same files at the same time.

## What is the current behavior?

The leftover sessions and new sessions write files concurrently. Implementers detect the conflict and try to work around it, but the interference causes review sessions to fail (the working tree changes during a read-only review), lanes to fail, and runs to be stopped mid-implementation. The developer sees lanes fail or stop without a clear reason, and the work has to be restarted.

## What is the expected behavior?

Before starting, the pre-flight check detects leftover agent sessions — coding-agent processes from a previous run that are still active in the worktrees — and asks the developer what to do with them: stop them, or refuse to start until they are gone. The check never acts autonomously. A new run never starts while leftover sessions from a previous run are still editing the same files.

## Relevant logs and/or screenshots

## Environment

- System: yaawn workflow
- App-Version: current main branch
- OS: any (the detached-process behavior is not platform-specific)
- Browser: not applicable
- Browser-Version: not applicable
- Screen Resolution: not applicable

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of it like a bouncer at the door of a shared workshop. Before yaawn opens several workbenches at once (the parallel lanes), the bouncer checks whether someone from a previous session is still sitting at one of those benches. If so, the developer decides: send them home, or don't open the workshop at all.

#### What gets built

A safety check inside `/yaawn-implement-plan` that runs before any lane is launched. It looks for leftover agent processes — the CLI tools `copilot`, `claude`, and `vibe` — whose working directory sits inside one of the worktrees about to be used. If it finds any, it stops and asks the developer what to do. It never kills anything on its own.

#### How it works

```mermaid
flowchart LR
    A[checkedLanes starts] --> B[Collect worktrees<br/>of lanes being launched]
    B --> C[Scan running processes<br/>for agent CLIs]
    C --> D{CWD inside one of<br/>those worktrees?}
    D -- yes --> E[Print each leftover:<br/>PID, agent, CWD, worktree]
    E --> F{Developer choice}
    F -- stop them --> G[SIGTERM the process group,<br/>wait up to 5s, verify gone]
    G --> H{All gone?}
    H -- yes --> I[Continue launching lanes]
    H -- no --> J[Report survivors,<br/>refuse to start]
    F -- refuse to start --> J
    D -- no --> I
```

#### The pieces

- **`agent.ts`** — exports the list of agent CLI names (`copilot`, `claude`, `vibe`) as a shared constant, so the process scanner and the rest of the skill use one source of truth instead of duplicating the list.
- **`processes.ts`** — gains two functions. `findLeftoverAgentSessions` lists all running processes, keeps only exact matches for the agent CLI names, then asks the operating system for each process's working directory. A process whose directory falls inside one of the target worktrees is a leftover. If the directory cannot be read, the process is treated as a leftover anyway — when in doubt, ask the developer rather than stay silent. `killProcessGroupByPid` sends a signal to a whole process group by its PID, so killing a leftover also takes down anything it spawned.
- **`parallel.ts`** — the check lives in `checkedLanes`, the function both `preflight` and `run` pass through. After the lanes are resolved and before anything is printed, it collects the worktrees being launched, runs the scan, and if leftovers exist, prints them and prompts on the terminal: stop them, or refuse to start. Choosing "stop them" sends SIGTERM to each leftover's process group, waits up to five seconds, and verifies they exited. If any survive, it reports them and refuses to start. With no terminal attached, it refuses to start rather than guess.
- **`processes.test.ts`** — unit tests mock the process listing and the directory lookups, and verify: only agent processes match, worktree filtering works, unreadable directories count as leftovers, tool failures throw (so the caller refuses to start), and the kill helper signals the right process group and ignores "already gone" errors.

#### Where the code lives

Every change is made twice, in lockstep: once under `.agents/skills/yaawn-implement-plan/scripts/` (what agents use in this repo) and once under `packages/workflow/agents/skills/yaawn-implement-plan/scripts/` (what ships in the published npm package). After editing, `diff -r` confirms the two trees are identical.

#### Rollout

No feature flag. The check only adds a failure condition — it can stop a launch, never change what a successful launch does. Rolling back means reverting the change.

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                                             | Rationale                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy | Ship directly (no flag)                                            | Safety check that only adds a failure condition; no runtime switch-off needed, rollback means a revert            |
| 2   | Detection        | Process name + CWD scan in `processes.ts`                          | Stateless, robust against force-killed runs; catches sessions regardless of how they were started                  |
| 3   | User interaction | Stop them or refuse to start                                       | The check never acts autonomously; the developer chooses                                                          |
| 4   | Scope            | Only worktrees of lanes being launched                             | Those are the ones whose files would be edited concurrently                                                        |
| 5   | Edge cases       | Fail closed on uncertainty                                         | Unreadable CWDs and unregistered yaawn-like worktree paths are included in the prompt                               |
| 6   | Stop flow        | Kill, verify dead, continue                                        | SIGTERM to process group, wait up to 5s, verify exit; if any survive, report and refuse to start                    |
| 7   | Domain access    | All changes stay within the `yaawn-implement-plan` skill's scripts | No cross-domain access needed; `processes.ts` receives agent names as a parameter from `parallel.ts`               |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/agent.ts`
- `.agents/skills/yaawn-implement-plan/scripts/processes.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-implement-plan/scripts/processes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/processes.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/processes.test.ts`

### LLM Plan

1. **[agent.ts]** Export the `agentNames` constant (`export const agentNames = ["copilot", "claude", "vibe"] as const`) so other modules can reference the agent CLI names without duplicating the list. — `.agents/skills/yaawn-implement-plan/scripts/agent.ts`

2. **[processes.ts]** Add `LeftoverSession` interface (`pid`, `agent`, `cwd`, `worktree`) and two functions: (a) `findLeftoverAgentSessions(worktrees: string[], agentNames: readonly string[]): Promise<LeftoverSession[]>` — lists all processes via `ps -eo pid,comm` (spawned with argument array, never a shell), filters for exact agent CLI name matches, checks each process's CWD via `lsof -a -d cwd -p <pid> -Fn`, and returns sessions whose CWD is inside one of the given worktrees; processes whose CWD cannot be read are included with `worktree: null` (fail closed); if `ps` or `lsof` fails, throw an error so the caller refuses to start. (b) `killProcessGroupByPid(pid: number, signal: NodeJS.Signals): void` — sends a signal to a process group by PID (`process.kill(-pid, signal)`), ignoring ESRCH, for killing leftover sessions where only the PID is known. — `.agents/skills/yaawn-implement-plan/scripts/processes.ts`

3. **[parallel.ts]** In `checkedLanes`, after resolving lanes and before printing results, collect the worktree paths of the lanes being launched (via `laneWorktreeAndBranchFor`), call `findLeftoverAgentSessions` with those paths and the exported `agentNames` from `agent.ts`. If leftovers are found: print each one (PID, agent name, CWD, worktree), then prompt the developer on the terminal — "stop them" or "refuse to start". On "stop them": call `killProcessGroupByPid` with SIGTERM for each leftover, wait up to 5 seconds for them to exit, verify they are gone; if any survive, report them and return null (refuse to start). On "refuse to start" or when no TTY is available (`!process.stdin.isTTY`), return null. Log the findings and the developer's choice. If no leftovers, continue as before. The check runs in both `preflight` and `run` because both go through `checkedLanes`. — `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`

4. **[processes.test.ts]** Add unit tests for `findLeftoverAgentSessions`: mock `ps` and `lsof` output (via dependency injection or module mocking), verify filtering by agent name and CWD, verify that processes with unreadable CWDs are included (fail closed), verify that `ps` or `lsof` failures throw, and verify that non-agent processes are excluded. Add a test for `killProcessGroupByPid` verifying it calls `process.kill` with the negated PID and ignores ESRCH. — `.agents/skills/yaawn-implement-plan/scripts/processes.test.ts`

5. **[Dual-copy]** Apply the identical changes to the four files under `packages/workflow/agents/skills/yaawn-implement-plan/scripts/` (mirroring the `.agents/skills/` changes). After editing, verify the two trees are in sync with `diff -r .agents/skills/yaawn-implement-plan packages/workflow/agents/skills/yaawn-implement-plan`.

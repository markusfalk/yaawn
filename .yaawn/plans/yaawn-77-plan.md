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

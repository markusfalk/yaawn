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

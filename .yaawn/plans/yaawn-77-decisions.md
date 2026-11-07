# Decisions: #77 — Overnight run does not detect leftover agent sessions from a previous run

## Decisions
- Domain ownership: leftover-session detection lives in `processes.ts` as a new function, called from `parallel.ts`'s `checkedLanes` — keeps process-scanning logic with `killProcessGroup` and `drainOutput`
- Rollout strategy: ship directly (no flag) — a safety check that only adds a new failure condition; no runtime switch-off needed, rollback means a revert
- Detection approach: process name + CWD scan — find processes matching agent CLI names (copilot, claude, vibe), check each process's working directory against registered worktrees; stateless and robust against force-killed runs
- User interaction: when leftover sessions are found, present them and ask the developer to choose — (a) stop them (orchestrator kills the leftover processes, then continues) or (b) refuse to start (exit without starting). The check never acts autonomously.
- Detection scope: only the worktrees of the lanes being launched — those are the ones whose files would be edited concurrently
- Edge cases: fail closed on uncertainty — if a process matches an agent CLI name but its CWD can't be read, include it in the prompt; if a session is in an unregistered worktree path that looks like a yaawn worktree (yaawn-<issue>-*), include it; the race window between check and launch is accepted as tiny
- Verification: unit tests for the detection function (mock process listing, verify filtering by agent name and CWD) + manual repro (start a run, kill the orchestrator forcefully, start a new run, verify the check fires and the prompt appears)
- Stop flow: kill, verify dead, continue — send SIGTERM to each leftover process group, wait briefly (up to 5s) for exit, verify they're gone, then continue with the launch; if any survive, report them and refuse to start
- Check placement: both `preflight` and `run` commands — the check lives in `checkedLanes`, so both commands get it automatically; `preflight` is the dry-run where the developer expects to see all blocking issues
- Domain exploration: n/a — domain facts (module ownership, public APIs, cross-module calls) were gathered via main-session reads during the grill; no subagent needed
- Seam exploration: n/a — rollout strategy is ship directly (no flag), so no seam exploration runs
- Security (A05): all process commands (`ps`, `lsof`) are spawned with argument arrays via `execFile`, never through a shell — no command injection risk
- Security (A10): the check fails closed — if process scanning fails (`ps` or `lsof` unavailable, permission denied), report the error and refuse to start; never silently skip the check
- Security (A09): log when leftover sessions are found (PID, agent name, CWD), what action the developer chose, and whether the kill succeeded
- Security (A06): the check never acts autonomously — always asks the developer before killing processes; the developer explicitly chooses "stop them" or "refuse to start"
- Project glossary: added "Leftover agent session" term to `.yaawn/yaawn-project-glossary.md`

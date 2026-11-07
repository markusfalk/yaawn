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

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
|     |          |        |           |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

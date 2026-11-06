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

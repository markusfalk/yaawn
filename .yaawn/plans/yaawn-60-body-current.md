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

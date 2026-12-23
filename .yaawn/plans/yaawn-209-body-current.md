## Summary

A thinking effort configured for a Vibe stage of an overnight run is ignored: the developer running the overnight run gets Vibe sessions that launch with the selected model but without the requested reasoning level, while other agents apply their configured effort.

## Steps to reproduce

1. Configure an implementation stage to use Vibe and assign it a thinking effort.
2. Start an implementation run with a Vibe version that supports thinking levels.
3. Inspect the stage's session launch command.
4. Observe that the launch command names the selected model but no thinking effort.

## What is the current behavior?

The Vibe session's launch command names the selected model but not the configured thinking effort — the effort is not passed on, while other agents' launch commands carry theirs.

## What is the expected behavior?

Each Vibe session's launch command carries the thinking effort resolved for its stage and model, resolved with the same defaults as the other agents — never silently dropped — and the stage reporting shows that effort.

## Relevant logs and/or screenshots

## Environment

- System: Mistral Vibe with the yaawn implementation runner
- App-Version: Vibe 3.1.5; yaawn version: latest
- OS: macOS
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | The fix adds Vibe thinking-effort support that never existed before (new functionality) — confirm the fix scope during design | /yaawn-grill-design |        |
| 2   | The suggested-fix comment proposes a clear error or fallback for older Vibe versions, while the settled decision passes the default effort — which behavior wins for versions without thinking support? | /yaawn-grill-design |        |
| 3   | Which exact yaawn version reproduces the bug ("latest" is not pinned)? | product owner |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Summary | One problem, names the affected developer | Plain words, no solution or suspected cause |
| 2   | Steps to reproduce | Four numbered user actions ending at the launch command | Reproduces every time |
| 3   | Current behavior | Launch command names the model but not the effort | Only observed evidence; unverified stage-tag claim dropped |
| 4   | Expected behavior | Launch command carries the resolved effort with the same defaults as other agents | Observable behavior, not a fix |
| 5   | Scope | Overnight runs only, Vibe-specific | Other agents apply their configured effort |
| 6   | Affected versions | All Vibe versions with thinking-level support | Reporter's testing |
| 7   | Unsupported Vibe versions | Default effort passed like for other agents | Product owner decision; never silently dropped |
| 8   | Terminology | "Launch command" throughout | The reporter's word for the observed evidence |
| 9   | Environment | Vibe 3.1.5, yaawn latest, macOS | Known bullets filled, unknowns left empty |
| 10  | Logs | Section left empty | No logs provided, none invented |
| 11  | Rollout flag | flag: no | The ignored setting is simply wrong behavior; no legitimate old behavior to keep switchable; rollback means a revert |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

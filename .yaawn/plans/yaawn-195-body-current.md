## Summary

When `/yaawn-implement <issue>` launches an overnight run, the step 5 start message ("Overnight run for #N started ...") is not guaranteed to be posted while the run is in progress. Intermittent: in the `/yaawn-implement 190` session the agent narrated "posting the start message" and then only blocked on waiting, so the start message appeared bundled with the final result after the run had already ended (~35 minutes later); in the earlier `/yaawn-implement 188,189` session the same step was followed correctly and the start message was posted as its own chat message right after the banner. The skill says "post the start message ... then end your turn and wait", but nothing enforces that the message was actually emitted as visible output before blocking.

## Steps to reproduce

1. Run `/yaawn-implement <issue>` for a ready issue (failure observed with `/yaawn-implement 190`).
2. Wait for the launch output: mode line, `#<issue> — <title>`, walk-away banner, `#<issue> started`.
3. Watch the chat while the run is still in progress.

The failure is intermittent, so one run may post the start message correctly (as `/yaawn-implement 188,189` did).

## What is the current behavior?

Sometimes no start message is visible in the chat while the run runs. The turn that reads the banner can end with only a narration line plus a `wait` call, and the next chat output arrives only when the background process terminates — so the start message and the final result land in one reply, after the run is over. During the run the human gets no confirmation that the launch succeeded, that the machine stays awake, or that the terminal must stay open.

## What is the expected behavior?

Per step 5 of the yaawn-implement skill, the start message (template filled in, launch output and banner pasted verbatim) is emitted as its own chat message in the same turn that reads the banner / `#<issue> started` line — before the agent ends its turn or waits. The final result (step 6) is posted separately when the harness notifies that the background process ended. The fix should make the ordering explicit and checkable, e.g. reword step 5 in `packages/workflow/agents/skills/yaawn-implement/SKILL.md` so "post" cannot be satisfied by narration alone: the start message must be the visible reply of the banner-reading turn, and only then may the agent wait or end its turn.

## Relevant logs and/or screenshots

Session transcript of `/yaawn-implement 190` on 2026-12-02 (lane worktree `yaawn-190-conventional-commit-titles-and-type-labe`, run 08:19:12 → 08:54:35, `run result: all 1 lanes done`, process exit 0). The terminal showed the walk-away banner and `#190 started` at 08:19; the chat received the start message only together with the final result after the process exited. In that session the banner-reading turn contained only the narration "Posting the start message (step 5), then waiting for the run to end" plus the `wait` tool call — the template message itself was never emitted.

Positive control: the earlier `#188 #189 yaawn-implement` session in the same project posted the start message correctly as a standalone assistant message ("Overnight run for #188, #189 started (all lanes at once). ...") immediately after the banner, before any blocking wait; the harness woke that session mid-run on user input ("progress?"), which was only possible because the start message had landed.

Both sessions confirm the harness side is fine: `wait` returns on input, and the only input in the failing session was the background-process terminal notification (exit 0) — the run itself was healthy in both cases. The defect is in the skill's step 5 wording, which lets a blocking tool call in the same turn substitute for the message.

## Environment

- System: Vibe Desktop (Mistral Vibe desktop app, Code mode)
- App-Version: @yaawn/workflow 1.0.0 (repo package 0.0.1), main @ 8b949c7
- OS: macOS

## Implementation Plan

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
|     |          |        |           |

### Files to Change

### LLM Plan

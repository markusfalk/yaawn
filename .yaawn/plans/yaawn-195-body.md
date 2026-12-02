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

#### What changes

The fix is a wording change in one file, `packages/workflow/agents/skills/yaawn-implement/SKILL.md` — the maintained copy of the implement skill's instructions. The `.yaawn/` copy is generated from it and synced later, so it is never edited by hand. Today, step 5 of that skill can be read as satisfied by a narration line plus a `wait` call in the turn that reads the launch output, so the real start message may only appear together with the final result, after the run has ended. The new wording makes the ordering explicit: the filled-in start message itself must be the visible reply of that turn, posted before the agent waits or ends the turn.

#### From today to the new state

Today the turn that reads the launch banner can end with only narration plus waiting, and while the run is in progress the human gets no confirmation that the launch succeeded — the start message and the final result land in one reply after the process exits. In the new state, once the walk-away banner and the first `#<issue> started` line have printed, the start message is posted as its own chat message in that same turn, before any waiting; the final result still arrives separately in step 6, when the run ends or the human asks about it. If the run exits before the banner appears, step 4 already covers it — relay the output and stop — and no start message is owed.

#### How the edits fit together

Three passes over the same file. First, the close of step 5 is reworded: a narration line is not the start message, the message must be emitted before the agent waits or ends the turn (waiting in the same turn afterwards is fine), the do-not-poll sentence stays, and one new sentence scopes step 5 to runs that reached the banner. Second, the `**Done**` line in "Inside a lane" drops its start-message clause, so Done means the launch terminal shows the walk-away banner and the first `#<issue> started` line, with step 6 to follow. Third, both edited sections are re-read end to end, confirming the start-message template block and the "Keep this message minimal" paragraph are untouched and the wording stays consistent with step 4 and step 6.

#### The new turn flow

```mermaid
flowchart LR
    A["Launch the run in a background terminal"] --> B{"Walk-away banner and<br/>the started line printed?"}
    B -- "No — exited early" --> C["Step 4: relay the output<br/>and stop — no start message owed"]
    B -- "Yes" --> D["Post the start message as the visible<br/>reply of this turn, before waiting<br/>or ending it"]
    D --> E["Wait for the run to end"]
    E --> F["Step 6: post the final result<br/>as a separate reply"]
```

#### Verification

No tests are added: no plan step writes a test, and a test pinning prose would be brittle. The wording is reviewed by eye in the pull request, and the standard `/yaawn-verify` checks run on it. The change ships directly with no feature flag — rollback is a git revert.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision         | Choice                                                                          | Rationale                                                                                                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                                         | No feature flag decision recorded in /yaawn-refine; skill-doc change with no runtime switch-off — rollback is a git revert                                                                          |
| 2   | Domain access    | Workflow payload: `packages/workflow/agents/skills/yaawn-implement/SKILL.md` only | The defect is the step 5 wording and the harness side is fine; the fix stays in the under-the-hood skill (ADR yaawn-0001, workflow), and the `.yaawn/` copy is generated, never edited (ADR yaawn-0001, package) — synced by /yaawn-verify |
| 3   | Message ordering | The start message is the visible reply of the banner-reading turn, emitted before waiting or ending the turn | A narration line plus a wait call must not satisfy "post"; waiting in the same turn after the message is emitted is fine; the template block itself is unchanged                              |
| 4   | Done definition  | Terminal-only: walk-away banner + first `#<issue> started` line                 | The message requirement lives solely in step 5; the `**Done**` line in "Inside a lane" drops the start-message clause                                                                              |
| 5   | No tests         | Skill-doc wording change — no `### LLM Plan` step writes a test                 | Wording-only fix reviewed by eye in the pull request; `/yaawn-verify` runs the standard checks; a test pinning prose would be brittle                                                                |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`

### LLM Plan

1. **[workflow payload]** Reword the close of step 5 in `packages/workflow/agents/skills/yaawn-implement/SKILL.md` — the reply in the banner-reading turn must be the filled-in start message itself (a narration line is not the start message), emitted before the agent waits or ends its turn; waiting in the same turn is fine. Keep the do-not-poll sentence. Add one sentence: step 5 applies only once the walk-away banner and the first `#<issue> started` line have printed; a pre-banner exit follows step 4 (relay the output and stop) and owes no start message.
2. **[workflow payload]** Align the `**Done**` line in "Inside a lane" of the same file — drop the start-message clause so Done reads: the launch terminal shows the walk-away banner and the first `#<issue> started` line; step 6 follows when the run ends or the human asks about it.
3. **[workflow payload]** Re-read both edited sections end to end in the same file — confirm the start-message template block and the "Keep this message minimal" paragraph are unchanged, and that the new wording is consistent with step 4 and step 6.

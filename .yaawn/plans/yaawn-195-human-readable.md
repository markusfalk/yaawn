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

# Review: #185 — API & contract design, part 2 of 2

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The marker grammar keeps the existing `yaawn-stage:`/`yaawn-review-turn:` style: a fixed prefix, bounded fields, an exact-form rebuild, and one emitter/parser pair per marker. The exports are clearly named and only add to the protocol. Good enough to ship; one non-blocking contract point remains on the unblock marker.

## Findings

### 1. The unblock marker carries one flattened string while its only consumer needs a cause and a hint

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:220`
- **What is wrong:** `unblockMarker(issue, text)` and `parseUnblockMarker` carry the To-unblock text as one free-text field. `unblock.ts:192` `unblockLineText` builds it as "<cause> — <what to do>". The only renderer of that text is `failedLine`, and it takes a structured `FailureNote { cause, hint }`. So the launcher has to split the string again on an unreserved " — ", and cause text such as a command or a file list can contain that separator itself. The marker is also the one parser here that returns a bare `string` instead of a typed mark like `StepMark`/`FixMark`/`FindingMark`. The caps disagree too: the marker allows 600 characters (`unblockTextMax`), but `failedLine` caps each field at 240 (`failureNoteTextMax`), so a hint the protocol accepts can still be cut off on screen. Part 1's API report raises the launcher side of the same problem (`lane-results.ts`). The fix belongs in this part's grammar, so it is named here too.
- **Suggested change:** in `unblock.ts`, add a helper next to `unblockLineText` that returns `{ cause, hint }` from `blockerCall(blocker)`. In `stages.ts`, change the marker to two bounded fields: either `yaawn-unblock: <issue> <cause> — <hint>` parsed by a pattern that splits on a reserved separator excluded from the cause field, or two markers. Let `parseUnblockMarker` return a `FailureNote`, and size `unblockTextMax` from `failureNoteTextMax` per field. Then update the round-trip tests in `stages.test.ts` and `unblock.test.ts`.

## Digest

- `stages.ts` grows the lane→launcher stdout protocol with four markers: `yaawn-step: <issue> <stage> <n> <text>`, `yaawn-fix: <issue> <findings> <blocking>`, `yaawn-finding: <issue> <n> <text>`, and `yaawn-unblock: <issue> <text>`. Each marker has an emitter, which folds non-printables and caps the text at 240/400/600 characters, and a strict parser, which uses a bounded regex plus an exact rebuild and returns undefined for anything else.
- `stages.ts` exports the renderers `withAgentTag`, `stepBullet` (2-space bullet), `fixLine` (5-space `fix (N finding(s), M blocking) [tag]`), `findingBullet` (7-space bullet), and `failedLine` (`#<n> failed — <cause> — to unblock: <hint>`). It also exports the types `StepStage`/`StepMark`/`FixMark`/`FindingMark`/`FailureNote` and `STEP_STAGES` (implement, summarize, verify).
- `target-run.ts`: the lane emits the summarize step ("writing the change summary"). At fix start it emits the fix counts before the fix stage marker, then the turn marker, then one finding marker per finding from `turnFindingNotes`. A report it cannot read leaves out the bullets. It emits the first blocker only, as an unblock marker, before the final result.
- `verify-stage.ts`: each verification command is announced as a verify step as it starts. `runSuites`/`runAttempt` now take the `SessionHandle` instead of `RunOptions`.
- `unblock.ts`: `unblockLineText` exports the To-unblock text without its lead. `unblockLine` builds on it, and its output is unchanged.
- It expects from part 1: the `sessions.ts` announce functions (`announceStep`/`Fix`/`Finding`/`Unblock`), `turnFindingNotes` in `review-report.ts`, and the launcher in `parallel.ts`/`lane-results.ts`. That launcher parses these markers in the stated order and builds the `FailureNote` for `failedLine`.

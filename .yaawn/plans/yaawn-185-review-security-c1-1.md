# Review: #185 — Security & privacy, part 1 of 2

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

Terminal output is safe: every agent-written text (step, finding, failure note) is folded to printable characters and capped, and the agent tag rejects unprintable settings values. One gap is left: the failure note can still print summary text as if the run wrote it.

## Findings

### 1. Summary text can still pass as the run-authored To-unblock line

- **Severity:** blocking
- **Same as:** #1
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:158`
- **What is wrong:** The fix for #1 counts a `**To unblock:** ` line only when the next non-blank line matches `blockStart`. But `targetResult` copies the agent-written summary verbatim into the block. A summary can hold `**To unblock:** <text>` followed by a line `#1 done` or `run result: x`. `endsBlock` then accepts the fake line. `targetUnblockLine` takes the first match, so it wins over the real line. The terminal then shows `#<n> failed — <agent text> — to unblock: <agent text>`. A prompt-injected summarize session could use this to steer the developer, for example "to unblock: run <command>". Folding stops escape sequences, but not misleading guidance. This breaks Design Decision 8 ("run-authored, not agent-written, so printing it is safe") and the code comment "never one inside a summary". It is blocking because the trust premise is still bypassable. The doubt: the impact is limited to one capped line of printable text.
- **Suggested change:** in `lane-results.ts`, stop reading the To-unblock text from the result's free text. Hand the run's own blocker over instead. For example, have the lane write its blocker or cause id and hint as a separate run-owned field or file that `failureNote` reads. Or accept a To-unblock line only after the block's run-written stage table and token lines, never between the state line and the table, where the summary sits. Add a test in `parallel.test.ts` where a summary holds `**To unblock:** fake` followed by `#1 done`, and assert that the real cause and hint are printed.

## Digest

- Part 1 adds the launcher side of live progress. `agent.ts` builds the `[agent / model / effort]` tag from the main-copy settings, and the tag is dropped when any segment is not printable ASCII (1–64 characters).
- `parallel.ts` `watchStages` parses step, fix, and finding markers for the lane's own issue. It prints only bullets rebuilt from the parsed fields, nests the fix line, and caps finding bullets at the announced count.
- `finishLane` prints `#<n> failed — cause — to unblock: hint` from `failureNote` in `lane-results.ts`, which extracts the run's To-unblock line from the lane result.
- `sessions.ts` adds `announceStep`, `announceFix`, and `announceFinding`, which emit markers on the lane's stdout. Agent session output is piped and is not forwarded to that stdout.
- `progress-log.ts` `chunkBulletText` and `review-report.ts` `turnFindingNotes` derive the bullet text from agent-written files (the progress log and the review report).
- Expects from part 2 (`stages.ts`): `markerText` folding of `\p{C}`/`\p{Z}`, bounded marker regexes, and `failedLine` sanitizing cause and hint. All of these are present.
- Expects from part 2 that `target-run.ts`/`verify-stage.ts` emit markers only via these helpers, and that `unblock.ts` exports `unblockLead`.
- Glossary adds "Agent tag" and "Progress line"; no security impact.

# Review: #183 — Accessibility, part 2 of 2

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The renderer's new Agent/Time/Tokens columns are readable and can ship. Two non-blocking terminal-readability issues sit in `stage-overview.ts`: the summed time in the Time cell has no label, and the Tokens cell makes both tables wider than common terminals. Part 1 raised both against the tests, and this part holds the code that fixes them.

## Findings

### 1. Time cell's summed figure is unlabeled and can contradict the start → end range beside it

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:339`
- **What is wrong:** `timeText` builds the range from the sessions that carry `startedAt`/`endedAt`, then appends `(total)`, the summed `durationMs` of every session. That includes older records that have no start or end. Session durations also add up even when sessions overlap or leave gaps. So a cell can read `03:30:00 → 03:32:00 (1h 2m)`: a two-minute window next to a total of over an hour. Neither the `Time` header nor the cell says which figure is wall-clock time and which is summed session time, and a reader scanning the terminal or listening with a screen reader can't tell which one to trust. Design decision 6 fixes the `start → end (total)` shape, but it doesn't require the total to go unlabeled. Part 1 raised the same problem against the pinned test output (`stage-overview.test.ts:426`). The fix belongs here.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts` `timeText`, label the summed figure, e.g. `` `${range} (${total} summed)` `` and `` `${total} summed` `` when there is no range. Or rename the header in `stageTable` and `PerspectivesTable.section` to `Time (sum)`. Update the expectations in `stage-overview.test.ts` and the Time-cell wording in `SKILL.md` to match.

### 2. Tokens cell pushes the Stages and perspectives tables past common terminal widths

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:356`
- **What is wrong:** `usageCells` puts the full `usageLine` text into one cell, e.g. `12.4K input (1.5K cached), 46 output (2 of 7 sessions reported no usage)`, which is 72 characters. `alignTable` pads every row of the column to its widest cell. With the Time cell (~28 characters) and the Agent cell, every Stages row becomes about 190 characters wide. The perspectives table also has one column per cycle in front of these, so it reaches about 210 characters with two cycles. In an 80–120 column terminal, every row wraps and the alignment that `stageTable`'s comment promises ("aligned in a terminal") breaks. Users with large fonts or screen magnifiers are hit first. Design decision 6 chose one Time column "to keep the table narrow", so width was a stated goal. Part 1 raised the same problem against `stage-overview.test.ts:420`.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, keep the Tokens cell compact. Render only the token counts in the cell, and move the `N of M sessions reported no usage` note to one line under the table, or to a footnote marker such as `*` in the cell. Then update the expectations in `stage-overview.test.ts`.

## Digest

- `stage-overview.ts` renders the always-on Stages table as `Stage | State | Agent | Time | Tokens` with a `lane total` row appended. Missing data and stages that did not run show `—`, and every cell passes `tableCell`.
- `StageSession` gains optional `agent`, `startedAt`, and `endedAt`. A span counts only when both ends parse and the end is not before the start.
- The Time cell is the earliest start → latest end in local `HH:MM:SS`, with the summed `durationMs` in parentheses. With no span it shows the sum alone, and with no timing at all a dash.
- The Agent cell lists each distinct agent once, in run order. The Tokens cell is `usageLine` or a dash.
- `stageOverview(issue, state, progress, sessions, laneSessions)` fills the stage rows from the target's sessions and the lane total from every session of the lane.
- `reviewPerspectivesSection(issue, sessions)` adds Agent/Time/Tokens per perspective, matched by `perspectiveOfSession`.
- `target-run.ts` drops the `debug` parameter from `run` and `reportFinalResult`, and its tests are updated to match, including the parent-side failed-lane table with dashes.
- The metrics README documents `startedAt`/`endedAt` and says `debug` is now always `false`.
- This part expects part 1 to supply `perspectiveOfSession`, sessions that carry `agent` and the timestamps, and `run-result.ts` to pass target and lane sessions.

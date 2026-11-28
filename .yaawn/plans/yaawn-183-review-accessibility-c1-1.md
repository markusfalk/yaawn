# Review: #183 — Accessibility, part 1 of 2

## Verdict

blocking: 0
findings: 3
judged: yes
reviewed: all

The always-on result output is fine to ship. Three non-blocking readability issues remain: a long token list now comes before the summary, a Time figure has no label and can contradict its start and end, and the tables are now wider than common terminals.

## Findings

### 1. Always-on `tokens:` list now precedes the ELI5 summary in every result

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:192`
- **What is wrong:** Before, only a `--debug` run printed the per-session `tokens:` list, so the noise was opt-in. Now every done or failed target pushes it right after the `#<n> <state>` line, before the summary. A lane with six perspectives, several parts, and two cycles has dozens of sessions at two or three lines each. That puts 50–100 lines of numbers between the state line and the summary the Developer reads first. A screen-reader user reading line by line, or anyone scanning the terminal, has to get through all of it. The same totals also appear in the Stages table's Tokens column, its `lane total` row, and `run tokens:`. AC-4 only requires that the list is included, not where it goes.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts` `targetResult`, push the `tokens` block after the summary and the `## Stages` / `## Review perspectives` sections, just before the out-of-issue lines. Update the order in `SKILL.md`'s "Result per lane" paragraph and the `run-result.test.ts` expectations to match.

### 2. Time cell's figure in parentheses has no label and can contradict its own start and end

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:426`
- **What is wrong:** The pinned output `03:30:00 → 03:32:00 (1h 2m)` shows a two-minute window next to a figure of over an hour. The `lane total` row has the same problem: `01:00:00 → 03:32:00 (1h 4m)`. The figure in parentheses is summed session time, which includes sessions logged without start and end. The column header (`Time`) and the cell give no hint of that, so a reader sees two numbers that seem to contradict each other and has no way to tell which one to trust. Design decision 6 fixes the start → end (total) shape, but not an unlabeled total.
- **Suggested change:** Label the summed figure. In the renderer (`stage-overview.ts`, part 2), write the cell as e.g. `03:30:00 → 03:32:00 (1h 2m summed)`, or name it in the header, e.g. `Time (summed)`. Update the expectations in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts` and the Time-cell description in `SKILL.md` line 32 to match.

### 3. Stages and perspectives tables now overflow common terminal widths

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:420`
- **What is wrong:** The pinned Stages table is 186–194 characters per row even with short states. Every row is padded to the widest cell, and the Tokens cell alone takes 72 characters once `(2 of 7 sessions reported no usage)` is added. A review row with unresolved findings, or a perspectives table with two cycles plus Agent/Time/Tokens, gets wider still. In an 80–120 column terminal, every row wraps and the alignment breaks. `SKILL.md:32` promises the opposite: the raw source "already reads as an aligned table in the terminal". Users of large fonts or screen magnifiers are hit first. Design decision 6 chose one Time column to keep the table narrow, so width was a stated goal.
- **Suggested change:** In the renderer (`stage-overview.ts`, part 2), keep the Tokens cell compact: move the `N of M sessions reported no usage` note to a line under the table instead of the cell. Also consider not padding the cells when a row would exceed about 120 characters. Then update the expectations in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`. If the width is accepted as is, soften the "aligned table in the terminal" claim in `packages/workflow/agents/skills/yaawn-implement/SKILL.md:32`.

## Digest

- Part 1 removes `--debug` from the launch path: `launch-request.ts` and `overnight.ts` silently drop a legacy `--debug`, and `parallel.ts` no longer forwards it.
- `lane-metric.ts` always records `debug: false`.
- `sessions.ts` captures each session's wall-clock window with `startSessionWindow`. `session-usage.ts` records it, including for an in-flight session that was stopped.
- `metrics.ts` strictly parses optional `startedAt`/`endedAt` as ISO timestamps.
- `session-files.ts` adds `perspectiveOfSession` to map `review-<id>-…`/`fix-<id>-…` labels to a perspective.
- `run-result.ts` always prints the `tokens:` and `run tokens:` lists for done or failed results. It passes target and lane sessions to `stageOverview`, and sessions to `reviewPerspectivesSection`.
- `lane-results.ts` types the parent-side table rows as `StageRow`, so they get dashes.
- The `SKILL.md` text and the tests (`stage-overview.test.ts` and others) are updated for the always-on output.
- This part expects part 2's `stage-overview.ts` to render the Agent/Time/Tokens columns, the `lane total` row, and the perspective columns, with every cell sanitized.
- It also expects part 2's `target-run.ts` to call `run`/`reportFinalResult` without `debug`, and the metrics README to document the new fields.
- From the accessibility view, part 2's renderer decides the table width and the Time-cell wording raised in findings 2 and 3.

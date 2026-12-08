# Review: #197 — Accessibility, part 2 of 2

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The peak-context information has text labels, but its table layout makes ordinary multi-session results difficult to read in a terminal.

## Findings

### 1. Session peaks make every table row excessively wide

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:445`
- **What is wrong:** All session peaks for a stage or perspective are concatenated into one table cell, and the table pads every row to the longest cell. A run with several plan steps or review turns produces rows hundreds of characters wide; ordinary terminal wrapping separates stage names and headings from their values and leaves large runs of blank space on other rows. Readers using magnification or a narrow terminal must repeatedly navigate across wrapped lines to associate peaks with their stage.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, keep table cells compact and list the individual session peaks on separate, clearly labelled lines below the table so the complete values remain readable without an unbounded table width.

## Digest

This part renders session peak context in stage and review perspective summaries, including limit markers and missing data.
It renames processed-token totals and updates terminal metrics tables, bars, picker labels, tests, and documentation.
It expects session peaks and the context limit from the collection and result code in the other part.

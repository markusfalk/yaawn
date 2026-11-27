# Review: #175 — Accessibility, whole-change pass

## Verdict

blocking: 1
findings: 2
judged: yes
reviewed: all

The parts fit well for orientation cues, but together they hide how to operate the list and stage prompts: part 2 puts the key instructions into collapsible notes, and part 1 drops collapsible rows from the last one on and discards the inline copy. At 80×24 those instructions can't be read anywhere.

## Findings

### 1. Key instructions in prompt notes are the first rows dropped at 80×24, and their inline copy is discarded

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:308`
- **What is wrong:** Part 2 passes the item hint as the last note (`itemLines` in `wizard/prompts.ts:577`, for example `roleEmptySubmit`: "press enter on an empty name to finish"). It passes the stage keep hints ("Press enter to keep the shown model/effort") the same way. `noteLine` marks every note collapsible. Part 1's `shortened` (`display/screen.ts:443`) leaves rows out "from the last one on", so the hint goes first, behind a bare "…". `run.ts:168` throws away the wizard's inline log, the only other copy. The help bar for text input says only "enter submit · ctrl+c cancel". A Developer with a large font at 80×24, in a project with several roles, or on the first Overnight frame, gets no cue on how to finish the list or keep a default. Their only known way out is ctrl+c, which cancels the whole setup. Neither part could see this alone. Blocking because it can trap a keyboard user, though only when the frame overflows.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep instruction notes on screen. Let `PromptStep` carry the hint apart from the item list, for example a `hint` field set by `withNotes`/`itemLines`/`stageHints` in `packages/workflow/cli/src/wizard/prompts.ts`. Draw the hint as a non-collapsible line next to the prompt, and make only the listed items and the description collapsible. Add a frame test at 80×24 with many roles that expects the "press enter on an empty name to finish" text to be visible.

### 2. A collapsed-text "…" looks the same as the "more choices" "…" and gives no way to read what was left out

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:49`
- **What is wrong:** Part 1's `ELLIPSIS` stands in for rows that `shortened` left out, and those rows can't be shown again from the keyboard. Part 2's `MORE` (`wizard/screen-prompts.ts:25`) marks choices hidden above or below the window, which the arrow keys reveal. Both are the same bare, faint "…", and on a long frame like the Overnight stages both can show at once. A Developer can't tell that one marks dropped text that only a larger terminal brings back, while the other marks options they can reach with ↑/↓. Part 2's finding on the hidden-choice count covers only the list marker.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, replace the bare `ELLIPSIS` text with a message from `packages/workflow/config/wizard.json`, for example "… (some text hidden — enlarge the terminal to see it)", so the screen tells it apart from the list's "… n more" marker.

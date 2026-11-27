# Review: #175 — Correctness & robustness, part 2 of 2

## Verdict

blocking: 1
findings: 2
judged: yes
reviewed: all

Grouping data, the reordered sections, the per-group counters and the prompt mechanics are correct. One blocker: at 80×24 the group opening is put above content that overflows the area, so it is cut off and the Overnight run opening never shows.

## Findings

### 1. Group opening is scrolled off the top at 80×24, so Overnight run never shows it

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:237`
- **What is wrong:** `stepLines` puts the opening first, above the step heading, description, notes and prompt. The screen shows 20 content rows at 80×24 (width 67) and drops the top lines on overflow. My count for the first Overnight prompt in a real run: opening 9 lines, heading 1, stage-choices description 8, model and effort keep-hint notes 3 + 4, blank 1, "implement agent" 1, one line per agent. That is at least 28 lines, so the whole "Group 3 of 3 — Overnight run" header, the shared-or-local line and most of the step list are never visible. This breaks AC-5, AC-6 and AC-11 at the minimum size (AC-19). Team content hits the same problem in a project with two or more Definition of Done items (opening 11 + heading/description 3 + items + hint + prompt > 20), which is the teammate case in AC-18. The test at `screen-prompts.test.ts:226` hides this because it asks through `stepFrame` without notes. Even so, my count for that frame is 21 lines, one more than fits, so the "Group 3 of 3" line should already drop. I could not run it to confirm.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep the opening visible: show it in a frame of its own before the group's first prompt, or shorten the description and notes, not the opening, when the frame is taller than the content area. In `screen-prompts.test.ts`, add a test that runs `runWizard` to the first Overnight Stages prompt, with the stage hints and agent choices, and asserts that the last frame contains "Group 3 of 3 — Overnight run" and the group's line. Add the same test for Team content with several existing Definition of Done items.

### 2. Default-on-enter, validation warning and required-checkbox paths are untested

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:145`
- **What is wrong:** `input` submits `config.default` when enter is pressed with nothing typed, and keeps the prompt open with the validator's text when validation fails. `checkbox` refuses an empty answer with `noneSelected` while it is required. The model, effort and review-cycles prompts and every list prompt depend on these paths. No test in `screen-prompts.test.ts` covers them. No test checks that ctrl+c rejects with `name: "ExitPromptError"`; ctrl+c only ends the tests.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, add tests for these cases: enter on an empty input with a default resolves to the default; a rejecting validator shows its text and keeps the prompt open until valid input arrives; enter on a required checkbox with nothing checked shows the none-selected warning; ctrl+c rejects with an error named `ExitPromptError`.

## Digest

- `wizard.json` adds a top-level `groups` array (coding-agents, team-content, overnight-run): each group has a title, a shared-or-local `line` and ordered section ids. `sections` is reordered into group order.
- It also adds the message keys `screenGroupOpening`, `screenGroupSteps`, `screenStepHeading`, `screenHelpChoices`, `screenHelpText` and `terminalTooSmall`, the closing note at the end of `outro`, and updated `help` text.
- `wizard.ts` adds `WizardGroup` (id, title, line, asked sections) and an optional `groups` parameter on the `Wizard` constructor, which defaults to `[]`.
- `section.ts` adds `currentItems()`: existing items, added items and added role file names. runWizard shows them as notes.
- `screen-prompts.ts` adds `ScreenPrompts implements Prompts`. It draws each prompt as a full frame: a breadcrumb of the groups, the group opening on the first prompt of a group's first step, a per-group `Step n of m` heading, the description, the note and notes, then the prompt. The help bar matches the prompt kind.
- It handles arrow keys, space and enter, with a list window that follows the cursor. Ctrl+C rejects with `ExitPromptError`, and a resize below the minimum rejects with the size error.
- It expects from part 1: `Screen` (render, readKeys with onTooSmall, top-dropping overflow, sanitize on every drawn text); `buildWizard` resolving groups against the asked sections; `PromptContext.step` with section, groups and notes, which runWizard passes to every prompt; and `run.ts`/`install.ts` entering the screen and wiring `ScreenPrompts`.
- `wizard.test.ts` covers grouping, skipped steps, the teammate case, unchanged questions and presets (AC-13), and groups passed to every prompt. It updates section indices for the new order.

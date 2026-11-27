# Review: #175 — Accessibility, part 2 of 2

## Verdict

blocking: 0
findings: 3
judged: yes
reviewed: all

Good enough to ship from an accessibility view. Group openings, per-group step counters, the shared-or-local lines, the focus pointer and the checkbox glyphs say things in text, not only in colour. Three non-blocking points about keyboard use in the new full-screen prompts.

## Findings

### 1. Text input cannot move the caret, so fixing a typo means deleting everything after it

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:366`
- **What is wrong:** `edited` only appends printable keys and removes the last character on backspace. Left/right, home/end and delete do nothing: their escape sequences fail `PRINTABLE` and are dropped without any feedback. The caret is always drawn at the end (`typedLine`). The clack text prompt that this replaces let the Developer move the caret. Now a typo early in a long answer, such as a verification command, a role description or a GitHub project, must be fixed by deleting every character after it and typing them again. That costs a lot for keyboard-only and motor-impaired users. The help bar (`enter submit · ctrl+c cancel`) gives no hint of the limit either.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep a caret index next to `typed` in `input`. Make `edited` handle `left`/`right` (and `home`/`end`, `delete`), insert printable text at the caret, and remove the character before the caret on backspace. Draw `CARET` at that index in `typedLine`. Add a frame test in `screen-prompts.test.ts` that types `abd`, presses left, types `c`, and expects `› abc█d`-style output with the submit returning `abcd`.

### 2. A single-choice prompt advertises "space select", but space does nothing there

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:88`
- **What is wrong:** `select` shows `screenHelpChoices` (`↑/↓ navigate · space select · enter submit · ctrl+c cancel`), but its key handler only moves on up/down and submits on enter. A space press is ignored with no visible change. A Developer who follows the help bar on the mode choice, a stage agent or Pull Request After Verification presses space, sees nothing happen, and cannot tell whether the key was ignored or the prompt is stuck. Design Decision 15 and AC-22 fix this help text for every choice prompt, so the text itself should stay. That is why this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep the plan's help text and make the key it names work in `select`: treat `space` like a submit of the focused choice, for example `(isSubmit(key) || key.name === "space") && chosen !== undefined`. Add a test in `screen-prompts.test.ts` that space on a select prompt resolves with the focused value.

### 3. The scroll ellipsis does not say how many choices are hidden

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:323`
- **What is wrong:** a choice list longer than the window (8 by default, for example Languages in a project with many detected languages) shows a bare muted `…` above or below the visible choices. It is dim and does not say how many choices are hidden or that the arrow keys reveal them. A Developer with low vision, or a screen reader reading the terminal, can easily miss that there are more options to check. Because the list wraps around, they may not find them at all.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, make `windowLines` write the hidden count, for example `… 3 more` (from `start` above and `items.length - end` below), through a new message key in `packages/workflow/config/wizard.json` so it stays translatable. Update the two `"…"` expectations in `screen-prompts.test.ts`.

## Digest

- Part 2 holds the wizard side of the grouped, full-screen setup: `wizard.json` gains `groups` (Coding agents, Team content, Overnight run) with each group's sharing text, reorders the sections into group order, and adds the screen message keys (group opening, step heading, help bars, terminal-too-small texts) and the closing note in `outro`.
- `buildWizard` resolves the groups against the asked sections (skipped steps and empty groups drop out). `Wizard` carries `groups`, and `WizardGroup` is exported.
- `runWizard` passes a `PromptStep` (section, groups, notes) in each prompt's context. Item lists and stage keep-hints are both logged inline and passed as notes.
- `ScreenPrompts` implements `Prompts` on the full-screen `Screen`: breadcrumb states, group opening on a group's first step, `Step n of m` heading, collapsible description and notes, windowed choice lists, a text input with a caret and default, per-kind help bar, ctrl+c as `promptCancelled()`.
- It expects part 1's `Screen` to provide `render`, `readKeys` (with a resize/size error callback), sanitize every drawn text, collapse collapsible lines on overflow, and style `title`/`muted`/`warning` lines legibly.
- It expects part 1's `display` index to export `promptCancelled`, `BreadcrumbGroup`, `ContentLine`, `Key` and `Screen`, and the config messages to define the six new screen keys.
- Accessibility view: orientation (group n of 3, step n of m, sharing line) and state (pointer, ◼/◻) are in text, not colour only. The remaining points are keyboard ergonomics in the prompts.

# Review: #175 — API & contract design, part 2 of 2

## Verdict

blocking: 0
findings: 3
judged: yes
reviewed: all

Good enough to ship from a contract view. `Wizard` only gains a readonly `groups` field with a default, `ScreenPrompts` fits the `Prompts` seam, and the new `groups` block and message keys match the decoder. Three non-blocking points: a vague `line` key in the strict file format, a narrowed `Prompts` contract, and a third copy of the cancellation error.

## Findings

### 1. The `groups[].line` key in wizard.json names its layout, not its meaning

- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:6`
- **What is wrong:** each group's text that says whether its answers are shared with the team or stay on this machine is stored under `line`, and `WizardGroup.line` (`packages/workflow/cli/src/wizard/wizard.ts:63`) copies the name. "line" says how the text is drawn, not what it means. Sections next to it already use `description` and `note` for their texts. The decoder is strict (`GROUP_KEYS`), so renaming the key later breaks every copy of the file, and a reader of the format or the exported type cannot tell what belongs there without the doc comment.
- **Suggested change:** in `packages/workflow/config/wizard.json`, rename the key to say what it holds, for example `sharing`. Rename `WizardGroup.line` in `packages/workflow/cli/src/wizard/wizard.ts` the same way, and the matching `GROUP_KEYS` entry and `SectionGroup` field in `config/wizard.ts` (part 1) with it.

### 2. `ScreenPrompts` implements `Prompts` but drops parts of its contract without saying so

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:62`
- **What is wrong:** the `Prompts` interface promises that `SelectChoice.styled` is "shown instead of name" and that a checkbox `hint` is "shown next to the choice while it is focused". `ScreenPrompts` always draws the plain `name` (`choiceLine`, line 361) and draws the hint on its own line below the choice. Today only the inline metrics picker passes `styled`, so nothing breaks. But a caller that swaps in `ScreenPrompts` for a prompt with styled names loses the colour with no notice, and the class doc does not list what it leaves out. Ignoring `styled` is the safer choice (the security pass relies on it), so the fix is to state it, not to change it.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, add to the `ScreenPrompts` class doc that it ignores `SelectChoice.styled` and draws a focused checkbox's hint below the choice. Optionally loosen the `styled` doc in `prompts.ts` (part 1) to "may be shown instead of name".

### 3. The cancellation error contract is copied a third time as a private helper

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:47`
- **What is wrong:** the contract between every prompt implementation and the dispatcher's `isPromptCancellation` (`cli/errors.ts:58`) is an `Error` whose `name` is the string `"ExitPromptError"`. `ScreenPrompts` adds a third private `cancelled()` that builds it, next to the ones in `wizard/prompts.ts:94` and `display/renderer.ts:24`. Nothing ties the copies to the check, so a change to the name in one place makes ctrl+c in that shell look like a failure and print an error instead of a clean cancel.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, drop the local `cancelled()` and import one exported constructor, for example `promptCancelled()` exported from `wizard/prompts.ts`. Have the `renderer.ts` copy and `isPromptCancellation` use the same exported name constant.

## Digest

- Part 2 adds `ScreenPrompts` (`wizard/screen-prompts.ts`), the full-screen implementation of the `Prompts` seam. It takes `(screen, messages, upcomingGroups = [])`. It draws the breadcrumb from `context.step.groups`, a group opening on the first prompt of a group's first step, the per-group heading `Step {n} of {m} — {title}`, the section description, its note and `step.notes`, and the help bar for each prompt kind.
- Ctrl+c rejects with an error named `ExitPromptError`. A resize below the minimum rejects with the `Screen`'s size error. A throwing validator or handler rejects with its own error.
- `wizard/wizard.ts` exports `WizardGroup` (`id`, `title`, `line`, `sections: Section[]`) and gives `Wizard` a readonly `groups` (default `[]`, ungrouped).
- `Section.currentItems()` returns the existing items, the added items and the added role file names. Prompts use it to show the current list as notes.
- `config/wizard.json` gains the `groups` block (Coding agents, Team content, Overnight run), with `sections` reordered into group order. It also carries the closing note in the outro, rewritten `help` text (full-screen, 80×24, three groups), and six message keys: `screenGroupOpening`, `screenGroupSteps`, `screenStepHeading`, `screenHelpChoices`, `screenHelpText`, `terminalTooSmall`.
- Tests: `screen-prompts.test.ts` drives frames with fake keys at 80×24. `wizard.test.ts` covers grouping, skipped steps, the order of steps and that every prompt gets the groups.
- Expects from part 1: `Screen` (render, readKeys, sanitizing every text, collapsible rows), `BreadcrumbGroup`/`ContentLine`/`Key`, `PromptStep`/`PromptContext.step` from `runWizard`, `buildWizard` resolving the asked groups, and the decoder/validator for `groups` and the new message keys.

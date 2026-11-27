# Review: #175 — API & contract design, part 1 of 2

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

Good enough to ship from a contract view. The CLI keeps its exit codes, the `wizard.json` `groups` format is strict and fails closed by file and field, and the new message keys and `Ui` widening are consistent. Two non-blocking points: one about the exit contract after a completed install, one about the `RunDeps.prompts` seam.

## Findings

### 1. A resize below 80×24 during the install turns a completed install into exit 1 with "run the setup again"

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.ts:139`
- **What is wrong:** `installSummary` prints the full summary inline (with the success outro when `failure` is undefined) and then calls `screen.throwIfTooSmall()`. `Installer.run` rethrows, and `guard` prints the `terminalTooSmall` text ("… Enlarge the terminal and run the setup again.") and exits 1. The documented CLI contract (`run`: "0 on success, 1 on any failure") then reports failure for an install that wrote every file and printed its success outro. A script running `npx @yaawn/workflow && …` stops, and the Developer is told to rerun a setup that already finished. AC-21 says "after a resize … exits with an error", so the exit 1 may be intended. That is why this is non-blocking. The message still describes the wrong state.
- **Suggested change:** in `packages/workflow/cli/src/cli/screen-ui.ts`, once the install has finished and its summary is printed inline, do not throw the size error. Either return normally (exit 0) and print the size note as a warning line, or keep exit 1 but use a separate message key that says the setup finished and only the full-screen view was left because the terminal shrank. Settle which one AC-21 means for a finished install.

### 2. `RunDeps.prompts` silently switches the whole shell, but its doc and `createUi`'s doc do not say so

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run.ts:56`
- **What is wrong:** `runChecked` picks the shell from `deps.prompts === undefined` (`run.ts:107`). Passing any `prompts` swaps the wizard's prompt functions. It also drops the full-screen intro, mode menu, spinner and summary for the inline `Renderer`. The doc on `prompts` only says "by default the full-screen prompts". The doc on `createUi` still says it "asks the mode and uninstall questions", but in the default shell `ScreenUi` asks the mode and `createUi`'s result is only the inline fallback. The production clack prompts are no longer reachable. The harness works around this hidden switch: `Script.fullScreen` drops `prompts`, and a `prompts` given together with `fullScreen: true` is ignored without notice (`run.test-harness.ts:212`).
- **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, document the contract on `prompts`: given, the run uses the inline shell with these prompts and `createUi`'s renderer. Omitted, it uses the full-screen shell. Reword `createUi`'s doc to say it creates the inline renderer, which the full-screen shell uses for the uninstall and the final summary. An explicit `shell?: "full-screen" | "inline"` dependency would also remove the hidden switch.

## Digest

- Part 1 wires the full-screen shell into the CLI. `run.ts` picks the shell: with no `RunDeps.prompts` it builds `Screen` + `ScreenPrompts` + `ScreenUi`, and the wizard's inline output is discarded. Otherwise it uses the inline `Renderer` and the given prompts.
- `display/screen.ts` adds `Screen` (alternate buffer, breadcrumb, help bar, pinned owl, wrapped content with collapsible rows, key reading, resize handling) and `TerminalTooSmallError` (80×24 minimum). `display/index.ts` exports both.
- `cli/screen-ui.ts` adds `ScreenUi`, which implements `Ui`. Intro, mode menu, spinner and summary are screen frames, the summary is printed inline again afterwards, and the uninstall runs inline. `dispose` holds the shocked owl for `pauseMs`.
- `Ui.installSummary` and `Ui.dispose` now return `void | Promise<void>` and are awaited in `install.ts` and the dispatcher. `guard` prints the size error unchanged and exits 1.
- Config: `wizard.json` gains a required top-level `groups` array (`id`, `title`, `line`, `sections`), exported as `SectionGroup`. Validation fails closed on: no groups, a duplicate or empty field, an unknown or doubly listed section id, an ungrouped section, and sections out of group order.
- Six new message keys: `screenGroupOpening`, `screenGroupSteps`, `screenStepHeading`, `screenHelpChoices`, `screenHelpText`, `terminalTooSmall`.
- `wizard/build.ts` resolves the configured groups against the asked sections (`WizardGroup`, empty groups dropped). `runWizard` passes `PromptContext.step` (`section`, `groups`, optional `notes`) to every prompt, and notes carry the current items and the stage keep hints.
- `owl.ts` exports the `SITTING_HAPPY`, `SITTING_IN_LOVE` and `SITTING_SHOCKED` poses. `Renderer.unsure` now starts the owl itself.
- Expects from part 2: `ScreenPrompts(screen, messages, groupTitles)` implementing `Prompts` and drawing group openings and step counters from `context.step`. Ctrl+c must reject with an error named `ExitPromptError`, and a resize below the minimum must reject with `TerminalTooSmallError`. Part 2 also owns `WizardGroup` and `Wizard.groups`, and the `groups` block and new messages in `config/wizard.json`.

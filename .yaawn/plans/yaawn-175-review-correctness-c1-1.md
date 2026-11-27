# Review: #175 — Correctness & robustness, part 1 of 2

## Verdict

blocking: 1
findings: 2
judged: yes
reviewed: all

The shell wiring, size check, exit paths and group validation are sound and well tested. One gap blocks: on ctrl+c or an error the shocked owl is drawn and left in the same instant, so AC-24's cancel pose is never visible. The config does not check that sections follow group order.

## Findings

### 1. The shocked owl on cancel or error is drawn and replaced by the normal screen at once, so it is never seen (AC-24)

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.ts:147`
- **What is wrong:** `ScreenUi.dispose` calls `screen.showPose("shocked")` and then `screen.leave()` straight away. The `leave()` call writes `?1049l` in the same synchronous turn, so the terminal shows the normal screen before the shocked frame is ever presented. The inline renderer is not asked to show a face either (the owl there was never started), so after ctrl+c in the wizard, on the mode menu, or after an error, the Developer sees no shocked owl at all. AC-24 and Design Decision 17 ask for the shocked pose on cancel or error. The success path holds its final frame with `await delay(this.pauseMs)` in `installSummary`. The cancel path has no pause. The tests "shows the shocked owl when disposed after ctrl+c" and "leaves the alternate screen…" only prove that the frame bytes were written, not that the frame stays up.
- **Suggested change:** in `packages/workflow/cli/src/cli/screen-ui.ts`, hold the shocked frame before leaving, as `installSummary` does: make `dispose` return a promise that renders the shocked pose, awaits `delay(this.pauseMs)`, and leaves in a `finally`. Widen `Ui.dispose` in `packages/workflow/cli/src/cli/session.ts` to `void | Promise<void>`, and `await ui.dispose(...)` in the catch of `Installer.run` (`packages/workflow/cli/src/cli/install.ts`) and in `chooseMode`'s catch. Add a test that the screen is not left before the pause ends, for example with `pauseMs` and fake timers.

### 2. A group's section order is never checked or used, so a section added out of group order is asked outside its group

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/wizard.ts:239`
- **What is wrong:** the asking order comes from the `sections` array: `runWizard` walks `wizard.sections`, and `askedGroups` in `packages/workflow/cli/src/wizard/build.ts:174` filters the sections in config order. Each group's `sections` list ("in asking order", per the `SectionGroup` doc) only decides membership. `validateWizard` checks membership but not that the `sections` array equals the groups' lists concatenated. Say a new step is appended at the end of `sections` but listed under Team content. The file passes validation, and the step is asked after the Overnight run steps with the breadcrumb pointing back to Team content, so it is counted as "Step 6 of 6" of a group that already closed. That breaks AC-1, AC-3 and AC-12 for that config. Design Decision 8 and Question 4 promise to fail closed when a step is added and not re-grouped. The bundled `wizard.json` is in the right order today, so this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/config/wizard.ts`, add a check after `validateEverySectionGrouped`: the ids of `wizard.sections` must equal `wizard.groups.flatMap((group) => group.sections)`. Fail at `sections[<first mismatching index>].id` with "must follow the order of the groups". Add a matching case to the error table in `config.test.ts`.

## Digest

- Part 1 holds the full-screen shell and its wiring, the groups config schema and validation, and how groups resolve against the asked steps.
- `display/screen.ts`: `Screen` covers the alternate buffer, the 80×24 minimum (checked on enter and on resize, failing closed with `TerminalTooSmallError`), and the breadcrumb, owl panel, wrapped content and help bar. `readKeys` gives raw-mode key reading, and an exit hook restores the terminal.
- `cli/screen-ui.ts`: `ScreenUi` draws the intro, mode menu, spinner and summary/outro as frames, holds the love/shocked pose on the summary, then prints the summary inline. Uninstall runs inline.
- `cli/run.ts`: without injected `prompts`, the run builds the full-screen shell, and the wizard's inline log output goes to a discarding stream. The dispatcher prints the size error and exits 1.
- `config/wizard.ts`: decodes the new top-level `groups` (id, title, line, sections) and validates it fail-closed (non-empty, unique ids, known ids, each id in exactly one group, every section grouped). `messages.ts` adds six screen message keys.
- `wizard/build.ts`: `askedGroups` attaches to `Wizard` only the groups with asked sections. `prompts.ts`: `runWizard` passes `PromptStep` (section, groups, notes) in each prompt context.
- `owl.ts` exports the happy, in-love and shocked poses. `Renderer.unsure` starts the owl itself.
- Expects from part 2: `ScreenPrompts` (select/checkbox/input in the content area, group openings, per-group counters, help bar per prompt kind, ctrl+c rejecting with an `ExitPromptError` that `isPromptCancellation` recognises).
- Also expects from part 2: `Wizard` taking groups, and `Section.currentItems()`.
- Also expects from part 2: `wizard.json` with groups in order, sections reordered, the closing note in `outro`, and every new message key present.

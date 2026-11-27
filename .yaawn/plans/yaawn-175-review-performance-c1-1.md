# Review: #175 — Performance & scalability, part 1 of 2

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

Good enough to ship from a performance view. Config validation and group resolution work on a handful of entries, and timers and key listeners are cleaned up. One non-blocking point: every frame, including each 80 ms spinner tick, clears and redraws the whole screen.

## Findings

### 1. Every frame clears and repaints the whole screen, also on each 80 ms spinner tick

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:221`
- **What is wrong:** `Screen.render` writes `CLEAR_SCREEN` and then redraws the breadcrumb, the owl, every content row and the help bar. It also re-sanitizes and re-wraps all the content each time. `ScreenUi.installing` (`packages/workflow/cli/src/cli/screen-ui.ts:106`) calls it every `SPINNER_INTERVAL_MS` (80 ms), about 12 times a second, only to change one spinner glyph. Each keypress in a prompt also triggers a full render. The work is small on a local terminal, but it is needless: a full clear followed by a redraw sends the whole frame each time, which is noticeable over SSH or on slow terminal emulators. Clearing first and drawing afterwards is also what makes the screen flicker during the install. The content rows are already padded to the area's width, so most of the clear is redundant.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, drop the full `CLEAR_SCREEN` from `render`. Overwrite the rows in place, since they are already padded, and erase only what the new frame leaves over: erase-to-end-of-line on the breadcrumb and help rows, and blank the content rows below the last drawn one. Alternatively, in `packages/workflow/cli/src/cli/screen-ui.ts`, have the spinner tick redraw only its own content row instead of calling `render` with the full frame.

## Digest

- Wires the full-screen shell into the run. In `run.ts`, `fullScreenShell` builds a `Screen`, `ScreenPrompts` and `ScreenUi` when no `prompts` are injected. Injected `prompts` keep the inline clack shell.
- `display/screen.ts` adds `Screen`, which uses the alternate buffer and draws a breadcrumb, a pinned owl, wrapped content and a help bar. It reads keys in raw mode, fails closed below 80×24 with `TerminalTooSmallError`, and redraws on resize.
- `cli/screen-ui.ts` adds `ScreenUi`, which implements `Ui`. It draws the intro, mode menu, spinner and summary in the screen, and holds the final owl pose for `FACE_PAUSE_MS` before leaving. Uninstall is delegated to the inline renderer, and the summary is printed inline again.
- The `Ui.installSummary` and `Ui.dispose` signatures may now return promises, and `install.ts` and `run.ts` await them. `run.ts` prints `TerminalTooSmallError` messages verbatim.
- `config/wizard.ts` decodes and validates the new `groups` in wizard.json: each group has a unique id, non-empty texts and sections, every section sits in exactly one group, and the sections follow group order. New message keys are added in `messages.ts`.
- `wizard/build.ts` resolves the configured groups to asked groups, dropping empty ones, and passes them to the `Wizard` constructor.
- `display/cancellation.ts` centralizes the Ctrl+C error name and factory. `owl.ts` exports the sitting poses, including the new happy pose.
- Expects from part 2: `ScreenPrompts` (select, prompts drawn through `Screen`), `Wizard` taking groups, `WizardGroup`, `PromptStep`, and the `groups` plus new messages in `config/wizard.json`.

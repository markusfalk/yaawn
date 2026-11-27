# Review: #175 — Accessibility, part 1 of 2

## Verdict

blocking: 0
findings: 4
judged: yes
reviewed: all

The full-screen shell keeps state readable without colour in the breadcrumb (◇/◆/○) and reprints the summary inline, so nothing blocks. Four non-blocking gaps: warnings marked by colour only in the summary frame, help bar drawn faint, the real cursor hidden during text input, and no opt-out of the full-screen shell for screen-reader or zoomed-terminal users.

## Findings

### 1. Warnings and the failure in the full-screen summary are told apart by colour only

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.ts:205`
- **What is wrong:** `summaryLines` and `reportLine` (lines 205–216) mark skipped-step warnings, warning report lines and the install failure only with `style: "warning"`, which is yellow, or plain text under NO_COLOR or on a terminal without colour. The inline renderer gives the same lines a symbol (clack `log.warn` ▲, `log.error` ■), but the summary frame has none. A colour-blind Developer, or one with NO_COLOR set, cannot tell a warning or the failure from a normal report line while the frame is held. Yellow on a light background is also low contrast. The inline reprint after the screen is left reduces the impact, so this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/cli/screen-ui.ts`, put a text marker in front of warning lines and the failure line in `summaryLines`/`reportLine`, for example `▲ ` for warnings and `■ ` for the failure, matching the inline renderer. Keep the `warning` style as well, so colour is an extra cue and not the only one.

### 2. The help bar with the only key instructions is drawn faint

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:424`
- **What is wrong:** `helpRow` draws the help text with `palette.muted`, which is SGR 2 (faint). This bar is the only place the full-screen shell explains its keys ("↑/↓ navigate · space select · enter submit · ctrl+c cancel", AC-22/AC-23), and many terminal themes render faint text with low contrast. That makes the operating instructions the hardest text to read on screen. Muting the upcoming breadcrumb groups is fine, because their ○ symbol carries the state.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, draw the help text in `helpRow` without `palette.muted`: plain text, or plain text with only the separators muted. The key instructions then keep full contrast.

### 3. The terminal cursor stays hidden while the Developer types an answer

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:196`
- **What is wrong:** `enter()` writes `HIDE_CURSOR` once and the cursor stays hidden for the whole session, text prompts included, where part 2 draws a fake `█` caret instead. Screen magnifiers that follow the text cursor (macOS Zoom, Windows Magnifier) and terminal screen readers track the real cursor. They lose the input position and stay at wherever the last cursor move left it, often the help bar or the last content row.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, let a frame name an optional cursor position, for example a `cursor?: { row, column }` field on `ScreenFrame` relative to the content area. When it is set, `render` moves the real cursor there and shows it with `SHOW_CURSOR`; otherwise it hides it. The text prompt can then pass the caret position instead of relying on the drawn `█` alone.

### 4. No way to keep the setup inline for screen-reader or zoomed-terminal users

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run.ts:115`
- **What is wrong:** Only the test seam `deps.prompts` selects the shell, so every real run uses the alternate screen. That screen redraws by cursor positioning and writes only the changed segments, which terminal screen readers announce as fragments or not at all. It also needs at least 80×24 and otherwise fails closed (`Dispatcher.guard`, line 319). A low-vision Developer who enlarges the terminal font often has fewer than 24 rows or 80 columns, and before this change they could complete the setup inline at any size. Design Decision 16 chose "no inline fallback" for a too-small terminal, so this is non-blocking and left to the human. The impact is still that some Developers cannot run the setup at all.
- **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, let the Developer opt into the inline shell, for example with an environment variable or a `--inline` option read before `fullScreenShell` is chosen. That opt-in path builds the inline `Shell` with the existing prompts, as the `deps.prompts` branch already does. Name the opt-in in the `terminalTooSmall` message, so a Developer below 80×24 has a way forward. If Decision 16 stands, record that choice.

## Digest

- Part 1 wires the full-screen shell: `run.ts` picks `fullScreenShell` (Screen + ScreenPrompts + ScreenUi) unless `deps.prompts` is given, and discards the wizard's inline output.
- `display/screen.ts` provides `Screen`: alternate screen, hidden cursor, breadcrumb (◇ done, ◆ current, ○ upcoming, current bold/brand, upcoming faint), owl panel (happy/love/shocked), wrapped content area with collapsible rows, faint help bar, 80×24 minimum with `TerminalTooSmallError`, resize handling, diffed segment drawing.
- `cli/screen-ui.ts` provides `ScreenUi`: intro, mode menu, an 80 ms spinner, the summary frame (warnings/failure in yellow only) held for FACE_PAUSE_MS before it reprints inline, and an inline uninstall.
- `display/cancellation.ts` centralises the ctrl+c error; `config/wizard.ts` decodes and validates `groups`; `messages.ts` adds the screen help, group opening, step heading and too-small texts.
- `Ui.installSummary`/`dispose` may now be async; `install.ts` and `run.ts` await them.
- Expects from part 2: `ScreenPrompts` to draw every wizard step as `ScreenFrame`s with breadcrumb, group opening, step counter and help text from the messages, and to read keys through `Screen.readKeys`. It draws a fake `█` caret, since the real cursor is hidden.
- Accessibility read of part 1: state cues survive without colour except the summary warnings; help contrast, the hidden cursor and the missing inline opt-out are open suggestions.

# Review: #175 — Security & privacy, part 1 of 2

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

Good enough to ship from a security view. `Screen` sanitizes every drawn text, the size error is sanitized, the screen is left on success, error, resize and exit, and groups decode strictly. One gap: no test pins the sanitizing.

## Findings

### 1. No test pins that Screen strips escape sequences from the texts it draws

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.test.ts:87`
- **What is wrong:** `Screen.render` is now the one sink for every text the full-screen setup draws — content lines (current items and role names read from the project, report lines with paths, the failure message), breadcrumb titles and the help bar. `ScreenFrame` promises that "every text is sanitized before it is drawn", and `screen.ts:308`, `:340` and `:360` call `sanitize`, but no test in `screen.test.ts` feeds an escape sequence or a control character through `render`. A later refactor of `wrappedLine`, `crumb` or `helpRow` that drops one call would let a file name or item on disk drive the terminal (OWASP A05 — terminal escape injection) without any test failing. Part 2's `ScreenPrompts` relies on this sanitizing for choice names, hints and warnings.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.test.ts`, add one test per text slot — a content line, a breadcrumb title and the help text, each holding for example `"a\u001b[2Jb\u0007"` — and assert the written output contains `ab` and neither the injected `\u001b[2J` after the frame's own clear nor `\u0007`.

## Digest

- `display/screen.ts` (new): `Screen` draws the full-screen shell in the alternate screen — breadcrumb, pinned owl (happy, love, shocked), wrapped content area with collapsible lines, help bar. Every text is passed through `sanitize`; `TerminalTooSmallError` below 80×24 fails closed before writing, and a shrinking resize leaves the screen and fails the key reader.
- `readKeys` switches raw mode on a TTY and restores it on stop; `leave` restores cursor, raw mode and normal screen, and also runs on process `exit`.
- `cli/screen-ui.ts` (new): `ScreenUi` implements `Ui` — intro, mode menu, spinner and summary as frames; holds the final pose, leaves the screen, reprints the summary inline; uninstall runs inline.
- `cli/run.ts`: without injected prompts the run builds the full-screen shell (`Screen`, `ScreenPrompts`, `ScreenUi`) and discards the wizard's inline output; `guard` prints the size error and exits 1. `session.ts`/`install.ts` let `installSummary` and `dispose` be async.
- `config/wizard.ts`: decodes `groups` strictly and validates unique ids, non-empty texts, known and singly listed sections, every section grouped and sections in group order. `messages.ts` adds the screen keys and `terminalTooSmall`.
- `wizard/build.ts` resolves groups against the asked sections; `prompts.ts` passes a `PromptStep` (section, groups, sanitized notes) in each prompt's context.
- `owl.ts` exports the owl poses; `renderer.ts` starts the owl in `unsure`.
- Expects part 2's `ScreenPrompts` to read keys through `Screen.readKeys`, reject control characters in typed input and draw only through `Screen.render`; and `wizard.json` to supply the groups and screen messages.

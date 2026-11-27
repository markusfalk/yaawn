# Review: #175

## Verdict

blocking: 3
findings: 42

- Correctness & robustness, cycle 1, part 1 of 2: The shell wiring, size check, exit paths and group validation are sound and well tested. One gap blocks: on ctrl+c or an error the shocked owl is drawn and left in the same instant, so AC-24's cancel pose is never visible. The config does not check that sections follow group order.
- Correctness & robustness, cycle 1, part 2 of 2: Grouping data, the reordered sections, the per-group counters and the prompt mechanics are correct. One blocker: at 80×24 the group opening is put above content that overflows the area, so it is cut off and the Overnight run opening never shows.
- Correctness & robustness, cycle 1, whole-change pass: The parts fit together: the six message keys and their placeholders, the group config and the asked groups, the PromptStep context, the ExitPromptError name, and the size error from Screen through ScreenPrompts to the dispatcher all line up. The part reports already hold the two blockers: the shocked owl on cancel, and the opening cut off at 80×24.
- Security & privacy, cycle 1, part 1 of 2: Good enough to ship from a security view. `Screen` sanitizes every drawn text, the size error is sanitized, the screen is left on success, error, resize and exit, and groups decode strictly. One gap: no test pins the sanitizing.
- Security & privacy, cycle 1, part 2 of 2: Good enough to ship from a security view. Typed input rejects every control character, all drawn text goes through `Screen`'s `sanitize`, ctrl+c fails closed with no write, and the "stays on this machine" group lines match the shipped `.yaawn/gitignore` (`yaawn-settings.json`). No secrets, no new dependencies, and no embedded instructions.
- Security & privacy, cycle 1, whole-change pass: Good enough to ship. Every text that part 2's ScreenPrompts draws, including notes and choice names, goes through part 1's Screen sanitize. ScreenPrompts ignores unsanitized `styled` names. The wizard output that run.ts discards is all drawn again on screen. Ctrl+c and a too-small terminal fail closed. The local/shared group lines match yaawn-settings.json in .yaawn/gitignore.
- API & contract design, cycle 1, part 1 of 2: Good enough to ship from a contract view. The CLI keeps its exit codes, the `wizard.json` `groups` format is strict and fails closed by file and field, and the new message keys and `Ui` widening are consistent. Two non-blocking points: one about the exit contract after a completed install, one about the `RunDeps.prompts` seam.
- API & contract design, cycle 1, part 2 of 2: Good enough to ship from a contract view. `Wizard` only gains a readonly `groups` field with a default, `ScreenPrompts` fits the `Prompts` seam, and the new `groups` block and message keys match the decoder. Three non-blocking points: a vague `line` key in the strict file format, a narrowed `Prompts` contract, and a third copy of the cancellation error.
- API & contract design, cycle 1, whole-change pass: The parts fit together: `ScreenPrompts` matches the seam part 1 calls, the six message keys and their placeholders match between `wizard.json` and the code, and the size error flows cleanly from `Screen` through the prompts to `guard`. One non-blocking point: the two parts pass different group lists to the breadcrumb. Good enough to ship.
- Performance & scalability, cycle 1, part 1 of 2: Good enough to ship from a performance view. Config validation and group resolution work on a handful of entries, and timers and key listeners are cleaned up. One non-blocking point: every frame, including each 80 ms spinner tick, clears and redraws the whole screen.
- Performance & scalability, cycle 1, part 2 of 2: The per-key path in `ScreenPrompts.interact` computes the frame head once per prompt and only rebuilds the small body per key; choice lists are windowed, and the per-prompt lookups (`positionOf`, `currentItems`, `itemLines`) are linear over a dozen sections or a handful of items. Nothing here does needless work that matters; good enough to ship from this perspective.
- Performance & scalability, cycle 1, whole-change pass: The two parts fit together without new cost. ScreenPrompts builds the head once per prompt, and each prompt's key listener is removed when the prompt ends. Group and section lookups stay linear over a dozen entries. The per-key full redraw is already part 1's finding. Good enough to ship from this perspective.
- Accessibility, cycle 1, part 1 of 2: The full-screen shell keeps state readable without colour in the breadcrumb (◇/◆/○) and reprints the summary inline, so nothing blocks. Four non-blocking gaps: warnings marked by colour only in the summary frame, help bar drawn faint, the real cursor hidden during text input, and no opt-out of the full-screen shell for screen-reader or zoomed-terminal users.
- Accessibility, cycle 1, part 2 of 2: Good enough to ship from an accessibility view. Group openings, per-group step counters, the shared-or-local lines, the focus pointer and the checkbox glyphs say things in text, not only in colour. Three non-blocking points about keyboard use in the new full-screen prompts.
- Accessibility, cycle 1, whole-change pass: The parts fit well for orientation cues, but together they hide how to operate the list and stage prompts: part 2 puts the key instructions into collapsible notes, and part 1 drops collapsible rows from the last one on and discards the inline copy. At 80×24 those instructions can't be read anywhere.
- Maintainability & clean code, cycle 1, part 1 of 3: The part is well structured: the cancellation contract now lives in one module, ScreenUi delegates cleanly, and names are intention-revealing. The findings are readability and duplication nits in the group validation and the new tests; nothing blocks shipping.
- Maintainability & clean code, cycle 1, part 2 of 3: Good enough to ship from a maintainability view: the screen, the prompts and the grouping code are small, well named and mostly declarative. Nine non-blocking points: hidden order coupling, a long `interact`, a few duplicated constants, a misleading helper name, and test helpers and assertions that are hard to read.
- Maintainability & clean code, cycle 1, part 3 of 3: The grouping data, the `WizardGroup` type and the new tests are clean, well named and follow the plan's Design Decisions 3, 4 and 12. Two small non-blocking points: positional section indexes in reordered test assertions, and one unread field. Good enough to ship.
- Maintainability & clean code, cycle 1, whole-change pass: The parts fit together cleanly: the cancellation contract, the group types and the message keys line up across config, wizard and screen. Three non-blocking duplications show only across parts: test doubles, the owl pose map, and the 80×24 minimum in the help text. Good enough to ship.

## Blocking findings

### 1. The shocked owl on cancel or error is drawn and replaced by the normal screen at once, so it is never seen (AC-24)

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.ts:147`
- **What is wrong:** `ScreenUi.dispose` calls `screen.showPose("shocked")` and then `screen.leave()` straight away. The `leave()` call writes `?1049l` in the same synchronous turn, so the terminal shows the normal screen before the shocked frame is ever presented. The inline renderer is not asked to show a face either (the owl there was never started), so after ctrl+c in the wizard, on the mode menu, or after an error, the Developer sees no shocked owl at all. AC-24 and Design Decision 17 ask for the shocked pose on cancel or error. The success path holds its final frame with `await delay(this.pauseMs)` in `installSummary`. The cancel path has no pause. The tests "shows the shocked owl when disposed after ctrl+c" and "leaves the alternate screen…" only prove that the frame bytes were written, not that the frame stays up.
- **Suggested change:** in `packages/workflow/cli/src/cli/screen-ui.ts`, hold the shocked frame before leaving, as `installSummary` does: make `dispose` return a promise that renders the shocked pose, awaits `delay(this.pauseMs)`, and leaves in a `finally`. Widen `Ui.dispose` in `packages/workflow/cli/src/cli/session.ts` to `void | Promise<void>`, and `await ui.dispose(...)` in the catch of `Installer.run` (`packages/workflow/cli/src/cli/install.ts`) and in `chooseMode`'s catch. Add a test that the screen is not left before the pause ends, for example with `pauseMs` and fake timers.
- **Action:** fixed — `ScreenUi.dispose` now draws the shocked pose, holds it `pauseMs` and leaves in `finally`; `Ui.dispose` returns `void | Promise<void>` and is awaited in `Installer.run`, `chooseMode` and the uninstall path; new hold test, `packages/workflow/cli/src/cli/screen-ui.ts`

### 3. Group opening is scrolled off the top at 80×24, so Overnight run never shows it

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:237`
- **What is wrong:** `stepLines` puts the opening first, above the step heading, description, notes and prompt. The screen shows 20 content rows at 80×24 (width 67) and drops the top lines on overflow. My count for the first Overnight prompt in a real run: opening 9 lines, heading 1, stage-choices description 8, model and effort keep-hint notes 3 + 4, blank 1, "implement agent" 1, one line per agent. That is at least 28 lines, so the whole "Group 3 of 3 — Overnight run" header, the shared-or-local line and most of the step list are never visible. This breaks AC-5, AC-6 and AC-11 at the minimum size (AC-19). Team content hits the same problem in a project with two or more Definition of Done items (opening 11 + heading/description 3 + items + hint + prompt > 20), which is the teammate case in AC-18. The test at `screen-prompts.test.ts:226` hides this because it asks through `stepFrame` without notes. Even so, my count for that frame is 21 lines, one more than fits, so the "Group 3 of 3" line should already drop. I could not run it to confirm.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep the opening visible: show it in a frame of its own before the group's first prompt, or shorten the description and notes, not the opening, when the frame is taller than the content area. In `screen-prompts.test.ts`, add a test that runs `runWizard` to the first Overnight Stages prompt, with the stage hints and agent choices, and asserts that the last frame contains "Group 3 of 3 — Overnight run" and the group's line. Add the same test for Team content with several existing Definition of Done items.
- **Action:** fixed — an overflowing frame now leaves out collapsible rows (section description, prompt notes) behind one "…" before dropping top rows, so the opening and prompt stay visible at 80×24; runWizard tests for the first Overnight Stages prompt and Team content with several Definition of Done items, `packages/workflow/cli/src/display/screen.ts`, `packages/workflow/cli/src/wizard/screen-prompts.ts`

### 20. Key instructions in prompt notes are the first rows dropped at 80×24, and their inline copy is discarded

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:308`
- **What is wrong:** Part 2 passes the item hint as the last note (`itemLines` in `wizard/prompts.ts:577`, for example `roleEmptySubmit`: "press enter on an empty name to finish"). It passes the stage keep hints ("Press enter to keep the shown model/effort") the same way. `noteLine` marks every note collapsible. Part 1's `shortened` (`display/screen.ts:443`) leaves rows out "from the last one on", so the hint goes first, behind a bare "…". `run.ts:168` throws away the wizard's inline log, the only other copy. The help bar for text input says only "enter submit · ctrl+c cancel". A Developer with a large font at 80×24, in a project with several roles, or on the first Overnight frame, gets no cue on how to finish the list or keep a default. Their only known way out is ctrl+c, which cancels the whole setup. Neither part could see this alone. Blocking because it can trap a keyboard user, though only when the frame overflows.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep instruction notes on screen. Let `PromptStep` carry the hint apart from the item list, for example a `hint` field set by `withNotes`/`itemLines`/`stageHints` in `packages/workflow/cli/src/wizard/prompts.ts`. Draw the hint as a non-collapsible line next to the prompt, and make only the listed items and the description collapsible. Add a frame test at 80×24 with many roles that expects the "press enter on an empty name to finish" text to be visible.
- **Action:** fixed — instruction texts move to a new non-collapsible `PromptStep.hints` drawn right above the prompt (empty-submit and role finish hints, model/effort keep hints on their own prompts); only description and listed items stay collapsible; 80×24 frame tests for many roles and the effort prompt, packages/workflow/cli/src/wizard/prompts.ts, packages/workflow/cli/src/wizard/screen-prompts.ts

## Non-blocking findings

### 2. A group's section order is never checked or used, so a section added out of group order is asked outside its group

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/wizard.ts:239`
- **What is wrong:** the asking order comes from the `sections` array: `runWizard` walks `wizard.sections`, and `askedGroups` in `packages/workflow/cli/src/wizard/build.ts:174` filters the sections in config order. Each group's `sections` list ("in asking order", per the `SectionGroup` doc) only decides membership. `validateWizard` checks membership but not that the `sections` array equals the groups' lists concatenated. Say a new step is appended at the end of `sections` but listed under Team content. The file passes validation, and the step is asked after the Overnight run steps with the breadcrumb pointing back to Team content, so it is counted as "Step 6 of 6" of a group that already closed. That breaks AC-1, AC-3 and AC-12 for that config. Design Decision 8 and Question 4 promise to fail closed when a step is added and not re-grouped. The bundled `wizard.json` is in the right order today, so this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/config/wizard.ts`, add a check after `validateEverySectionGrouped`: the ids of `wizard.sections` must equal `wizard.groups.flatMap((group) => group.sections)`. Fail at `sections[<first mismatching index>].id` with "must follow the order of the groups". Add a matching case to the error table in `config.test.ts`.
- **Action:** fixed — new `validateGroupOrder` after `validateEverySectionGrouped` fails closed at `sections[<i>].id` with "must follow the order of the groups" when the sections array differs from the groups' lists concatenated; new "section listed out of group order" case in `config.test.ts`, `packages/workflow/cli/src/config/wizard.ts`

### 4. Default-on-enter, validation warning and required-checkbox paths are untested

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:145`
- **What is wrong:** `input` submits `config.default` when enter is pressed with nothing typed, and keeps the prompt open with the validator's text when validation fails. `checkbox` refuses an empty answer with `noneSelected` while it is required. The model, effort and review-cycles prompts and every list prompt depend on these paths. No test in `screen-prompts.test.ts` covers them. No test checks that ctrl+c rejects with `name: "ExitPromptError"`; ctrl+c only ends the tests.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, add tests for these cases: enter on an empty input with a default resolves to the default; a rejecting validator shows its text and keeps the prompt open until valid input arrives; enter on a required checkbox with nothing checked shows the none-selected warning; ctrl+c rejects with an error named `ExitPromptError`.
- **Action:** fixed — tests added for default on enter, the validator's text, staying open after a rejected answer, the required-checkbox `noneSelected` warning, and ctrl+c rejecting with `ExitPromptError`, `packages/workflow/cli/src/wizard/screen-prompts.test.ts`

### 5. No test pins that Screen strips escape sequences from the texts it draws

- **Perspective:** Security & privacy
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.test.ts:87`
- **What is wrong:** `Screen.render` is now the one sink for every text the full-screen setup draws — content lines (current items and role names read from the project, report lines with paths, the failure message), breadcrumb titles and the help bar. `ScreenFrame` promises that "every text is sanitized before it is drawn", and `screen.ts:308`, `:340` and `:360` call `sanitize`, but no test in `screen.test.ts` feeds an escape sequence or a control character through `render`. A later refactor of `wrappedLine`, `crumb` or `helpRow` that drops one call would let a file name or item on disk drive the terminal (OWASP A05 — terminal escape injection) without any test failing. Part 2's `ScreenPrompts` relies on this sanitizing for choice names, hints and warnings.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.test.ts`, add one test per text slot — a content line, a breadcrumb title and the help text, each holding for example `"a\u001b[2Jb\u0007"` — and assert the written output contains `ab` and neither the injected `\u001b[2J` after the frame's own clear nor `\u0007`.
- **Action:** fixed — added an `it.each` test that renders an escape sequence and a bell in a content line, a breadcrumb title and the help text and asserts the frame keeps the text without the injected clear or the bell, `packages/workflow/cli/src/display/screen.test.ts`

### 6. A resize below 80×24 during the install turns a completed install into exit 1 with "run the setup again"

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.ts:139`
- **What is wrong:** `installSummary` prints the full summary inline (with the success outro when `failure` is undefined) and then calls `screen.throwIfTooSmall()`. `Installer.run` rethrows, and `guard` prints the `terminalTooSmall` text ("… Enlarge the terminal and run the setup again.") and exits 1. The documented CLI contract (`run`: "0 on success, 1 on any failure") then reports failure for an install that wrote every file and printed its success outro. A script running `npx @yaawn/workflow && …` stops, and the Developer is told to rerun a setup that already finished. AC-21 says "after a resize … exits with an error", so the exit 1 may be intended. That is why this is non-blocking. The message still describes the wrong state.
- **Suggested change:** in `packages/workflow/cli/src/cli/screen-ui.ts`, once the install has finished and its summary is printed inline, do not throw the size error. Either return normally (exit 0) and print the size note as a warning line, or keep exit 1 but use a separate message key that says the setup finished and only the full-screen view was left because the terminal shrank. Settle which one AC-21 means for a finished install.
- **Action:** fixed — exit 1 kept (AC-21), but a successful install that shrank below 80×24 now ends with the new `terminalTooSmallAfterInstall` text (setup finished and wrote its files, no need to rerun); a failed install keeps `terminalTooSmall`; `packages/workflow/cli/src/cli/screen-ui.ts`, `display/screen.ts`, `config/messages.ts`, `config/wizard.json`, test in `cli/screen-ui.test.ts`

### 7. `RunDeps.prompts` silently switches the whole shell, but its doc and `createUi`'s doc do not say so

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run.ts:56`
- **What is wrong:** `runChecked` picks the shell from `deps.prompts === undefined` (`run.ts:107`). Passing any `prompts` swaps the wizard's prompt functions. It also drops the full-screen intro, mode menu, spinner and summary for the inline `Renderer`. The doc on `prompts` only says "by default the full-screen prompts". The doc on `createUi` still says it "asks the mode and uninstall questions", but in the default shell `ScreenUi` asks the mode and `createUi`'s result is only the inline fallback. The production clack prompts are no longer reachable. The harness works around this hidden switch: `Script.fullScreen` drops `prompts`, and a `prompts` given together with `fullScreen: true` is ignored without notice (`run.test-harness.ts:212`).
- **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, document the contract on `prompts`: given, the run uses the inline shell with these prompts and `createUi`'s renderer. Omitted, it uses the full-screen shell. Reword `createUi`'s doc to say it creates the inline renderer, which the full-screen shell uses for the uninstall and the final summary. An explicit `shell?: "full-screen" | "inline"` dependency would also remove the hidden switch.
- **Action:** fixed — docs on `RunDeps.prompts` (giving it picks the inline shell) and `createUi` (the inline renderer, used by the full-screen shell only for the uninstall and the summary after leaving) reworded, `Script.fullScreen` notes `prompts` is ignored; `packages/workflow/cli/src/cli/run.ts`, `cli/run.test-harness.ts`

### 8. The `groups[].line` key in wizard.json names its layout, not its meaning

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:6`
- **What is wrong:** each group's text that says whether its answers are shared with the team or stay on this machine is stored under `line`, and `WizardGroup.line` (`packages/workflow/cli/src/wizard/wizard.ts:63`) copies the name. "line" says how the text is drawn, not what it means. Sections next to it already use `description` and `note` for their texts. The decoder is strict (`GROUP_KEYS`), so renaming the key later breaks every copy of the file, and a reader of the format or the exported type cannot tell what belongs there without the doc comment.
- **Suggested change:** in `packages/workflow/config/wizard.json`, rename the key to say what it holds, for example `sharing`. Rename `WizardGroup.line` in `packages/workflow/cli/src/wizard/wizard.ts` the same way, and the matching `GROUP_KEYS` entry and `SectionGroup` field in `config/wizard.ts` (part 1) with it.
- **Action:** fixed — group key renamed `line` → `sharing` in `packages/workflow/config/wizard.json`, `SectionGroup`/`GROUP_KEYS` in `cli/src/config/wizard.ts`, `WizardGroup` in `cli/src/wizard/wizard.ts`, its readers and tests

### 9. `ScreenPrompts` implements `Prompts` but drops parts of its contract without saying so

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:62`
- **What is wrong:** the `Prompts` interface promises that `SelectChoice.styled` is "shown instead of name" and that a checkbox `hint` is "shown next to the choice while it is focused". `ScreenPrompts` always draws the plain `name` (`choiceLine`, line 361) and draws the hint on its own line below the choice. Today only the inline metrics picker passes `styled`, so nothing breaks. But a caller that swaps in `ScreenPrompts` for a prompt with styled names loses the colour with no notice, and the class doc does not list what it leaves out. Ignoring `styled` is the safer choice (the security pass relies on it), so the fix is to state it, not to change it.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, add to the `ScreenPrompts` class doc that it ignores `SelectChoice.styled` and draws a focused checkbox's hint below the choice. Optionally loosen the `styled` doc in `prompts.ts` (part 1) to "may be shown instead of name".
- **Action:** fixed — `ScreenPrompts` class doc states it ignores `SelectChoice.styled` and draws a focused checkbox's hint below the choice; `styled`/`hint` docs in `prompts.ts` loosened; `packages/workflow/cli/src/wizard/screen-prompts.ts`, `wizard/prompts.ts`

### 10. The cancellation error contract is copied a third time as a private helper

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:47`
- **What is wrong:** the contract between every prompt implementation and the dispatcher's `isPromptCancellation` (`cli/errors.ts:58`) is an `Error` whose `name` is the string `"ExitPromptError"`. `ScreenPrompts` adds a third private `cancelled()` that builds it, next to the ones in `wizard/prompts.ts:94` and `display/renderer.ts:24`. Nothing ties the copies to the check, so a change to the name in one place makes ctrl+c in that shell look like a failure and print an error instead of a clean cancel.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, drop the local `cancelled()` and import one exported constructor, for example `promptCancelled()` exported from `wizard/prompts.ts`. Have the `renderer.ts` copy and `isPromptCancellation` use the same exported name constant.
- **Action:** fixed — one `promptCancelled()` and `PROMPT_CANCELLED_NAME` in new `packages/workflow/cli/src/display/cancellation.ts` (display, not `wizard/prompts.ts`, to avoid an import cycle), used by `screen-prompts.ts`, `prompts.ts`, `renderer.ts` and `isPromptCancellation` in `cli/errors.ts`

### 11. The shell gets the configured group titles, while the wizard steps get the asked groups

- **Perspective:** API & contract design, Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run.ts:143`
- **What is wrong:** part 1 builds the breadcrumb list for `ScreenUi` (intro, mode menu, spinner, summary) and for `ScreenPrompts`' `upcomingGroups` from every configured group in `config.wizard.groups`. Part 2's wizard frames draw it from `PromptStep.groups`. Those are the asked groups that `askedGroups` in `wizard/build.ts` resolves, and that list leaves out any group whose sections were all skipped. Both lists are typed and documented as "the wizard groups" (`ScreenUiOptions.groups`, `PromptStep.groups`), but they hold different data. If a group drops out, the breadcrumb shows N groups before and after the wizard and N−1 during it, and "Group {index} of {total}" disagrees with the bar around it. The shipped `wizard.json` never empties a whole group, because `agents`, `github-projects` and `stage-choices` are always asked. So this cannot happen today, and that is why it is non-blocking. Still, the contract between the two parts is unstated and easy to break when a section or group is added.
- **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, document on `fullScreenShell` (and on `ScreenUiOptions.groups` in `cli/screen-ui.ts`) that the shell shows every configured group, while the wizard frames show only the asked ones. Or pass one shared source: build the wizard's asked group titles once and hand them to both `ScreenUi` and `ScreenPrompts`. Either way, the two group lists should say which one they are.
- **Raised again:** Maintainability & clean code, cycle 1
  - **Severity:** non-blocking
  - **Location:** `packages/workflow/cli/src/cli/run.ts:161`
  - **What is wrong:** `fullScreenShell` gives `ScreenUi` and `ScreenPrompts` the configured group titles (line 168), while the wizard's own frames use the groups with an asked step. The doc comment (lines 161–164) and `ScreenUiOptions.groups` in `screen-ui.ts:35` both describe the mismatch and add "Both match while every group has a step that is always asked". That is a comment standing in for a single source of truth. The coupling is invisible in the code and breaks silently once a group holds only skippable steps (`comments.md`: don't use comments to excuse unclear code).
  - **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, derive the breadcrumb groups from the same source the wizard uses: compute the asked groups once, or let `ScreenPrompts` hand its current groups to `ScreenUi`. Then drop the caveat sentences from the `fullScreenShell` doc comment and from `ScreenUiOptions.groups`.
- **Action:** fixed — `ScreenPrompts` owns the breadcrumb group titles (configured groups until a wizard prompt arrives, then its asked groups) behind a `groupTitles` getter; `ScreenUi` reads them from its prompts, its `groups` option and the caveat sentences are gone, `packages/workflow/cli/src/wizard/screen-prompts.ts`, `packages/workflow/cli/src/cli/screen-ui.ts`, `packages/workflow/cli/src/cli/run.ts`

### 12. Every frame clears and repaints the whole screen, also on each 80 ms spinner tick

- **Perspective:** Performance & scalability
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:221`
- **What is wrong:** `Screen.render` writes `CLEAR_SCREEN` and then redraws the breadcrumb, the owl, every content row and the help bar. It also re-sanitizes and re-wraps all the content each time. `ScreenUi.installing` (`packages/workflow/cli/src/cli/screen-ui.ts:106`) calls it every `SPINNER_INTERVAL_MS` (80 ms), about 12 times a second, only to change one spinner glyph. Each keypress in a prompt also triggers a full render. The work is small on a local terminal, but it is needless: a full clear followed by a redraw sends the whole frame each time, which is noticeable over SSH or on slow terminal emulators. Clearing first and drawing afterwards is also what makes the screen flicker during the install. The content rows are already padded to the area's width, so most of the clear is redundant.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, drop the full `CLEAR_SCREEN` from `render`. Overwrite the rows in place, since they are already padded, and erase only what the new frame leaves over: erase-to-end-of-line on the breadcrumb and help rows, and blank the content rows below the last drawn one. Alternatively, in `packages/workflow/cli/src/cli/screen-ui.ts`, have the spinner tick redraw only its own content row instead of calling `render` with the full frame.
- **Action:** fixed — `Screen.render` writes only the changed segments (cursor-placed rows with erase-to-end-of-line) instead of clearing and repainting; a clear only after enter, leave or resize; frame test helpers read output through a new virtual-terminal test harness, packages/workflow/cli/src/display/screen.ts

### 13. Warnings and the failure in the full-screen summary are told apart by colour only

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.ts:205`
- **What is wrong:** `summaryLines` and `reportLine` (lines 205–216) mark skipped-step warnings, warning report lines and the install failure only with `style: "warning"`, which is yellow, or plain text under NO_COLOR or on a terminal without colour. The inline renderer gives the same lines a symbol (clack `log.warn` ▲, `log.error` ■), but the summary frame has none. A colour-blind Developer, or one with NO_COLOR set, cannot tell a warning or the failure from a normal report line while the frame is held. Yellow on a light background is also low contrast. The inline reprint after the screen is left reduces the impact, so this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/cli/screen-ui.ts`, put a text marker in front of warning lines and the failure line in `summaryLines`/`reportLine`, for example `▲ ` for warnings and `■ ` for the failure, matching the inline renderer. Keep the `warning` style as well, so colour is an extra cue and not the only one.
- **Action:** fixed — summary warnings and warning report lines start with `▲ `, the failure with `■ ` (the inline renderer's symbols), `warning` style kept as an extra cue; tests in `cli/screen-ui.test.ts`, `packages/workflow/cli/src/cli/screen-ui.ts`

### 14. The help bar with the only key instructions is drawn faint

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:424`
- **What is wrong:** `helpRow` draws the help text with `palette.muted`, which is SGR 2 (faint). This bar is the only place the full-screen shell explains its keys ("↑/↓ navigate · space select · enter submit · ctrl+c cancel", AC-22/AC-23), and many terminal themes render faint text with low contrast. That makes the operating instructions the hardest text to read on screen. Muting the upcoming breadcrumb groups is fine, because their ○ symbol carries the state.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, draw the help text in `helpRow` without `palette.muted`: plain text, or plain text with only the separators muted. The key instructions then keep full contrast.
- **Action:** fixed — `helpRow` draws the help text plain instead of faint (breadcrumb stays muted); test in `display/screen.test.ts`, `packages/workflow/cli/src/display/screen.ts`

### 15. The terminal cursor stays hidden while the Developer types an answer

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:196`
- **What is wrong:** `enter()` writes `HIDE_CURSOR` once and the cursor stays hidden for the whole session, text prompts included, where part 2 draws a fake `█` caret instead. Screen magnifiers that follow the text cursor (macOS Zoom, Windows Magnifier) and terminal screen readers track the real cursor. They lose the input position and stay at wherever the last cursor move left it, often the help bar or the last content row.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, let a frame name an optional cursor position, for example a `cursor?: { row, column }` field on `ScreenFrame` relative to the content area. When it is set, `render` moves the real cursor there and shows it with `SHOW_CURSOR`; otherwise it hides it. The text prompt can then pass the caret position instead of relying on the drawn `█` alone.
- **Action:** fixed — new `ContentLine.caret`; `Screen` maps it through wrapping to a screen position and shows the real cursor there, hidden otherwise or when the caret row is cut off; the text prompt passes its caret and drops the drawn `█`; tests in `screen.test.ts` and `screen-prompts.test.ts`, `packages/workflow/cli/src/display/screen.ts`, `wizard/screen-prompts.ts`

### 16. No way to keep the setup inline for screen-reader or zoomed-terminal users

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run.ts:115`
- **What is wrong:** Only the test seam `deps.prompts` selects the shell, so every real run uses the alternate screen. That screen redraws by cursor positioning and writes only the changed segments, which terminal screen readers announce as fragments or not at all. It also needs at least 80×24 and otherwise fails closed (`Dispatcher.guard`, line 319). A low-vision Developer who enlarges the terminal font often has fewer than 24 rows or 80 columns, and before this change they could complete the setup inline at any size. Design Decision 16 chose "no inline fallback" for a too-small terminal, so this is non-blocking and left to the human. The impact is still that some Developers cannot run the setup at all.
- **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, let the Developer opt into the inline shell, for example with an environment variable or a `--inline` option read before `fullScreenShell` is chosen. That opt-in path builds the inline `Shell` with the existing prompts, as the `deps.prompts` branch already does. Name the opt-in in the `terminalTooSmall` message, so a Developer below 80×24 has a way forward. If Decision 16 stands, record that choice.
- **Action:** fixed — `YAAWN_INLINE=1` (exact value only) opts into the inline shell with the clack prompts; the default stays full-screen and a too-small terminal still fails closed, so Decision 16 holds as an explicit opt-in, not a fallback; `terminalTooSmall` and `help` name the opt-in; run-install tests at 70×20 (opt-in covered via the uninstall flow), `packages/workflow/cli/src/cli/run.ts`, `packages/workflow/config/wizard.json`

### 17. Text input cannot move the caret, so fixing a typo means deleting everything after it

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:366`
- **What is wrong:** `edited` only appends printable keys and removes the last character on backspace. Left/right, home/end and delete do nothing: their escape sequences fail `PRINTABLE` and are dropped without any feedback. The caret is always drawn at the end (`typedLine`). The clack text prompt that this replaces let the Developer move the caret. Now a typo early in a long answer, such as a verification command, a role description or a GitHub project, must be fixed by deleting every character after it and typing them again. That costs a lot for keyboard-only and motor-impaired users. The help bar (`enter submit · ctrl+c cancel`) gives no hint of the limit either.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep a caret index next to `typed` in `input`. Make `edited` handle `left`/`right` (and `home`/`end`, `delete`), insert printable text at the caret, and remove the character before the caret on backspace. Draw `CARET` at that index in `typedLine`. Add a frame test in `screen-prompts.test.ts` that types `abd`, presses left, types `c`, and expects `› abc█d`-style output with the submit returning `abcd`.
- **Action:** fixed — the text prompt keeps a caret index: left/right, home/end, delete, backspace before the caret, input inserted at the caret, real cursor placed at it; tests incl. `abd` ← `c` → `abcd`, `packages/workflow/cli/src/wizard/screen-prompts.ts`

### 18. A single-choice prompt advertises "space select", but space does nothing there

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:88`
- **What is wrong:** `select` shows `screenHelpChoices` (`↑/↓ navigate · space select · enter submit · ctrl+c cancel`), but its key handler only moves on up/down and submits on enter. A space press is ignored with no visible change. A Developer who follows the help bar on the mode choice, a stage agent or Pull Request After Verification presses space, sees nothing happen, and cannot tell whether the key was ignored or the prompt is stuck. Design Decision 15 and AC-22 fix this help text for every choice prompt, so the text itself should stay. That is why this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, keep the plan's help text and make the key it names work in `select`: treat `space` like a submit of the focused choice, for example `(isSubmit(key) || key.name === "space") && chosen !== undefined`. Add a test in `screen-prompts.test.ts` that space on a select prompt resolves with the focused value.
- **Action:** fixed — space submits the focused choice of a select like enter, help text unchanged; test replaced to resolve the focused value on space, `packages/workflow/cli/src/wizard/screen-prompts.ts`

### 19. The scroll ellipsis does not say how many choices are hidden

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:323`
- **What is wrong:** a choice list longer than the window (8 by default, for example Languages in a project with many detected languages) shows a bare muted `…` above or below the visible choices. It is dim and does not say how many choices are hidden or that the arrow keys reveal them. A Developer with low vision, or a screen reader reading the terminal, can easily miss that there are more options to check. Because the list wraps around, they may not find them at all.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, make `windowLines` write the hidden count, for example `… 3 more` (from `start` above and `items.length - end` below), through a new message key in `packages/workflow/config/wizard.json` so it stays translatable. Update the two `"…"` expectations in `screen-prompts.test.ts`.
- **Action:** fixed — the list marker reads `… {count} more` from the new `screenMoreChoices` message; 2 tests on an 11-choice select (the existing `…` expectations were the collapsed-text marker and are handled by #21), `packages/workflow/cli/src/wizard/screen-prompts.ts`, `packages/workflow/config/wizard.json`

### 21. A collapsed-text "…" looks the same as the "more choices" "…" and gives no way to read what was left out

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:49`
- **What is wrong:** Part 1's `ELLIPSIS` stands in for rows that `shortened` left out, and those rows can't be shown again from the keyboard. Part 2's `MORE` (`wizard/screen-prompts.ts:25`) marks choices hidden above or below the window, which the arrow keys reveal. Both are the same bare, faint "…", and on a long frame like the Overnight stages both can show at once. A Developer can't tell that one marks dropped text that only a larger terminal brings back, while the other marks options they can reach with ↑/↓. Part 2's finding on the hidden-choice count covers only the list marker.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, replace the bare `ELLIPSIS` text with a message from `packages/workflow/config/wizard.json`, for example "… (some text hidden — enlarge the terminal to see it)", so the screen tells it apart from the list's "… n more" marker.
- **Action:** fixed — the collapsed-text marker is the new `screenTextHidden` message "… text hidden — enlarge the terminal to see it", one muted sanitized row; expectations updated, `packages/workflow/cli/src/display/screen.ts`, `packages/workflow/config/wizard.json`

### 22. `validateGroups` runs six checks over three mutable sets in one 30-line function

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/wizard.ts:249`
- **What is wrong:** `validateGroups` checks the empty array, the texts, unique group ids, non-empty section lists, known section ids, and single listing — all in nested `forEach` loops that mutate `groupIds` and `groupedIds`. It is about 30 lines with two nesting levels, against "functions should do one thing" and "keep functions small (preferably under 20 lines)" in `yaawn-clean-code.typescript.instructions.md`. The sibling checks right below it (`validateEverySectionGrouped`, `validateGroupOrder`) are already split into one function per rule.
- **Suggested change:** in `packages/workflow/cli/src/config/wizard.ts`, split `validateGroups` into one function per rule, in the style of `validateUniqueIds`: for example `validateUniqueGroupIds(groups, at)`, `validateGroupSections(group, groupAt, sectionIds)` for the non-empty and known-id checks, and `validateSingleListing(groups, at)`. Call them in order from `validateWizard`.
- **Action:** fixed — `validateGroups` split into `validateGroupSections`, the widened `validateUniqueIds` and `validateSingleListing`, same error paths and order, `packages/workflow/cli/src/config/wizard.ts`

### 23. `validateGroupTexts` copies `validateRequiredTexts` with only the key list changed

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/wizard.ts:279`
- **What is wrong:** `validateGroupTexts` (lines 279–285) is a line-for-line copy of `validateRequiredTexts` (lines 364–370). Only the object type and the key tuple differ. This breaks DRY (`yaawn-clean-code.typescript.instructions.md`, §3): a change to how a required text is checked (trimming, the error wording) now has to be made twice.
- **Suggested change:** in `packages/workflow/cli/src/config/wizard.ts`, replace both functions with one generic helper, such as `requireTexts<T>(object: T, names: readonly (keyof T & string)[], at: JsonLocation)`. Call it with `["id", "title", "description"]` for a section and `["id", "title", "sharing"]` for a group.
- **Action:** fixed — one generic `validateRequiredTexts` with `SECTION_TEXTS` and `GROUP_TEXTS` replaces the copy, `packages/workflow/cli/src/config/wizard.ts`

### 24. The `FakeTerminal` test double is copied into every new screen test file

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.test.ts:19`
- **What is wrong:** `screen-ui.test.ts:19-40` and `display/screen.test.ts:32-52` each declare the same `FakeTerminal` class: an 80×24 terminal with no colours, a `text` record, and `resize`. The change also adds a shared `virtual-terminal.test-harness.ts`, which both files already import `screenText` from. Copied test doubles drift apart when one copy changes, which hurts test readability and maintenance (DRY, `unit-tests.md`).
- **Suggested change:** move `FakeTerminal`, with its `resize`, into `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts` and export it. Then, in `packages/workflow/cli/src/cli/screen-ui.test.ts` and `packages/workflow/cli/src/display/screen.test.ts`, delete the local classes and import the shared one. `BasicColourTerminal` can extend the shared class.
- **Action:** fixed — one exported `FakeTerminal` in `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts`, local copies removed from `screen-ui.test.ts` and `screen.test.ts`

### 25. screen-ui tests repeat the same summary literal, event-loop tick and raw key code

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.test.ts:163`
- **What is wrong:** These tests repeat a few values instead of naming them:
  - The success summary `{ warnings: [], lines: [], outroValues: config.outroValues() }` is written out nine times.
  - `await new Promise((resolve) => setImmediate(resolve))` is repeated at lines 69, 83, 283 and 305.
  - Line 306 writes the raw key `"\u001b[B"`, while `ENTER` and `CTRL_C` have names.

  Readers have to re-parse the same noise in every test, and a test's intent shows less than its setup ("keep test setup focused and minimal", `yaawn-clean-code.typescript.instructions.md` §7).
- **Suggested change:** in `packages/workflow/cli/src/cli/screen-ui.test.ts`, make three changes:
  - Add `const SUCCESS = { warnings: [], lines: [], outroValues: config.outroValues() }` and spread it into the failure and warning variants.
  - Add `function nextTick(): Promise<void>` and use it in all four places.
  - Add `const DOWN = "\u001b[B"` next to `ENTER`.
- **Action:** fixed — `SUCCESS` summary constant, shared `nextTick()` and `DOWN`, `packages/workflow/cli/src/cli/screen-ui.test.ts`

### 26. screen.test.ts builds a Screen by hand once and repeats the same three-line setup in most tests

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.test.ts:118`
- **What is wrong:** The first test (lines 118–126) writes out the full `new Screen({...})` options, although the `screenOn(terminal)` helper defined at line 105 does exactly that. About fifteen more tests open with the same `new FakeTerminal(); screenOn(terminal); screen.enter();` lines, while `drawnScreen` and `drawnOnEnteredScreen` cover only some of them. The setup is duplicated, and the tests read less clearly than they could.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.test.ts`, use `screenOn(terminal)` in the first test. Add one helper, for example `enteredScreen(terminal = new FakeTerminal())`, that returns `{ screen, terminal }` already entered, and use it in the tests that now repeat the three lines.
- **Action:** fixed — first test uses `screenOn`, new `enteredScreen()` helper replaces the repeated setup, `packages/workflow/cli/src/display/screen.test.ts`

### 27. Group validation cases hard-code group positions and list lengths of the bundled wizard.json

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:529`
- **What is wrong:** The new cases address groups as `group(f, 0)`, `group(f, 1)` and `group(f, 2)`. They expect the paths `"groups[1].sections[5]"` and `"groups[2].sections[4]"`, which hold only while Team content has exactly five steps and Overnight run exactly four. The same file already names section positions with constants (`REPO_AGENTS_INDEX`, `STAGE_CHOICES_INDEX`, …), but these magic numbers carry no name. A reader cannot tell why the index is 5, and a step added to a group breaks three cases without saying why.
- **Suggested change:** in `packages/workflow/cli/src/config/config.test.ts`, add named constants such as `CODING_AGENTS_GROUP = 0`, `TEAM_CONTENT_GROUP = 1`, `OVERNIGHT_GROUP = 2` and `TEAM_CONTENT_STEPS = 5`, `OVERNIGHT_STEPS = 4`. Build the expected paths from them, for example `` `groups[${TEAM_CONTENT_GROUP}].sections[${TEAM_CONTENT_STEPS}]` ``.
- **Action:** fixed — named group and step-count constants build the group cases and expected paths, `packages/workflow/cli/src/config/config.test.ts`

### 28. Inline opt-in tests hide why they go through uninstall, and reuse the opt-in constant for the opposite case

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run-install.test.ts:790`
- **What is wrong:** "completes inline … when YAAWN_INLINE is 1" and "never enters the alternate screen …" run the uninstall flow (`mode: MODE_UNINSTALL, confirm: true`) to show an install-path behaviour. Neither the test names nor a helper say why. Also, "stays full-screen … when YAAWN_INLINE is not exactly 1" (line 816) spreads `INLINE_OPT_IN_BELOW_MINIMUM` and then overrides its `env`, so a constant named "opt-in" stands for a run that does not opt in. Both make the tests harder to read (intention-revealing names, `meaningful-names.md`).
- **Suggested change:** in `packages/workflow/cli/src/cli/run-install.test.ts`, split the constant into `BELOW_MINIMUM_FULL_SCREEN = { fullScreen: true, columns: 70, rows: 20 }` and `INLINE_OPT_IN = { env: { YAAWN_INLINE: "1" } }`, and compose them per test. Put the uninstall answers in a named constant, such as `UNINSTALL_WITHOUT_WIZARD_PROMPTS`, whose name says that this run is inline without driving the wizard's prompts.
- **Action:** fixed — `BELOW_MINIMUM_FULL_SCREEN`, `INLINE_OPT_IN` and `UNINSTALL_WITHOUT_WIZARD_PROMPTS` composed per test, `packages/workflow/cli/src/cli/run-install.test.ts`

### 29. The group opening depends on reading `askedSection` before `interact` overwrites it

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:187`
- **What is wrong:** `interact` calls `this.frameOf(...)` and only then sets `this.askedSection`. `stepLines` (line 256) reads `this.askedSection` as "the section of the previous prompt" to decide whether to draw the group opening. The behaviour depends on the order of two lines in another method, and nothing says so. Swap them and the opening never shows. That is temporal coupling through mutable state, against the function-coupling rule (keep methods independent of each other).
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, pass the previous section into `frameOf`/`stepLines` explicitly (for example `const previous = this.askedSection; this.askedSection = section; const frame = this.frameOf(step, previous);`), or rename the field to `previousSection` and update it in one place right after the frame is built, so the dependency shows in the signature.
- **Action:** fixed — the previous section is passed explicitly to `frameOf`/`stepLines`, `packages/workflow/cli/src/wizard/screen-prompts.ts`

### 30. `interact` is about 50 lines of nested closures with two mutable flags

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:180`
- **What is wrong:** `interact` builds `draw`, `finish`, `fail`, `settle` and the key listener inside one `new Promise` executor. It shares the `pending` and `done` flags among them and handles sync and async outcomes plus exceptions. That is far over the 20-line function rule, and a reader has to replay every closure to see when a prompt settles.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, move the key-to-outcome state (`pending`, `done`, `settle`, `fail`) into a small private class or a named function (for example `promptRun(handle, draw, resolve, reject)`). `interact` then only builds the frame, starts reading keys and wires the result.
- **Action:** fixed — key-to-outcome state moved into a private `KeyReading` class, `packages/workflow/cli/src/wizard/screen-prompts.ts`

### 31. The "Invalid input" fallback text is copied into a second module

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:20`
- **What is wrong:** `INVALID_INPUT_MESSAGE = "Invalid input"` repeats the literal in `wizard/prompts.ts:131`. The comment above it explains the copy instead of removing it, and the two can drift (DRY).
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, import one exported constant, for example `INVALID_INPUT_MESSAGE` exported from `wizard/prompts.ts` and used at its line 131 too, and drop the explaining comment.
- **Action:** fixed — `INVALID_INPUT_MESSAGE` exported from `packages/workflow/cli/src/wizard/prompts.ts` and imported by `screen-prompts.ts`

### 32. `withNotes` also sets hints, and the stage keep hints are passed to it as notes

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/prompts.ts:603`
- **What is wrong:** `withNotes(notes, hints = [])` sets both `notes` and `hints`, but its name mentions only notes. In `askStageChoices` the name gets more confusing: a variable called `hints` is passed as *notes* (`this.withNotes(hints)`, line 388), while the model and effort contexts call `withNotes([], [hint])` to set only hints. A reader cannot tell from the call which of the two step fields a line lands in. That breaks the rule to use intention-revealing names.
- **Suggested change:** in `packages/workflow/cli/src/wizard/prompts.ts`, rename `withNotes` to `withStepLines` (or take one `{ notes, hints }` object), and rename the `hints` in `askStageChoices` to `keepHints` so that passing them as notes is visible as a choice.
- **Action:** fixed — `withNotes` renamed to `withStepLines({ notes, hints })`, stage `hints` renamed `keepHints`, `packages/workflow/cli/src/wizard/prompts.ts`

### 33. `screen.ts` mixes the terminal lifecycle with hand-rolled text layout

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:543`
- **What is wrong:** the 570-line module holds the alternate-screen lifecycle, key reading, resize handling, segment diffing and a text-layout engine (`wrap`, `wrapParagraph`, `shortened`). It has more than one reason to change (SRP). `wrapParagraph` is a 28-line loop with four mutable variables and a nested `while`. It is the hardest part to follow, and it is buried among the ANSI code.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, move `wrap`, `wrapParagraph` and `shortened` (with `WrappedPart`) into their own module, such as `display/layout.ts`, and test them there directly. Split `wrapParagraph`'s long-word cutting into a named helper, such as `cutLongWord`, so the main loop only joins words.
- **Action:** fixed — text layout moved to new `packages/workflow/cli/src/display/layout.ts` with a named `cutLongWord` and its own `layout.test.ts`

### 34. The virtual terminal repeats the screen's content column as a magic number

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts:10`
- **What is wrong:** `CONTENT_COLUMN = 14` copies the private constant in `display/screen.ts:33`. If the owl panel gets wider, `screenText` silently splits the panel from the content in the wrong column, and every test that uses it reads mixed text (DRY).
- **Suggested change:** in `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts`, import `CONTENT_COLUMN` from `screen.ts` (export it there next to `MIN_COLUMNS`) instead of redefining it.
- **Action:** fixed — `CONTENT_COLUMN` exported from `packages/workflow/cli/src/display/screen.ts` and imported by the virtual terminal harness

### 35. Five wizard fixtures repeat the same `buildWizard` input

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:74`
- **What is wrong:** `realWizard`, `wizardWithoutVerificationCommands`, `definitionOfDoneWizard`, `userRolesWizard` and `stageChoicesWizard` each repeat the `seededFiles`/`roleDirs`/`languages` literal with one small change. A reader has to diff them by eye to find what each test varies, against the rule to keep test setup focused and minimal.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, add one `wizardWith(overrides: Partial<BuildInput>)` that spreads the overrides over a default input, and write each fixture as a one-line call to it that names only what differs.
- **Action:** fixed — new `wizardWith(overrides)` builds the five fixtures, `packages/workflow/cli/src/wizard/screen-prompts.test.ts`

### 36. The frame helpers have overlapping, misleading names, and each test repeats the cancel-and-leave teardown

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:192`
- **What is wrong:** `firstFrame` returns everything drawn so far (`drawnText`), not the first frame. `firstPromptFrame` returns the screen as it shows now (`lastFrame`). `firstFrame` is `firstPromptFrame(realWizard())` with the other reader. Five tests repeat the `runWizard`-on-a-screen setup inline, and about 30 tests end with the same `input.write(CTRL_C); await result; screen.leave();` lines. That hides each test's Act and Assert steps (AAA).
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, rename `firstFrame` to `everythingDrawnBeforeFirstPrompt`, or drop it for `firstPromptFrame(realWizard())`. Add a `wizardOnScreen(wizard)` helper for the repeated `runWizard` setup, and a `cancelAndLeave(parts)` helper for the teardown.
- **Action:** fixed — `firstFrame` renamed `everythingDrawnBeforeFirstPrompt`, new `wizardOnScreen` and `cancelAndLeave` helpers, `packages/workflow/cli/src/wizard/screen-prompts.test.ts`

### 37. Assertions encode expectations as negative-lookahead regexes and raw cursor escapes

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:399`
- **What is wrong:** `/^(?![\s\S]*Steps in this group:)[\s\S]*Step 3 of 4 — Review Cycles/` (also at line 752) packs two expectations into one regex that few readers can parse. `` `\u001b[4;19H${SHOW_CURSOR}` `` (lines 491, 506, 568) states the expected cursor place as an unexplained escape sequence, so the reader cannot see that it means "row 4, after `› abc`". This goes against the rule to make tests readable.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, write the lookahead tests as `expect(frame).not.toContain("Steps in this group:")` (with the step heading checked in its own test, one assert per test). Add a `cursorAt(row, column)` helper whose call names the expected position, such as `cursorAt(4, 19)`, for the escape sequences.
- **Action:** fixed — lookahead regexes split into `toContain`/`not.toContain`, new `cursorAt(row, column)` helper, `packages/workflow/cli/src/wizard/screen-prompts.test.ts`

### 38. Reordered buildWizard assertions address sections by magic indexes, now out of sequence

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:306`
- **What is wrong:** moving the sections into group order renumbered every positional lookup in "builds every section from the project and package files". The assertions now jump `sections[0]`, `[6]`, `[7]`, `[8]`, `[1]`, `[9]`, `[3]`, so the reader has to work out the asking order to see which section each index means. The same happens at `wizard.test.ts:663`, where `sections[3]`, `[4]` and `[5]` changed from `[1]`, `[2]` and `[3]`. Any later regrouping in `wizard.json` breaks these tests again on their indexes instead of on behaviour. Clean-code rules (unit-tests.md readability, meaningful names) prefer intention-revealing lookups to magic numbers.
- **Suggested change:** in `packages/workflow/cli/src/wizard/wizard.test.ts`, add a small helper such as `sectionById(wizard, id)` that returns `wizard.sections.find((section) => section.id === id)`. Use it with the wizard.json ids (`"stage-choices"`, `REVIEW_PERSPECTIVES_SECTION_ID`, `REVIEW_CYCLES_SECTION_ID`, `"definition-of-done"`, `PULL_REQUEST_SECTION_ID`, `"user-roles"`) in both tests. Keep the asking order in the new grouping tests, which already check it.
- **Action:** fixed — new `sectionById` helper replaces the positional section lookups, `packages/workflow/cli/src/wizard/wizard.test.ts`

### 39. `WizardGroup.id` is carried but never read

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.ts:62`
- **What is wrong:** `askedGroups` in `build.ts` copies the config group's `id` into every `WizardGroup`. No production code or test reads `group.id`: the screen prompts use `title`, `sharing` and `sections`, and the tests compare titles. Duplicate ids are already caught when the config is validated, so the field is unneeded surface on an exported type (YAGNI / dead code).
- **Suggested change:** in `packages/workflow/cli/src/wizard/wizard.ts`, drop `readonly id: string` from `WizardGroup`, and drop the `id: group.id` copy in `askedGroups` (part 2). Or, if a consumer is planned, say in the interface doc what reads it.
- **Action:** fixed — `id` dropped from `WizardGroup` and from `askedGroups`, `packages/workflow/cli/src/wizard/wizard.ts`, `packages/workflow/cli/src/wizard/build.ts`

### 40. The screen test double and key constants are copied a third time in the part 2 prompt tests

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:38`
- **What is wrong:** part 1 flagged the `FakeTerminal` copied between `cli/screen-ui.test.ts:19` and `display/screen.test.ts:32`. A third copy lives in part 2's `wizard/screen-prompts.test.ts:38` (same 80×24 `EventEmitter` with `rows`, `columns`). The key constants `CTRL_C`, `ENTER` (lines 20–21) and `DOWN` (line 24) repeat `cli/screen-ui.test.ts:13-14`, which writes `DOWN` as a raw `"\u001b[B"` at line 306. The `await new Promise((resolve) => setImmediate(resolve))` tick appears in both files too. Part 2 already adds the shared `display/virtual-terminal.test-harness.ts`, but each part's tests build their own terminal. Three drifting copies break DRY (`yaawn-clean-code`, unit-tests readability).
- **Suggested change:** in `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts`, export one `FakeTerminal` (with `resize`), the key constants `CTRL_C`, `ENTER`, `DOWN`, and a `nextTick()` helper. In `packages/workflow/cli/src/wizard/screen-prompts.test.ts` (and the two part 1 test files) delete the local copies and import these.
- **Action:** fixed — `FakeTerminal`, `CTRL_C`, `ENTER`, `DOWN` and `nextTick()` shared from `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts`, copies removed from `screen-prompts.test.ts`

### 41. `screen.ts` rebuilds the owl's face map from poses that `owl.ts` exports one by one

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:42`
- **What is wrong:** part 1's `display/owl.ts` exports `SITTING_IN_LOVE`, `SITTING_SHOCKED` and `SITTING_HAPPY` and keeps its own private `FACES` map (`love`, `shocked`). Part 2's `display/screen.ts:42` imports the three arrays and builds a second map, `OWL_POSES`, with the same `love` and `shocked` entries plus `happy`; `OwlPose` (line 50) extends `OwlFace` from `owl.ts`. The pose-name-to-frame mapping now lives in two modules, so a new face needs two edits that nothing ties together (DRY, one source of truth).
- **Suggested change:** in `packages/workflow/cli/src/display/owl.ts`, define `OwlPose = "happy" | OwlFace` and export one `SITTING_POSES: Record<OwlPose, readonly string[]>`, with `FACES` taken from it. In `packages/workflow/cli/src/display/screen.ts`, drop `OWL_POSES` and the local `OwlPose`, and import both from `owl.ts`. Stop exporting the three single arrays.
- **Action:** fixed — one exported `SITTING_POSES` and `OwlPose` in `packages/workflow/cli/src/display/owl.ts`, `OWL_POSES` removed from `screen.ts`

### 42. The help text hard-codes 80×24, while the size errors fill it from `MIN_COLUMNS` and `MIN_ROWS`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:199`
- **What is wrong:** part 3's `help` message states "at least 80×24 (columns × rows)" as a literal. Part 3's own `terminalTooSmall` and `terminalTooSmallAfterInstall` messages use `{minColumns}×{minRows}`, which part 2's `display/screen.ts:16-17` and `tooSmallError` fill from `MIN_COLUMNS` and `MIN_ROWS`. The minimum is thus stated in code and once more in the config text. A change to the constants updates the errors but leaves `--help` wrong (DRY, magic numbers).
- **Suggested change:** in `packages/workflow/config/wizard.json`, write the help line as `at least {minColumns}×{minRows}`, and have the help fill (`fill(messages.help, { version })` in `cli/version.ts`) also pass `minColumns: String(MIN_COLUMNS)` and `minRows: String(MIN_ROWS)` from `display/index.ts`.
- **Action:** fixed — help says `{minColumns}×{minRows}`, filled from `MIN_COLUMNS`/`MIN_ROWS` in `packages/workflow/cli/src/cli/version.ts`, `packages/workflow/config/wizard.json`

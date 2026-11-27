# Review: #175 — Maintainability & clean code, part 2 of 3

## Verdict

blocking: 0
findings: 9
judged: yes
reviewed: all

Good enough to ship from a maintainability view: the screen, the prompts and the grouping code are small, well named and mostly declarative. Nine non-blocking points: hidden order coupling, a long `interact`, a few duplicated constants, a misleading helper name, and test helpers and assertions that are hard to read.

## Findings

### 1. The group opening depends on reading `askedSection` before `interact` overwrites it

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:187`
- **What is wrong:** `interact` calls `this.frameOf(...)` and only then sets `this.askedSection`. `stepLines` (line 256) reads `this.askedSection` as "the section of the previous prompt" to decide whether to draw the group opening. The behaviour depends on the order of two lines in another method, and nothing says so. Swap them and the opening never shows. That is temporal coupling through mutable state, against the function-coupling rule (keep methods independent of each other).
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, pass the previous section into `frameOf`/`stepLines` explicitly (for example `const previous = this.askedSection; this.askedSection = section; const frame = this.frameOf(step, previous);`), or rename the field to `previousSection` and update it in one place right after the frame is built, so the dependency shows in the signature.

### 2. `interact` is about 50 lines of nested closures with two mutable flags

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:180`
- **What is wrong:** `interact` builds `draw`, `finish`, `fail`, `settle` and the key listener inside one `new Promise` executor. It shares the `pending` and `done` flags among them and handles sync and async outcomes plus exceptions. That is far over the 20-line function rule, and a reader has to replay every closure to see when a prompt settles.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, move the key-to-outcome state (`pending`, `done`, `settle`, `fail`) into a small private class or a named function (for example `promptRun(handle, draw, resolve, reject)`). `interact` then only builds the frame, starts reading keys and wires the result.

### 3. The "Invalid input" fallback text is copied into a second module

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.ts:20`
- **What is wrong:** `INVALID_INPUT_MESSAGE = "Invalid input"` repeats the literal in `wizard/prompts.ts:131`. The comment above it explains the copy instead of removing it, and the two can drift (DRY).
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.ts`, import one exported constant, for example `INVALID_INPUT_MESSAGE` exported from `wizard/prompts.ts` and used at its line 131 too, and drop the explaining comment.

### 4. `withNotes` also sets hints, and the stage keep hints are passed to it as notes

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/prompts.ts:603`
- **What is wrong:** `withNotes(notes, hints = [])` sets both `notes` and `hints`, but its name mentions only notes. In `askStageChoices` the name gets more confusing: a variable called `hints` is passed as *notes* (`this.withNotes(hints)`, line 388), while the model and effort contexts call `withNotes([], [hint])` to set only hints. A reader cannot tell from the call which of the two step fields a line lands in. That breaks the rule to use intention-revealing names.
- **Suggested change:** in `packages/workflow/cli/src/wizard/prompts.ts`, rename `withNotes` to `withStepLines` (or take one `{ notes, hints }` object), and rename the `hints` in `askStageChoices` to `keepHints` so that passing them as notes is visible as a choice.

### 5. `screen.ts` mixes the terminal lifecycle with hand-rolled text layout

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:543`
- **What is wrong:** the 570-line module holds the alternate-screen lifecycle, key reading, resize handling, segment diffing and a text-layout engine (`wrap`, `wrapParagraph`, `shortened`). It has more than one reason to change (SRP). `wrapParagraph` is a 28-line loop with four mutable variables and a nested `while`. It is the hardest part to follow, and it is buried among the ANSI code.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.ts`, move `wrap`, `wrapParagraph` and `shortened` (with `WrappedPart`) into their own module, such as `display/layout.ts`, and test them there directly. Split `wrapParagraph`'s long-word cutting into a named helper, such as `cutLongWord`, so the main loop only joins words.

### 6. The virtual terminal repeats the screen's content column as a magic number

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts:10`
- **What is wrong:** `CONTENT_COLUMN = 14` copies the private constant in `display/screen.ts:33`. If the owl panel gets wider, `screenText` silently splits the panel from the content in the wrong column, and every test that uses it reads mixed text (DRY).
- **Suggested change:** in `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts`, import `CONTENT_COLUMN` from `screen.ts` (export it there next to `MIN_COLUMNS`) instead of redefining it.

### 7. Five wizard fixtures repeat the same `buildWizard` input

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:74`
- **What is wrong:** `realWizard`, `wizardWithoutVerificationCommands`, `definitionOfDoneWizard`, `userRolesWizard` and `stageChoicesWizard` each repeat the `seededFiles`/`roleDirs`/`languages` literal with one small change. A reader has to diff them by eye to find what each test varies, against the rule to keep test setup focused and minimal.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, add one `wizardWith(overrides: Partial<BuildInput>)` that spreads the overrides over a default input, and write each fixture as a one-line call to it that names only what differs.

### 8. The frame helpers have overlapping, misleading names, and each test repeats the cancel-and-leave teardown

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:192`
- **What is wrong:** `firstFrame` returns everything drawn so far (`drawnText`), not the first frame. `firstPromptFrame` returns the screen as it shows now (`lastFrame`). `firstFrame` is `firstPromptFrame(realWizard())` with the other reader. Five tests repeat the `runWizard`-on-a-screen setup inline, and about 30 tests end with the same `input.write(CTRL_C); await result; screen.leave();` lines. That hides each test's Act and Assert steps (AAA).
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, rename `firstFrame` to `everythingDrawnBeforeFirstPrompt`, or drop it for `firstPromptFrame(realWizard())`. Add a `wizardOnScreen(wizard)` helper for the repeated `runWizard` setup, and a `cancelAndLeave(parts)` helper for the teardown.

### 9. Assertions encode expectations as negative-lookahead regexes and raw cursor escapes

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:399`
- **What is wrong:** `/^(?![\s\S]*Steps in this group:)[\s\S]*Step 3 of 4 — Review Cycles/` (also at line 752) packs two expectations into one regex that few readers can parse. `` `\u001b[4;19H${SHOW_CURSOR}` `` (lines 491, 506, 568) states the expected cursor place as an unexplained escape sequence, so the reader cannot see that it means "row 4, after `› abc`". This goes against the rule to make tests readable.
- **Suggested change:** in `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, write the lookahead tests as `expect(frame).not.toContain("Steps in this group:")` (with the step heading checked in its own test, one assert per test). Add a `cursorAt(row, column)` helper whose call names the expected position, such as `cursorAt(4, 19)`, for the escape sequences.

## Digest

- `display/screen.ts` (new): the full-screen shell `Screen` — alternate buffer, 80×24 minimum (`TerminalTooSmallError`, fail closed on start and resize), breadcrumb/owl/content/help regions, segment diffing, caret-driven cursor, collapsible-row shortening with a "text hidden" row, `readKeys` raw-mode key reading, and leave on exit.
- `display/virtual-terminal.test-harness.ts` (new): replays written ANSI on a cell grid; `visibleLines` and `screenText` for frame assertions in tests.
- `wizard/screen-prompts.ts` (new): `ScreenPrompts implements Prompts` draws select/checkbox/input in the content area with group openings, per-group step counters, notes/hints, windowed choice lists and text editing; ctrl+c rejects with `promptCancelled()`.
- `wizard/prompts.ts`: adds `PromptStep` (section, groups, notes, hints) to `PromptContext`. `runWizard` passes each step and the wizard's groups, and list/stage prompts pass their current items and keep hints as notes/hints. The local cancel helper is replaced by `promptCancelled` from display.
- `wizard/build.ts`: `askedGroups` resolves configured `SectionGroup`s against the asked sections (empty groups drop out) and hands them to `new Wizard(sections, groups)`.
- `wizard/section.ts`: `currentItems()` lists existing, added and added-role file names.
- `wizard/index.ts`: exports `ScreenPrompts`, `PromptStep`, `WizardGroup`.
- Expects from part 1: `display/index.ts` exports `Screen` types and `promptCancelled`, `config` provides `SectionGroup` and the `screen*`/`terminalTooSmall` messages, and `cli/` wires `Screen` + `ScreenPrompts`.
- Expects from part 3: `Wizard` takes and exposes `groups: WizardGroup[]` (id, title, sharing, sections), and `wizard.json` defines the groups and messages.

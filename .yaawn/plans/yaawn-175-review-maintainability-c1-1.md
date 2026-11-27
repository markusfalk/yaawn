# Review: #175 — Maintainability & clean code, part 1 of 3

## Verdict

blocking: 0
findings: 8
judged: yes
reviewed: all

The part is well structured: the cancellation contract now lives in one module, ScreenUi delegates cleanly, and names are intention-revealing. The findings are readability and duplication nits in the group validation and the new tests; nothing blocks shipping.

## Findings

### 1. `validateGroups` runs six checks over three mutable sets in one 30-line function

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/wizard.ts:249`
- **What is wrong:** `validateGroups` checks the empty array, the texts, unique group ids, non-empty section lists, known section ids, and single listing — all in nested `forEach` loops that mutate `groupIds` and `groupedIds`. It is about 30 lines with two nesting levels, against "functions should do one thing" and "keep functions small (preferably under 20 lines)" in `yaawn-clean-code.typescript.instructions.md`. The sibling checks right below it (`validateEverySectionGrouped`, `validateGroupOrder`) are already split into one function per rule.
- **Suggested change:** in `packages/workflow/cli/src/config/wizard.ts`, split `validateGroups` into one function per rule, in the style of `validateUniqueIds`: for example `validateUniqueGroupIds(groups, at)`, `validateGroupSections(group, groupAt, sectionIds)` for the non-empty and known-id checks, and `validateSingleListing(groups, at)`. Call them in order from `validateWizard`.

### 2. `validateGroupTexts` copies `validateRequiredTexts` with only the key list changed

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/wizard.ts:279`
- **What is wrong:** `validateGroupTexts` (lines 279–285) is a line-for-line copy of `validateRequiredTexts` (lines 364–370). Only the object type and the key tuple differ. This breaks DRY (`yaawn-clean-code.typescript.instructions.md`, §3): a change to how a required text is checked (trimming, the error wording) now has to be made twice.
- **Suggested change:** in `packages/workflow/cli/src/config/wizard.ts`, replace both functions with one generic helper, such as `requireTexts<T>(object: T, names: readonly (keyof T & string)[], at: JsonLocation)`. Call it with `["id", "title", "description"]` for a section and `["id", "title", "sharing"]` for a group.

### 3. The `FakeTerminal` test double is copied into every new screen test file

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/screen-ui.test.ts:19`
- **What is wrong:** `screen-ui.test.ts:19-40` and `display/screen.test.ts:32-52` each declare the same `FakeTerminal` class: an 80×24 terminal with no colours, a `text` record, and `resize`. The change also adds a shared `virtual-terminal.test-harness.ts`, which both files already import `screenText` from. Copied test doubles drift apart when one copy changes, which hurts test readability and maintenance (DRY, `unit-tests.md`).
- **Suggested change:** move `FakeTerminal`, with its `resize`, into `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts` and export it. Then, in `packages/workflow/cli/src/cli/screen-ui.test.ts` and `packages/workflow/cli/src/display/screen.test.ts`, delete the local classes and import the shared one. `BasicColourTerminal` can extend the shared class.

### 4. screen-ui tests repeat the same summary literal, event-loop tick and raw key code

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

### 5. screen.test.ts builds a Screen by hand once and repeats the same three-line setup in most tests

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.test.ts:118`
- **What is wrong:** The first test (lines 118–126) writes out the full `new Screen({...})` options, although the `screenOn(terminal)` helper defined at line 105 does exactly that. About fifteen more tests open with the same `new FakeTerminal(); screenOn(terminal); screen.enter();` lines, while `drawnScreen` and `drawnOnEnteredScreen` cover only some of them. The setup is duplicated, and the tests read less clearly than they could.
- **Suggested change:** in `packages/workflow/cli/src/display/screen.test.ts`, use `screenOn(terminal)` in the first test. Add one helper, for example `enteredScreen(terminal = new FakeTerminal())`, that returns `{ screen, terminal }` already entered, and use it in the tests that now repeat the three lines.

### 6. Group validation cases hard-code group positions and list lengths of the bundled wizard.json

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:529`
- **What is wrong:** The new cases address groups as `group(f, 0)`, `group(f, 1)` and `group(f, 2)`. They expect the paths `"groups[1].sections[5]"` and `"groups[2].sections[4]"`, which hold only while Team content has exactly five steps and Overnight run exactly four. The same file already names section positions with constants (`REPO_AGENTS_INDEX`, `STAGE_CHOICES_INDEX`, …), but these magic numbers carry no name. A reader cannot tell why the index is 5, and a step added to a group breaks three cases without saying why.
- **Suggested change:** in `packages/workflow/cli/src/config/config.test.ts`, add named constants such as `CODING_AGENTS_GROUP = 0`, `TEAM_CONTENT_GROUP = 1`, `OVERNIGHT_GROUP = 2` and `TEAM_CONTENT_STEPS = 5`, `OVERNIGHT_STEPS = 4`. Build the expected paths from them, for example `` `groups[${TEAM_CONTENT_GROUP}].sections[${TEAM_CONTENT_STEPS}]` ``.

### 7. Inline opt-in tests hide why they go through uninstall, and reuse the opt-in constant for the opposite case

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/run-install.test.ts:790`
- **What is wrong:** "completes inline … when YAAWN_INLINE is 1" and "never enters the alternate screen …" run the uninstall flow (`mode: MODE_UNINSTALL, confirm: true`) to show an install-path behaviour. Neither the test names nor a helper say why. Also, "stays full-screen … when YAAWN_INLINE is not exactly 1" (line 816) spreads `INLINE_OPT_IN_BELOW_MINIMUM` and then overrides its `env`, so a constant named "opt-in" stands for a run that does not opt in. Both make the tests harder to read (intention-revealing names, `meaningful-names.md`).
- **Suggested change:** in `packages/workflow/cli/src/cli/run-install.test.ts`, split the constant into `BELOW_MINIMUM_FULL_SCREEN = { fullScreen: true, columns: 70, rows: 20 }` and `INLINE_OPT_IN = { env: { YAAWN_INLINE: "1" } }`, and compose them per test. Put the uninstall answers in a named constant, such as `UNINSTALL_WITHOUT_WIZARD_PROMPTS`, whose name says that this run is inline without driving the wizard's prompts.

### 8. Two sources of group titles, kept in line only by a comment

- **Severity:** non-blocking
- **Same as:** #11
- **Location:** `packages/workflow/cli/src/cli/run.ts:161`
- **What is wrong:** `fullScreenShell` gives `ScreenUi` and `ScreenPrompts` the configured group titles (line 168), while the wizard's own frames use the groups with an asked step. The doc comment (lines 161–164) and `ScreenUiOptions.groups` in `screen-ui.ts:35` both describe the mismatch and add "Both match while every group has a step that is always asked". That is a comment standing in for a single source of truth. The coupling is invisible in the code and breaks silently once a group holds only skippable steps (`comments.md`: don't use comments to excuse unclear code).
- **Suggested change:** in `packages/workflow/cli/src/cli/run.ts`, derive the breadcrumb groups from the same source the wizard uses: compute the asked groups once, or let `ScreenPrompts` hand its current groups to `ScreenUi`. Then drop the caveat sentences from the `fullScreenShell` doc comment and from `ScreenUiOptions.groups`.

## Digest

- Part 1 wires the full-screen shell into the CLI and adds the group config schema.
- `run.ts` chooses the shell. Given `deps.prompts`, or `YAAWN_INLINE=1`, the run stays inline. Otherwise `fullScreenShell` builds a `Screen` and `ScreenPrompts` and wraps them in `ScreenUi`. The wizard's inline output goes to a discarding stream.
- `screen-ui.ts` (`ScreenUi implements Ui`) draws the intro, the mode menu, the spinner and the summary as screen frames with owl poses. It holds the final pose for `FACE_PAUSE_MS`, leaves the screen, and prints the summary inline again. The uninstall runs on the inline renderer.
- `session.ts`: `Ui.installSummary` and `Ui.dispose` may now return a Promise. `install.ts` and `Dispatcher` await them.
- `errors.ts` and `display/cancellation.ts`: one `PROMPT_CANCELLED_NAME` and one `promptCancelled()` for every prompt. `run.ts`'s guard prints `TerminalTooSmallError` messages as they are.
- `config/wizard.ts`: a new `SectionGroup` type and a `groups` array in `Wizard`, decoded strictly. Validation covers non-empty, unique ids, texts, known and single-listed section ids, every section grouped, and sections in group order. `messages.ts` gains the screen and terminal-size message keys.
- `owl.ts` exports the happy, in-love and shocked sitting poses for the screen. `renderer.ts` starts the owl in `unsure()`, because the full-screen mode menu asks without it.
- Offered to the rest: `Screen` and `TerminalTooSmallError` re-exported from `display/index.ts`, the `SectionGroup` config, and the poses.
- Expected from the rest (parts 2 and 3): `display/screen.ts` provides `enter`, `leave`, `render`, `showPose`, `isEntered`, `throwIfTooSmall` and `readKeys`. `wizard/screen-prompts.ts` provides `ScreenPrompts(screen, messages, groups)` with `select`. `build.ts` and `wizard.ts` attach the asked groups. `wizard.json` carries the `groups` array and the reordered sections.
- Tests: `screen-ui.test.ts`, `screen.test.ts`, the group validation cases in `config.test.ts`, and the size and inline cases in `run-install.test.ts`. The harness gains `rows` and `fullScreen`.

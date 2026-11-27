# Review: #175 — Maintainability & clean code, whole-change pass

## Verdict

blocking: 0
findings: 3
judged: yes
reviewed: all

The parts fit together cleanly: the cancellation contract, the group types and the message keys line up across config, wizard and screen. Three non-blocking duplications show only across parts: test doubles, the owl pose map, and the 80×24 minimum in the help text. Good enough to ship.

## Findings

### 1. The screen test double and key constants are copied a third time in the part 2 prompt tests

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/screen-prompts.test.ts:38`
- **What is wrong:** part 1 flagged the `FakeTerminal` copied between `cli/screen-ui.test.ts:19` and `display/screen.test.ts:32`. A third copy lives in part 2's `wizard/screen-prompts.test.ts:38` (same 80×24 `EventEmitter` with `rows`, `columns`). The key constants `CTRL_C`, `ENTER` (lines 20–21) and `DOWN` (line 24) repeat `cli/screen-ui.test.ts:13-14`, which writes `DOWN` as a raw `"\u001b[B"` at line 306. The `await new Promise((resolve) => setImmediate(resolve))` tick appears in both files too. Part 2 already adds the shared `display/virtual-terminal.test-harness.ts`, but each part's tests build their own terminal. Three drifting copies break DRY (`yaawn-clean-code`, unit-tests readability).
- **Suggested change:** in `packages/workflow/cli/src/display/virtual-terminal.test-harness.ts`, export one `FakeTerminal` (with `resize`), the key constants `CTRL_C`, `ENTER`, `DOWN`, and a `nextTick()` helper. In `packages/workflow/cli/src/wizard/screen-prompts.test.ts` (and the two part 1 test files) delete the local copies and import these.

### 2. `screen.ts` rebuilds the owl's face map from poses that `owl.ts` exports one by one

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/display/screen.ts:42`
- **What is wrong:** part 1's `display/owl.ts` exports `SITTING_IN_LOVE`, `SITTING_SHOCKED` and `SITTING_HAPPY` and keeps its own private `FACES` map (`love`, `shocked`). Part 2's `display/screen.ts:42` imports the three arrays and builds a second map, `OWL_POSES`, with the same `love` and `shocked` entries plus `happy`; `OwlPose` (line 50) extends `OwlFace` from `owl.ts`. The pose-name-to-frame mapping now lives in two modules, so a new face needs two edits that nothing ties together (DRY, one source of truth).
- **Suggested change:** in `packages/workflow/cli/src/display/owl.ts`, define `OwlPose = "happy" | OwlFace` and export one `SITTING_POSES: Record<OwlPose, readonly string[]>`, with `FACES` taken from it. In `packages/workflow/cli/src/display/screen.ts`, drop `OWL_POSES` and the local `OwlPose`, and import both from `owl.ts`. Stop exporting the three single arrays.

### 3. The help text hard-codes 80×24, while the size errors fill it from `MIN_COLUMNS` and `MIN_ROWS`

- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:199`
- **What is wrong:** part 3's `help` message states "at least 80×24 (columns × rows)" as a literal. Part 3's own `terminalTooSmall` and `terminalTooSmallAfterInstall` messages use `{minColumns}×{minRows}`, which part 2's `display/screen.ts:16-17` and `tooSmallError` fill from `MIN_COLUMNS` and `MIN_ROWS`. The minimum is thus stated in code and once more in the config text. A change to the constants updates the errors but leaves `--help` wrong (DRY, magic numbers).
- **Suggested change:** in `packages/workflow/config/wizard.json`, write the help line as `at least {minColumns}×{minRows}`, and have the help fill (`fill(messages.help, { version })` in `cli/version.ts`) also pass `minColumns: String(MIN_COLUMNS)` and `minRows: String(MIN_ROWS)` from `display/index.ts`.

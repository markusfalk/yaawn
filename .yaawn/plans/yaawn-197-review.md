# Review: #197

## Verdict

blocking: 4
findings: 5

- Correctness & robustness, cycle 1, part 1 of 2: The normal result path shows session peaks, but two failure paths lose information required by the plan.
- Correctness & robustness, cycle 1, part 2 of 2: The token calculations retain their values, but the longer outcomes heading makes a previously fitting table wrap at a standard terminal width.
- Correctness & robustness, cycle 1, whole-change pass: The parts agree on the context-limit rules and on the existing usage format and token totals. No additional cross-part correctness problems were identified.
- Security & privacy, cycle 1, part 1 of 2: The reviewed changes are good enough to ship from the security and privacy perspective.
- Security & privacy, cycle 1, part 2 of 2: The changes are good enough to ship from the security and privacy perspective.
- Security & privacy, cycle 1, whole-change pass: The collection and reporting handoffs across the two parts reveal no additional security or privacy issues. The change is good enough to ship from this perspective.
- API & contract design, cycle 1, part 1 of 2: The changed result format and settings contract are good enough to ship from the API and contract design perspective.
- API & contract design, cycle 1, part 2 of 2: The changed run-result and metrics interfaces are good enough to ship from the API and contract design perspective.
- API & contract design, cycle 1, whole-change pass: The context-limit and session-peak contracts fit across the collection and rendering paths. The change is good enough to ship from the API and contract design perspective.
- Performance & scalability, cycle 1, part 1 of 2: The changes in this part are good enough to ship from the performance and scalability perspective.
- Performance & scalability, cycle 1, part 2 of 2: The changes are good enough to ship from the performance and scalability perspective.
- Performance & scalability, cycle 1, whole-change pass: The collection and rendering handoffs introduce no additional cross-part performance or scalability problems. The change is good enough to ship from this perspective.
- Accessibility, cycle 1, part 1 of 2: The changes are good enough to ship from the accessibility perspective.
- Accessibility, cycle 1, part 2 of 2: The peak-context information has text labels, but its table layout makes ordinary multi-session results difficult to read in a terminal.
- Accessibility, cycle 1, whole-change pass: The collection and rendering handoff introduces no additional cross-part accessibility findings. The part 2 finding covers the table readability issue.
- Maintainability & clean code, cycle 1, part 1 of 2: The changes in this part are good enough to ship from the maintainability and clean code perspective.
- Maintainability & clean code, cycle 1, part 2 of 2: The change is good enough to ship from the maintainability perspective; one test-only wrapper can be removed to simplify the code.
- Maintainability & clean code, cycle 1, whole-change pass: The collection, result assembly, and presentation parts fit together without additional cross-part maintainability findings. The change is good enough to ship from this perspective.

## Blocking findings

### 1. Preserve perspective session peaks when the review state is unreadable

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:456`
- **What is wrong:** The stage rows always move perspective sessions below, but `reviewPerspectivesSection` produces no table when the stored position is missing or malformed. If the review state cannot be written or read after sessions ran, their peaks disappear except for the single lane maximum, and the stage points to a table that is not there. This violates AC-1 and the session placement decision.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, retain those sessions in their stage rows when a perspectives table cannot be rendered, and cover missing and malformed review state with multiple recorded peaks.
- **Action:** fixed — perspective turn sessions leave the Stages rows only for perspectives the Review perspectives table actually shows (`reviewPerspectivesOverview` + `tabledPerspectives` option); missing, malformed, or turn-less review state keeps every peak in its Stages row, with tests — packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts, run-result.ts

### 2. Report the context-limit fallback for a lane without a result

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:115`
- **What is wrong:** `failedLaneResult` discards the warning returned by `readContextLimit`. With invalid or unreadable settings it silently displays the 120K default, contrary to design decision 12, which requires one note naming the setting when the fallback is used.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`, retain the read result and append its warning below the stage table when present; test invalid and unreadable settings for this failure path.
- **Action:** fixed — `failedLaneResult` adds `readContextLimit()`'s warning as one line right under the stage table; invalid, unreadable, and unset settings tested in parallel.test.ts — packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts

### 3. The outcomes table overflows when a PR state is unknown

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/config/wizard.json:389`
- **What is wrong:** The longer `tokens processed` heading adds 11 columns to the work-item table. When a recorded PR has an unknown state, the additional `PR state unknown` column makes its fixed columns 86 characters wide before the name; even at 80 columns every row wraps, breaking alignment and making the figures difficult to associate with their headings. The previous heading allowed this case to fit at 80 columns. This undermines AC-6's outcomes view.
- **Suggested change:** In `packages/workflow/config/wizard.json`, shorten other work-item table headings enough to accommodate the full `tokens processed` heading at 80 columns, and cover the unknown-state case in the metrics report tests.
- **Action:** fixed — `PR state unknown` heading shortened to `unknown`, so the work-item table fits at 80 columns with `tokens processed` in full; unknown-state case covered in index.test.ts — packages/workflow/config/wizard.json

### 4. Session peaks make every table row excessively wide

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:445`
- **What is wrong:** All session peaks for a stage or perspective are concatenated into one table cell, and the table pads every row to the longest cell. A run with several plan steps or review turns produces rows hundreds of characters wide; ordinary terminal wrapping separates stage names and headings from their values and leaves large runs of blank space on other rows. Readers using magnification or a narrow terminal must repeatedly navigate across wrapped lines to associate peaks with their stage.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, keep table cells compact and list the individual session peaks on separate, clearly labelled lines below the table so the complete values remain readable without an unbounded table width.
- **Action:** fixed — each Peak context cell now holds one entry (the row's highest peak), and a `Peak context per session:` block under the Stages and Review perspectives tables lists every session on its own labelled line; tests and SKILL.md updated, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`

## Non-blocking findings

### 5. Remove the test-only perspectives wrapper

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:799`
- **What is wrong:** `reviewPerspectivesSection` now only forwards to `reviewPerspectivesOverview` and has no production callers; its remaining callers are tests. Keeping a second exported entry point solely for those tests adds dead production code and makes the tests exercise an interface the run no longer uses, contrary to the clean-code rules on simplicity and dead code.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, remove the wrapper and have its tests read the `section` property from `reviewPerspectivesOverview` directly.
- **Action:** fixed — removed the `reviewPerspectivesSection` wrapper; its tests read `reviewPerspectivesOverview(...).section` directly, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts` + `stage-overview.test.ts`

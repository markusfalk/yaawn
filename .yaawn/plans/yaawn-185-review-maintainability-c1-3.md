# Review: #185 — Maintainability & clean code, part 3 of 3

## Verdict

blocking: 0
findings: 5
judged: yes
reviewed: all

The part is readable and close to the existing `yaawn-stage:`/`yaawn-review-turn:` style; it can ship. Five non-blocking points remain: a redundant length check with a misleading comment, an export only tests use, a test whose name its assertion does not match, a hidden side effect, and growing parameter lists.

## Findings

### 1. `fitsMarkerText` repeats what the rebuild check already enforces, and its comment claims more than it checks

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:139`
- **What is wrong:** Each parser rebuilds the line with `stepMarker`/`findingMarker`/`unblockMarker` and compares it to the input. Those builders pass the text through `markerText`, which cuts anything over the cap and adds `…`. So an over-long text already fails the comparison, and the `fitsMarkerText` calls at lines 166, 209, and 256 are a second check of the same rule. That is needless complexity (Clean Code: simple design, no duplication), and it makes line 256 wrap. The comment "the bounded pattern plus the character cap" is also wrong: the function checks only the cap. The parser comments at lines 160 and 203 hard-code "240" and "400" next to `stepTextMax`/`findingTextMax`, so they can drift from the constants. If the explicit check is meant as defence in depth, the comment should say so.
- **Suggested change:** in `stages.ts`, either drop `fitsMarkerText` and its three calls and let the rebuild comparison carry the cap (the existing over-length rejection tests in `stages.test.ts` prove it still holds), or keep it, rename it `withinCharacterCap`, and correct its comment. In the parser comments, name the constant ("at most `stepTextMax` characters") instead of the number.

### 2. `unblockLineText` is exported only for its own test

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts:193`
- **What is wrong:** After the unblock marker switched to `unblockLineNote` (sessions.ts and lane-results.ts use only that), no production module imports `unblockLineText`. It is used inside `unblockLine` in the same file and in `unblock.test.ts`. An export that only tests use widens the module's surface and suggests a consumer that does not exist (dead code / YAGNI).
- **Suggested change:** in `unblock.ts`, make `unblockLineText` module-private, or inline `unblockText(blockerCall(blocker))` into `unblockLine`. In `unblock.test.ts`, test the text through `unblockLine` instead: drop the `describe("unblockLineText")` block, and in the `it.each` "joins to the To-unblock text" case compare `` `To unblock: ${cause} — ${hint}` `` (with the actual lead) against `unblockLine(blocker)`.

### 3. The conflict-files test says it keeps the cause whole but asserts only the hint

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts:318`
- **What is wrong:** The test is named "keeps a cause whose conflict files hold the separator whole, apart from the hint", but it checks only `unblockLineNote(blocker).hint`. The command case just above checks both fields with `toEqual`. A reader has to work out why this case differs, and a cause that lost its `a — b.ts` part would still pass. This breaks the project rule that a test name describes the behaviour the test checks.
- **Suggested change:** in `unblock.test.ts`, assert the whole note with `toEqual({ cause: <the literal conflict cause naming a — b.ts>, hint: "resolve the conflict by hand, commit the merge, then relaunch the lane" })`, as the command case does. Otherwise, rename the test to say only the hint stays clean.

### 4. `TargetRuns.block` records the blocker and also prints the unblock marker, which its name does not say

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts:543`
- **What is wrong:** The private `block(issue, blocker)` replaced two plain `this.blockers.set(...)` calls in `skip` and `failure`. It now also writes `yaawn-unblock:` to stdout for the first blocker. A reader of `skip()` sees what looks like bookkeeping and cannot tell that it announces output. Clean Code says a function should have no hidden side effects, and its name should reveal what it does. The explanation lives only in the comment above the method.
- **Suggested change:** in `target-run.ts`, rename `block` to something that names both effects, for example `recordBlockerAndAnnounceFirst`. Or split it: keep a plain record step, and call `announceUnblock` explicitly where `this.blockers.size === 0` was true before the record.

### 5. `runSuites` and `runAttempt` grow to five parameters and thread `attempt` through a closure counter

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts:139`
- **What is wrong:** `runSuites(issue, suites, attempt, tail, handle)` and `runAttempt(target, suites, attempt, tail, handle)` now take five arguments each. `attempt`, `tail`, and `handle` pass unchanged from `verifyWithFixes` through `runAttempt` into `runSuites`, and `attempt` comes from a mutable `let attempts = 0` (line 376) bumped inside the callback. The project's clean-code rules ask for three arguments or fewer, and the function-coupling rule asks not to thread the same arguments through a chain of calls. The fix-session step text at line 213 is also an inline literal, while `commandStepText` names the same kind of text, so verify step wording now sits in two places.
- **Suggested change:** in `verify-stage.ts`, group the per-run values into one object, for example `interface VerifyRun { issue; suites; tail; handle }` built once in `verifyWithFixes`. Then make the calls `runAttempt(run, attempt)` and `runSuites(run, attempt)`. Move the fix-session wording into a named helper next to `commandStepText`, for example `fixSessionStepText(fix)`.

## Digest

- `stages.ts` owns the new lane→launcher marker grammar: `yaawn-step:` (implement/summarize/verify, ≤ 240 chars), `yaawn-fix:` (findings/blocking counts), `yaawn-finding:` (≤ 400 chars), and `yaawn-unblock:` (cause without an em dash ` — ` hint, each ≤ 240). Each comes with an emitter, a bounded-regex parser plus a rebuild-and-compare check, and typed marks (`StepMark`, `FixMark`, `FindingMark`, `FailureNote`).
- `stages.ts` also renders the nested lines: `stepBullet` ("  * Step n — text"), `fixLine` (indented under "review" by the width of `#<issue> `, with the agent tag), `findingBullet` ("* Finding n — text"), `withAgentTag`, and `failedLine` ("#n failed — cause — to unblock: hint").
- `target-run.ts` emits the summarize step, sends `yaawn-fix:` before the fix stage marker, and sends one `yaawn-finding:` per finding of the turn after the review-turn marker (read errors are swallowed). It announces only the first blocker as `yaawn-unblock:`.
- `verify-stage.ts` announces each verification command as a verify step, adds "(attempt N)" on reruns, and announces each fix session as a step of the failed command.
- `unblock.ts` adds `unblockLineNote` (cause and hint built apart) and `unblockLineText`.
- Expects from the other parts: `sessions.ts` provides `announceStep/Fix/Finding/Unblock` printing these markers. `review-report.ts` provides `turnFindingNotes`. `failure-causes.ts` provides `unblockNote`. `parallel.ts`/`lane-results.ts` parse the markers and render them with the renderers above. `progress-log.ts` emits implement steps as bare text.
- Tests: `target-run.test.ts` pins the step, fix, finding, and unblock marker sequences end to end. `unblock.test.ts` pins the note/text split and the separator safety.

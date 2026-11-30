# Review: #185

## Verdict

blocking: 1
findings: 29

- Correctness & robustness, cycle 1, part 1 of 2: The agent tag, step and fix-line parsing, nesting, fallbacks, and their tests are correct and match the plan. One blocking gap: the failure note can pick up an agent-written line from the summary instead of the run's own To-unblock line.
- Correctness & robustness, cycle 1, part 2 of 2: This part is correct and ready to ship. The marker grammar round-trips: the emitters fold and cap the text, and the parsers accept only what an emitter would rebuild. The lane emits steps, fix counts, and findings in the order the launcher expects. Only one fallback path lacks a test.
- Correctness & robustness, cycle 1, whole-change pass: The parts fit together. The order of the lane's markers (fix → fix stage → turn → findings) matches what watchStages expects and what both test suites pin. Step stages, chunk numbers, verify-only call sites, and unblockLead line up across parts. The only open issues are the ones the part reports already raise, so this pass adds no new finding.
- Security & privacy, cycle 1, part 1 of 2: Terminal output is safe: every agent-written text (step, finding, failure note) is folded to printable characters and capped, and the agent tag rejects unprintable settings values. One gap is left: the failure note can still print summary text as if the run wrote it.
- Security & privacy, cycle 1, part 2 of 2: Safe to ship from a security view. The step, fix, and finding marker parsers treat lane output as untrusted: bounded fields, linear regexes, the issue checked by rebuilding the line, and Unicode C/Z characters (ESC, C1, bidi, zero-width, line separators, lone surrogates) folded out before anything is printed. The failure note and verify command text are folded and capped the same way.
- Security & privacy, cycle 1, whole-change pass: The parts fit together safely: every text part 1 passes in (finding notes, step text, failure cause and hint, agent tag) goes through part 2's folding, capping emitters and strict parsers before it is printed, and sessions pipe all child output. The only open trust gap (summary text passing as the To-unblock line) is already held by part 1's finding, Same as #1.
- API & contract design, cycle 1, part 1 of 2: The new terminal lines, the lane→launcher announce functions, and the agent tag are clearly named, keep old lines working, and match the glossary. They are good enough to ship. Two non-blocking contract points remain: the unblock marker sends a flattened string that the launcher has to split again, and `LaneRun` keeps two sources for the implement agent.
- API & contract design, cycle 1, part 2 of 2: The marker grammar keeps the existing `yaawn-stage:`/`yaawn-review-turn:` style: a fixed prefix, bounded fields, an exact-form rebuild, and one emitter/parser pair per marker. The exports are clearly named and only add to the protocol. Good enough to ship; one non-blocking contract point remains on the unblock marker.
- API & contract design, cycle 1, whole-change pass: Across the parts, the marker grammar (part 2) and the launcher and announce functions (part 1) fit: same names, same types, and the ordering contract holds. Both parts already report the unblock-marker split. One non-blocking contract point remains: the step and finding numbers travel on the wire but never reach the bullets. Good enough to ship.
- Performance & scalability, cycle 1, part 1 of 3: Part 1 is good enough to ship from a performance view. The per-line marker parsing, the finding-note building, and the step parsing are bounded and linear. The only cost worth noting is that the agent tag runs synchronous git processes on the launcher's shared event loop for every stage line.
- Performance & scalability, cycle 1, part 2 of 3: The new marker builders and parsers run per lane output line, per step, and per finding; their regexes are anchored on a fixed prefix with disjoint alternatives (linear, no catastrophic backtracking), and text is folded and capped. The extra review-report read per fix turn is negligible. Good enough to ship from this perspective.
- Performance & scalability, cycle 1, part 3 of 3: The per-command `announceStep` adds one `console.log` per verify suite next to a spawned command, and the new unblock helpers rebuild a small call object once per failed lane — negligible cost, no growth with load. Good enough to ship from this perspective.
- Performance & scalability, cycle 1, whole-change pass: Across parts the contracts fit with no hidden cost. The launcher now runs six prefix-anchored parsers from `stages.ts` on each lane line, and each fails fast. Finding notes, unblock notes, and verify steps are built once per turn, blocker, or command. The only cost is the per-stage git spawns in `agentTag`, which part 1 already reports. Good enough to ship.
- Accessibility, cycle 1, part 1 of 3: The new terminal output reads well: plain words, a bounded printable agent tag, and a one-line failure note with its cause and hint. One non-blocking gap remains. When lanes run in parallel, the nested bullets and fix lines carry no issue number, and their place under a parent line is the only thing that ties them to a lane.
- Accessibility, cycle 1, part 2 of 3: The new terminal lines read in plain words, are sanitized to one printable line, and are capped with a visible ellipsis. Two non-blocking issues weaken how the hierarchy and numbering come across: the fix line's indent is fixed at five spaces, and finding bullets reuse the `#<n>` notation that issue numbers already use.
- Accessibility, cycle 1, part 3 of 3: This part only supplies the text of the new terminal output: a plain-words summarize bullet, the verify command as its step bullet, and the finding bullets and failure note. The launcher folds and caps that text before it prints. It reads clearly in plain words, so this part is good enough to ship from the accessibility side.
- Accessibility, cycle 1, whole-change pass: Across the parts, the live output reads in plain, bounded, one-line text and is good enough to ship. One gap shows only when you put the parts together. Part 3's verify emitter re-announces its steps on every repair attempt, and part 1 prints them under the same verify line, so a rerun looks like the same steps repeating, with no cue that it is a rerun.
- Maintainability & clean code, cycle 1, part 1 of 3: The part is clean overall: the settings-reading split in agent.ts, the cause/hint split in failure-causes.ts, and failureNote in lane-results.ts read well. Four non-blocking points remain: duplicated effort resolution in agentTag, and repeated setup in the tests. Good enough to ship.
- Maintainability & clean code, cycle 1, part 2 of 3: The part is readable and well named, and its marker tests are thorough and table-driven. Four non-blocking points: a stale, misplaced comment in `parallel.ts`, a hidden module-level printer state, a dispatch that hides which marker matched, and a test fixture copied three times. Good enough to ship.
- Maintainability & clean code, cycle 1, part 3 of 3: The part is readable and close to the existing `yaawn-stage:`/`yaawn-review-turn:` style; it can ship. Five non-blocking points remain: a redundant length check with a misleading comment, an export only tests use, a test whose name its assertion does not match, a hidden side effect, and growing parameter lists.
- Maintainability & clean code, cycle 1, whole-change pass: The parts fit together cleanly: the marker grammar in stages.ts, the announce helpers in sessions.ts, and the launcher in parallel.ts agree on names and types. Four non-blocking points only show across parts: a cap-and-ellipsis rule written twice, two types for one finding bullet, a misplaced and misnamed `FailureNote`, and a test helper that never reached the shared fixture. Good enough to ship.

## Blocking findings

### 1. Failure note can print an agent-written "To unblock" line from the embedded summary

- **Perspective:** Correctness & robustness, Security & privacy
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:154`
- **What is wrong:** `failureNote` takes the *first* line of the whole lane result that starts with `**To unblock:** `. But `targetResult` (run-result.ts) puts the agent-written change summary verbatim right after the `#<n> <state>` line and before the run's own To-unblock line. So when a failed target's summary (or a done target's summary earlier in the lane) has a line starting with `**To unblock:** `, the terminal shows `#<n> failed — <agent text> — to unblock: <agent text>` instead of the real cause and hint. In the failed-after-all-done case, the parent appends its own line at the very end, after every agent-written summary, so it is always the last match and loses to any such summary line. This breaks Design Decision 8 ("both fields read from the run-authored lane result … Run-authored, not agent-written, so printing it is safe") and AC-5: the note can name the wrong cause and give a wrong hint. Folding and capping stop terminal injection but not wrong or misleading text. No test covers a result whose summary holds such a line. It is blocking because it breaks the trust premise the design states. In practice a summary seldom starts a line with that exact lead.
- **Suggested change:** in `lane-results.ts`, stop scanning free text for the first match. Either pass the run's own To-unblock text in (for example the blocker, or the `unblockLine(...)` that `laneResult`/`failedLaneCause` already build, when the parent added the line), or read only the line that a target block ends with: the To-unblock line `targetResult` always writes last in its block, after the summary. Add a test in `parallel.test.ts` or `lane-results` tests where the summary has a `**To unblock:** …` line before the real one, and assert that the real cause and hint are printed.
- **Raised again:** Security & privacy, cycle 1
  - **Severity:** blocking
  - **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:158`
  - **What is wrong:** The fix for #1 counts a `**To unblock:** ` line only when the next non-blank line matches `blockStart`. But `targetResult` copies the agent-written summary verbatim into the block. A summary can hold `**To unblock:** <text>` followed by a line `#1 done` or `run result: x`. `endsBlock` then accepts the fake line. `targetUnblockLine` takes the first match, so it wins over the real line. The terminal then shows `#<n> failed — <agent text> — to unblock: <agent text>`. A prompt-injected summarize session could use this to steer the developer, for example "to unblock: run <command>". Folding stops escape sequences, but not misleading guidance. This breaks Design Decision 8 ("run-authored, not agent-written, so printing it is safe") and the code comment "never one inside a summary". It is blocking because the trust premise is still bypassable. The doubt: the impact is limited to one capped line of printable text.
  - **Suggested change:** in `lane-results.ts`, stop reading the To-unblock text from the result's free text. Hand the run's own blocker over instead. For example, have the lane write its blocker or cause id and hint as a separate run-owned field or file that `failureNote` reads. Or accept a To-unblock line only after the block's run-written stage table and token lines, never between the state line and the table, where the summary sits. Add a test in `parallel.test.ts` where a summary holds `**To unblock:** fake` followed by `#1 done`, and assert that the real cause and hint are printed.
- **Action:** fixed — the failure note no longer reads the To-unblock text from the result's free text: the lane announces its first blocker as a run-owned `yaawn-unblock:` stdout marker before any summary prints, the parent keeps the first strictly parsed one (forged later markers ignored) and otherwise uses its own added blocker; the block-layout scan is removed and tests cover the fake `**To unblock:**` + `#1 done` summary — `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts`, `stages.ts`, `target-run.ts`, `parallel.ts`, `sessions.ts`, `unblock.ts`

## Non-blocking findings

### 2. Finding bullets use the whole Suggested change, not "a few words" of the fix

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts:810`
- **What is wrong:** Plan step 4 and Design Decision 7 pair each finding with its planned `Fix N — …` step text. Instead, `findingNote` uses the first line of the report's `- **Suggested change:**`. The progress log records why: no Fix step exists yet when the fix starts, so the deviation has a reason. But a Suggested change is usually a full sentence or more, often hundreds of characters ("in `path`, change … to …"). Each bullet then fills the 400-character cap and wraps over several terminal lines. AC-4 asks for "in a few words what the fix changes". With the full uncapped list, a turn with many findings floods the terminal far more than the plan expected. Not blocking, because the bullet still names what the fix changes.
- **Suggested change:** in `review-report.ts` `findingNote`, shorten the change text before it goes into the marker. For example, keep only the first clause or sentence of the Suggested change and cap it much tighter (around 80–120 characters) with `…`, so the 400-character marker cap stays a safety bound and not the usual length. Add a case to the `turnFindingNotes` test with a long Suggested change.
- **Action:** fixed — `findingNote` keeps only the Suggested change's first sentence, capped at 100 code points with `…` (the marker's 400 cap stays the safety bound); `turnFindingNotes` tests for a long change added — `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`

### 3. No test for the fix line's fallback when the review report cannot be read

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts:192`
- **What is wrong:** `announceFindings` swallows any error from `readReviewReport`/`turnFindingNotes`. The lane still emits `yaawn-fix:` with the turn's counts, but no `yaawn-finding:` bullets, and the fix stage goes on. This is new behaviour on the fix path (AC-4), and the persona calls a missing test for changed behaviour a finding. The new "fix markers" test in `target-run.test.ts` covers only the readable report with one finding. Nothing pins that an unreadable or missing report leaves the fix running with no bullets, and nothing checks that several findings are emitted in number order. A regression that rethrows here would stop the fix stage on a purely cosmetic read, and no test would catch it.
- **Suggested change:** in `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`, under `describe("fix markers")`, add two cases. (1) The review report is removed or made unreadable before the fix turn. Assert that `yaawn-fix: 97 …` and `yaawn-stage: 97 fix` are still printed, that no `yaawn-finding: 97 …` line follows, and that the fix session still runs. (2) A turn with two findings. Assert that one `yaawn-finding:` is printed per finding, in number order.
- **Action:** fixed — two "fix markers" tests added: two findings print one bullet each in number order; a report unreadable while the bullets are read still prints the fix and stage markers, no bullet, and runs the fix session — `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`

### 4. The unblock marker sends cause and hint as one string, and the launcher splits it on an unreserved " — "

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-results.ts:168`
- **What is wrong:** `announceUnblock` (`sessions.ts:584`) flattens the blocker into one string with `unblockLineText`. `failureNote` then gets the cause and the hint back by splitting at the first `" — "`. That separator is a convention in the templates, not a reserved delimiter. Some cause parts hold sanitized command or file text, for example `verification command 2 (<command>)` or the conflict file list, and that text can contain `" — "` itself. When it does, the failed line splits in the wrong place and names part of the cause as the hint (AC-5). The branch for text without a separator also fills `FailureNote.cause` with a machine cause id (`failedLaneCause(...) ?? UNKNOWN_CAUSE`, which is `"unknown"` for a lane-announced text). The same field holds human-readable cause text everywhere else, so one field carries two kinds of value.
- **Suggested change:** make the marker carry the two parts as separate fields. In `sessions.ts` `announceUnblock`, emit the cause text and the hint text separately. This needs a small helper next to `unblockLineText` in `unblock.ts` that returns `{ cause, hint }` from `blockerCall`. Then let `parseUnblockMarker` return a `FailureNote`. In `lane-results.ts`, have `runUnblockText`/`failureNote` use that structured note, and the same helper for the parent-added blocker. Drop `causeSeparator` and the `UNKNOWN_CAUSE` fallback.
- **Action:** fixed — the unblock marker carries cause and hint as separate fields built from the structured `{ cause, hint }` templates (`unblockNote` in failure-causes.ts, `unblockLineNote` in unblock.ts), `failureNote` uses the structured note for the lane marker and the parent-added blocker; `causeSeparator` and the `UNKNOWN_CAUSE` fallback dropped, lane-results.ts

### 5. `LaneRun` keeps the implement agent twice, and `agents` is optional even though every run sets it

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:90`
- **What is wrong:** The exported `LaneRun` now has both `agent: AgentName` (the implement stage's agent) and `agents?: StageAgents`, and `newLaneRun` sets `agent` to `agents.implement`. These are two sources for the same value, so they can drift apart. `agents` is optional only so the tests can leave it out: `newLaneRun` is the only constructor in production and always sets it. As a result, the type no longer promises that a launched lane's stage lines carry the agent tag (AC-1), and if a future constructor forgets the field, the tag disappears without a compile error.
- **Suggested change:** in `parallel.ts`, make `agents: StageAgents` required on `LaneRun`. Then either derive the metric agent from `run.agents.implement` and remove `agent`, or keep `agent` with a comment that it must equal `agents.implement`. Update the test fixtures in `parallel.test.ts` to pass `agents`. For the untagged fallback, use a settings read that fails rather than an unset field.
- **Action:** fixed — `LaneRun.agents` is required and the duplicate `agent` field removed (metric reads `run.agents.implement`); test fixtures pass `agents`, the untagged fallback uses an unreadable settings file, parallel.ts / lane-metric.ts

### 6. The unblock marker carries one flattened string while its only consumer needs a cause and a hint

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:220`
- **What is wrong:** `unblockMarker(issue, text)` and `parseUnblockMarker` carry the To-unblock text as one free-text field. `unblock.ts:192` `unblockLineText` builds it as "<cause> — <what to do>". The only renderer of that text is `failedLine`, and it takes a structured `FailureNote { cause, hint }`. So the launcher has to split the string again on an unreserved " — ", and cause text such as a command or a file list can contain that separator itself. The marker is also the one parser here that returns a bare `string` instead of a typed mark like `StepMark`/`FixMark`/`FindingMark`. The caps disagree too: the marker allows 600 characters (`unblockTextMax`), but `failedLine` caps each field at 240 (`failureNoteTextMax`), so a hint the protocol accepts can still be cut off on screen. Part 1's API report raises the launcher side of the same problem (`lane-results.ts`). The fix belongs in this part's grammar, so it is named here too.
- **Suggested change:** in `unblock.ts`, add a helper next to `unblockLineText` that returns `{ cause, hint }` from `blockerCall(blocker)`. In `stages.ts`, change the marker to two bounded fields: either `yaawn-unblock: <issue> <cause> — <hint>` parsed by a pattern that splits on a reserved separator excluded from the cause field, or two markers. Let `parseUnblockMarker` return a `FailureNote`, and size `unblockTextMax` from `failureNoteTextMax` per field. Then update the round-trip tests in `stages.test.ts` and `unblock.test.ts`.
- **Action:** fixed — marker is `yaawn-unblock: <issue> <cause> — <hint>` with an em-dash-free cause field so the first ` — ` is reserved, each field folded and capped at `failureNoteTextMax` (240), `parseUnblockMarker` returns a `FailureNote`, round-trip tests updated, stages.ts / unblock.ts

### 7. Step and finding numbers travel in the markers, but the bullets drop them, so the step bullets differ by stage

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:248`
- **What is wrong:** Part 2's protocol carries a validated number in `StepMark.step` and `FindingMark.finding`: `parseStepMarker` rejects a step below 1, and `parseFindingMarker` rejects a finding below 1. Part 1's launcher (`parallel.ts` `showStep`/`showFinding`) renders through `stepBullet`/`findingBullet`, and those print only `mark.text`. So the number is never part of the output contract. Each emitter has worked around this in its own way. The implement emitter puts the number into the text a second time (`progress-log.ts` `chunkBulletText`: `Step ${chunk.index} — …`, and its `chunk.index` also goes into the step field). The verify emitter (`verify-stage.ts` `announceStep(handle, "verify", step, suite.command)`) sends the bare command, and summarize sends a bare phrase. The result is one "step bullet" (glossary: Progress line) in three formats: `* Step 3 — …` under implement, `* npm test` with no number under verify. The implement number lives in two fields that can drift apart. Finding bullets drop the review report's `### N.` number (`review-report.ts` `findingNote` leaves it out of `text`), so a reader cannot match a live bullet to the finding in the report.
- **Suggested change:** in `stages.ts`, let `stepBullet` render the number from the mark (for example `  * step ${mark.step} — ${mark.text}`) and `findingBullet` render `       * #${mark.finding} ${mark.text}`. In `progress-log.ts`, drop the `Step ${chunk.index} — ` prefix from `chunkBulletText`, so every emitter sends bare text and the number travels in its field only. Then update the expectations in `stages.test.ts`, `progress-log.test.ts`, and `parallel.test.ts`. Alternatively, if the numbers are not meant to be shown, remove them from the `yaawn-step:`/`yaawn-finding:` grammar so the wire format carries no field without a consumer.
- **Action:** fixed — `stepBullet` renders `Step <n> — <text>` and `findingBullet` `#<n> <text>` from the mark's number field; `chunkStep` replaces `chunkBulletText` so the implement emitter sends bare text with the number in its field only, stages.ts / progress-log.ts

### 8. Each tagged stage line runs about nine synchronous git processes on the launcher's shared event loop

- **Perspective:** Performance & scalability
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:49`
- **What is wrong:** `agentTag` is called from `stageTag` in `parallel.ts:146` each time a lane enters a stage or a review turn. It calls `sessionModel` and then `sessionEffort`, which calls `sessionModel` again and then `configuredEffort`. That is three `readSettings()` calls, and each one resolves `mainCopy()`. `mainCopy()` runs `git worktree list --porcelain` plus two `git rev-parse`/`symbolic-ref` calls through `execFileSync`. So one stage line costs about nine blocking git spawns, plus up to three re-reads and re-parses of the defaults JSON (`takesEffort` reads the effort defaults again on its own). All of this runs in the launcher process inside the `readline` `line` handler. That process serves every parallel lane's output, the keep-awake timer, and the signal handlers, so each stage line stalls every lane's watcher for tens to hundreds of milliseconds. `git worktree list` also gets slower as the project gathers worktrees. The total stays small because stage lines are infrequent, which is why this is non-blocking. Still, it is needless blocking work on a shared loop, and it grows with the number of lanes and worktrees.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, make `agentTag` read the settings and resolve the main copy once per call. For example, add an internal helper that takes the already-parsed settings object, derives the model and then the effort from it, and computes the model only once instead of calling `sessionModel` twice. Parse the effort defaults once (or once per module load) and use that for both `takesEffort` and the effort fallback. Leave `sessionModel`/`sessionEffort` as they are for session starts, so the tag still matches the settings each stage session starts with (Design Decision 5).
- **Action:** fixed — `agentTag` reads the settings and resolves the main copy once per call, computes the model once, and parses the effort defaults once for both the takes-effort check and the fallback, through internal helpers on the already-read settings; `sessionModel`/`configuredEffort`/`sessionEffort` unchanged in signature and behaviour — `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`

### 9. In parallel runs, step bullets, fix lines, and finding bullets can land under another lane's line, with nothing to say which issue they belong to

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:189`
- **What is wrong:** `showStep` (line 189), `showFinding` (line 196), and the fix branch of `stageLine` (line 154) print lines with no `#<issue>` prefix (`  * Step 3 — …`, `     fix (2 finding(s), 1 blocking) [tag]`, `       * #1 …`). Only their position under the parent stage or review line says which lane they belong to. `runPool` runs up to `maxParallel` lanes at once, and `watchStages` prints each lane's lines as they arrive. Example: lane #12 prints `#12 implement [...]`, then lane #14 prints `#14 implement [...]`, then #12's `  * Step 1 — …` appears under #14's stage line. A sighted reader is misled. A screen-reader user gets no indentation at all, and sees no number to tell the lanes apart. The issue says AC-2's bullet sits "under the stage line", for a single lane or parallel lanes, and Design Decision 11 says parallel lanes stay interleaved and carry the issue prefix. Design Decisions 6 and 15 and Question 2 left the prefix off the nested lines on purpose, so this stays non-blocking. In a parallel run, though, the attribution those decisions rely on ("comes from the parent review line") does not hold.
- **Suggested change:** in `parallel.ts`, keep the issue of the lane that printed the last progress line in module state. In `showStep`, `showFinding`, and the fix-line path, when that issue differs from `run.lane.issue`, first print the lane's own current parent line again (`#<issue> <stage…> [tag]`, and for a finding bullet also the nested fix line), then the bullet. A single-lane run keeps its exact layout, and every nested line then sits under its own lane's parent. Add a `watchStages` test in `parallel.test.ts` with two lanes whose output interleaves.
- **Action:** fixed — a step bullet, nested fix line, or finding bullet that follows another lane's line first reprints its own lane's parent lines (last top-level stage line, plus the fix line for a finding), rebuilt from parsed state; single-lane layout unchanged; two-lane interleaving tests added — `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`

### 10. The fix line lines up under "review" only for three-digit issue numbers

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:265`
- **What is wrong:** `fixLineIndent` is a constant of five spaces, and `findingBulletIndent` is seven. The parent review line is always `#<issue> review — …` (`parallel.ts` `stageLine`), so the word "review" starts at column `issue digits + 2`. Design Decision 15 says the word fix aligns under the word review, and that alignment is how a reader sees that the fix belongs to its review turn. It holds only for issues #100–#999. For `#7 review …`, "fix" lands two columns to the right of "review". For `#1234 review …` it lands one column to the left, and for `#12345` two columns left, so the fix line reads as less nested than the review line it belongs to. The test at `stages.test.ts:445` checks only `#185`, so the gap goes unnoticed.
- **Suggested change:** in `stages.ts`, give `fixLine` and `findingBullet` the lane's issue number, or the review line's prefix width, and derive the indents from it. For example, use `" ".repeat(\`#${issue} \`.length)` for the fix line and two more spaces for the finding bullets. Pass the issue in from `parallel.ts`. In `stages.test.ts`, extend the alignment test to cover issues with one, three, and five digits.
- **Action:** fixed — `fixLine` and `findingBullet` take the lane's issue and derive their indent from the width of `#<issue> ` (finding bullets two more); alignment tests for #7, #185, #12345 — `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`

### 11. Finding bullets use `#<n>`, the notation issue numbers already use in the same output

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:281`
- **What is wrong:** `findingBullet` renders `       * #2 Unbounded read — fix: …`. Every top-level line in the same terminal stream uses `#<n>` for the issue: `#185 review …`, `#185 failed — …`. The nested lines carry no issue prefix (Design Decision 15), so in an interleaved parallel run a bullet like `* #2 …` reads as if it belonged to issue #2. That confusion is worse for a screen-reader user, who hears "number 2" with no indentation cue, and for anyone scanning the log with grep or a search for `#2`. The number itself is useful because it maps the bullet to `### 2.` in the review report (review finding #7). Only its notation clashes.
- **Suggested change:** in `stages.ts`, have `findingBullet` render the number in a form that names what it counts, for example `       * finding 2 — Unbounded read — fix: …` or `       * Finding 2: Unbounded read — fix: …`. Update the expectation in `stages.test.ts:457`, plus the `parallel.test.ts` expectations that part 1 owns.
- **Action:** fixed — finding bullets render `* Finding <n> — <text>`, matching the step bullets' `Step <n> — ` form; test expectations updated — `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`

### 12. A verify rerun after a repair session repeats the same step bullets under one verify line, with no cue that it is a rerun

- **Perspective:** Accessibility
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts:144`
- **What is wrong:** Part 3's `runSuites` announces `Step <index+1> — <command>` for each suite as it starts. `verifyWithFixes` calls `runAttempt` → `runSuites` again after every repair session (`runRepairLoop`, line 363). The repair session prints no line of its own, and the verify stage marker is not sent again. Part 1's `watchStages` prints every step marker it receives, so the reader sees `#185 verify [tag]`, then `* Step 1 — npm run lint`, `* Step 2 — npm test`, `* Step 1 — npm run lint`, `* Step 2 — npm test`. Nothing says that step 2 failed, that a fix session ran, or that this is attempt 2. A sighted reader may take it for duplicated output. A screen-reader user hears the same lines again with no context. AC-2 asks that the bullet state "what is being worked on right now", and here it hides that the run is repairing and retrying. Neither part could see this alone: the emitter is in part 3, and the printing is in parts 1 and 2.
- **Suggested change:** in `verify-stage.ts`, have `runFixSession` (or the `attempt` callback in `verifyWithFixes`) announce what the run is doing before each rerun. One option is one step bullet per repair, such as `announceStep(handle, "verify", step, \`fixing the failed command, attempt ${fix}\`)`. Another is to put the attempt in the rerun's step text, for example `npm test (attempt 2)`. A first attempt keeps its current text. Add a `parallel.test.ts` or `target-run.test.ts` case that pins the lines of a failed-then-passed verify.
- **Action:** fixed — reruns after a repair carry ` (attempt N)` in their step text and each fix session announces `fixing the failed command, fix session <n>` before it runs; first attempt unchanged; failed-then-passed test added — `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts`

### 13. tagEffort re-implements the effort chain of sessionEffort, and its comment says sessionEffort checks the slug

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:475`
- **What is wrong:** `tagEffort` repeats the fallback chain `configuredEffortIn(...) ?? defaultIn(effortDefaults, ...)` that `sessionEffort` (line 461) already encodes, and adds the antigravity slug rule that lives in `antigravityEffortArgs`. The effort chain now exists twice, so a later change to how a session picks its effort can update one copy and leave the tag showing a different effort than the session runs with (DRY, simple-design-and-code-smells: duplication). The comment "as sessionEffort picks it: an agy slug's own effort wins" is also misleading: `sessionEffort` does not look at the slug at all — `antigravityEffortArgs` does, by leaving `--effort` out.
- **Suggested change:** in `agent.ts`, extract one function, e.g. `effortFrom(settings, effortDefaults, agent, kind, model)`, that returns `configuredEffortIn(settings, model, kind) ?? defaultIn(effortDefaults, "effort", agent, kind)`; have `sessionEffort` and `tagEffort` both call it (tagEffort keeps only the `takesEffort` check and the slug override on top). Reword the comment to "The effort the session runs with: an agy slug's own effort wins, as antigravityEffortArgs leaves --effort out for it."
- **Action:** fixed — one `effortFrom` holds the settings → defaults effort chain for `sessionEffort` and `tagEffort` (defaults read lazily, so `sessionEffort` reads them only as fallback); `tagEffort` keeps only the vibe check and agy slug override; comment points at antigravityEffortArgs — `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`

### 14. Three new watchStages describe blocks copy the same setup boilerplate

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:340`
- **What is wrong:** the blocks at lines 340, 423, and 551 each repeat what the block at line 133 already holds: `const missingWorktree = "/nonexistent/yaawn-51-lane"`, `inMainCopyWithUnreadableSettings()`, the `log` spy `beforeEach`/`afterEach` pair, and a `startedLane` helper. Four copies of the same arrange code make the tests longer to read and to change (unit-tests: keep tests clean; DRY).
- **Suggested change:** in `parallel.test.ts`, lift `missingWorktree` and a `startedLane(issue = 51)` helper to module level next to `laneOutput`, and fold the spy setup into one helper (e.g. `spyOnLog()` returning a getter, or extend `inMainCopyWithUnreadableSettings` into a `watchStagesSetup()` that also installs the spy); call it once per block.
- **Action:** fixed — one module-level `untaggedStageLog()` (unreadable-settings main copy + console.log spy) plus module-level `missingWorktree` and `startedLane(issue = 51)` replace the four copied setups — `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`

### 15. A hand-written StageAgents literal next to the everyStage helper

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:1014`
- **What is wrong:** the test spells out `{ implement: "codex", summarize: "codex", review: "codex", fix: "codex", verify: "codex" }` although the file's own `everyStage` helper (line 75) builds exactly that; the long literal hides that every stage gets the same agent.
- **Suggested change:** in `parallel.test.ts`, replace the literal with `const agents = everyStage("codex");`.
- **Action:** fixed — the codex literal is now `everyStage("codex")` — `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`

### 16. The same five-stage agents literal repeated in two test fixtures

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts:46`
- **What is wrong:** lines 46 and 217 repeat the identical `agents: { implement: "vibe", summarize: "vibe", review: "vibe", fix: "vibe", verify: "vibe" }` literal; a new stage would need both edited (duplication in tests).
- **Suggested change:** in `lane-metric.test.ts`, add one module-level `const vibeEverywhere: StageAgents = { ... }` (or an `everyStage` helper like the one in `parallel.test.ts`) and use it in both `laneRun` and `doneRun`.
- **Action:** fixed — one module-level `vibeEverywhere` (now `everyStage("vibe")`) used by `laneRun` and `doneRun` — `packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts`

### 17. The `watchStages` doc comment is now stale and sits above `showStep`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:216`
- **What is wrong:** The comment that starts "Only the exact stage and review-turn markers … every other line of lane output is never interpreted" once documented `watchStages`. The new helpers were inserted between that comment and the function. It now runs straight into `showStep`'s own comment (lines 216–222), as one block that describes two different things. It is also no longer true: `watchStages` now interprets step, finding, fix, and unblock markers too. A misleading comment is worse than none (clean-code rule on comments: keep them accurate and next to the code they describe).
- **Suggested change:** in `parallel.ts`, move the first four comment lines down to sit right above `export function watchStages` (line 247). Reword them to list every marker it reads: stage, review turn, step, finding, fix counts, and unblock, each only for the lane's own issue. Say that only text rebuilt from a parsed mark reaches the terminal. Leave only the two `showStep` lines above `showStep`.
- **Action:** fixed — the comment sits above `watchStages` and lists every marker it reads, each only for the lane's own issue, and that only rebuilt text reaches the terminal; only the step-bullet lines stay above `showStep` — `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`

### 18. The issue of the last printed line lives in mutable module state

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:139`
- **What is wrong:** `let lastLineIssue` is a module-level variable. `printLaneLine` writes it and `printNestedLine` reads it. Whether parent lines print again therefore depends on every earlier call in the process, including calls from earlier tests in `parallel.test.ts`, and nothing can reset it. That hidden coupling makes the printer hard to reason about and its tests order-dependent (clean code: avoid hidden side effects and global state).
- **Suggested change:** in `parallel.ts`, put the last-issue state into a small printer object, for example `createLanePrinter()` returning `{ line(run, text), nested(run, parents, text) }`. Create it once in `runMany`/`runPool` and hand it to the `LaneRun`, or keep it in a field the runs share. Tests then get a fresh printer each time. As a minimum, export a reset function for tests.
- **Action:** fixed — `createLanePrinter()` keeps the last issue inside a `{ line, nested }` printer, `LaneRun.printer` is required and `runMany` shares one printer across its lanes; tests get a fresh printer — `packages/workflow/agents/skills/yaawn-implement/scripts/lane-output.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`

### 19. `watchStages` sends every line to four handlers that each accept `undefined` and do nothing

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts:256`
- **What is wrong:** The stage and turn markers use clear early returns. The four new markers do not. Each line is parsed four more times, and `showStep`, `showFinding`, `readFixCounts`, and `readUnblock` each take `Mark | undefined` and start with an `undefined` guard. A reader has to open all four to see that at most one of them acts. The `undefined` check is part of the dispatch, but it sits inside each handler, so each one does two jobs.
- **Suggested change:** in `parallel.ts`, keep the dispatch in `watchStages`, the way the stage and turn markers already do: `const step = parseStepMarker(line, issue); if (step !== undefined) return showStep(run, step);`, and the same for finding, fix, and unblock. Then narrow the four handlers' parameters to the defined mark type and drop their `undefined` guards.
- **Action:** fixed — `watchStages` dispatches step, finding, fix-count and unblock marks with early returns; the four handlers take the defined mark type without `undefined` guards — `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`

### 20. The `SessionHandle` fixture is copied into three new tests

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts:849`
- **What is wrong:** The new `announceStep`, the "announcing a fix turn's findings", and the `announceUnblock` describes each build the same 10-line `SessionHandle` literal for issue 51: inline at line 849, and as two identical `laneHandle` factories at lines 868 and 906. The existing `announceReviewTurn` test (line 823) already has a copy. Four copies of one fixture mean any new `SessionHandle` field needs four edits, and the tests are harder to scan (DRY; keep tests clean).
- **Suggested change:** in `sessions.test.ts`, declare one `laneHandle(): SessionHandle` helper at file scope above `describe("announceReviewTurn")`. Use it in all four announce describes, and delete the inline literal and the two local factories.
- **Action:** fixed — one file-scope `laneHandle()` serves all four announce describes; inline literals and local factories removed — `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`

### 21. `fitsMarkerText` repeats what the rebuild check already enforces, and its comment claims more than it checks

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:139`
- **What is wrong:** Each parser rebuilds the line with `stepMarker`/`findingMarker`/`unblockMarker` and compares it to the input. Those builders pass the text through `markerText`, which cuts anything over the cap and adds `…`. So an over-long text already fails the comparison, and the `fitsMarkerText` calls at lines 166, 209, and 256 are a second check of the same rule. That is needless complexity (Clean Code: simple design, no duplication), and it makes line 256 wrap. The comment "the bounded pattern plus the character cap" is also wrong: the function checks only the cap. The parser comments at lines 160 and 203 hard-code "240" and "400" next to `stepTextMax`/`findingTextMax`, so they can drift from the constants. If the explicit check is meant as defence in depth, the comment should say so.
- **Suggested change:** in `stages.ts`, either drop `fitsMarkerText` and its three calls and let the rebuild comparison carry the cap (the existing over-length rejection tests in `stages.test.ts` prove it still holds), or keep it, rename it `withinCharacterCap`, and correct its comment. In the parser comments, name the constant ("at most `stepTextMax` characters") instead of the number.
- **Action:** fixed — `fitsMarkerText` and its three calls dropped (the rebuild comparison already rejects every over-cap text); parser comments name `stepTextMax`/`findingTextMax`/`failureNoteTextMax` — `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`

### 22. `unblockLineText` is exported only for its own test

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts:193`
- **What is wrong:** After the unblock marker switched to `unblockLineNote` (sessions.ts and lane-results.ts use only that), no production module imports `unblockLineText`. It is used inside `unblockLine` in the same file and in `unblock.test.ts`. An export that only tests use widens the module's surface and suggests a consumer that does not exist (dead code / YAGNI).
- **Suggested change:** in `unblock.ts`, make `unblockLineText` module-private, or inline `unblockText(blockerCall(blocker))` into `unblockLine`. In `unblock.test.ts`, test the text through `unblockLine` instead: drop the `describe("unblockLineText")` block, and in the `it.each` "joins to the To-unblock text" case compare `` `To unblock: ${cause} — ${hint}` `` (with the actual lead) against `unblockLine(blocker)`.
- **Action:** fixed — `unblockLineText` export removed and inlined into `unblockLine`; its test coverage now goes through `unblockLine` — `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts`

### 23. The conflict-files test says it keeps the cause whole but asserts only the hint

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts:318`
- **What is wrong:** The test is named "keeps a cause whose conflict files hold the separator whole, apart from the hint", but it checks only `unblockLineNote(blocker).hint`. The command case just above checks both fields with `toEqual`. A reader has to work out why this case differs, and a cause that lost its `a — b.ts` part would still pass. This breaks the project rule that a test name describes the behaviour the test checks.
- **Suggested change:** in `unblock.test.ts`, assert the whole note with `toEqual({ cause: <the literal conflict cause naming a — b.ts>, hint: "resolve the conflict by hand, commit the merge, then relaunch the lane" })`, as the command case does. Otherwise, rename the test to say only the hint stays clean.
- **Action:** fixed — the conflict-files case asserts the whole note (cause naming `a — b.ts` and hint) with `toEqual` — `packages/workflow/agents/skills/yaawn-implement/scripts/unblock.test.ts`

### 24. `TargetRuns.block` records the blocker and also prints the unblock marker, which its name does not say

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts:543`
- **What is wrong:** The private `block(issue, blocker)` replaced two plain `this.blockers.set(...)` calls in `skip` and `failure`. It now also writes `yaawn-unblock:` to stdout for the first blocker. A reader of `skip()` sees what looks like bookkeeping and cannot tell that it announces output. Clean Code says a function should have no hidden side effects, and its name should reveal what it does. The explanation lives only in the comment above the method.
- **Suggested change:** in `target-run.ts`, rename `block` to something that names both effects, for example `recordBlockerAndAnnounceFirst`. Or split it: keep a plain record step, and call `announceUnblock` explicitly where `this.blockers.size === 0` was true before the record.
- **Action:** fixed — `block` renamed `recordBlockerAndAnnounceFirst`, comment names both effects — `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`

### 25. `runSuites` and `runAttempt` grow to five parameters and thread `attempt` through a closure counter

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts:139`
- **What is wrong:** `runSuites(issue, suites, attempt, tail, handle)` and `runAttempt(target, suites, attempt, tail, handle)` now take five arguments each. `attempt`, `tail`, and `handle` pass unchanged from `verifyWithFixes` through `runAttempt` into `runSuites`, and `attempt` comes from a mutable `let attempts = 0` (line 376) bumped inside the callback. The project's clean-code rules ask for three arguments or fewer, and the function-coupling rule asks not to thread the same arguments through a chain of calls. The fix-session step text at line 213 is also an inline literal, while `commandStepText` names the same kind of text, so verify step wording now sits in two places.
- **Suggested change:** in `verify-stage.ts`, group the per-run values into one object, for example `interface VerifyRun { issue; suites; tail; handle }` built once in `verifyWithFixes`. Then make the calls `runAttempt(run, attempt)` and `runSuites(run, attempt)`. Move the fix-session wording into a named helper next to `commandStepText`, for example `fixSessionStepText(fix)`.
- **Action:** fixed — `VerifyRun { target, suites, tail, handle }` built once; `runAttempt(run, attempt)` / `runSuites(run, attempt)`; `fixSessionStepText(fix)` next to `commandStepText` (attempt counter kept: the shared repair loop passes no attempt number) — `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts`

### 26. The code-point cap with an ellipsis is written twice, in review-report.ts and in stages.ts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts:814`
- **What is wrong:** `shortChange` (part 2) caps text with `[...text]`, `characters.slice(0, max - 1).join("").trimEnd()` and a trailing `…`. `markerText` in `stages.ts:132` (part 3) applies the same rule to step, finding and unblock texts, and `failedLine` uses it too. Both copies are new in this change. A later change to how the run shortens text (for example the ellipsis, or counting code points rather than UTF-16 units) has to find both (DRY; simple-design: duplication).
- **Suggested change:** in `stages.ts`, move the cap out of `markerText` into an exported `capCodePoints(text: string, max: number): string`, and have `markerText` call it. In `review-report.ts`, build `shortChange` on `capCodePoints(first?.segment.trim() ?? "", findingChangeMax)` and delete its own slice-and-ellipsis lines.
- **Action:** fixed — exported `capCodePoints(text, max)` in stages.ts used by `markerText` and `shortChange` — `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`

### 27. One finding bullet has two types with different field names: `FindingNote.number` and `FindingMark.finding`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts:800`
- **What is wrong:** `review-report.ts` (part 2) adds `FindingNote { number; text }` for a finding's bullet text. `stages.ts:116` (part 3) adds `FindingMark { finding; text }` for the same number and text after the marker round trip. Two names for one concept make a reader check that `number` and `finding` mean the same thing. The suffix `Note` also means something else in this change: `FailureNote` is a cause/hint pair (meaningful names: one word per concept).
- **Suggested change:** in `review-report.ts`, drop `FindingNote` and return `FindingMark` from `stages.ts` (`{ finding, text }`) from `turnFindingNotes`. Rename the function to `turnFindingMarks`, and in `target-run.ts` destructure `({ finding, text })` when calling `announceFinding`.
- **Action:** fixed — `FindingNote` dropped; `turnFindingMarks` returns `FindingMark` (`{ finding, text }`), target-run.ts destructures it — `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`

### 28. `FailureNote` is the To-unblock catalogue's type, but it lives in stages.ts with a comment about the failed line, and the glossary uses the name for the line

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:216`
- **What is wrong:** every template in `failure-causes.ts` (part 1) returns `FailureNote`, and so do `unblockNote` and `unblockLineNote` in `unblock.ts`. So the type is the split of every To-unblock text, including those written to result files. Its definition in `stages.ts` (part 3) is commented only as "A failed lane's run line names the cause and the unblock hint…", which describes one consumer. The glossary entry "Progress line" (part 1) then calls the failed terminal line itself "a failure note", while the code calls that line `failedLine` and uses `FailureNote` for its data. That is three meanings for one name across the parts (clean code: accurate comments, one name per concept).
- **Suggested change:** in `stages.ts`, reword the comment above `FailureNote` to "The two parts of a To-unblock text: what went wrong (cause) and what to do (hint)", or move the interface next to `note` in `failure-causes.ts` and import it from there. In `.yaawn/yaawn-project-glossary.md`, change "or a failure note" in **Progress line** to "or a failed line naming the cause and the unblock hint".
- **Action:** fixed — comment above `FailureNote` reworded to the To-unblock cause/hint pair (kept in stages.ts: moving it would create an import cycle); glossary Progress line now says "or a failed line naming the cause and the unblock hint" — `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts`, `.yaawn/yaawn-project-glossary.md`

### 29. The `everyStage` helper stays in parallel.test.ts while target-run.test.ts spells the five-stage literal out

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts:2764`
- **What is wrong:** `LaneRun.agents` became a `StageAgents` record in every part's tests. Part 1 added `everyStage(agent)` in `parallel.test.ts:75` only. Part 3's `target-run.test.ts:2764` writes `{ implement: "vibe", summarize: "vibe", review: "vibe", fix: "vibe", verify: "vibe" }` by hand, as `lane-metric.test.ts` does. The shared `stage-agents.fixture.ts` already builds the same record inline for its settings file. A new stage means editing every copy (DRY in tests; keep tests clean).
- **Suggested change:** in `stage-agents.fixture.ts`, export `everyStage(agent: AgentName): StageAgents` and use it inside `stageAgentsProject`. In `parallel.test.ts`, import it instead of declaring it locally. In `target-run.test.ts:2764`, replace the literal with `agents: everyStage("vibe")`.
- **Action:** fixed — `everyStage` exported from stage-agents.fixture.ts and used by `stageAgentsProject`, parallel.test.ts, target-run.test.ts and lane-metric.test.ts — `packages/workflow/agents/skills/yaawn-implement/scripts/stage-agents.fixture.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`

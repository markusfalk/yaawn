# Review: #144

## Verdict

blocking: 12
findings: 17

Reviewed in 3 chunk(s), split by diff size.

- Chunk 1 of 3: The table is integrated, but malformed artifacts can produce passed rows, cell sanitization is incomplete, and final deviation notes are not carried through. All eleven chunk files were reviewed against the three axes; verification commands were not run, as required.
- Chunk 2 of 3: Static review covered all 12 chunk files against the implementation plan, applicable clean-code rules, and security axis. The stage table is wired into the result, but usage aggregation, artifact validation, final notes, and test fixtures need correction; no tests, builds, or lint were run, as required.
- Chunk 3 of 3: Both chunk files were reviewed against the implementation plan, applicable clean-code rules, and security axis. No blocking issues or security vulnerabilities were found; the expanded orchestration function leaves one non-blocking refactoring-debt finding.

## Findings

### 1. Malformed review reports can become “all fixed”

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts:67`
- **What is wrong:** Plan step 3 and design decision 13 require malformed artifacts to produce unreadable rows. `reviewCounts` validates verdict numbers, not their agreement with the actual findings. A report declaring one blocking finding but containing `## Findings` followed by `No findings.` produces an empty unresolved list, so both review and fix become passed/all fixed. The zero-findings early return also accepts a report without a Findings section, while `fixState` never validates the verdict at all. This fails closed neither structurally nor semantically (OWASP A08/A10).
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`, strictly validate each report's sections and findings/severity totals before either row reader uses its counts or Action lines. Reuse the existing strict validation available through `mergeReviewReports(issue, [report])`, or perform equivalent validation in this file, and throw on inconsistency so the affected rows become unreadable.
- **Action:** fixed — review and fix rows re-check the report via new `checkedReviewCounts` (sections present, verdict totals match listed findings/severities) and render unreadable otherwise, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, `review-report.ts` (+ mirror)

### 2. Missing verification step evidence still produces a passed row

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts:94`
- **What is wrong:** `readStepStates` returns an empty map for a missing or unreadable step-state file and ignores malformed lines. Nevertheless, a record whose outcome is passed makes this function return `failed: false`, yielding `passed — 0/3 commands passed` when the step evidence is absent. Failed or incomplete step evidence likewise does not prevent a passed label. This violates plan step 3, design decision 13, and OWASP A10's fail-closed requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`, read the step-state artifact through the bounded session-file reader and validate the evidence before claiming success. Require a nonempty command list with every expected step passed for a passed record; mark missing, malformed, or contradictory success evidence unreadable without rejecting legitimately unrun later steps in a failed verification.
- **Action:** fixed — verify reads step states through the bounded `readSessionFile`, rejects malformed lines, and a passed record needs every command passed or the row is unreadable, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts` (+ mirror)

### 3. C1 control characters bypass table-cell sanitization

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts:159`
- **What is wrong:** Design decision 19 requires control characters to be collapsed before artifact text is printed. The reused `oneLine` helper removes only C0 controls and DEL; C1 controls U+0080–U+009F survive. For example, an embedded U+009B CSI sequence remains in a finding title or note and can alter the displayed result on terminals interpreting C1 controls. The new artifact-to-console boundary therefore remains incompletely neutralized (OWASP A05/A09).
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`, collapse the complete control-character range, including C1, inside `tableCell` before escaping backslashes and pipes. Preserve the existing single-line and pipe-escaping behavior.
- **Action:** fixed — `tableCell` collapses C0, DEL, and C1 (U+0080–U+009F) controls before escaping, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts` (+ mirror)

### 4. Final deviation and deliberate-stop notes have no representation

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-progress.ts:6`
- **What is wrong:** Design decision 8 requires a short final deviation or deliberate-stop note on the relevant stage row. A stage that ran stores only an outcome, and the renderer has no path for an implementation deviation note: implement simply returns its outcome. With the summary's failure-notes section removed, those final qualifications disappear from the result rather than moving to their stage rows.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-progress.ts`, allow a ran stage to carry a short final note; populate that note in `.yaawn/skills/yaawn-implement/scripts/target-run.ts` from the stage's recorded final qualification and render it through the cell sanitizer in `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`. Include final deviations and deliberate stops, not historical failed attempts.
- **Action:** fixed — ran stages carry an optional run-authored stop note recorded in `target-run.ts` and appended (capped, sanitized) to the row incl. implement, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`, `target-run.ts`, `stage-overview.ts` (+ mirror); implement deviations have no structured source, so none is scraped

### 5. New stage-progress assertions contradict their fixtures and renderer

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts:497`
- **What is wrong:** The clean-code axis requires correct, self-validating tests with focused fixtures. The verify-only relaunch test expects `| verify | passed |`, but its three successful commands produce `| verify | passed — 3/3 commands passed |`. Separately, the stage-agent-not-ready test expects summarize passed at line 526, although `actLikeAgent` writes only review reports, so no summary exists and the renderer returns `unreadable — summary file missing or malformed`. These assertions cannot pass with the checked-in implementation; this is established by static tracing, not a test execution.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`, change the verify-only expectation to the complete three-command result. Give the agent-readiness scenario a summarize boundary fixture that writes a valid summary before expecting summarize passed, or explicitly expect unreadable if missing-summary behavior is intended.
- **Action:** fixed — verify-only relaunch expects `passed — 3/3 commands passed`; the agent-not-ready fake writes a summary, `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts` (+ mirror)

### 6. Artifact tests combine separate scenarios in one test

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts:144`
- **What is wrong:** The repository's clean-code testing rules explicitly require separate tests for different conditions. This test first checks all-fixed, then replaces the report and checks unresolved findings. The summary test at line 102 similarly combines missing and present artifacts, and the verification test at line 180 combines a foreign failure record with a missing record. A failure in each first scenario prevents its unrelated second scenario from being evaluated.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts`, split these cases into independently arranged tests for summary missing/present, fix all-fixed/unresolved, and verification failure-record present/missing. Likewise separate debug-enabled and debug-disabled scenarios rather than combining their setups and assertions.
- **Action:** fixed — summary, fix, verify, debug, review-verdict, and stop-note scenarios split into separate tests with a debug usage builder, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts` (+ mirror)

### 7. Retried sessions disappear from stage totals

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts:94`
- **What is wrong:** The new session-label patterns match only original attempts. The existing session runner records Codex retries as labels such as `overnight-session-1 retry 1` and `review-1 retry 2`, so `stageOfSession` returns undefined for these real sessions. Their tokens and durations are silently excluded from every stage, even though the target and run totals include them. This violates plan step 5 and Design Decision 10, which require aggregation of the lane's per-session usage records.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`, normalize the terminal ` retry <positive integer>` suffix before matching the base session label, while continuing to reject unknown labels. Cover original-plus-retry token and duration aggregation in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`.
- **Action:** fixed — `stageOfSession` strips one anchored ` retry <n≥1>` suffix before strict matching; retry aggregation test added, `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`, `stage-overview.test.ts` (+ mirror)

### 8. Malformed review reports can be reported as all fixed

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:64`
- **What is wrong:** `reviewState` checks verdict numbers but never checks that they match the listed findings, and `fixState` does not validate the verdict at all. For example, a report declaring one blocking finding but containing `## Findings` followed by `No findings.` produces `passed ... all fixed` for both rows. A report containing only `## Findings` and `No findings.` still makes the fix row pass. Fix sessions can modify this artifact after the initial merge validation, so that earlier validation does not protect the final rendering. Design Decision 13 and plan step 3 require malformed artifacts to mark the affected rows unreadable, not successful.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, validate the complete review report, including both sections and agreement between verdict counts and actual finding severities, before either reader derives a state. Reuse the strict validation already performed by `mergeReviewReports` rather than treating an empty parsed finding list as proof that everything was fixed.
- **Action:** fixed — same change as finding 1, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, `review-report.ts`

### 9. Missing verification step states still produce a passed row

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:94`
- **What is wrong:** A record with `outcome: "passed"` is accepted as successful regardless of the accompanying command results. `readStepStates` returns an empty map for a missing or unreadable steps file, and `suiteResults` turns those missing entries into skipped commands. With a normal three-command passed record and no steps file, the row becomes `passed — 0/3 commands passed`; failed step entries can likewise coexist with a passed row. This is success-shaped handling of missing or inconsistent artifacts, contrary to Design Decision 13 and plan step 3.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, require a passed record to have a nonempty command list and a passed state for every command. Throw on missing or contradictory evidence so the existing per-row handler renders the verification artifact unreadable; retain the legitimate unrecorded later commands of a failed run.
- **Action:** fixed — same change as finding 2, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`

### 10. Final deviation and deliberate-stop notes have no representation

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:115`
- **What is wrong:** An implement row always returns the bare recorded outcome because implement has no artifact reader, while `StageStatus` can carry only an outcome or a not-run reason. There is consequently no path for a completed stage's final deviation or deliberate-stop note to appear on its row. Removing the summary's Failures section also removes the previous surface for these notes, and successful targets do not print their tails. This omits the short final-state notes explicitly required by Design Decision 8.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`, retain an optional structured final note alongside a stage's status, and in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts` render that note through the existing cell sanitization, including for implement. Preserve final deviations and deliberate stops only, without restoring historical failed-attempt lists.
- **Action:** fixed — same change as finding 4, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`, `stage-overview.ts`, `target-run.ts`

### 11. New integration tests have fixtures and expected rows that contradict their scenarios

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts:497`
- **What is wrong:** The verify-only relaunch test expects `| verify | passed |`, but its fixture runs three real configured commands and writes their record, so the renderer emits `| verify | passed — 3/3 commands passed |`. The agent-not-ready test also expects summarize to pass at line 526, although `actLikeAgent` writes only review reports, never a summary; the renderer correctly marks summarize unreadable. These are statically identifiable fixture/oracle mismatches, not verification results from running the suite. They violate the clean-code testing requirement for focused, correct setup and independently meaningful expected values.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`, expect the complete three-command verification result in the relaunch case. In the agent-not-ready case, either make the summarize boundary write a valid summary to model a successful summarize stage, or explicitly expect its unreadable row if the missing-summary scenario is intentional.
- **Action:** fixed — same change as finding 5, `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`

### 12. Artifact tests combine different scenarios in a single test

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:144`
- **What is wrong:** Several new tests mutate the fixture after an assertion and then exercise a different condition: missing versus present summary at line 102, all-fixed versus unresolved findings at line 144, and a valid foreign verification failure versus a missing record at line 180. The large debug test also combines enabled and disabled rendering. The applicable TypeScript clean-code instructions explicitly require separate tests for different conditions and one specific behavior per test; failures in the first scenario currently prevent the later scenario from being exercised.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`, split these conditions into separately named tests or parameterized cases with fresh fixtures. Separate the debug-disabled check from the enabled aggregation example, and extract the substantial usage fixture into a focused builder.
- **Action:** fixed — same change as finding 6, `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`

### 13. Ordered-run orchestration has accumulated bookkeeping responsibilities

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.ts:162`
- **What is wrong:** Clean-code refactoring debt: `runInOrder` now spans roughly ninety lines and mixes recorder initialization, state transitions, skip reasons, tracked execution and exception handling, dependency traversal, and outcome assembly. The additional closures make the actual ordered flow harder to distinguish from its bookkeeping. This is a maintainability concern, not a missing implementation-plan step.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.ts`, extract named helpers for initial progress and tracked target execution so `runInOrder` primarily expresses traversal, dependency gating, and stopping behavior.
- **Action:** fixed — extracted a private `TargetRuns` class (initial states/recorders, `skip`, tracked execution in `track`, `outcome`) so `runInOrder` only traverses, gates, and stops, `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts` (+ mirror)

### 14. Result rendering now needs six positional arguments

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/run-result.ts:21`
- **What is wrong:** Clean-code refactoring debt: appending progress to the existing argument list creates six positional parameters, including a boolean and several optional values. Calls such as `targetResult(96, "done", [], [], false, progress)` require readers to count placeholders to identify the inputs, contrary to the fewer-arguments guidance.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/run-result.ts`, group tail, sessions, debug, and progress into a named options object and update the calls in this file and `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`.
- **Action:** fixed — `targetResult(issue, state, options)` with `TargetResultOptions { tail, sessions, debug, progress }`, callers updated, `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`, `run-result.test.ts` (+ mirror)

### 15. The skill still documents the removed result one-liners

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/SKILL.md:53`
- **What is wrong:** The changed summarize description introduces the new stage table, but the same skill's Result per lane paragraph at line 28 and Result bullet at line 64 still promise separate review and verification one-liners. The resulting contradictory documentation is clean-code documentation debt and stale skill guidance.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/SKILL.md`, update those result descriptions to the summary-plus-Stages-table composition, including the debug-only tokens/time column, while retaining the unchanged run-level result and failure-tail descriptions.
- **Action:** fixed — Result-per-lane, verify skip line, and verify Result bullet describe the summary + `## Stages` table incl. the debug-only `Tokens and time` column, `packages/workflow/agents/skills/yaawn-implement/SKILL.md` (+ mirror)

### 16. Skill documentation still describes the removed output

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:53`
- **What is wrong:** The updated Summarize description correctly introduces the run-computed table, but the same skill's Result per lane description still promises separate review and verification lines, its verification Result paragraph still specifies the old one-liner, and its Final result rendering instructions still describe failures/manual-checks sections and review/verification lines. The changed document now gives conflicting descriptions of the feature, leaving clean-code documentation debt.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, update those result-shape descriptions and the Final result rendering sentence to describe the summary followed by the Stages table, including the debug column. Leave the prescribed next-steps text unchanged, as required by Design Decision 18.
- **Action:** fixed — same edit as finding 15 plus the Final-result rendering sentence (summary + Stages table + debug column); next-steps text unchanged, `packages/workflow/agents/skills/yaawn-implement/SKILL.md` (+ mirror)

### 17. Separate progress bookkeeping from dependency scheduling

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts:159`
- **What is wrong:** The added recorder initialization, skip handling, execution finalization, and outcome projection expand `runInOrder` to roughly 90 lines. It now mixes low-level progress bookkeeping and execution/error handling with dependency scheduling, making the scheduling rules harder to read independently. This is refactoring debt under the clean-code rules for small, single-responsibility functions and one abstraction level, not a missing implementation-plan step.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts`, extract recorder initialization and tracked target execution into named helpers with explicit inputs, leaving `runInOrder` focused on deciding which target runs or is skipped and assembling the outcome.
- **Action:** fixed — same change as finding 13, `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts` (+ mirror)

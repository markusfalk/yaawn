# Review: #144 — chunk 1 of 3

## Verdict

blocking: 6
findings: 9

The table is integrated, but malformed artifacts can produce passed rows, cell sanitization is incomplete, and final deviation notes are not carried through. All eleven chunk files were reviewed against the three axes; verification commands were not run, as required.

## Findings

### 1. Malformed review reports can become “all fixed”

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts:67`
- **What is wrong:** Plan step 3 and design decision 13 require malformed artifacts to produce unreadable rows. `reviewCounts` validates verdict numbers, not their agreement with the actual findings. A report declaring one blocking finding but containing `## Findings` followed by `No findings.` produces an empty unresolved list, so both review and fix become passed/all fixed. The zero-findings early return also accepts a report without a Findings section, while `fixState` never validates the verdict at all. This fails closed neither structurally nor semantically (OWASP A08/A10).
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`, strictly validate each report's sections and findings/severity totals before either row reader uses its counts or Action lines. Reuse the existing strict validation available through `mergeReviewReports(issue, [report])`, or perform equivalent validation in this file, and throw on inconsistency so the affected rows become unreadable.

### 2. Missing verification step evidence still produces a passed row

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts:94`
- **What is wrong:** `readStepStates` returns an empty map for a missing or unreadable step-state file and ignores malformed lines. Nevertheless, a record whose outcome is passed makes this function return `failed: false`, yielding `passed — 0/3 commands passed` when the step evidence is absent. Failed or incomplete step evidence likewise does not prevent a passed label. This violates plan step 3, design decision 13, and OWASP A10's fail-closed requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`, read the step-state artifact through the bounded session-file reader and validate the evidence before claiming success. Require a nonempty command list with every expected step passed for a passed record; mark missing, malformed, or contradictory success evidence unreadable without rejecting legitimately unrun later steps in a failed verification.

### 3. C1 control characters bypass table-cell sanitization

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts:159`
- **What is wrong:** Design decision 19 requires control characters to be collapsed before artifact text is printed. The reused `oneLine` helper removes only C0 controls and DEL; C1 controls U+0080–U+009F survive. For example, an embedded U+009B CSI sequence remains in a finding title or note and can alter the displayed result on terminals interpreting C1 controls. The new artifact-to-console boundary therefore remains incompletely neutralized (OWASP A05/A09).
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`, collapse the complete control-character range, including C1, inside `tableCell` before escaping backslashes and pipes. Preserve the existing single-line and pipe-escaping behavior.

### 4. Final deviation and deliberate-stop notes have no representation

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-progress.ts:6`
- **What is wrong:** Design decision 8 requires a short final deviation or deliberate-stop note on the relevant stage row. A stage that ran stores only an outcome, and the renderer has no path for an implementation deviation note: implement simply returns its outcome. With the summary's failure-notes section removed, those final qualifications disappear from the result rather than moving to their stage rows.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-progress.ts`, allow a ran stage to carry a short final note; populate that note in `.yaawn/skills/yaawn-implement/scripts/target-run.ts` from the stage's recorded final qualification and render it through the cell sanitizer in `.yaawn/skills/yaawn-implement/scripts/stage-overview.ts`. Include final deviations and deliberate stops, not historical failed attempts.

### 5. New stage-progress assertions contradict their fixtures and renderer

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts:497`
- **What is wrong:** The clean-code axis requires correct, self-validating tests with focused fixtures. The verify-only relaunch test expects `| verify | passed |`, but its three successful commands produce `| verify | passed — 3/3 commands passed |`. Separately, the stage-agent-not-ready test expects summarize passed at line 526, although `actLikeAgent` writes only review reports, so no summary exists and the renderer returns `unreadable — summary file missing or malformed`. These assertions cannot pass with the checked-in implementation; this is established by static tracing, not a test execution.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.test.ts`, change the verify-only expectation to the complete three-command result. Give the agent-readiness scenario a summarize boundary fixture that writes a valid summary before expecting summarize passed, or explicitly expect unreadable if missing-summary behavior is intended.

### 6. Artifact tests combine separate scenarios in one test

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts:144`
- **What is wrong:** The repository's clean-code testing rules explicitly require separate tests for different conditions. This test first checks all-fixed, then replaces the report and checks unresolved findings. The summary test at line 102 similarly combines missing and present artifacts, and the verification test at line 180 combines a foreign failure record with a missing record. A failure in each first scenario prevents its unrelated second scenario from being evaluated.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/stage-overview.test.ts`, split these cases into independently arranged tests for summary missing/present, fix all-fixed/unresolved, and verification failure-record present/missing. Likewise separate debug-enabled and debug-disabled scenarios rather than combining their setups and assertions.

### 7. Ordered-run orchestration has accumulated bookkeeping responsibilities

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/target-run.ts:162`
- **What is wrong:** Clean-code refactoring debt: `runInOrder` now spans roughly ninety lines and mixes recorder initialization, state transitions, skip reasons, tracked execution and exception handling, dependency traversal, and outcome assembly. The additional closures make the actual ordered flow harder to distinguish from its bookkeeping. This is a maintainability concern, not a missing implementation-plan step.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/target-run.ts`, extract named helpers for initial progress and tracked target execution so `runInOrder` primarily expresses traversal, dependency gating, and stopping behavior.

### 8. Result rendering now needs six positional arguments

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/run-result.ts:21`
- **What is wrong:** Clean-code refactoring debt: appending progress to the existing argument list creates six positional parameters, including a boolean and several optional values. Calls such as `targetResult(96, "done", [], [], false, progress)` require readers to count placeholders to identify the inputs, contrary to the fewer-arguments guidance.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/run-result.ts`, group tail, sessions, debug, and progress into a named options object and update the calls in this file and `.yaawn/skills/yaawn-implement/scripts/run-result.test.ts`.

### 9. The skill still documents the removed result one-liners

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/SKILL.md:53`
- **What is wrong:** The changed summarize description introduces the new stage table, but the same skill's Result per lane paragraph at line 28 and Result bullet at line 64 still promise separate review and verification one-liners. The resulting contradictory documentation is clean-code documentation debt and stale skill guidance.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/SKILL.md`, update those result descriptions to the summary-plus-Stages-table composition, including the debug-only tokens/time column, while retaining the unchanged run-level result and failure-tail descriptions.

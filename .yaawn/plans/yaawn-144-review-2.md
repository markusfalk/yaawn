# Review: #144 — chunk 2 of 3

## Verdict

blocking: 6
findings: 7

Static review covered all 12 chunk files against the implementation plan, applicable clean-code rules, and security axis. The stage table is wired into the result, but usage aggregation, artifact validation, final notes, and test fixtures need correction; no tests, builds, or lint were run, as required.

## Findings

### 1. Retried sessions disappear from stage totals

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts:94`
- **What is wrong:** The new session-label patterns match only original attempts. The existing session runner records Codex retries as labels such as `overnight-session-1 retry 1` and `review-1 retry 2`, so `stageOfSession` returns undefined for these real sessions. Their tokens and durations are silently excluded from every stage, even though the target and run totals include them. This violates plan step 5 and Design Decision 10, which require aggregation of the lane's per-session usage records.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-files.ts`, normalize the terminal ` retry <positive integer>` suffix before matching the base session label, while continuing to reject unknown labels. Cover original-plus-retry token and duration aggregation in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`.

### 2. Malformed review reports can be reported as all fixed

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:64`
- **What is wrong:** `reviewState` checks verdict numbers but never checks that they match the listed findings, and `fixState` does not validate the verdict at all. For example, a report declaring one blocking finding but containing `## Findings` followed by `No findings.` produces `passed ... all fixed` for both rows. A report containing only `## Findings` and `No findings.` still makes the fix row pass. Fix sessions can modify this artifact after the initial merge validation, so that earlier validation does not protect the final rendering. Design Decision 13 and plan step 3 require malformed artifacts to mark the affected rows unreadable, not successful.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, validate the complete review report, including both sections and agreement between verdict counts and actual finding severities, before either reader derives a state. Reuse the strict validation already performed by `mergeReviewReports` rather than treating an empty parsed finding list as proof that everything was fixed.

### 3. Missing verification step states still produce a passed row

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:94`
- **What is wrong:** A record with `outcome: "passed"` is accepted as successful regardless of the accompanying command results. `readStepStates` returns an empty map for a missing or unreadable steps file, and `suiteResults` turns those missing entries into skipped commands. With a normal three-command passed record and no steps file, the row becomes `passed — 0/3 commands passed`; failed step entries can likewise coexist with a passed row. This is success-shaped handling of missing or inconsistent artifacts, contrary to Design Decision 13 and plan step 3.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts`, require a passed record to have a nonempty command list and a passed state for every command. Throw on missing or contradictory evidence so the existing per-row handler renders the verification artifact unreadable; retain the legitimate unrecorded later commands of a failed run.

### 4. Final deviation and deliberate-stop notes have no representation

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts:115`
- **What is wrong:** An implement row always returns the bare recorded outcome because implement has no artifact reader, while `StageStatus` can carry only an outcome or a not-run reason. There is consequently no path for a completed stage's final deviation or deliberate-stop note to appear on its row. Removing the summary's Failures section also removes the previous surface for these notes, and successful targets do not print their tails. This omits the short final-state notes explicitly required by Design Decision 8.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-progress.ts`, retain an optional structured final note alongside a stage's status, and in `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.ts` render that note through the existing cell sanitization, including for implement. Preserve final deviations and deliberate stops only, without restoring historical failed-attempt lists.

### 5. New integration tests have fixtures and expected rows that contradict their scenarios

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts:497`
- **What is wrong:** The verify-only relaunch test expects `| verify | passed |`, but its fixture runs three real configured commands and writes their record, so the renderer emits `| verify | passed — 3/3 commands passed |`. The agent-not-ready test also expects summarize to pass at line 526, although `actLikeAgent` writes only review reports, never a summary; the renderer correctly marks summarize unreadable. These are statically identifiable fixture/oracle mismatches, not verification results from running the suite. They violate the clean-code testing requirement for focused, correct setup and independently meaningful expected values.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`, expect the complete three-command verification result in the relaunch case. In the agent-not-ready case, either make the summarize boundary write a valid summary to model a successful summarize stage, or explicitly expect its unreadable row if the missing-summary scenario is intentional.

### 6. Artifact tests combine different scenarios in a single test

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts:144`
- **What is wrong:** Several new tests mutate the fixture after an assertion and then exercise a different condition: missing versus present summary at line 102, all-fixed versus unresolved findings at line 144, and a valid foreign verification failure versus a missing record at line 180. The large debug test also combines enabled and disabled rendering. The applicable TypeScript clean-code instructions explicitly require separate tests for different conditions and one specific behavior per test; failures in the first scenario currently prevent the later scenario from being exercised.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/stage-overview.test.ts`, split these conditions into separately named tests or parameterized cases with fresh fixtures. Separate the debug-disabled check from the enabled aggregation example, and extract the substantial usage fixture into a focused builder.

### 7. Skill documentation still describes the removed output

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:53`
- **What is wrong:** The updated Summarize description correctly introduces the run-computed table, but the same skill's Result per lane description still promises separate review and verification lines, its verification Result paragraph still specifies the old one-liner, and its Final result rendering instructions still describe failures/manual-checks sections and review/verification lines. The changed document now gives conflicting descriptions of the feature, leaving clean-code documentation debt.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, update those result-shape descriptions and the Final result rendering sentence to describe the summary followed by the Stages table, including the debug column. Leave the prescribed next-steps text unchanged, as required by Design Decision 18.

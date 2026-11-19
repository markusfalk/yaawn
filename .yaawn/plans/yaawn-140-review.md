# Review: #140

## Verdict

blocking: 11
findings: 17

Reviewed in 66 chunk(s), split by diff size.

- Chunk 1 of 66: All 29 scoped files were reviewed against the implementation-plan, clean-code, and security axes. The rename is consistent across the scoped payload copies and templates, but one workflow description retains terminology that contradicts an explicit design decision.
- Chunk 2 of 66: Reviewed all 15 chunk files against the implementation plan, applicable clean-code rules, and relevant OWASP checks. The changes consistently apply the planned hard rename; the deleted legacy skill and fix prompt have corresponding renamed replacements.
- Chunk 3 of 66: Reviewed all six files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename: corresponding files under `yaawn-implement` preserve the contents apart from the intended command-name and process-marker updates, and match the source payload.
- Chunk 4 of 66: Reviewed all four files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename: all four have byte-identical counterparts under `.yaawn/skills/yaawn-implement/scripts/`, with no remaining direct references to their old paths in the inspected living payload and CLI context.
- Chunk 5 of 66: Reviewed all six scoped deletions against the implementation plan, applicable clean-code rules, and security checks. They implement the planned hard rename to `yaawn-implement`; comparison with their renamed counterparts confirms preserved code and tests, apart from expected naming updates in comments.
- Chunk 6 of 66: Reviewed all nine chunk files against the implementation plan, applicable clean-code rules, and security axis. Their removal implements the planned hard rename; comparison with the renamed counterparts confirmed that the code and tests are preserved, with only the expected command-name updates in `lane-conflicts.ts`.
- Chunk 7 of 66: Reviewed all three files against the implementation plan, applicable clean-code rules, and security axis. Their deletion matches the planned hard rename to `yaawn-implement`; comparison with the relocated files confirms the implementation and metrics tests are unchanged, with only the planned step-label updates in the commit tests.
- Chunk 8 of 66: Reviewed all four files against the implementation plan, applicable clean-code rules, and security checks. Their old-path deletions are accounted for by counterparts under `yaawn-implement`, with only the planned path, pipeline terminology, and metrics-label updates.
- Chunk 9 of 66: Both assigned deletions match the planned hard rename to `yaawn-implement`: the relocated script changes only its orchestrator path, and the relocated tests are identical. Review of the assigned diffs against the implementation plan, applicable clean-code rules, and security checks found no issues.
- Chunk 10 of 66: Both assigned files are removed from the old skill directory as required by LLM Plan steps 1–2; read-only comparisons confirm byte-for-byte identical counterparts under `.yaawn/skills/yaawn-implement/scripts/`. Review against the plan, applicable clean-code rules, and security checks found no issues attributable to these deletions; no tests, builds, or lint commands were run.
- Chunk 11 of 66: Reviewed all five files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename: counterparts under `.yaawn/skills/yaawn-implement/scripts/` preserve the implementations and tests, update the two command-name references, and match the source payload.
- Chunk 12 of 66: Reviewed all three assigned files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename: each file has a byte-identical counterpart under `.yaawn/skills/yaawn-implement/scripts/`, preserving the implementation and tests.
- Chunk 13 of 66: Reviewed all five files against the implementation plan, applicable clean-code rules, and security checks. Their deletion from `yaawn-implement-plan/scripts/` implements the planned hard rename; all five have byte-for-byte identical counterparts in `yaawn-implement/scripts/`, with no in-scope regression identified.
- Chunk 14 of 66: Reviewed all six files against the implementation plan, applicable clean-code rules, and relevant OWASP checks. Their removal implements the planned hard rename: all six have counterparts under `yaawn-implement`, with identical contents except the five correctly renamed prompt paths in `session-specs.ts`.
- Chunk 15 of 66: Reviewed all three files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename: byte-identical replacements exist under `.yaawn/skills/yaawn-implement/scripts/`, match the payload source, and retain relative imports and existing security controls.
- Chunk 16 of 66: The scoped deletion is consistent with the planned rename: the test suite is preserved at `.yaawn/skills/yaawn-implement/scripts/step-usage.test.ts`, with only the expected step-label substitutions. Review against the plan, applicable clean-code rules, and security checks found no actionable issues; tests, builds, and lint were not run under the read-only contract.
- Chunk 17 of 66: Reviewed the scoped deletion against the implementation plan, applicable clean-code rules, and security checks. It is the planned hard rename: the replacement under `yaawn-implement` preserves the recorder logic, updates the step labels, matches the source payload, and is referenced by the pipeline callers.
- Chunk 18 of 66: All four scoped deletions are consistent with the planned hard rename to `yaawn-implement`; their relocated counterparts preserve the implementation and update the affected command/path references. No plan, clean-code, or security findings were identified in this chunk.
- Chunk 19 of 66: Reviewed both assigned deletions against the implementation plan, applicable clean-code rules, and relevant OWASP checks. Both files have byte-identical counterparts under `.yaawn/skills/yaawn-implement/scripts/`, consistent with the planned hard rename; no findings in this chunk.
- Chunk 20 of 66: Reviewed both assigned deletions against the implementation plan, applicable clean-code rules, and security guidance. They implement the planned hard rename: the verifier is preserved unchanged under `yaawn-implement`, and its tests are preserved with the prompt fixture path updated.
- Chunk 21 of 66: Reviewed all eight files against the implementation plan, applicable clean-code rules, and security references. The command references and process-detection marker consistently use the renamed skills, and all eight files match the source payload.
- Chunk 22 of 66: Reviewed all 21 files against the implementation plan, applicable clean-code rules, and matching OWASP references. The rename preserves predecessor behavior and matches the source payload; one non-blocking item of retained refactoring debt remains.
- Chunk 23 of 66: The eight files were reviewed against the plan, applicable clean-code rules, and matching OWASP references; the renamed labels and paths match the source payload. Findings concern a test-quality rule violation and retained refactoring debt, not a plan deviation; no tests, builds, or lint were run.
- Chunk 24 of 66: Reviewed all 14 files against the three axes. The moves and command-reference updates match the plan and source payload; the findings below concern retained clean-code debt, not rename regressions.
- Chunk 25 of 66: All ten files were reviewed, including comparison with their original skill paths. The rename follows the implementation plan, but the relocated tests retain the following clean-code debt.
- Chunk 26 of 66: Reviewed all ten chunk files against the implementation plan, applicable clean-code rules, and matching OWASP references. The relocated scripts preserve existing behavior except for the planned step-label and path renames, and all chunk files match their source payload copies.
- Chunk 27 of 66: Reviewed all four chunk files against the implementation plan, applicable clean-code rules, and security checks. The renamed commands and usage-meter references are consistent, but the refinement skill retains terminology expressly excluded by a design decision.
- Chunk 28 of 66: Reviewed both files against the implementation plan, applicable clean-code rules, and matching OWASP checks. Their deletions implement the planned hard rename; comparison with the `yaawn-document` counterparts confirms that implementation and tests are preserved, with only command-name references updated.
- Chunk 29 of 66: Reviewed all three chunk files against the implementation plan, applicable clean-code rules, and security axis. The deleted files have the planned renamed replacements, and the story-splitting references consistently use the new commands; no actionable deviations were found.
- Chunk 30 of 66: Reviewed all four file deletions against the implementation plan, applicable clean-code rules, and relevant OWASP checks. They implement the planned hard rename: all four files remain under `yaawn-verify`, with only the required metrics import-path update in `pull-request.ts`; no actionable issues were found.
- Chunk 31 of 66: Reviewed the scoped deletion against the implementation plan, applicable clean-code rules, and security guidance. It is the intended hard rename: the test suite remains under `yaawn-verify/scripts/verify.test.ts`, with only four expected command-name substitutions.
- Chunk 32 of 66: Reviewed all four chunk files against the implementation plan, applicable clean-code rules, and relevant OWASP checks. The changes consistently apply the hard rename, match the authoritative payload copies, and retain the existing verification and pull-request behavior.
- Chunk 33 of 66: Reviewed all 24 assigned files against the implementation plan, applicable clean-code rules, and security axis. The website sweep is incomplete, and the renamed verification tests retain prohibited internal-logic mocks; no security vulnerabilities were found.
- Chunk 34 of 66: Reviewed all files in this chunk against the implementation plan, applicable clean-code rules, and security lens. The renames preserve the existing behavior, but one workflow description retains terminology explicitly excluded by the plan.
- Chunk 35 of 66: Reviewed all 16 scoped files against the implementation plan, applicable clean-code rules, and security guidance. The renames and updated references follow the plan and preserve existing behavior and prompt safeguards; no reportable issues were identified.
- Chunk 36 of 66: Reviewed all four files against the implementation plan, applicable clean-code rules, and security guidance. Their deletion from the old skill directory implements the planned hard rename: the relocated prompts and tests are unchanged, and the active-run command marker correctly uses the new skill name.
- Chunk 37 of 66: Reviewed all four scoped deletions against the implementation plan, applicable clean-code rules, and matching OWASP checks. Each file has a byte-identical counterpart under `packages/workflow/agents/skills/yaawn-implement/scripts/`, consistent with the planned hard rename; no findings arise from this chunk.
- Chunk 38 of 66: Reviewed all six scoped deletions against the implementation plan, applicable clean-code rules, and security checks. They implement the planned hard rename: comparison with the corresponding `yaawn-implement/scripts/` files confirms preserved code and tests, with only expected terminology updates.
- Chunk 39 of 66: Reviewed all nine scoped deletions against the implementation plan, applicable clean-code rules, and security axis. Their contents are preserved under `yaawn-implement`, with only the planned command-name replacements in `lane-conflicts.ts`; no findings were identified.
- Chunk 40 of 66: Reviewed all three scoped deletions against the implementation plan, applicable clean-code rules, and security checks. They implement the planned folder rename: corresponding files exist under `yaawn-implement/scripts/`, with the production module and metrics tests unchanged and the commit tests updated only for the renamed step labels.
- Chunk 41 of 66: Reviewed all four scoped deletions against the implementation plan, applicable clean-code instructions, and security guidance. These deletions implement the planned hard rename; comparison with the replacement files under `yaawn-implement/scripts/` confirms preserved implementations and tests, with only the intended step-label, path, and comment updates.
- Chunk 42 of 66: Reviewed both files against the implementation plan, applicable clean-code rules, and security checks. Their removal implements the planned hard rename: the relocated test is unchanged, and the relocated parallel script differs only in the required overnight-script path update.
- Chunk 43 of 66: Reviewed both assigned files against the implementation plan, applicable clean-code rules, and relevant OWASP checks. Their deletions implement the planned hard rename; both files have byte-identical counterparts under `packages/workflow/agents/skills/yaawn-implement/scripts/`, with no behavior or test changes.
- Chunk 44 of 66: All five scoped deletions match the planned hard rename to `yaawn-implement`. Comparing their renamed counterparts confirmed that the implementations and tests are preserved, with only the expected command-name updates; no plan, clean-code, or security findings were identified.
- Chunk 45 of 66: Reviewed all three assigned files against the implementation plan, applicable clean-code rules, and relevant OWASP checks. Their old-path deletions implement the planned hard rename; all three files are preserved byte-for-byte under `packages/workflow/agents/skills/yaawn-implement/scripts/`, with relative imports remaining valid.
- Chunk 46 of 66: Reviewed all five scoped deletions against the implementation plan, applicable clean-code rules, and security checks. Each file has a byte-identical counterpart under `packages/workflow/agents/skills/yaawn-implement/scripts/`, consistent with the planned hard rename; no issues attributable to these changes were identified.
- Chunk 47 of 66: Reviewed all six scoped deletions against the implementation plan, applicable clean-code rules, and relevant OWASP checks. Their relocated counterparts under `yaawn-implement` preserve the existing implementation and tests, with only the five prompt asset paths updated as planned; no findings arise from this chunk.
- Chunk 48 of 66: Reviewed all three scoped files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename: byte-identical copies exist under `packages/workflow/agents/skills/yaawn-implement/scripts/`, preserving behavior, tests, and relative imports.
- Chunk 49 of 66: The old-path deletion matches the planned skill-folder rename; comparison with `yaawn-implement/scripts/step-usage.test.ts` confirms the test scenarios are preserved with updated step labels. No plan, clean-code, or security findings were identified in this chunk; tests, builds, and lint were not run, as required.
- Chunk 50 of 66: Reviewed the scoped deletion against the implementation plan, applicable clean-code rules, and security checks. The script is preserved under `yaawn-implement/scripts/step-usage.ts`, with only the planned step-label and comment updates; removing the old path implements the hard rename without losing functionality.
- Chunk 51 of 66: Reviewed all four scoped deletions against the implementation plan, applicable clean-code rules, and security guidance; their replacements were read only as context to confirm the planned hard rename to `yaawn-implement`. No in-scope findings were identified; tests, builds, and lint were not run as instructed.
- Chunk 52 of 66: Reviewed both files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename: both files have byte-identical replacements under `packages/workflow/agents/skills/yaawn-implement/scripts/`, preserving the implementation and tests.
- Chunk 53 of 66: Both deletions match the planned hard rename to `yaawn-implement`: the relocated implementation is identical, and the relocated tests differ only in the renamed fixture path. Review of this chunk against the plan, applicable clean-code rules, and security guidance found no issues.
- Chunk 54 of 66: Reviewed all eight chunk files against the implementation plan, applicable clean-code rules, and security guidance. Compared the untracked renamed files with their tracked predecessors: differences are limited to the planned command-name substitutions, with no findings.
- Chunk 55 of 66: Reviewed all 21 chunk files against the implementation plan, applicable clean-code rules, and relevant security checks. Comparison with their pre-rename counterparts found only the intended moves, command-name/comment updates, and metrics-test label changes.
- Chunk 56 of 66: Reviewed all eight files against the implementation plan, applicable clean-code rules, and security references. The rename is consistent with the plan, but the updated relative-path test retains an expected-value calculation prohibited by the clean-code rules.
- Chunk 57 of 66: Reviewed all 14 scoped files against the implementation plan, applicable clean-code rules, and security axis. Comparison with their pre-rename HEAD versions shows only relocation and the intended command-reference updates to yaawn-design and yaawn-verify; no findings attributable to these changes.
- Chunk 58 of 66: All ten files were reviewed across the three axes. The rename matches the implementation plan, with no identified security regression; the relocated tests retain one enforced testing-rule violation and one non-blocking refactoring-debt item.
- Chunk 59 of 66: Reviewed all ten assigned files against the implementation plan, applicable clean-code rules, and relevant OWASP checks. The renamed paths, command references, and metrics step labels are consistent with the plan; no actionable findings were identified.
- Chunk 60 of 66: Reviewed all four chunk files against the implementation plan, applicable clean-code rules, and security references. The renames preserve the existing behavior and relocated tests, but one workflow description still violates the plan's terminology decision.
- Chunk 61 of 66: Both files were reviewed against the implementation plan, applicable clean-code rules, and security checks. Their removal from `yaawn-save-plan` matches the planned hard rename: corresponding files remain under `yaawn-document`, with only command-name references updated.
- Chunk 62 of 66: Reviewed all three assigned files against the implementation plan, applicable clean-code rules, and security checks. The deleted files are preserved under the planned renamed skill directories, and the story-splitting references consistently use the new commands; no actionable issues were found.
- Chunk 63 of 66: Reviewed all four scoped files against the implementation plan, applicable clean-code rules, and security checks. Their deletions implement the planned hard rename to `yaawn-verify`; the replacement files preserve their contents except for the required metrics import rename to `yaawn-implement`.
- Chunk 64 of 66: The scoped deletion is consistent with the planned hard rename: the test suite is preserved in `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`, with only four command/path string updates. Static review against the plan, applicable clean-code rules, and security references found no issues in this chunk; no tests, builds, or lint were run.
- Chunk 65 of 66: Reviewed all four chunk files against the implementation plan, applicable clean-code rules, and security checks. The changes preserve the verification implementation and tests while updating the skill name, pipeline terminology, imports, and command paths consistently with the planned hard rename.
- Chunk 66 of 66: Reviewed all 30 chunk files against the implementation plan, applicable clean-code rules, and relevant OWASP checks; no findings were identified. The renamed verification scripts preserve their predecessors' behavior, and the metrics labels, configuration keys, documentation, and templates consistently use the new names.

## Findings

### 1. The design skill still calls the pipeline “plan skills”

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-design/SKILL.md:31`
- **What is wrong:** The updated sentence lists all five renamed workflow steps as “the plan skills”. This violates implementation-plan Design Decision 7, which names the sequence “the yaawn pipeline” and reserves “plan” for the plan artifact. The command names were updated, but this living description still uses the old workflow terminology.
- **Suggested change:** In `.yaawn/skills/yaawn-design/SKILL.md`, replace “This is the second of the plan skills:” with “This is the second step of the yaawn pipeline:”, preserving the command sequence. Propagate this correction through the normal source-payload sync so the generated copy stays consistent.
- **Action:** fixed — “second of the plan skills” → “second step of the yaawn pipeline”, `.yaawn/skills/yaawn-design/SKILL.md` (and payload copy)

### 2. Relative-path test recomputes its expected result

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts:20`
- **What is wrong:** The edited expectation uses `path.resolve` on the same concatenated path that `laneScriptPath` resolves internally. This retains an implementation-derived expectation rather than an independent example, violating the explicit clean-code testing rule that expected values must not repeat the implementation's calculation.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`, fix the working-directory boundary to a known directory and assert a literal absolute path for the relative input, restoring the mock afterward. Apply the corresponding source-payload change and regenerate this copy as required by the plan.
- **Action:** fixed — relative-path test stubs `process.cwd()` to `/repo` and asserts a literal path, `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts` (and payload copy)

### 3. Preflight tests bypass project-owned behavior

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts:103`
- **What is wrong:** The suite replaces project-owned helpers with unconditional success, including `isBareLayout`, `leftoverSessionsCleared`, and `implementationGroups`; it also selectively replaces `agentToolFailure`. This violates the matching TypeScript instruction to mock only system boundaries, never the project's own modules. These tests can pass while integration between preflight and its checks is broken.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts`, remove these internal-helper mocks, arrange temporary repository and session fixtures, and mock the underlying process, network, or terminal boundaries instead.
- **Action:** fixed — internal-helper mocks removed; real helpers run against a temp bare git repo, a child-process fake and the gh fake, `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts` (and payload copy)

### 4. Session tests mock the project's own modules

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts:55`
- **What is wrong:** The suite replaces `./prompts.js` and `./session-usage.js` with mocks. This carried-forward debt violates the explicit clean-code instruction to mock only system boundaries, never project modules. It also hides integration failures in prompt loading and usage recording from the session tests.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts`, remove both project-module mocks, supply real prompt and usage fixtures in the existing temporary directory, and assert recorded usage through its observable output. Keep mocks at the child-process and clock boundaries.
- **Action:** fixed — `./prompts.js` and `./session-usage.js` mocks removed; temp-dir prompt fixture, `CODEX_HOME` isolated, labels asserted on the real handle, `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts` (and payload copy)

### 5. The pipeline is still described as plan skills

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-refine/SKILL.md:33`
- **What is wrong:** The pipeline introduction still says "the first of the plan skills." Design Decision 7 requires living workflow prose to call the sequence "the yaawn pipeline" and reserves "plan" for the plan artifact. This sentence describes the workflow rather than an artifact, leaving the terminology migration incomplete.
- **Suggested change:** In `.yaawn/skills/yaawn-refine/SKILL.md`, replace "This is the first of the plan skills:" with "This is the first step of the yaawn pipeline:", retaining the renamed command sequence and propagating the correction through the normal payload regeneration process.
- **Action:** fixed — “first of the plan skills” → “first step of the yaawn pipeline”, `.yaawn/skills/yaawn-refine/SKILL.md` (and payload copy)

### 6. Website changelog still names removed commands

- **Severity:** blocking
- **Location:** `index.html:2491`
- **What is wrong:** The website rename leaves `/yaawn-prepare-plan` and `/yaawn-create-plan` at lines 2491–2492, `/yaawn-verify-executed-plan` at line 2553, and another `/yaawn-prepare-plan` at line 2995. Line 2531 also retains the old prepare/create/save step labels. This misses LLM Plan step 6 and design decisions 9–10: the website is an explicitly included surface, and release notes are not among the recorded historical exceptions.
- **Suggested change:** In `index.html`, replace those remaining command references with `/yaawn-refine`, `/yaawn-design`, and `/yaawn-verify`, respectively, and change the changelog's five-step sequence to refine, design, document, implement, verify. Preserve the release dates and other release information.
- **Action:** fixed — changelog command names → `/yaawn-refine`, `/yaawn-design`, `/yaawn-verify` and step list → refine, design, document, implement, verify; dates unchanged, `index.html`

### 7. Renamed tests retain mocks of the logic they should exercise

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.test.ts:82`
- **What is wrong:** The renamed suite retains mocks that force `defaultBranchFailure` to return `null`, `pushedStateFailures` to return `[]`, and `readVerifyResult` to return `"passed"`. These replace project-owned guard logic rather than an external boundary, so finish tests bypass the actual branch and verification checks. Similarly, `settings.test.ts:16` replaces `mainCopy` with a test-written implementation. This is carried-over refactoring debt that violates the applicable clean-code instruction's explicit prohibition on mocking the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, keep the pure guards and verification-result parser real, providing controlled git/gh boundary responses and temporary summary-file fixtures instead. In `.yaawn/skills/yaawn-verify/scripts/settings.test.ts`, exercise the real `mainCopy` implementation and control its git-process boundary rather than reconstructing it in the module mock.
- **Action:** fixed — real `defaultBranchFailure`/`pushedStateFailures`/`readVerifyResult` with temp summary fixtures in `verify.test.ts`; real `mainCopy` with only `execFileSync` mocked in `settings.test.ts`, `.yaawn/skills/yaawn-verify/scripts/` (and payload copies)

### 8. Call the workflow the yaawn pipeline

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-design/SKILL.md:31`
- **What is wrong:** The updated five-command sequence is still introduced as “the plan skills.” Design Decision 7 requires living workflow prose to use “the yaawn pipeline” and reserves “plan” for the plan artifact. This changed line continues to name the workflow after the artifact rather than applying the agreed terminology.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-design/SKILL.md`, replace “This is the second of the plan skills:” with “This is the second step of the yaawn pipeline:”, retaining the new command sequence.
- **Action:** fixed — “second step of the yaawn pipeline”, `packages/workflow/agents/skills/yaawn-design/SKILL.md`

### 9. Give the relative-path test an independent expected value

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts:20`
- **What is wrong:** The expected path is computed with `path.resolve`, the same operation used by `laneScriptPath`. Although the separate absolute-path assertion remains useful, this equality assertion repeats the resolution operation instead of supplying an independent oracle. This violates the clean-code instruction “Never recompute an expected value the way the implementation computes it”; it is retained test debt, not a plan deviation.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`, stub `process.cwd()` to a fixed absolute directory such as `/repo` for this test and compare the result with the literal `/repo/yaawn-96-lane/.yaawn/skills/yaawn-implement/scripts/overnight.ts`. Restore the stub after the test.
- **Action:** fixed — `process.cwd()` stubbed to `/repo`, literal expected path, `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`

### 10. Session tests mock the project's own modules

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts:55`
- **What is wrong:** The moved suite retains mocks of `./prompts.js` and `./session-usage.js`. These replace application logic rather than a system boundary, explicitly violating the clean-code instruction to mock only external services, clock, randomness, or storage. Consequently, session tests bypass real prompt construction and usage recording, hiding integration failures between those modules and the session lifecycle.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`, remove both application-module mocks. Write the minimal prompt and agent-usage fixtures into the existing temporary directory, isolate agent-home paths there, and assert recorded attempts through the real handle or metrics output. Keep the child-process boundary mocked.
- **Action:** fixed — both project-module mocks removed, real modules on temp-dir fixtures, `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`

### 11. Replace the remaining “plan skills” workflow label

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-refine/SKILL.md:33`
- **What is wrong:** The updated pipeline introduction still calls the five steps “the plan skills.” Design Decision 7 requires living workflow prose to use “the yaawn pipeline” and reserves “plan” for the plan artifact; this sentence describes the workflow, not an artifact.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-refine/SKILL.md`, replace “This is the first of the plan skills:” with “This is the first step of the yaawn pipeline:”, retaining the renamed command sequence.
- **Action:** fixed — “first step of the yaawn pipeline”, `packages/workflow/agents/skills/yaawn-refine/SKILL.md`

### 12. Shared-file conflict detection is duplicated

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/lane-conflicts.ts:15`
- **What is wrong:** `fileConflicts` repeats the lane-file map construction, pair traversal, and file intersection used by `conflictGraph` in `groups.ts:96-103`. This retained clean-code debt violates the DRY guidance: conflict explanations and group assignment encode the same overlap rule separately and can drift when that rule changes. It is not a regression caused by the rename.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/groups.ts`, extract an exported helper returning lane pairs with their shared files. Reuse it in `conflictGraph` and in `fileConflicts` in `.yaawn/skills/yaawn-implement/scripts/lane-conflicts.ts`, keeping message formatting separate.
- **Action:** fixed — exported `sharedFilePairs` helper in `groups.ts` reused by `conflictGraph` and `fileConflicts` in `lane-conflicts.ts` (both payload copies)

### 13. Shutdown handler retains several nested responsibilities

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.ts:212`
- **What is wrong:** The relocated `stopLanesOnSignal` still combines signal registration, repeated-signal handling, child termination, timeout racing, result persistence, metrics commits, summary output, and process exit in one nested function. This is retained refactoring debt under the clean-code small-functions and single-abstraction-level guidance, making shutdown ordering difficult to inspect.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.ts`, extract named helpers for the bounded child-exit wait and shutdown finalization, leaving signal registration and coordination visible in the handler without changing their order or behavior. Make the change in the source payload and regenerate this copy.
- **Action:** fixed — `waitForLaneExits` and `finishShutdown` extracted from `stopLanesOnSignal`, order unchanged, `parallel.ts` (both payload copies)

### 14. Preflight orchestration mixes checks, presentation, and mutations

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/preflight.ts:154`
- **What is wrong:** `checkedLanes` spans roughly 70 lines and combines collecting checks, resolving lanes, constructing failures, formatting output, clearing sessions, and applying implementation-group labels. This retains the function-size and single-responsibility debt covered by the clean-code axis and makes side-effect ordering difficult to inspect.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/preflight.ts`, extract named helpers for assembling launch failures and reporting the preflight result, leaving `checkedLanes` as a short orchestration function with session cleanup and group-label side effects visibly ordered.
- **Action:** fixed — `checkedLanes` now orchestrates `parallelChecks`, `launchableLanes`, `launchFailures`, `printPreflight`, side-effect order unchanged, `preflight.ts` (both payload copies)

### 15. Review-diff suites duplicate repository lifecycle setup

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/review-diff.test.ts:157`
- **What is wrong:** The `treeSnapshot` suite repeats the temporary-directory lifecycle, initial source and metrics fixtures, and repository initialization already present in the `changedFiles` suite. This retained duplication violates the clean-code DRY guidance and makes fixture maintenance require parallel edits.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/review-diff.test.ts`, extract the shared temporary-repository setup and teardown into a local fixture helper used by both suites, keeping the initial progress-log fixture specific to `treeSnapshot`.
- **Action:** fixed — shared `useTemporaryRepository` fixture and `commitAll` helper used by both suites, progress-log fixture passed only by `treeSnapshot`, `review-diff.test.ts` (both payload copies)

### 16. Session fixtures are duplicated before reusable builders appear

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts:149`
- **What is wrong:** The Vibe and Codex tests separately construct nearly identical `SessionSpec` and `SessionHandle` objects, while the nested failure suite defines builders for the same structures. This retained duplication violates the clean-code DRY guidance and makes fixture changes require several coordinated edits.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts`, move `sessionOf` and `handleOf` to the enclosing `runSession` suite, accept typed overrides for differing fixture values, and reuse them in the Vibe and Codex tests.
- **Action:** fixed — `sessionOf`/`handleOf` lifted to the `runSession` suite with typed overrides and reused by the Vibe and Codex tests, `.yaawn/skills/yaawn-implement/scripts/sessions.test.ts` (and payload copy)

### 17. Session fixtures duplicate helpers already present in the suite

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts:121`
- **What is wrong:** The Vibe and Codex session tests each repeat a complete `SessionSpec` and `SessionHandle`, while the nested failure suite defines substantially identical `sessionOf` and `handleOf` helpers. This retained DRY debt requires session-contract changes to update several copies and obscures which fields actually distinguish each scenario.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`, lift `sessionOf` and `handleOf` into the enclosing `runSession` suite and reuse them in the Vibe and Codex tests, keeping scenario-specific values as explicit overrides.
- **Action:** fixed — `sessionOf`/`handleOf` lifted to the `runSession` suite with typed overrides and reused by the Vibe and Codex tests, `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.test.ts`

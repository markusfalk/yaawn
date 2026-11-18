# Review: #136

## Verdict

blocking: 20
findings: 25

Reviewed in 4 chunk(s), split by diff size.

- Chunk 1 of 4: The chunk is not ready to merge: saving can lose the refinement value class, and PR-outcome recording can suppress needed metadata or hang on an unsafe file. All 16 assigned files were reviewed against the implementation plan, applicable clean-code instructions, and matching OWASP references.
- Chunk 2 of 4: Reviewed all 16 scoped files against the implementation plan, applicable clean-code instructions, and matching OWASP guidance. PR-outcome recording can hang or incorrectly skip recording, ambiguous value choices can receive a guessed classification, and the new finish tests violate the project's mocking boundary.
- Chunk 3 of 4: Reviewed all six assigned files against the implementation plan, applicable clean-code instructions, and matching OWASP references. Static review found outcome-visibility and aggregation defects, a test-expectation rule violation, and two non-blocking refactoring opportunities.
- Chunk 4 of 4: Reviewed all six chunk files against the implementation plan, applicable clean-code instructions, and matching OWASP references. The changes need fixes for unsafe cache-path traversal, incomplete backlog data, stale cached outcomes, and error handling; verification commands were not run, as required.

## Findings

### 1. Read the refinement value before replacing its decision table

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-save-plan/scripts/save-plan.ts:491`
- **What is wrong:** The new recording call reads only `newBody`, after `buildBody` has replaced the entire Design Decisions table with the implementation plan's table. A value type decided in refinement is therefore lost whenever the generated implementation plan does not repeat it. This is demonstrated by this issue's own inputs: the pre-save body snapshot contains `value type | Future value`, but the generated plan's decision table has no value-type row. Saving those inputs prints `no value class` and writes neither the label nor its outcome. This violates plan step 7's requirement to obtain the value type from the issue's refinement decision.
- **Suggested change:** In `.yaawn/skills/yaawn-save-plan/scripts/save-plan.ts`, resolve the existing value type from the freshly fetched `oldBody` before replacing the decision table, carry that decision forward when the new plan omits it, and record the resolved class. An explicit replacement value decision should take precedence over the carried-forward one.
- **Action:** fixed — `save()` passes the pre-save and new bodies to `recordValueClass`; new `savedValueType` prefers the new plan's value-type row and falls back to the pre-save row, `.yaawn/skills/yaawn-save-plan/scripts/save-plan.ts` + `plan-body.ts` (both copies)

### 2. A malformed or partial PR line suppresses the complete outcome

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:225`
- **What is wrong:** Deduplication checks only `type`, `kind`, and PR number. For example, `{"type":"outcome","kind":"pr","number":42}` prevents recording PR 42 even though the report rejects that line for its missing issue and timestamp. A valid partial cache line with no branch, open time, or verification result also prevents verification from supplying those fields. This violates plan step 6 and the malformed-line/validated-input contracts in design decisions 10 and 12; GitHub enrichment cannot recover the local verification result.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, validate an existing candidate's issue and timestamp before treating it as recorded, and suppress the append only when the required verification-side facts are already present and match. Otherwise append the complete outcome.
- **Action:** fixed — dedup validates lines with `outcomeMetricOf`, folds only valid same-issue pr lines, and skips only when branch, verifyResult and an open time are present, `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts` (both copies)

### 3. Opening a named pipe blocks finish before the safety check

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:199`
- **What is wrong:** `openSync` opens the untrusted log with blocking `O_RDONLY`. A named pipe at the log path waits indefinitely for a writer, so execution never reaches `fstatSync`, the regular-file rejection, or the warning handler. `O_NOFOLLOW` protects against symlinks, not pipes. This violates design decision 12's fail-closed log handling and OWASP A10's resource-handling checks; the report's existing log opener already uses nonblocking open for this reason.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, include `O_NONBLOCK` where available when opening the log, retain the descriptor-based regular-file check, and reject special files before reading.
- **Action:** fixed — log opened with `O_NOFOLLOW | O_NONBLOCK` before the descriptor regular-file check, `lstat` pre-check where flags are missing, `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts` (both copies)

### 4. Ambiguous choices are silently classified by their first word

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-save-plan/scripts/plan-body.ts:223`
- **What is wrong:** The parser accepts any choice whose first alphabetic prefix is a known type. Consequently `Customer/Future` becomes `Customer`, and even `Future2` becomes `Future`. Saving then applies that guessed class, removes other value labels, and records the guess permanently. This violates plan step 7's mapping to the five decided value types and the changed save skill's explicit promise that the value class is never guessed.
- **Suggested change:** In `.yaawn/skills/yaawn-save-plan/scripts/plan-body.ts`, validate the complete leading choice rather than an arbitrary alphabetic prefix. Support the documented single type, optional `value`, and clearly delimited explanatory text, but return `null` for composite alternatives and unrecognized suffixes.
- **Action:** fixed — `valueTypeIn` accepts only one complete type, optional `value`, then end or a dash/colon explanation, `.yaawn/skills/yaawn-save-plan/scripts/plan-body.ts` (both copies)

### 5. The finish tests mock the internal behavior they claim to verify

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/verify.test.ts:82`
- **What is wrong:** The added mock replaces the project's own `recordPullRequestOutcome` implementation. The new recording test supplies a successful path and checks the mock call, without exercising log creation, deduplication, or the resulting dirty-worktree interaction. This directly breaks the applicable clean-code instruction to mock only system boundaries, never the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`, leave `recordPullRequestOutcome` real for these scenarios, use a temporary worktree/log, and control GitHub, git, or storage at their system boundaries. Assert the resulting outcome and finish behavior rather than the internal helper invocation.
- **Action:** fixed — `recordPullRequestOutcome` stub removed; finish tests run the real recorder in a temp worktree with gh and git controlled at the boundary and assert the literal log line and second-finish idempotency, `.yaawn/skills/yaawn-verify-executed-plan/scripts/verify.test.ts` (both copies)

### 6. Invalid or incomplete PR records suppress the verification outcome

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:225`
- **What is wrong:** De-duplication checks only `type`, `kind`, and PR number. A line such as `{"type":"outcome","kind":"pr","number":42}` prevents recording forever even though the report rejects it for lacking a timestamp and issue. A line naming another issue also suppresses recording, and a valid cached PR line without `verifyResult` prevents the verify step from supplying that result. This violates plan step 6's recording requirement and design decisions 6 and 12's join-key and validated-data contracts.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, pass the expected issue and recorded facts into de-duplication. Skip appending only when a valid same-issue outcome already supplies the branch, open time, and current verification result; otherwise append a completing outcome. Keep an identical complete record idempotent.
- **Action:** fixed — same validated, same-issue fold dedup as finding 2, `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`

### 7. A named pipe can block finish before the regular-file check

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:199`
- **What is wrong:** Opening an untrusted log with blocking `O_RDONLY` hangs indefinitely when its path is a FIFO without a writer. `O_NOFOLLOW` rejects symlinks, not FIFOs, and `fstatSync` cannot reject the pipe until the blocking open returns. Consequently the warning handler never runs and finish cannot complete. This violates design decision 12's hardened, fail-closed log handling and OWASP A10 resource-handling guidance; the CLI log reader already handles this case with `O_NONBLOCK`.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, open the log non-blockingly before checking that its descriptor names a regular file, retaining `O_NOFOLLOW`, the size limit, and descriptor cleanup. Provide an appropriate regular-file pre-check on platforms without nonblocking file-open support.
- **Action:** fixed — same non-blocking open as finding 3, `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`

### 8. Ambiguous value choices are silently classified by their first word

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.ts:223`
- **What is wrong:** `valueTypeIn` discards everything after the first alphabetic word. Choices such as `Customer / Market` and `Commercial or Future` therefore produce a definite value type, which `recordValueClass` applies and persists despite the choice not selecting one class. This violates plan step 7 and design decision 17's requirement to use the decided value type, rather than guess it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.ts`, validate the normalized choice as one complete known type, optionally followed by an explicitly supported explanatory separator such as the tested em dash. Return `null` for alternatives joined by `/`, `or`, or other unsupported trailing text instead of accepting their first word.
- **Action:** fixed — same strict value-choice pattern as finding 4, `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.ts`

### 9. Finish tests mock the new internal behavior instead of its boundaries

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts:82`
- **What is wrong:** The change adds a mock of the project's own `recordPullRequestOutcome` function, and the new tests assert calls to that mock rather than exercising recording through finish. This directly violates the applicable clean-code testing rule, “Mock only at system boundaries ... never the project's own modules.” It also hides the integration between the new log write, the dirty-worktree removal guard, and the idempotent second finish.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`, remove the new `recordPullRequestOutcome` stub and exercise the real function in the added finish cases. Control GitHub and storage/process boundaries with fixtures or boundary mocks, and assert the resulting log and finish output.
- **Action:** fixed — same boundary-only test rewrite as finding 5, `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`

### 10. Outcome reporting is unreachable without token usage

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/index.ts:106`
- **What is wrong:** The new enrichment and outcome-reporting path is placed after the existing token-only early return. A log containing a valid PR outcome and workflow runs whose sessions have no usage therefore prints only the implement-plan hint: it never enriches the PR, displays its timeline, or renders outcome aggregates. This violates plan steps 1-4 and 8: recorded outcomes and failed/stopped workflow history must not depend on having token measurements.
- **Suggested change:** In `packages/workflow/cli/src/metrics/index.ts`, separate the token-trend availability check from outcome availability. Preserve the hint for genuinely empty data, but allow recorded outcomes and their associated runs through enrichment, aggregates, and issue selection even when their token usage is unavailable.
- **Action:** fixed — early return uses `hasReportableData` (token data or any logged outcome), so outcome-only logs reach enrichment, aggregates, picker and details, `packages/workflow/cli/src/metrics/index.ts`

### 11. A removed value label never clears the cached classification

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/aggregates.ts:145`
- **What is wrong:** Any historical `value-class` line takes precedence over every issue-label snapshot, regardless of log order. For example, after a Commercial value-class line, a newer issue outcome with `labels: ["Yaawn: Story"]` still contributes the issue to Commercial. This happens through the normal enrichment path when someone removes the value label: the updated label snapshot is cached, but there is no replacement value-class line. Backlog and effort shares remain incorrectly classified both online and offline, contrary to plan step 4 and the log-order folding and current-backlog decisions.
- **Suggested change:** In `packages/workflow/cli/src/metrics/aggregates.ts`, fold classification-bearing events in log order. A newer issue outcome with a recorded labels array must replace or clear the classification; retain the earlier classification only when the later event does not record labels.
- **Action:** fixed — new `report.ts#valueLabelOf` folds value-class and label-bearing issue lines in log order, used by `packages/workflow/cli/src/metrics/aggregates.ts`

### 12. Missing usage silently lowers the resolved-issue cost

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/aggregates.ts:105`
- **What is wrong:** `sessionTokens` turns absent or rejected usage into zero, and every merged issue still enters `resolvedIssues`. Consequently, one resolved issue with 1,000 recorded tokens plus another resolved issue whose usage is missing produces an apparently complete average of 500 tokens per resolved issue. The second cost is unknown, not a measured zero. Unlike the existing trend path, which requires token data and retains missing-usage counts, the new aggregate loses that distinction. This violates the clean-code fail-fast/strong-data-model guidance and makes the plan step 4 cost metric misleading.
- **Suggested change:** In `packages/workflow/cli/src/metrics/aggregates.ts`, retain usage availability separately from token totals. Keep all merged issues in outcome counts, but expose a measured-cost cohort or an explicitly incomplete cost result rather than including unmeasured issues as zero-cost observations.
- **Action:** fixed — measured-cost cohort (all sessions with valid usage); average over measured issues with a "partial: M of N" / "no data" render, `packages/workflow/cli/src/metrics/aggregates.ts` + `aggregates-render.ts`

### 13. New timestamp assertions reuse the production formatter

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/index.test.ts:944`
- **What is wrong:** The PR-panel expectation calls the same `localMinute(Date.parse(...))` formatter as production. The new timeline helper at line 974 and waiting-time assertion at line 1035 do the same. A formatter regression can therefore change actual and expected text together without failing these checks. This violates the explicit clean-code testing rule that expected values come from an independent source, not the implementation's calculation.
- **Suggested change:** In `packages/workflow/cli/src/metrics/index.test.ts`, make the new timestamp expectations literal worked examples under a controlled timezone, or construct fixtures with known local date components and assert literal local timestamps. Do not call the production date formatter to construct expected panel or timeline text.
- **Action:** fixed — #136 expectations use a `localTimestamp` fixture helper and literal local strings instead of `localMinute`, `packages/workflow/cli/src/metrics/index.test.ts`

### 14. Cache writes can follow symbolic links in ancestor directories

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:541`
- **What is wrong:** The new writer checks only the final `runs` directory with `lstat`; intermediate components are followed. For example, if `.yaawn/metrics` is a symbolic link to an external directory containing a real `runs` directory, this check succeeds and the report creates or appends external `yaawn-<issue>.jsonl` files. `O_NOFOLLOW` on the log file does not protect its parent directories. This violates design decision 12's hardened, fail-closed writer and OWASP A08/A10 integrity checks.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, validate the cache-directory components relative to the canonical project root before creating directories or opening files, reject symbolic-link ancestors and paths resolving outside that root, and preserve the existing no-follow and regular-file checks.
- **Action:** fixed — writer walks `.yaawn`/`metrics`/`runs` under the canonical root, refusing symlinks, non-directories and paths outside the root, `packages/workflow/cli/src/metrics/outcomes.ts`

### 15. A truncated backlog is presented as the complete open backlog

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:175`
- **What is wrong:** The query requests at most 200 open issues and returns that subset as an authoritative `openIssues` list without detecting truncation. With 201 or more open issues, unlisted issues are excluded from backlog shares, and even logged issues outside the subset are treated as not open by aggregation. This violates design decision 9, which explicitly requires the whole open backlog rather than only a subset.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, retrieve every page of open issues using bounded individual requests. If a complete list cannot be obtained, return an unavailable-backlog result rather than passing a partial list as authoritative.
- **Action:** fixed — open-issue query capped at 500 with truncation detection; a truncated or invalid list yields no backlog and the report falls back to logged issues, `packages/workflow/cli/src/metrics/outcomes.ts`

### 16. Reopened issues retain their old closed state in the cache

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/report.ts:44`
- **What is wrong:** Once a `closedAt` has been recorded, the nullish fold can never clear it. GitHub's open-issue response becomes `closedAt: undefined`, and `issueChanged` also ignores that transition, so reopening an issue with unchanged labels normally writes no lifecycle update at all. The online backlog may count it as open, but the timeline keeps its old terminal close and subsequent offline aggregates count it as closed. This breaks the lifecycle and offline-cache behavior in plan steps 2–4.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, distinguish a confirmed open/reopened issue from an absent or invalid close field and persist an explicit close-time reset. In `packages/workflow/cli/src/metrics/report.ts`, honor that reset while continuing to retain fields omitted by genuinely partial outcome lines; carry the distinction through outcome parsing.
- **Action:** fixed — confirmed-open issues persist `closedAt: null`; log-reader accepts null and the fold treats it as a reset, `packages/workflow/cli/src/metrics/outcomes.ts` + `report.ts` + `log-reader.ts`

### 17. The settled predicate permanently freezes mutable PR and deployment data

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:347`
- **What is wrong:** A closed PR is never queried again, although GitHub allows it to reopen and later merge. Likewise, a merged PR stops all enrichment after any deployment is recorded: observing a staging deployment before production means a later production deployment is never learned. Consequently the report can permanently show an obsolete PR state or miss the production outcome despite working GitHub access. Plan step 2 and design decision 5 require learning current PR state and merge-commit deployments; neither declares these events immutable.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, remove the permanent `isSettled` shortcut or replace it with refreshable caching. Keep polling reopenable PRs and refresh merge-commit deployments independently of whether another deployment has already been cached.
- **Action:** fixed — `isSettled` removed; closed/merged PRs re-polled and merge-commit deployments always re-fetched (bounded at 100 PRs per report), `packages/workflow/cli/src/metrics/outcomes.ts`

### 18. Removing a value label leaves the issue assigned to its previous class

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:272`
- **What is wrong:** When an issue previously had a value-class outcome and GitHub now returns valid labels without a value label, `learnIssue` updates the issue labels but deliberately emits no value-class update. The earlier value-class outcome continues to take precedence in aggregation, so the issue's backlog and token effort remain assigned to the removed class, online and offline. This violates plan steps 2 and 4's label-backed value-class aggregation and absence-driven reporting.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, persist an explicit value-class removal when an authoritative label list no longer contains the cached class. Extend the corresponding outcome parsing/folding so that removal clears the previous assignment instead of being treated as an omitted field.
- **Action:** fixed — `learnIssue` writes an issue label snapshot when the value label differs from the cached class, which clears it via the log-order fold, `packages/workflow/cli/src/metrics/outcomes.ts`

### 19. Deployment timing selects the latest success rather than the first

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:467`
- **What is wrong:** GitHub deployment statuses are returned newest first, but `successTimeOf` uses the first matching array entry. A deployment with successes at 10:00 and 12:00 therefore records 12:00 as its first success, shifting the deployment milestone and durations. It also stops on a success entry with an invalid timestamp instead of considering later valid entries. This violates plan step 2's validated deployment caching and the documented first-success timing.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, validate the timestamps of successful statuses and select the earliest valid success time rather than relying on response order. Paginate statuses when necessary to establish the first success instead of silently treating the newest ten statuses as complete history.
- **Action:** fixed — earliest valid success status chosen across up to 3 pages of 100; a deployment filling all pages is not cached, `packages/workflow/cli/src/metrics/outcomes.ts`

### 20. Malformed GitHub JSON is silently treated as a successful online session

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:146`
- **What is wrong:** `parseJson` catches decoding failures and returns `undefined`, but `GhSession.json` never marks the session failed or exposes a validation error. A command that exits successfully with malformed JSON therefore leaves `online: true`, continues polling, and produces no failure notice even when PR or lifecycle enrichment was skipped. The new invalid-answer test exercises malformed JSON but does not check this failure state. This violates the clean-code instruction not to ignore caught errors and the OWASP A09/A10 checks for visible validation failures.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, distinguish JSON decoding failure from a successfully decoded response and propagate it through the session's failure/reporting mechanism. Stop subsequent polling and retain already learned data, as on other GitHub failures, rather than silently reporting success.
- **Action:** fixed — JSON decoding failure fails the gh session like a gh failure (polling stops, offline notice, learned data kept), `packages/workflow/cli/src/metrics/outcomes.ts`

### 21. Group the PR-recording arguments into a named input

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:137`
- **What is wrong:** The new public helper takes six positional arguments, including several strings with different meanings. That makes callers harder to read and permits branch, URL, and worktree values to be accidentally interchanged without a type error. This is refactoring debt under the clean-code guidance on minimizing arguments.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, introduce a typed named-input object for the PR-recording facts and worktree, and update the helper's call sites to pass named properties.
- **Action:** fixed — `recordPullRequestOutcome` takes a typed `PullRequestOutcomeInput` object; `verify.ts` and the tests pass named properties, `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts` (both copies)

### 22. Give invalid-outcome cases independent test identities

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/metrics.test.ts:228`
- **What is wrong:** One test loops through more than twenty invalid payloads under the same assertion and checks the untouched log only after the loop. A failure identifies neither the invalid field nor its scenario, and stops the remaining cases from being evaluated. This adds diagnostic and independence debt under the clean-code test-readability rules.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/metrics.test.ts`, convert the invalid-payload collection into named `it.each` cases, with each case asserting rejection and the untouched log independently.
- **Action:** fixed — the invalid payloads are named `it.each` cases, each asserting the throw and the untouched log on its own, `.yaawn/skills/yaawn-implement-plan/scripts/metrics.test.ts` (both copies)

### 23. PR recording has six positional arguments

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:137`
- **What is wrong:** The new public function takes six positional arguments, including several strings with unrelated meanings. Its call sites require readers to remember the order of URL, branch, verification result, and worktree. This adds the excessive-argument refactoring debt identified by the clean-code functions guidance.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, accept a typed named-input object containing `issue`, `url`, `branch`, `verifyResult`, `worktree`, and optional `now`; update its callers in `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.ts` and the scoped tests accordingly.
- **Action:** fixed — same `PullRequestOutcomeInput` named input as finding 21, `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`

### 24. The log-writing fixture helper is duplicated

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/metrics/index.test.ts:1040`
- **What is wrong:** The added edge-case suite repeats the identical `writeLog` helper added at line 968 and already present at line 799. Several new tests also repeat its direct file-writing expression. This adds DRY debt and gives fixture serialization several places to drift.
- **Suggested change:** In `packages/workflow/cli/src/metrics/index.test.ts`, move the shared `writeLog(lines)` helper to file scope and reuse it across the relevant describe blocks and new outcome fixtures.
- **Action:** fixed — one file-scope `writeLog(lines)` replaces the three copies and the repeated direct writes in the outcome fixtures, `packages/workflow/cli/src/metrics/index.test.ts`

### 25. Timeline assembly mixes milestone extraction and duration calculation

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/metrics/issue-details.ts:190`
- **What is wrong:** The new `timelineOf` function combines issue/PR/deployment milestone construction, workflow-run mapping, filtering, sorting, adjacent-duration calculation, total calculation, and waiting-state assembly. It also sorts the runs before sorting the complete milestone list again. This leaves function-size and abstraction-level debt under the clean-code axis; adding another milestone requires navigating unrelated timing mechanics.
- **Suggested change:** In `packages/workflow/cli/src/metrics/issue-details.ts`, extract recorded milestone collection and stage-duration calculation into focused helpers, leaving `timelineOf` to assemble the result. Sort the complete milestone list once while preserving the existing tie order.
- **Action:** fixed — `timelineOf` assembles only; `recordedMilestonesOf` collects milestones and `stagesOf` sorts once and adds durations, `packages/workflow/cli/src/metrics/issue-details.ts`

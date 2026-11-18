# Review: #136 — chunk 4 of 4

## Verdict

blocking: 7
findings: 7

Reviewed all six chunk files against the implementation plan, applicable clean-code instructions, and matching OWASP references. The changes need fixes for unsafe cache-path traversal, incomplete backlog data, stale cached outcomes, and error handling; verification commands were not run, as required.

## Findings

### 1. Cache writes can follow symbolic links in ancestor directories

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:541`
- **What is wrong:** The new writer checks only the final `runs` directory with `lstat`; intermediate components are followed. For example, if `.yaawn/metrics` is a symbolic link to an external directory containing a real `runs` directory, this check succeeds and the report creates or appends external `yaawn-<issue>.jsonl` files. `O_NOFOLLOW` on the log file does not protect its parent directories. This violates design decision 12's hardened, fail-closed writer and OWASP A08/A10 integrity checks.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, validate the cache-directory components relative to the canonical project root before creating directories or opening files, reject symbolic-link ancestors and paths resolving outside that root, and preserve the existing no-follow and regular-file checks.

### 2. A truncated backlog is presented as the complete open backlog

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:175`
- **What is wrong:** The query requests at most 200 open issues and returns that subset as an authoritative `openIssues` list without detecting truncation. With 201 or more open issues, unlisted issues are excluded from backlog shares, and even logged issues outside the subset are treated as not open by aggregation. This violates design decision 9, which explicitly requires the whole open backlog rather than only a subset.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, retrieve every page of open issues using bounded individual requests. If a complete list cannot be obtained, return an unavailable-backlog result rather than passing a partial list as authoritative.

### 3. Reopened issues retain their old closed state in the cache

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/report.ts:44`
- **What is wrong:** Once a `closedAt` has been recorded, the nullish fold can never clear it. GitHub's open-issue response becomes `closedAt: undefined`, and `issueChanged` also ignores that transition, so reopening an issue with unchanged labels normally writes no lifecycle update at all. The online backlog may count it as open, but the timeline keeps its old terminal close and subsequent offline aggregates count it as closed. This breaks the lifecycle and offline-cache behavior in plan steps 2–4.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, distinguish a confirmed open/reopened issue from an absent or invalid close field and persist an explicit close-time reset. In `packages/workflow/cli/src/metrics/report.ts`, honor that reset while continuing to retain fields omitted by genuinely partial outcome lines; carry the distinction through outcome parsing.

### 4. The settled predicate permanently freezes mutable PR and deployment data

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:347`
- **What is wrong:** A closed PR is never queried again, although GitHub allows it to reopen and later merge. Likewise, a merged PR stops all enrichment after any deployment is recorded: observing a staging deployment before production means a later production deployment is never learned. Consequently the report can permanently show an obsolete PR state or miss the production outcome despite working GitHub access. Plan step 2 and design decision 5 require learning current PR state and merge-commit deployments; neither declares these events immutable.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, remove the permanent `isSettled` shortcut or replace it with refreshable caching. Keep polling reopenable PRs and refresh merge-commit deployments independently of whether another deployment has already been cached.

### 5. Removing a value label leaves the issue assigned to its previous class

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:272`
- **What is wrong:** When an issue previously had a value-class outcome and GitHub now returns valid labels without a value label, `learnIssue` updates the issue labels but deliberately emits no value-class update. The earlier value-class outcome continues to take precedence in aggregation, so the issue's backlog and token effort remain assigned to the removed class, online and offline. This violates plan steps 2 and 4's label-backed value-class aggregation and absence-driven reporting.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, persist an explicit value-class removal when an authoritative label list no longer contains the cached class. Extend the corresponding outcome parsing/folding so that removal clears the previous assignment instead of being treated as an omitted field.

### 6. Deployment timing selects the latest success rather than the first

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:467`
- **What is wrong:** GitHub deployment statuses are returned newest first, but `successTimeOf` uses the first matching array entry. A deployment with successes at 10:00 and 12:00 therefore records 12:00 as its first success, shifting the deployment milestone and durations. It also stops on a success entry with an invalid timestamp instead of considering later valid entries. This violates plan step 2's validated deployment caching and the documented first-success timing.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, validate the timestamps of successful statuses and select the earliest valid success time rather than relying on response order. Paginate statuses when necessary to establish the first success instead of silently treating the newest ten statuses as complete history.

### 7. Malformed GitHub JSON is silently treated as a successful online session

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/metrics/outcomes.ts:146`
- **What is wrong:** `parseJson` catches decoding failures and returns `undefined`, but `GhSession.json` never marks the session failed or exposes a validation error. A command that exits successfully with malformed JSON therefore leaves `online: true`, continues polling, and produces no failure notice even when PR or lifecycle enrichment was skipped. The new invalid-answer test exercises malformed JSON but does not check this failure state. This violates the clean-code instruction not to ignore caught errors and the OWASP A09/A10 checks for visible validation failures.
- **Suggested change:** In `packages/workflow/cli/src/metrics/outcomes.ts`, distinguish JSON decoding failure from a successfully decoded response and propagate it through the session's failure/reporting mechanism. Stop subsequent polling and retain already learned data, as on other GitHub failures, rather than silently reporting success.

# Review: #145 — chunk 1 of 2

## Verdict

blocking: 3
findings: 4

Reviewed all 19 listed files against the implementation plan, applicable clean-code instructions, and matching OWASP references. The happy-path wiring is present, but finish-time recovery is unreachable after a failed commit or push, and the warning and test contracts need correction.

## Findings

### 1. Finish rejects the leftover metrics before it can retry them

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.ts:392`
- **What is wrong:** The new recording path can retry pending metrics, but `finish` calls `branchFailures()` at line 476 before reaching it. A rejected push leaves an ahead commit; a rejected commit leaves uncommitted metrics. On the next invocation, either state makes `finish` return before `openOrFindPullRequest` reaches the retry. This also prevents recovery of an uncommitted outcome left by the old implementation. Fixing the original hook or network failure therefore does not make the documented next finish succeed. This violates LLM Plan step 3 and Design Decision 3's unconditional retry requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-verify/scripts/verify.ts`, arrange a guarded recovery of pending metrics before the clean/pushed-state rejection, then re-read branch state before proceeding. Preserve the refusal of unrelated changes and unrelated unpushed work; do not simply remove the existing gates.

### 2. New finish coverage substitutes project logic for real preflight state

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.test.ts:110`
- **What is wrong:** The change adds a mock of the project's own `mainCopy` resolver and uses it in the new finish setup. The new git-backed finish cases also retain the project's `readPushedState` mock returning `aheadCount: 0` and the `uncommittedChanges` mock returning an empty string. Only the removal probe reads real git state, so the tests bypass the preflight integration that prevents retries in production. This violates the clean-code instruction to mock only system boundaries, never the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, use a real temporary main-copy/linked-worktree layout for the new finish cases and exercise the real branch-state and main-copy resolvers, faking only external process/service boundaries. Include a failed finish followed by a successful retry after removing the rejection.

### 3. A metrics failure produces two warnings instead of one

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.ts:408`
- **What is wrong:** On a rejected commit or push, `metrics-commit.ts` already emits a redacted `metrics-commit: auto-… skipped (…)` warning through `console.error`. `printOutcomeCommit` then emits this additional `WARN` through `console.log`. Thus one failure produces two warning lines, contrary to Design Decision 5 and LLM Plan step 3. The new test named “warns once” only inspects the log output and does not count the separately suppressed error output.
- **Suggested change:** Coordinate failure reporting in `.yaawn/skills/yaawn-implement/scripts/metrics-commit.ts` and `.yaawn/skills/yaawn-verify/scripts/verify.ts` so an outcome failure emits one consolidated, redacted warning containing the reason and blocked-removal status, while standalone metrics callers still warn once. In `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, count warnings across both output channels.

### 4. Push-rejection setup is duplicated across the new tests

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-document/scripts/save-plan.test.ts:353`
- **What is wrong:** Constructing the bare remote's `hooks/pre-receive` path, writing a rejecting shell hook, and making it executable is repeated in the document, pull-request, verify, and metrics tests. Each test consequently knows the sibling-remote layout owned by `temp-git.fixture.ts`. This is added clean-code refactoring debt under the DRY and readable-test rules, separate from the intentional duplication of the two shipped payload copies.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/temp-git.fixture.ts`, extract named reject/allow-push helpers with an optional rejection message for the redaction case. Replace the repeated hook setup in `.yaawn/skills/yaawn-document/scripts/save-plan.test.ts`, `.yaawn/skills/yaawn-verify/scripts/pull-request.test.ts`, `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, and `.yaawn/skills/yaawn-implement/scripts/metrics-commit.test.ts` with those helpers.

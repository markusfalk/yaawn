# Review: #136 — chunk 2 of 4

## Verdict

blocking: 4
findings: 5

Reviewed all 16 scoped files against the implementation plan, applicable clean-code instructions, and matching OWASP guidance. PR-outcome recording can hang or incorrectly skip recording, ambiguous value choices can receive a guessed classification, and the new finish tests violate the project's mocking boundary.

## Findings

### 1. Invalid or incomplete PR records suppress the verification outcome

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:225`
- **What is wrong:** De-duplication checks only `type`, `kind`, and PR number. A line such as `{"type":"outcome","kind":"pr","number":42}` prevents recording forever even though the report rejects it for lacking a timestamp and issue. A line naming another issue also suppresses recording, and a valid cached PR line without `verifyResult` prevents the verify step from supplying that result. This violates plan step 6's recording requirement and design decisions 6 and 12's join-key and validated-data contracts.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, pass the expected issue and recorded facts into de-duplication. Skip appending only when a valid same-issue outcome already supplies the branch, open time, and current verification result; otherwise append a completing outcome. Keep an identical complete record idempotent.

### 2. A named pipe can block finish before the regular-file check

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:199`
- **What is wrong:** Opening an untrusted log with blocking `O_RDONLY` hangs indefinitely when its path is a FIFO without a writer. `O_NOFOLLOW` rejects symlinks, not FIFOs, and `fstatSync` cannot reject the pipe until the blocking open returns. Consequently the warning handler never runs and finish cannot complete. This violates design decision 12's hardened, fail-closed log handling and OWASP A10 resource-handling guidance; the CLI log reader already handles this case with `O_NONBLOCK`.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, open the log non-blockingly before checking that its descriptor names a regular file, retaining `O_NOFOLLOW`, the size limit, and descriptor cleanup. Provide an appropriate regular-file pre-check on platforms without nonblocking file-open support.

### 3. Ambiguous value choices are silently classified by their first word

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.ts:223`
- **What is wrong:** `valueTypeIn` discards everything after the first alphabetic word. Choices such as `Customer / Market` and `Commercial or Future` therefore produce a definite value type, which `recordValueClass` applies and persists despite the choice not selecting one class. This violates plan step 7 and design decision 17's requirement to use the decided value type, rather than guess it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.ts`, validate the normalized choice as one complete known type, optionally followed by an explicitly supported explanatory separator such as the tested em dash. Return `null` for alternatives joined by `/`, `or`, or other unsupported trailing text instead of accepting their first word.

### 4. Finish tests mock the new internal behavior instead of its boundaries

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts:82`
- **What is wrong:** The change adds a mock of the project's own `recordPullRequestOutcome` function, and the new tests assert calls to that mock rather than exercising recording through finish. This directly violates the applicable clean-code testing rule, “Mock only at system boundaries ... never the project's own modules.” It also hides the integration between the new log write, the dirty-worktree removal guard, and the idempotent second finish.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`, remove the new `recordPullRequestOutcome` stub and exercise the real function in the added finish cases. Control GitHub and storage/process boundaries with fixtures or boundary mocks, and assert the resulting log and finish output.

### 5. PR recording has six positional arguments

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:137`
- **What is wrong:** The new public function takes six positional arguments, including several strings with unrelated meanings. Its call sites require readers to remember the order of URL, branch, verification result, and worktree. This adds the excessive-argument refactoring debt identified by the clean-code functions guidance.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, accept a typed named-input object containing `issue`, `url`, `branch`, `verifyResult`, `worktree`, and optional `now`; update its callers in `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.ts` and the scoped tests accordingly.

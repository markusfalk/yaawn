# Review: #136 — chunk 1 of 4

## Verdict

blocking: 5
findings: 7

The chunk is not ready to merge: saving can lose the refinement value class, and PR-outcome recording can suppress needed metadata or hang on an unsafe file. All 16 assigned files were reviewed against the implementation plan, applicable clean-code instructions, and matching OWASP references.

## Findings

### 1. Read the refinement value before replacing its decision table

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-save-plan/scripts/save-plan.ts:491`
- **What is wrong:** The new recording call reads only `newBody`, after `buildBody` has replaced the entire Design Decisions table with the implementation plan's table. A value type decided in refinement is therefore lost whenever the generated implementation plan does not repeat it. This is demonstrated by this issue's own inputs: the pre-save body snapshot contains `value type | Future value`, but the generated plan's decision table has no value-type row. Saving those inputs prints `no value class` and writes neither the label nor its outcome. This violates plan step 7's requirement to obtain the value type from the issue's refinement decision.
- **Suggested change:** In `.yaawn/skills/yaawn-save-plan/scripts/save-plan.ts`, resolve the existing value type from the freshly fetched `oldBody` before replacing the decision table, carry that decision forward when the new plan omits it, and record the resolved class. An explicit replacement value decision should take precedence over the carried-forward one.

### 2. A malformed or partial PR line suppresses the complete outcome

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:225`
- **What is wrong:** Deduplication checks only `type`, `kind`, and PR number. For example, `{"type":"outcome","kind":"pr","number":42}` prevents recording PR 42 even though the report rejects that line for its missing issue and timestamp. A valid partial cache line with no branch, open time, or verification result also prevents verification from supplying those fields. This violates plan step 6 and the malformed-line/validated-input contracts in design decisions 10 and 12; GitHub enrichment cannot recover the local verification result.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, validate an existing candidate's issue and timestamp before treating it as recorded, and suppress the append only when the required verification-side facts are already present and match. Otherwise append the complete outcome.

### 3. Opening a named pipe blocks finish before the safety check

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:199`
- **What is wrong:** `openSync` opens the untrusted log with blocking `O_RDONLY`. A named pipe at the log path waits indefinitely for a writer, so execution never reaches `fstatSync`, the regular-file rejection, or the warning handler. `O_NOFOLLOW` protects against symlinks, not pipes. This violates design decision 12's fail-closed log handling and OWASP A10's resource-handling checks; the report's existing log opener already uses nonblocking open for this reason.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, include `O_NONBLOCK` where available when opening the log, retain the descriptor-based regular-file check, and reject special files before reading.

### 4. Ambiguous choices are silently classified by their first word

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-save-plan/scripts/plan-body.ts:223`
- **What is wrong:** The parser accepts any choice whose first alphabetic prefix is a known type. Consequently `Customer/Future` becomes `Customer`, and even `Future2` becomes `Future`. Saving then applies that guessed class, removes other value labels, and records the guess permanently. This violates plan step 7's mapping to the five decided value types and the changed save skill's explicit promise that the value class is never guessed.
- **Suggested change:** In `.yaawn/skills/yaawn-save-plan/scripts/plan-body.ts`, validate the complete leading choice rather than an arbitrary alphabetic prefix. Support the documented single type, optional `value`, and clearly delimited explanatory text, but return `null` for composite alternatives and unrecognized suffixes.

### 5. The finish tests mock the internal behavior they claim to verify

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/verify.test.ts:82`
- **What is wrong:** The added mock replaces the project's own `recordPullRequestOutcome` implementation. The new recording test supplies a successful path and checks the mock call, without exercising log creation, deduplication, or the resulting dirty-worktree interaction. This directly breaks the applicable clean-code instruction to mock only system boundaries, never the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`, leave `recordPullRequestOutcome` real for these scenarios, use a temporary worktree/log, and control GitHub, git, or storage at their system boundaries. Assert the resulting outcome and finish behavior rather than the internal helper invocation.

### 6. Group the PR-recording arguments into a named input

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts:137`
- **What is wrong:** The new public helper takes six positional arguments, including several strings with different meanings. That makes callers harder to read and permits branch, URL, and worktree values to be accidentally interchanged without a type error. This is refactoring debt under the clean-code guidance on minimizing arguments.
- **Suggested change:** In `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`, introduce a typed named-input object for the PR-recording facts and worktree, and update the helper's call sites to pass named properties.

### 7. Give invalid-outcome cases independent test identities

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/metrics.test.ts:228`
- **What is wrong:** One test loops through more than twenty invalid payloads under the same assertion and checks the untouched log only after the loop. A failure identifies neither the invalid field nor its scenario, and stops the remaining cases from being evaluated. This adds diagnostic and independence debt under the clean-code test-readability rules.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/metrics.test.ts`, convert the invalid-payload collection into named `it.each` cases, with each case asserting rejection and the untouched log independently.

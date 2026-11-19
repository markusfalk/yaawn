# Review: #140 — chunk 23 of 66

## Verdict

blocking: 1
findings: 2

The eight files were reviewed against the plan, applicable clean-code rules, and matching OWASP references; the renamed labels and paths match the source payload. Findings concern a test-quality rule violation and retained refactoring debt, not a plan deviation; no tests, builds, or lint were run.

## Findings

### 1. Relative-path test recomputes its expected result

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts:20`
- **What is wrong:** The edited expectation uses `path.resolve` on the same concatenated path that `laneScriptPath` resolves internally. This retains an implementation-derived expectation rather than an independent example, violating the explicit clean-code testing rule that expected values must not repeat the implementation's calculation.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.test.ts`, fix the working-directory boundary to a known directory and assert a literal absolute path for the relative input, restoring the mock afterward. Apply the corresponding source-payload change and regenerate this copy as required by the plan.

### 2. Shutdown handler retains several nested responsibilities

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/parallel.ts:212`
- **What is wrong:** The relocated `stopLanesOnSignal` still combines signal registration, repeated-signal handling, child termination, timeout racing, result persistence, metrics commits, summary output, and process exit in one nested function. This is retained refactoring debt under the clean-code small-functions and single-abstraction-level guidance, making shutdown ordering difficult to inspect.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/parallel.ts`, extract named helpers for the bounded child-exit wait and shutdown finalization, leaving signal registration and coordination visible in the handler without changing their order or behavior. Make the change in the source payload and regenerate this copy.

# Review: #164 — chunk 17 of 17

## Verdict

blocking: 1
findings: 1

The assigned changes implement the relevant plan steps, but one new test breaks the project's enforced test structure rule.

## Findings

### 1. Two independent key checks share one test

- **Severity:** blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:1511`
- **What is wrong:** The test asserts two independent exported constants. This violates the TypeScript clean-code instruction requiring one assertion per test and makes the second check unreachable when the first fails.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, split the two key assertions into separate tests, each named for the constant it checks.

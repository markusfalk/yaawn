# Review: #140 — chunk 24 of 66

## Verdict

blocking: 1
findings: 3

Reviewed all 14 files against the three axes. The moves and command-reference updates match the plan and source payload; the findings below concern retained clean-code debt, not rename regressions.

## Findings

### 1. Preflight tests bypass project-owned behavior

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts:103`
- **What is wrong:** The suite replaces project-owned helpers with unconditional success, including `isBareLayout`, `leftoverSessionsCleared`, and `implementationGroups`; it also selectively replaces `agentToolFailure`. This violates the matching TypeScript instruction to mock only system boundaries, never the project's own modules. These tests can pass while integration between preflight and its checks is broken.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/preflight.test.ts`, remove these internal-helper mocks, arrange temporary repository and session fixtures, and mock the underlying process, network, or terminal boundaries instead.

### 2. Preflight orchestration mixes checks, presentation, and mutations

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/preflight.ts:154`
- **What is wrong:** `checkedLanes` spans roughly 70 lines and combines collecting checks, resolving lanes, constructing failures, formatting output, clearing sessions, and applying implementation-group labels. This retains the function-size and single-responsibility debt covered by the clean-code axis and makes side-effect ordering difficult to inspect.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/preflight.ts`, extract named helpers for assembling launch failures and reporting the preflight result, leaving `checkedLanes` as a short orchestration function with session cleanup and group-label side effects visibly ordered.

### 3. Review-diff suites duplicate repository lifecycle setup

- **Severity:** non-blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/review-diff.test.ts:157`
- **What is wrong:** The `treeSnapshot` suite repeats the temporary-directory lifecycle, initial source and metrics fixtures, and repository initialization already present in the `changedFiles` suite. This retained duplication violates the clean-code DRY guidance and makes fixture maintenance require parallel edits.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/review-diff.test.ts`, extract the shared temporary-repository setup and teardown into a local fixture helper used by both suites, keeping the initial progress-log fixture specific to `treeSnapshot`.

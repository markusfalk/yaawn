# Review: #127 — chunk 2 of 3

## Verdict

blocking: 2
findings: 2

The chunk mostly aligns with the native-blocking-link migration, but it has two blocking deviations from the agreed design behavior. Review scope was limited to the listed chunk files.

## Findings

### 1. Pull-request blockers are treated as issue blockers instead of being ignored

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-issues.ts:119`
- **What is wrong:** The blocking GraphQL query and parser treat every `blockedBy` node with `number/state` as a blocker. The plan’s design decision says only native blocker **Issue** nodes should block and PR nodes must be ignored; this implementation does not request/check node type and will incorrectly block launches on open PR blockers.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-issues.ts`, include `__typename` in `blockedBy.nodes`, parse only `__typename === "Issue"` as blockers, and ignore non-issue nodes when building `BlockingGraph`.

### 2. Questions overview does not print blocking chains

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts:132`
- **What is wrong:** `listQuestions` prints blocked lines but never prints chain output (`blocking chains:` + arrow chains). This violates the design decision that chain view is shown in both pre-flight output and the read-only questions overview.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts`, reuse the fetched blocking graph to compute and print `chainView(...)` (same format as preflight) whenever blocked issues are reported.

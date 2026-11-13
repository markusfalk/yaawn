# Review: #127 — chunk 1 of 3

## Verdict

blocking: 1
findings: 1

The chunk mostly follows the LLM plan (native blocking-link flow, preflight skip behavior, docs/tests updates), but one blocking plan/behavior mismatch remains in the issue-graph reader. I reviewed all files in this chunk.

## Findings

### 1. PR blockers are not ignored and can falsely block or fail a launch

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-issues.ts:119`
- **What is wrong:** The plan/design decision says non-Issue blockers (notably PR nodes) must be ignored, but the GraphQL query and parser treat every `blockedBy` node as an issue-like blocker. Because `parseBlocker` always runs `issueState(node.state, node.number)`, a PR state such as `MERGED` can trigger `FAIL: cannot determine the blocking state...`, and open PR blockers can be treated as blocking issues instead of being ignored. This violates the implementation-plan decision ("PR nodes are ignored") and can stop launches incorrectly.
- **Suggested change:** In `.yaawn/lib/yaawn-issues.ts`, request blocker `__typename` in `blockingQuery`, parse only `Issue` nodes into the blocking graph, and ignore non-`Issue` nodes before state validation (`issueState`) and blocker recording.

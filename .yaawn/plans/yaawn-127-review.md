# Review: #127

## Verdict

blocking: 3
findings: 3

Reviewed in 3 chunk(s), split by diff size.

- Chunk 1 of 3: The chunk mostly follows the LLM plan (native blocking-link flow, preflight skip behavior, docs/tests updates), but one blocking plan/behavior mismatch remains in the issue-graph reader. I reviewed all files in this chunk.
- Chunk 2 of 3: The chunk mostly aligns with the native-blocking-link migration, but it has two blocking deviations from the agreed design behavior. Review scope was limited to the listed chunk files.
- Chunk 3 of 3: The reviewed changes in `create-issue.ts`, `verify.test.ts`, and `yaawn-glossary.md` align with the LLM plan for native blocking links and do not introduce clean-code or OWASP issues in this chunk. Review scope was limited to this chunk’s files (plus read-only context files).

## Findings

### 1. PR blockers are not ignored and can falsely block or fail a launch

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-issues.ts:119`
- **What is wrong:** The plan/design decision says non-Issue blockers (notably PR nodes) must be ignored, but the GraphQL query and parser treat every `blockedBy` node as an issue-like blocker. Because `parseBlocker` always runs `issueState(node.state, node.number)`, a PR state such as `MERGED` can trigger `FAIL: cannot determine the blocking state...`, and open PR blockers can be treated as blocking issues instead of being ignored. This violates the implementation-plan decision ("PR nodes are ignored") and can stop launches incorrectly.
- **Suggested change:** In `.yaawn/lib/yaawn-issues.ts`, request blocker `__typename` in `blockingQuery`, parse only `Issue` nodes into the blocking graph, and ignore non-`Issue` nodes before state validation (`issueState`) and blocker recording.
- **Action:** fixed — query requests `__typename`, non-`Issue` blocker nodes are ignored before state/repository checks, `.yaawn/lib/yaawn-issues.ts`

### 2. Pull-request blockers are treated as issue blockers instead of being ignored

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-issues.ts:119`
- **What is wrong:** The blocking GraphQL query and parser treat every `blockedBy` node with `number/state` as a blocker. The plan’s design decision says only native blocker **Issue** nodes should block and PR nodes must be ignored; this implementation does not request/check node type and will incorrectly block launches on open PR blockers.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-issues.ts`, include `__typename` in `blockedBy.nodes`, parse only `__typename === "Issue"` as blockers, and ignore non-issue nodes when building `BlockingGraph`.
- **Action:** fixed — query requests `__typename`, `isNonIssueNode` filter drops non-`Issue` blocker nodes, `packages/workflow/agents/lib/yaawn-issues.ts`

### 3. Questions overview does not print blocking chains

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts:132`
- **What is wrong:** `listQuestions` prints blocked lines but never prints chain output (`blocking chains:` + arrow chains). This violates the design decision that chain view is shown in both pre-flight output and the read-only questions overview.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts`, reuse the fetched blocking graph to compute and print `chainView(...)` (same format as preflight) whenever blocked issues are reported.
- **Action:** fixed — `listQuestions` prints `chainView` chains via `printBlocked` (same format as pre-flight), `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts` (+ SKILL.md, both copies)

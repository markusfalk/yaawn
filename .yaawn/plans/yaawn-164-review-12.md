# Review: #164 — chunk 12 of 17

## Verdict

blocking: 2
findings: 2

The out-of-issue reporting can leave changed files and repairs unnamed, contrary to the plan's disclosure requirement.

## Findings

### 1. Output limits hide out-of-issue repairs and files

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:71`
- **What is wrong:** Plan decisions 13 and 14 require every out-of-issue repair to be named and every otherwise unnamed changed file to be disclosed. `namedFiles` lists only five files, the resulting line is truncated to 200 characters, and `outOfIssueBlock` replaces lines after the first ten with a count. For example, a repair changing six unlisted files leaves the sixth unnamed; a long list can lose names even sooner. The reviewer cannot tell what else entered the branch from the count.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`, emit as many length-limited lines as needed to preserve every repair and every unnamed file rather than replacing names with counts or truncating them away.

### 2. Substring matching mistakes a different path for a named file

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts:68`
- **What is wrong:** The cross-check required by plan decision 14 treats any substring as a file name. If both `src/foo.ts` and `src/foo.ts.bak` changed outside the plan and a verdict mentions only `src/foo.ts.bak`, the shorter path is incorrectly considered named and is omitted from the fallback disclosure.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/run-result.ts`, match complete path references rather than arbitrary substrings when deciding whether a changed file is named, and include paths whose references are ambiguous in the fallback disclosure.

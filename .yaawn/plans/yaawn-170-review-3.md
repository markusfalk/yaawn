# Review: #170 — chunk 3 of 4

## Verdict

blocking: 4
findings: 4

The update has rollback and conflict-session safety gaps that can lose or leave changes behind while reporting the worktree as preserved.

## Findings

### 1. Rollback loses the original staged version

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-worktree-update.ts:362`
- **What is wrong:** The pre-update commit stages the entire working tree, and this reset restores only HEAD, not the original index. If a file has different staged and unstaged edits, `git add -A` overwrites the staged version and the mixed reset leaves only the working-file version. The staged-only content is lost even though plan step 3 and design decision 7 promise to undo the update and preserve the original work.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-worktree-update.ts`, snapshot the original index before staging and restore it on every failed update, along with the original HEAD and working files.

### 2. Report cleanup can bypass the entire rollback

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-worktree-update.ts:324`
- **What is wrong:** If the resolver creates a directory at the report path, or removal otherwise fails, `rmSync` throws from `finally`. That rejection bypasses both `settleClash`'s merge cleanup and `mergeWithWork`'s restoration, leaving the merge and the pre-update work commit in place. This violates plan step 3 and OWASP A10's rollback requirement; the launcher can then start the lane after the child exits with an error.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-worktree-update.ts`, handle report cleanup errors without bypassing merge cleanup and ensure the outer update always attempts rollback when resolution throws.

### 3. Conflict sessions can alter ignored files without detection

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts:178`
- **What is wrong:** The repair snapshot excludes ignored files, and the later merge check also lists untracked files with `--exclude-standard`. A conflict session can therefore overwrite an ignored local file outside the conflict list and still be accepted; an unsuccessful session cannot restore that file either. This violates design decisions 5, 6, and 26 and the OWASP A06 trust boundary requiring edits to be limited to clashing files.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.ts`, enforce and verify the allowed-file boundary for ignored files as well, preserving their original content if the session changes them.

### 4. Failed restoration is reported as successful

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts:111`
- **What is wrong:** The update explicitly returns a reason containing `worktree not restored` when abort or reset fails, but the attended formatter always appends `worktree left as it was`. The resulting contradictory FAIL line tells the developer the tree is safe even when it may still contain a merge or partial edits. This violates design decision 26 and OWASP A10.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`, distinguish restoration failures from restored failures and report the actual worktree state without claiming it was left unchanged.

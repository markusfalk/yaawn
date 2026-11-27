# Review: #170 — chunk 1 of 4

## Verdict

blocking: 3
findings: 3

The update has failure paths that can leave a merge unfinished or suppress its resolution report, and its work commits do not identify the step that created them.

## Findings

### 1. Report cleanup can bypass rollback

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-worktree-update.ts:324`
- **What is wrong:** The unguarded cleanup in `finally` can throw, for example if the conflict session creates a directory at the report path or the file cannot be removed. The exception escapes `settledOrNot` before `settleClash` can abort the merge and before `mergeWithWork` can restore the original HEAD. The command then reports failure while the worktree may still contain an open merge and the pre-update work commit. This violates plan step 3 and OWASP A10's rollback requirement.
- **Suggested change:** In `.yaawn/lib/yaawn-worktree-update.ts`, handle report cleanup failures without bypassing the merge outcome and ensure every exceptional path after the work commit runs the appropriate rollback.

### 2. A failed note write silently loses the step-end report

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-worktree-update.ts:200`
- **What is wrong:** `writeNote` ignores all errors, yet `settleWith` returns success. If the git directory is unwritable or note creation otherwise fails, design or document proceeds and its usage recorder has no note to print, so the developer never sees the promised per-file resolutions at the step's end. Keeping the text in the commit does not supply the planned end-of-step report. This violates design decision 15 and plan steps 3 and 9.
- **Suggested change:** In `.yaawn/lib/yaawn-worktree-update.ts`, propagate note persistence failures and preserve a reliable way to report every settled file at the step's end, with a clear failure if that cannot be done.

### 3. Work commits always identify the step as pending

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts:154`
- **What is wrong:** Every caller uses the hard-coded `pending` step, so uncommitted work is committed as `chore(yaawn): pending work before merging main for #<n>` even when design, document, or implement initiated the update. Plan step 2 and design decision 7 require the actual step in that commit message; the shared library supports it, but the CLI never supplies it.
- **Suggested change:** In `.yaawn/skills/yaawn-implement/scripts/issue-worktree.ts`, accept and validate the initiating step and pass it to `updateWorktreeFromMain` for each caller.

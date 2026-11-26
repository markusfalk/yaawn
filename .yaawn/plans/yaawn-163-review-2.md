# Review: #163 — chunk 2 of 2

## Verdict

blocking: 3
findings: 3

The sync can select the wrong checkout or update a branch that no longer passes its safety check. The wrong-layout error also fails to give the planned remediation in a common configuration.

## Findings

### 1. Resolve the main copy independently of checked-out branches

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-copy-sync.ts:206`
- **What is wrong:** The default path comes from `mainCopy()`, which selects whichever registered worktree has a default-branch name. If `<project>/main` is switched to another branch and the default branch is checked out in an issue worktree, the sync targets that issue worktree, passes the branch check, and can fast-forward it while leaving the actual main copy untouched. A fallback branch checked out elsewhere can also be selected. This violates design decisions 8, 19, and 21.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, resolve the actual main checkout by its layout location before checking its branch, and reject an off-branch main copy instead of selecting another worktree.

### 2. Recheck the branch while holding the lock

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-copy-sync.ts:208`
- **What is wrong:** The default-branch check runs before acquiring the lock. A sync can pass it, wait for another sync, and then fetch and fast-forward after the main checkout has been switched to another branch. That can update the wrong branch and violates design decisions 21 and 22 as well as OWASP A10's concurrency and fail-closed checks.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, perform the layout and branch checks inside the locked callback immediately before fetching and updating.

### 3. Detect a non-bare layout before resolving its main checkout

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-copy-sync.ts:206`
- **What is wrong:** In a normal non-bare checkout on a feature branch, `mainCopy()` can fall back to `<checkout>/main`, which need not exist. `layoutFailure()` then reports that it could not read the layout instead of the shared bare-layout message explaining how to convert. The planned wrong-layout stop and design decision 10 require that actionable message.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, inspect the repository layout from the current valid checkout before resolving the main-copy path, and return `bareLayoutRequired` when the layout is non-bare.

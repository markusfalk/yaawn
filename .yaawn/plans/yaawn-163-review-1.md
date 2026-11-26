# Review: #163 — chunk 1 of 2

## Verdict

blocking: 4
findings: 4

The sync has failure and path-selection gaps that can allow a step to proceed from the wrong state or leave later steps blocked. This review covers only the files assigned to chunk 1; tests were not run.

## Findings

### 1. Resolve the actual main copy before checking its branch

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-copy-sync.ts:206`
- **What is wrong:** The default path comes from `mainCopy()`, which selects any worktree on the default branch or a fallback branch before falling back to `<project>/main`. If the main copy is switched to a feature branch and another worktree holds `main` (or `master`), the sync checks and can fast-forward that other worktree instead of stopping on the main copy's branch. This violates design decisions 8, 19, and 21. The new off-branch tests pass an explicit path and therefore do not exercise the production resolution.
- **Suggested change:** In `.yaawn/lib/yaawn-main-copy-sync.ts`, resolve the designated main-copy checkout independently of which branch any worktree currently holds, then perform the branch check on that path.

### 2. Stop when the sync command cannot start

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-refine/SKILL.md:21`
- **What is wrong:** The new first-action instructions stop only when the command prints `FAIL`. If `npx`, `tsx`, or module loading fails before the script runs, the command can exit nonzero without that prefix, leaving the agent instructed to proceed to the meter and subsequent work without a successful sync. The same wording appears in the other four step skills. This violates design decisions 3 and 20 and OWASP A10's fail-closed requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-refine/SKILL.md`, require a zero exit status before continuing and stop on any nonzero exit or failed launch, showing the available error; apply the same rule to the other step skills.

### 3. Include main-copy plan files in the dirty check

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-worktrees.ts:47`
- **What is wrong:** The changed folder-aware status check still excludes all of `.yaawn/plans`. If a tracked or untracked plan file in the main copy has local changes and upstream changes another file, the sync treats the checkout as clean and fast-forwards it. Design decision 20 and plan step 2 require a behind main copy with uncommitted changes to stop unchanged; they do not exempt this directory.
- **Suggested change:** In `.yaawn/lib/yaawn-worktrees.ts`, provide a main-copy dirty check that includes changes under `.yaawn/plans`, while preserving any exclusion needed by other callers.

### 4. Remove a partially created lock on write failure

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-copy-lock.ts:47`
- **What is wrong:** Once exclusive creation succeeds, a failed write or close returns a failure without unlinking the newly created lock. For example, a disk-full write can leave an empty lock that other steps cannot attribute to a dead holder and must wait three minutes to take over, even after the underlying error is resolved. This violates plan step 3's lock cleanup requirement and OWASP A10 resource cleanup.
- **Suggested change:** In `.yaawn/lib/yaawn-main-copy-lock.ts`, clean up the lock created by this attempt when writing or closing its descriptor fails, without removing a replacement belonging to another holder.


# Review: #163

## Verdict

blocking: 7
findings: 7

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The sync has failure and path-selection gaps that can allow a step to proceed from the wrong state or leave later steps blocked. This review covers only the files assigned to chunk 1; tests were not run.
- Chunk 2 of 2: The sync can select the wrong checkout or update a branch that no longer passes its safety check. The wrong-layout error also fails to give the planned remediation in a common configuration.

## Findings

### 1. Resolve the actual main copy before checking its branch

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-copy-sync.ts:206`
- **What is wrong:** The default path comes from `mainCopy()`, which selects any worktree on the default branch or a fallback branch before falling back to `<project>/main`. If the main copy is switched to a feature branch and another worktree holds `main` (or `master`), the sync checks and can fast-forward that other worktree instead of stopping on the main copy's branch. This violates design decisions 8, 19, and 21. The new off-branch tests pass an explicit path and therefore do not exercise the production resolution.
- **Suggested change:** In `.yaawn/lib/yaawn-main-copy-sync.ts`, resolve the designated main-copy checkout independently of which branch any worktree currently holds, then perform the branch check on that path.
- **Action:** fixed — `syncMainCopy()`/`fetchMainCopy()` resolve the main copy by its layout location (`designatedMainCopyFromPorcelain`, `<project>/main`) instead of `mainCopy()`, then check its branch; a missing main copy stops — `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, `lib/yaawn-porcelain.ts` (synced to `.yaawn/lib/`)

### 2. Stop when the sync command cannot start

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-refine/SKILL.md:21`
- **What is wrong:** The new first-action instructions stop only when the command prints `FAIL`. If `npx`, `tsx`, or module loading fails before the script runs, the command can exit nonzero without that prefix, leaving the agent instructed to proceed to the meter and subsequent work without a successful sync. The same wording appears in the other four step skills. This violates design decisions 3 and 20 and OWASP A10's fail-closed requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-refine/SKILL.md`, require a zero exit status before continuing and stop on any nonzero exit or failed launch, showing the available error; apply the same rule to the other step skills.
- **Action:** fixed — the first action goes on only on exit 0 and stops on `FAIL`, any nonzero exit, or a failed launch, showing the error output — all five step skills `packages/workflow/agents/skills/yaawn-{refine,design,document,implement,verify}/SKILL.md` and `yaawn-worktrees.md` (synced to `.yaawn/`)

### 3. Include main-copy plan files in the dirty check

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-worktrees.ts:47`
- **What is wrong:** The changed folder-aware status check still excludes all of `.yaawn/plans`. If a tracked or untracked plan file in the main copy has local changes and upstream changes another file, the sync treats the checkout as clean and fast-forwards it. Design decision 20 and plan step 2 require a behind main copy with uncommitted changes to stop unchanged; they do not exempt this directory.
- **Suggested change:** In `.yaawn/lib/yaawn-worktrees.ts`, provide a main-copy dirty check that includes changes under `.yaawn/plans`, while preserving any exclusion needed by other callers.
- **Action:** fixed — new `mainCopyUncommittedChanges()` (`git status --short --untracked-files=all`, no `.yaawn/plans` exclusion) used by the sync's fast-forward path; other callers keep the exclusion — `packages/workflow/agents/lib/yaawn-worktrees.ts`, `lib/yaawn-main-copy-sync.ts` (synced to `.yaawn/lib/`)

### 4. Remove a partially created lock on write failure

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-copy-lock.ts:47`
- **What is wrong:** Once exclusive creation succeeds, a failed write or close returns a failure without unlinking the newly created lock. For example, a disk-full write can leave an empty lock that other steps cannot attribute to a dead holder and must wait three minutes to take over, even after the underlying error is resolved. This violates plan step 3's lock cleanup requirement and OWASP A10 resource cleanup.
- **Suggested change:** In `.yaawn/lib/yaawn-main-copy-lock.ts`, clean up the lock created by this attempt when writing or closing its descriptor fails, without removing a replacement belonging to another holder.
- **Action:** fixed — on a failed or short write/close after the exclusive create, `createLock()` unlinks the lock only while the path still names the file it created (dev/ino check) — `packages/workflow/agents/lib/yaawn-main-copy-lock.ts` (synced to `.yaawn/lib/`)

### 5. Resolve the main copy independently of checked-out branches

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-copy-sync.ts:206`
- **What is wrong:** The default path comes from `mainCopy()`, which selects whichever registered worktree has a default-branch name. If `<project>/main` is switched to another branch and the default branch is checked out in an issue worktree, the sync targets that issue worktree, passes the branch check, and can fast-forward it while leaving the actual main copy untouched. A fallback branch checked out elsewhere can also be selected. This violates design decisions 8, 19, and 21.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, resolve the actual main checkout by its layout location before checking its branch, and reject an off-branch main copy instead of selecting another worktree.
- **Action:** fixed — same change as finding 1: `locateMainCopy()` resolves `<project>/main` by layout location and an off-branch main copy stops even when an issue worktree holds `main` — `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`

### 6. Recheck the branch while holding the lock

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-copy-sync.ts:208`
- **What is wrong:** The default-branch check runs before acquiring the lock. A sync can pass it, wait for another sync, and then fetch and fast-forward after the main checkout has been switched to another branch. That can update the wrong branch and violates design decisions 21 and 22 as well as OWASP A10's concurrency and fail-closed checks.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, perform the layout and branch checks inside the locked callback immediately before fetching and updating.
- **Action:** fixed — layout, location, and off-branch checks run again inside the `withMainCopyLock` callback right before the fetch (`fetchAndFastForwardChecked`) — `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`

### 7. Detect a non-bare layout before resolving its main checkout

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-main-copy-sync.ts:206`
- **What is wrong:** In a normal non-bare checkout on a feature branch, `mainCopy()` can fall back to `<checkout>/main`, which need not exist. `layoutFailure()` then reports that it could not read the layout instead of the shared bare-layout message explaining how to convert. The planned wrong-layout stop and design decision 10 require that actionable message.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, inspect the repository layout from the current valid checkout before resolving the main-copy path, and return `bareLayoutRequired` when the layout is non-bare.
- **Action:** fixed — `locateMainCopy()` reads the worktree list from the current folder first and returns `bareLayoutRequired` for a non-bare layout before resolving any main-copy path — `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`

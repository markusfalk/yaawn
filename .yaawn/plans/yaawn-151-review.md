# Review: #151

## Verdict

blocking: 8
findings: 8

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The automatic push can target the wrong branch or leave commits unpushed, and its retry failure can identify the wrong commit. The website also retains a description that the plan explicitly required updating.
- Chunk 2 of 2: The review found four blocking problems in push targeting, detecting pending commits, failure isolation, and recovery reporting.

## Findings

### 1. An upstream can redirect the push to the default branch

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-step-push.ts:168`
- **What is wrong:** The guard validates the local branch but accepts any configured upstream ref. If `yaawn/151-example` tracks `refs/heads/main` or another issue's branch, the automatic push writes that ref, while reporting that the issue branch was pushed. This violates design decisions 6 and 20 and the security boundary around the default branch.
- **Suggested change:** In `.yaawn/lib/yaawn-step-push.ts`, require the configured upstream ref to equal `refs/heads/<local issue branch>` before staging or pushing, and fail with a clear message when it differs.
- **Action:** fixed — `existingUpstream` refuses an upstream other than `refs/heads/<branch>` before staging ("upstream is not the issue branch's own"), `.yaawn/lib/yaawn-step-push.ts` (synced from the package copy)

### 2. Waiting commits are checked against all remote-tracking branches

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-step-push.ts:329`
- **What is wrong:** `rev-list HEAD --not --remotes=<remote>` treats a commit as already pushed when it is reachable from any branch on that remote, even if the issue branch does not contain it or does not exist. For example, a clean new issue branch based on a commit already on another remote branch returns `nothing to push` without creating the issue branch. Likewise, a waiting commit shared with another branch is never sent to the issue's upstream. This violates plan step 5 and design decisions 7 and 10.
- **Suggested change:** In `.yaawn/lib/yaawn-step-push.ts`, compare HEAD with the actual target branch, handling a missing first-push target separately, instead of excluding every remote-tracking ref.
- **Action:** fixed — waiting commits are counted against the branch's own tracking ref, or the remote's default-branch tracking refs when it has none yet, `.yaawn/lib/yaawn-step-push.ts` (synced from the package copy)

### 3. A failed retry reports the pre-rebase commit as the kept commit

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-step-push.ts:365`
- **What is wrong:** The SHA is captured before pushing. If the first push is rejected, the rebase succeeds, and the retry fails, rebase has rewritten HEAD, but the failure line identifies the old commit as the one kept locally. This violates plan step 3 and design decision 9, and gives the developer an incorrect recovery reference.
- **Suggested change:** In `.yaawn/lib/yaawn-step-push.ts`, obtain the current short HEAD after the failed push or retry and report that SHA in the failure line.
- **Action:** fixed — the failure line names the issue branch's short SHA resolved after the failure (fallback: pre-push SHA), `.yaawn/lib/yaawn-step-push.ts` (synced from the package copy)

### 4. The website still describes every metrics commit as metrics-only

- **Severity:** blocking
- **Location:** `index.html:1853`
- **What is wrong:** The new description says green steps commit all changes, but the metrics passage at line 2604 still says each step makes a metrics-only commit and pushes only when an upstream exists. Plan step 11 explicitly requires updating that passage, and its old description contradicts the new behavior and first-push handling.
- **Suggested change:** In `index.html`, update the metrics passage to distinguish green steps that commit all work and establish an upstream from failed steps that commit only metrics.
- **Action:** unresolved — not applied — the passage at `index.html:2604` is the released v0.12.0 changelog entry and true for that release; the current behaviour is already described at `index.html:1045`, `:1387` and `:1854`, and /publish adds the new changelog entry

### 5. An upstream can redirect the push to the default branch

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-step-push.ts:168`
- **What is wrong:** The guard validates the local branch name, but `existingUpstream` accepts any configured remote branch. If `yaawn/151-example` tracks `origin/main`, the helper pushes `HEAD` to `main` and reports that it pushed the issue branch. This violates design decisions 6 and 20 and bypasses the default-branch safety guard.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-step-push.ts`, require the upstream ref to equal `refs/heads/<local issue branch>` before staging or pushing, and reject mismatches.
- **Action:** fixed — upstream must equal `refs/heads/<branch>`, else fail closed before staging, `packages/workflow/agents/lib/yaawn-step-push.ts`

### 6. Pending commits can be mistaken for already pushed work

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-step-push.ts:329`
- **What is wrong:** The pending check excludes commits reachable from every remote-tracking branch, rather than the target branch. A local commit already present on another remote branch but absent from the issue's upstream is treated as not waiting, so a clean worktree returns `nothing to push` and leaves the issue branch behind. This violates design decision 10 and can make verify proceed on an outdated branch.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-step-push.ts`, compare HEAD against the selected target branch's remote state, handling an absent upstream separately, instead of excluding all remote-tracking branches.
- **Action:** fixed — `hasWaitingCommits` compares HEAD with the target branch's tracking ref (default-branch refs on a first push), `packages/workflow/agents/lib/yaawn-step-push.ts`

### 7. Failed steps can push their previously committed work

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:707`
- **What is wrong:** The failed path calls the existing metrics helper, which pushes the entire current HEAD after committing the metrics. If an agent made a local commit during the step, a now-permitted action, that failed step's code is pushed with the metrics. The same issue affects failed and stopped lanes through `commitLaneMetrics`. This violates design decision 5's requirement that a failed step push only metrics.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, prevent the failed-step metrics push from publishing pending non-metrics commits; retain the metrics locally and report the reason when isolation is not possible.
- **Action:** fixed — new `commitFailedStepMetrics` pushes the metrics only when every unpushed commit touches the metrics folder alone, else keeps them local with a warning; used by `step-usage.ts` and `parallel.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.ts`

### 8. A failed retry reports the pre-rebase commit SHA

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-step-push.ts:365`
- **What is wrong:** The SHA is captured before `pushCommits`, but a successful rebase followed by a rejected retry rewrites HEAD. The failure message then says the old commit is kept locally even though the branch points to the rebased commit. This violates design decision 9 and gives the developer the wrong recovery reference.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-step-push.ts`, resolve the current HEAD after the failed push or retry and report that SHA as the commit kept locally.
- **Action:** fixed — kept-commit SHA resolved from `refs/heads/<branch>` after the failed push or retry, `packages/workflow/agents/lib/yaawn-step-push.ts`

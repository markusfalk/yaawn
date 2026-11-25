# Review: #151 — chunk 1 of 2

## Verdict

blocking: 4
findings: 4

The automatic push can target the wrong branch or leave commits unpushed, and its retry failure can identify the wrong commit. The website also retains a description that the plan explicitly required updating.

## Findings

### 1. An upstream can redirect the push to the default branch

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-step-push.ts:168`
- **What is wrong:** The guard validates the local branch but accepts any configured upstream ref. If `yaawn/151-example` tracks `refs/heads/main` or another issue's branch, the automatic push writes that ref, while reporting that the issue branch was pushed. This violates design decisions 6 and 20 and the security boundary around the default branch.
- **Suggested change:** In `.yaawn/lib/yaawn-step-push.ts`, require the configured upstream ref to equal `refs/heads/<local issue branch>` before staging or pushing, and fail with a clear message when it differs.

### 2. Waiting commits are checked against all remote-tracking branches

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-step-push.ts:329`
- **What is wrong:** `rev-list HEAD --not --remotes=<remote>` treats a commit as already pushed when it is reachable from any branch on that remote, even if the issue branch does not contain it or does not exist. For example, a clean new issue branch based on a commit already on another remote branch returns `nothing to push` without creating the issue branch. Likewise, a waiting commit shared with another branch is never sent to the issue's upstream. This violates plan step 5 and design decisions 7 and 10.
- **Suggested change:** In `.yaawn/lib/yaawn-step-push.ts`, compare HEAD with the actual target branch, handling a missing first-push target separately, instead of excluding every remote-tracking ref.

### 3. A failed retry reports the pre-rebase commit as the kept commit

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-step-push.ts:365`
- **What is wrong:** The SHA is captured before pushing. If the first push is rejected, the rebase succeeds, and the retry fails, rebase has rewritten HEAD, but the failure line identifies the old commit as the one kept locally. This violates plan step 3 and design decision 9, and gives the developer an incorrect recovery reference.
- **Suggested change:** In `.yaawn/lib/yaawn-step-push.ts`, obtain the current short HEAD after the failed push or retry and report that SHA in the failure line.

### 4. The website still describes every metrics commit as metrics-only

- **Severity:** blocking
- **Location:** `index.html:1853`
- **What is wrong:** The new description says green steps commit all changes, but the metrics passage at line 2604 still says each step makes a metrics-only commit and pushes only when an upstream exists. Plan step 11 explicitly requires updating that passage, and its old description contradicts the new behavior and first-push handling.
- **Suggested change:** In `index.html`, update the metrics passage to distinguish green steps that commit all work and establish an upstream from failed steps that commit only metrics.

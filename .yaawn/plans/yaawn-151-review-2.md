# Review: #151 — chunk 2 of 2

## Verdict

blocking: 4
findings: 4

The review found four blocking problems in push targeting, detecting pending commits, failure isolation, and recovery reporting.

## Findings

### 1. An upstream can redirect the push to the default branch

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-step-push.ts:168`
- **What is wrong:** The guard validates the local branch name, but `existingUpstream` accepts any configured remote branch. If `yaawn/151-example` tracks `origin/main`, the helper pushes `HEAD` to `main` and reports that it pushed the issue branch. This violates design decisions 6 and 20 and bypasses the default-branch safety guard.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-step-push.ts`, require the upstream ref to equal `refs/heads/<local issue branch>` before staging or pushing, and reject mismatches.

### 2. Pending commits can be mistaken for already pushed work

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-step-push.ts:329`
- **What is wrong:** The pending check excludes commits reachable from every remote-tracking branch, rather than the target branch. A local commit already present on another remote branch but absent from the issue's upstream is treated as not waiting, so a clean worktree returns `nothing to push` and leaves the issue branch behind. This violates design decision 10 and can make verify proceed on an outdated branch.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-step-push.ts`, compare HEAD against the selected target branch's remote state, handling an absent upstream separately, instead of excluding all remote-tracking branches.

### 3. Failed steps can push their previously committed work

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:707`
- **What is wrong:** The failed path calls the existing metrics helper, which pushes the entire current HEAD after committing the metrics. If an agent made a local commit during the step, a now-permitted action, that failed step's code is pushed with the metrics. The same issue affects failed and stopped lanes through `commitLaneMetrics`. This violates design decision 5's requirement that a failed step push only metrics.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.ts`, prevent the failed-step metrics push from publishing pending non-metrics commits; retain the metrics locally and report the reason when isolation is not possible.

### 4. A failed retry reports the pre-rebase commit SHA

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-step-push.ts:365`
- **What is wrong:** The SHA is captured before `pushCommits`, but a successful rebase followed by a rejected retry rewrites HEAD. The failure message then says the old commit is kept locally even though the branch points to the rebased commit. This violates design decision 9 and gives the developer the wrong recovery reference.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-step-push.ts`, resolve the current HEAD after the failed push or retry and report that SHA as the commit kept locally.

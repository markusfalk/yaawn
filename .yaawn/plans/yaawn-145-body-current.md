## Summary

When a workflow step's finish run records an outcome line (for example the pull-request outcome at the verify finish) in the issue's run log inside the issue worktree, the automatic commit of metrics does not commit or push that line. The developer is asked to commit and push the line by hand, and the worktree-removal offer stays blocked until the line is on the issue branch.

## Steps to reproduce

1. Start from an issue that has its own worktree and branch, a finished implementation, and a passing verification — issue #142 on branch yaawn/142 is the concrete example.
2. Make sure the project's setup has pull-request creation at the verify finish enabled.
3. Run the verify step's finish for the issue; the run opens the pull request (or finds the already open one) and appends one outcome line for it to the issue's run log in the worktree.
4. Check the worktree's git state for the run log.

## What is the current behavior?

The outcome line sits uncommitted and unpushed in the worktree's run log. The finish run prints a message asking the developer to commit and push that one line by hand, and the worktree-removal offer says the worktree stays until the line is on the branch.

## What is the expected behavior?

Once a step's finish records an outcome line in the issue's run log, the line is committed and pushed to the issue branch automatically, so the same finish run offers the worktree removal without any manual commit or push. If the automatic commit or push cannot happen, the finish run still completes and prints one clear warning that the outcome line was not committed and pushed, and the worktree-removal offer stays blocked until the line is on the branch. This holds for every outcome line recorded in the issue worktree — pull request, deploy, value-class, and issue-lifecycle — not only the pull-request one.

## Relevant logs and/or screenshots

PR #143 is open (https://github.com/markusfalk/yaawn/pull/143). The finish run appended one `pr` outcome line to .yaawn/metrics/runs/yaawn-142.jsonl in the worktree — please commit and push that one line to yaawn/142, then confirm and I re-run `verify.ts finish 142` to be offered the worktree removal.

## Environment

- System: GitHub repository markusfalk/yaawn, branch yaawn/142 (issue #142, pull request #143 — open when the outcome line was recorded, merged since)
- App-Version:
- OS:
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | On which runs does the uncommitted outcome line appear — only the run that first records it, or every finish run? | Developer | |
| 2 | Where should the automatic commit and push of outcome lines hook into the finish flow, and why does the current metrics auto-commit miss them? | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Summary | One problem: outcome lines recorded at a step's finish are not auto-committed and pushed | The auto-commit was intended to cover them; the observed gap is exactly the outcome line. |
| 2 | Steps to reproduce | Start from an issue with its own worktree and branch, passing verification, pull-request creation at finish enabled, no outcome line recorded yet; end at checking the worktree's git state | That is exactly the state issue #142 was in when the bug appeared. |
| 3 | Current behavior | Outcome line uncommitted and unpushed, manual commit-and-push message, worktree-removal offer blocked | Exactly what the developer observed after the finish run. |
| 4 | Expected behavior | Outcome line committed and pushed automatically; the same finish run offers the worktree removal; one clear warning and a still-blocked offer when the push cannot happen; all outcome kinds covered | The developer's confirmed expectation for the auto-commit's intended behavior. |
| 5 | Environment | Repository markusfalk/yaawn, branch yaawn/142, issue #142, pull request #143 | The details selected as known; the other bullets are left empty. |
| 6 | Rollout flag | flag: no | The fix only changes when metrics lines are committed and pushed — there is no runtime behavior to switch off, so it ships directly and a rollback is a revert. |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

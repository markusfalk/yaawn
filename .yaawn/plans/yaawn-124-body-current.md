## Summary

When `/yaawn-implement-plan` reviews an issue's changes, the review reports the issue's run-metrics log as an unplanned, out-of-scope change and raises a blocking finding, failing the run — even though that log is intended workflow output that is meant to be committed with the issue's branch.

## Steps to reproduce

1. Prepare and plan any work item so it gets an issue number and a saved plan.
2. Run `/yaawn-implement-plan` for that issue in its issue worktree.
3. Let the implementation finish so the review stage runs over the changed files.
4. Read the review report for the issue.

## What is the current behavior?

Every implement run that includes a review produces a blocking finding that the issue's run-metrics log is outside the plan scope and must be removed from the issue's change set. The suggested action stays unresolved, and the run fails because of it.

## What is the expected behavior?

The review ignores the metrics run logs entirely: the review report contains no finding about them — blocking or not — and the run is not failed because of them. Scope: all metrics run logs, not just one issue's file.

## Relevant logs and/or screenshots

Review output from an affected run, verbatim:

```
During implementation this will never be part of the plan: 

Blocking review finding:

1. Unplanned metrics run artifact included in the chunk

• Severity: blocking
• Location: .yaawn/metrics/runs/yaawn-122.jsonl:1
• What is wrong: This file change is outside the issue plan scope (.yaawn/plans/yaawn-122-llm-plan.md does not include .yaawn/metrics/runs/yaawn-122.jsonl in its files/steps). It is a transient run artifact rather than implementation code/docs for the fix, so it violates the plan axis rule to flag out-of-scope changes.
• Suggested change: In .yaawn/metrics/runs/yaawn-122.jsonl, remove this file from the #122 change set (do not include it in the issue's implementation diff) so the chunk contains only planned code/test/docs changes.
• Action: unresolved — not applied — the file is the issue's per-run metrics log, which the metrics README says is written in the issue's worktree and committed with the issue's branch; it is intended workflow output, and deleting it would destroy the run's metrics
```

## Environment

- System: yaawn workflow repository, run in an issue worktree; observed on all coding agents (Vibe, Copilot, Claude)
- App-Version: current main (fee010f)
- OS: platform-independent (observed on macOS)
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | By what mechanism does the review come to ignore the metrics run logs? | /yaawn-grill-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Subject is one problem | Review stage's blocking finding on the run-metrics log only | Other stages are unaffected; one problem per issue |
| 2   | Log in the change set is intended | Run-metrics logs are intended workflow output committed with the issue's branch | Metrics documentation; confirmed in grilling |
| 3   | Expected behavior | Review ignores the metrics run logs — no finding, run not failed; scope: all metrics run logs | User-approved in grilling |
| 4   | Impact | Blocking finding fails the target on every implement run that includes a review | Reproduces on every review run, all agents, platform-independent |
| 5   | Why now | Every review run fails on it | Confirmed in grilling |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-save-plan. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

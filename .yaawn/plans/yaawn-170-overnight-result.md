--- summary

#170 done
# Summary: #170 — Every workflow step brings the issue's worktree up to date with the latest main first

Every workflow step now first brings the issue's work up to date with the latest main, so no step works on old code and nobody has to merge main by hand; when main's changes clash with the issue's own work, a helper session settles the clash and the step reports how each clashing file was settled.

## Stages

| Stage     | State                                          |
| --------- | ---------------------------------------------- |
| implement | passed                                         |
| summarize | passed                                         |
| review    | passed — 13 finding(s), 13 blocking; all fixed |
| fix       | passed — all fixed                             |
| verify    | passed — 5/5 commands passed                   |

- Also repaired outside this issue: .yaawn/skills/yaawn-implement/scripts/lane-metric.test.ts, packages/workflow/agents/skills/yaawn-implement/scripts/lane-metric.test.ts
- Also repaired outside this issue: .yaawn/lib/yaawn-git.ts, packages/workflow/agents/lib/yaawn-git.ts

run result: all 1 targets done

step-push: pushed implement for #170 to yaawn/170-every-workflow-step-brings-the-issue-s-w

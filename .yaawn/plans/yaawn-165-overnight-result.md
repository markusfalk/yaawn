--- summary

#165 done
# Summary: #165 — Metrics report shows why overnight lanes failed

Each failed overnight lane now records why it failed and in which stage, so the metrics report can show which causes and which coding agents fail most often.

## Stages

| Stage     | State                                        |
| --------- | -------------------------------------------- |
| implement | passed                                       |
| summarize | passed                                       |
| review    | passed — 9 finding(s), 7 blocking; all fixed |
| fix       | passed — all fixed                           |
| verify    | passed — 5/5 commands passed                 |

- Also repaired outside this issue: updated two pre-existing CLI test expectations (run-metrics-limit.test.ts, metrics/index.test.ts) that predate the new failure-cause output (cause row in the statisti
- Also repaired outside this issue: packages/workflow/cli/src/cli/run-metrics-limit.test.ts, packages/workflow/cli/src/metrics/index.test.ts

run result: all 1 targets done

step-push: pushed implement for #165 to yaawn/165-metrics-report-shows-why-overnight-lanes

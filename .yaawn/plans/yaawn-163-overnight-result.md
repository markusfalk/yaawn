--- summary

#163 done
# Summary: #163 — Start every workflow step from the latest main branch

Every workflow step now first brings your main copy up to date with the shared main branch, stays quiet when that works, and stops with a clear reason when it cannot update safely.

## Stages

| Stage     | State                                        |
| --------- | -------------------------------------------- |
| implement | passed                                       |
| summarize | passed                                       |
| review    | passed — 7 finding(s), 7 blocking; all fixed |
| fix       | passed — all fixed                           |
| verify    | passed — 5/5 commands passed                 |

run result: all 1 targets done

step-push: pushed implement for #163 to yaawn/163-start-every-workflow-step-from-the-lates

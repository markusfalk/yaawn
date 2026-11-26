--- summary

#155 done
# Summary: #155 — Keep the work-item types in one list and test every other mention against it

Each kind of work item (story, refactor, spike, bug report, prototype, other change) is now written in one shared list, and a check fails whenever a guide, template or README names a kind differently from that list, so a stale or missing kind no longer slips through unnoticed; users see no change.

## Stages

| Stage     | State                                        |
| --------- | -------------------------------------------- |
| implement | passed                                       |
| summarize | passed                                       |
| review    | passed — 5 finding(s), 5 blocking; all fixed |
| fix       | passed — all fixed                           |
| verify    | passed — 5/5 commands passed                 |

run result: all 1 targets done

step-push: pushed implement for #155 to yaawn/155-keep-the-work-item-types-in-one-list-and

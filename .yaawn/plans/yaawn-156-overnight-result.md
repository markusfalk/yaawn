--- summary

#156 done
# Summary: #156 — Rework state labels to name the next pipeline step

Every issue now carries exactly one label that names the step it waits for next, such as "Yaawn: To Be Implemented"; the label moves forward as each step finishes and moves back when work returns.

## Stages

| Stage     | State                            |
| --------- | -------------------------------- |
| implement | not run — already done at launch |
| summarize | not run — already done at launch |
| review    | not run — already done at launch |
| fix       | not run — already done at launch |
| verify    | passed — 5/5 commands passed     |

run result: all 1 targets done

step-push: pushed implement for #156 to yaawn/156-rework-state-labels-to-name-the-next-pip (5c17aee)

--- summary

#175 done
# Summary: #175 — Setup wizard groups its steps and says which answers stay on the Developer's machine

The setup now fills the whole terminal screen and walks the Developer through three named groups of steps — Coding agents, Team content, Overnight run — saying for each group whether its answers are shared with the team or stay on their own machine, so they always know how far along they are and what gets committed.

## Stages

| Stage     | State                                         |
| --------- | --------------------------------------------- |
| implement | passed                                        |
| summarize | passed                                        |
| review    | passed — 42 finding(s), 3 blocking; all fixed |
| fix       | passed — all fixed                            |
| verify    | passed — 5/5 commands passed                  |

## Review perspectives

| Perspective                  | Cycle 1                                          |
| ---------------------------- | ------------------------------------------------ |
| Correctness & robustness     | 4 findings (2 blocking); 4 applied, 0 rejected   |
| Security & privacy           | 1 finding (0 blocking); 1 applied, 0 rejected    |
| API & contract design        | 6 findings (0 blocking); 6 applied, 0 rejected   |
| Performance & scalability    | 1 finding (0 blocking); 1 applied, 0 rejected    |
| Accessibility                | 9 findings (1 blocking); 9 applied, 0 rejected   |
| Maintainability & clean code | 22 findings (0 blocking); 22 applied, 0 rejected |

Review ended: at the configured number (1 of 1 cycle(s) run)
Reviewed in 2 or 3 parts plus a whole-change pass

- Also repaired outside this issue: packages/workflow/cli/src/display/sanitize.test.ts, packages/workflow/cli/src/display/sanitize.ts, packages/workflow/cli/src/wizard/screen-prompts.test.ts

run result: all 1 targets done

step-push: pushed implement for #175 to yaawn/175-setup-wizard-groups-its-steps-and-says-w

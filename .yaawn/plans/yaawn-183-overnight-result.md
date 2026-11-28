--- summary

#183 done
# Summary: #183 — Run summary always shows agent, timing, and tokens per stage and perspective; drop --debug

Every run that ends done or failed now always shows, in its result summary, which agent ran each stage and each review perspective, when it ran, and how many tokens it used — no flag needed — while the `--debug` option is gone from the launch options (old scripts that still pass it keep working, silently ignored) and stopped runs stay minimal.

## Stages

| Stage     | State                                         |
| --------- | --------------------------------------------- |
| implement | passed                                        |
| summarize | passed                                        |
| review    | passed — 22 finding(s), 0 blocking; all fixed |
| fix       | passed — all fixed                            |
| verify    | passed — 5/5 commands passed                  |

## Review perspectives

| Perspective                  | Cycle 1                                          |
| ---------------------------- | ------------------------------------------------ |
| Correctness & robustness     | 2 findings (0 blocking); 2 applied, 0 rejected   |
| Security & privacy           | no findings                                      |
| API & contract design        | 1 finding (0 blocking); 1 applied, 0 rejected    |
| Performance & scalability    | no findings                                      |
| Accessibility                | 5 findings (0 blocking); 5 applied, 0 rejected   |
| Maintainability & clean code | 14 findings (0 blocking); 14 applied, 0 rejected |

Review ended: at the configured number (1 of 1 cycle(s) run)
Reviewed in 2 parts plus a whole-change pass

- Also repaired outside this issue: packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts

run result: all 1 targets done

step-push: pushed implement for #183 to yaawn/183-run-summary-always-shows-agent-timing-an

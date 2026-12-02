--- summary

#190 done
# Summary: #190 — Conventional-commit titles and type labels on pipeline pull requests

Pull requests the pipeline opens now get a title that says what kind of change it is and which areas it touches, plus the issue's type label, so they are easy to sort at a glance; branch and worktree names stay the same.

## Stages

| Stage      | State                                        | Agent         | Time                                 | Tokens                                    |
| ---------- | -------------------------------------------- | ------------- | ------------------------------------ | ----------------------------------------- |
| implement  | passed                                       | claude        | 08:19:12 → 08:24:04 (4m 51s summed)  | 4M input (3.8M cached), 30.1K output      |
| summarize  | passed                                       | claude        | 08:24:08 → 08:24:21 (12s summed)     | 150.6K input (100.3K cached), 2.5K output |
| review     | passed — 3 finding(s), 2 blocking; all fixed | codex         | 08:24:24 → 08:40:29 (14m 19s summed) | 1.1M input (913.8K cached), 8.4K output   |
| fix        | passed — all fixed                           | claude        | 08:25:26 → 08:42:04 (3m 13s summed)  | 1.7M input (1.5M cached), 21.3K output    |
| verify     | passed — 5/5 commands passed                 | claude        | 08:42:24 → 08:54:35 (6m 31s summed)  | 633.5K input (542.3K cached), 3K output   |
| lane total | —                                            | claude, codex | 08:19:12 → 08:54:35 (29m 6s summed)  | 7.6M input (6.8M cached), 65.3K output    |

## Review perspectives

| Perspective                  | Cycle 1                                        | Agent         | Time                                | Tokens                                     |
| ---------------------------- | ---------------------------------------------- | ------------- | ----------------------------------- | ------------------------------------------ |
| Correctness & robustness     | 2 findings (2 blocking); 2 applied, 0 rejected | codex, claude | 08:24:24 → 08:27:05 (2m 38s summed) | 1.1M input (909.7K cached), 12.3K output   |
| Security & privacy           | no findings                                    | codex         | 08:27:06 → 08:27:59 (53s summed)    | 197.3K input (148.4K cached), 1.2K output  |
| API & contract design        | no findings                                    | codex         | 08:28:00 → 08:35:07 (7m 7s summed)  | 130.1K input (114.6K cached), 853 output   |
| Performance & scalability    | no findings                                    | codex         | 08:35:08 → 08:37:39 (2m 30s summed) | 266K input (237.7K cached), 2.1K output    |
| Accessibility                | no findings                                    | codex         | 08:37:39 → 08:38:51 (1m 11s summed) | 134.4K input (117.6K cached), 901 output   |
| Maintainability & clean code | 1 finding (0 blocking); 1 applied, 0 rejected  | codex, claude | 08:38:51 → 08:42:04 (3m 12s summed) | 993.9K input (847.3K cached), 12.3K output |

Review ended: at the configured number (1 of 1 cycle(s) run)

run result: all 1 targets done

step-push: pushed implement for #190 to yaawn/190-conventional-commit-titles-and-type-labe

--- summary

#203 done
# Summary: #203 — Workflow steps lose an issue's worktree after the issue is renamed

After an issue is renamed, every step now finds the issue's existing work by its number, so it keeps using the old branch and folder instead of starting an empty copy or stopping; if two copies exist, the step stops and names both.

## Stages

| Stage      | State                                        | Agent         | Time                                 | Tokens                                    |
| ---------- | -------------------------------------------- | ------------- | ------------------------------------ | ----------------------------------------- |
| implement  | passed                                       | claude        | 14:17:46 → 14:42:25 (24m 33s summed) | 21.8M input (20.8M cached), 161.2K output |
| summarize  | passed                                       | claude        | 14:42:30 → 14:42:40 (10s summed)     | 221.7K input (127.3K cached), 2K output   |
| review     | passed — 9 finding(s), 7 blocking; all fixed | codex         | 14:42:45 → 15:19:42 (19m 34s summed) | 6.7M input (5.7M cached), 39.9K output    |
| fix        | passed — all fixed                           | claude        | 14:46:46 → 15:28:27 (25m 51s summed) | 20M input (18.9M cached), 174.2K output   |
| verify     | passed — 5/5 commands passed                 | claude        | 15:36:14 → 15:53:03 (9m 4s summed)   | 1.2M input (1.1M cached), 5.1K output     |
| lane total | —                                            | claude, codex | 14:17:46 → 15:53:03 (1h 19m summed)  | 49.8M input (46.6M cached), 382.5K output |

## Review perspectives

| Perspective                  | Cycle 1                                        | Agent         | Time                                 | Tokens                                    |
| ---------------------------- | ---------------------------------------------- | ------------- | ------------------------------------ | ----------------------------------------- |
| Correctness & robustness     | 5 findings (5 blocking); 5 applied, 0 rejected | codex, claude | 14:42:45 → 15:00:50 (18m 2s summed)  | 11.8M input (11.1M cached), 104.9K output |
| Security & privacy           | no findings                                    | codex         | 15:00:51 → 15:04:13 (3m 20s summed)  | 1.1M input (931.5K cached), 6.6K output   |
| API & contract design        | 1 finding (0 blocking); 1 applied, 0 rejected  | codex, claude | 15:04:14 → 15:07:55 (3m 39s summed)  | 1.5M input (1.3M cached), 9.2K output     |
| Performance & scalability    | 1 finding (0 blocking); 1 applied, 0 rejected  | codex, claude | 15:07:56 → 15:13:32 (5m 34s summed)  | 3.2M input (2.8M cached), 22.1K output    |
| Accessibility                | no findings                                    | codex         | 15:13:33 → 15:16:14 (2m 39s summed)  | 913.3K input (781.2K cached), 5.4K output |
| Maintainability & clean code | 2 findings (2 blocking); 2 applied, 0 rejected | codex, claude | 15:16:15 → 15:28:27 (12m 10s summed) | 8.1M input (7.6M cached), 65.9K output    |

Review ended: at the configured number (1 of 1 cycle(s) run)
Reviewed in 3 parts plus a whole-change pass

- Also repaired outside this issue: scripts/sync-self.mjs now ignores a payload node_modules/ (a stray, gitignored vitest cache), which broke the .gitattributes test in scripts/sync-self.test.ts and wou

run result: all 1 targets done

step-push: pushed implement for #203 to yaawn/203-workflow-steps-lose-an-issue-s-worktree

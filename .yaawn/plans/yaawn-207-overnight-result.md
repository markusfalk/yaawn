--- summary

#207 done
# Summary: #207 — Overnight runs change installed yaawn files that the next update overwrites

Overnight runs no longer edit yaawn's own built-in files, because the next yaawn update would overwrite that edit and hide the real bug; a problem caused by one of those files is now reported as a yaawn bug, and only its own target stops while the other targets keep running.

## Stages

| Stage      | State                                        | Agent         | Time                                 | Tokens processed           | Peak context (limit 120K)                                        |
| ---------- | -------------------------------------------- | ------------- | ------------------------------------ | -------------------------- | ---------------------------------------------------------------- |
| implement  | passed                                       | claude        | 10:46:34 → 11:25:51 (39m 12s summed) | 22.3M input, 141.9K output | highest: overnight-session-6 163.5K (136% of limit) · over limit |
| summarize  | passed                                       | claude        | 11:25:55 → 11:26:09 (14s summed)     | 237.3K input, 2.4K output  | highest: summarize 94.5K (79% of limit)                          |
| review     | passed — 7 finding(s), 6 blocking; all fixed | codex         | 11:26:14 → 11:55:10 (15m 12s summed) | 4.9M input, 33.9K output   | per perspective below                                            |
| fix        | passed — all fixed                           | claude        | 11:29:15 → 11:57:45 (16m 4s summed)  | 11M input, 93.8K output    | per perspective below                                            |
| verify     | passed — 5/5 commands passed                 | claude        | 12:10:27 → 12:46:09 (23m 30s summed) | 1.4M input, 7.4K output    | highest: verify-fix-1 90.7K (76% of limit)                       |
| lane total | —                                            | claude, codex | 10:46:34 → 12:46:09 (1h 34m summed)  | 39.9M input, 279.4K output | highest: overnight-session-6 163.5K (136% of limit) · over limit |

Peak context per session:
- implement: overnight-session-6 163.5K (136% of limit) · over limit
- implement: overnight-session-5 162.1K (135% of limit) · over limit
- implement: overnight-session-1 142.5K (119% of limit) · over limit
- implement: overnight-session-4 134.8K (112% of limit) · over limit
- implement: overnight-session-9 117.5K (98% of limit) · near limit
- implement: overnight-session-2 113.3K (94% of limit) · near limit
- implement: overnight-session-3 105.8K (88% of limit)
- implement: overnight-session-7 103.2K (86% of limit)
- implement: overnight-session-8 95.3K (79% of limit)
- summarize: summarize 94.5K (79% of limit)
- verify: verify-fix-1 90.7K (76% of limit)
- verify: verify-repair-review 80.1K (67% of limit)

## Review perspectives

| Perspective                  | Cycle 1                                        | Agent         | Time                                | Tokens processed          | Peak context (limit 120K)                                                |
| ---------------------------- | ---------------------------------------------- | ------------- | ----------------------------------- | ------------------------- | ------------------------------------------------------------------------ |
| Correctness & robustness     | 3 findings (3 blocking); 3 applied, 0 rejected | codex, claude | 11:26:14 → 11:37:22 (11m 6s summed) | 5.5M input, 48.3K output  | highest: fix-correctness-c1-blocking 121.9K (102% of limit) · over limit |
| Security & privacy           | 1 finding (1 blocking); 1 applied, 0 rejected  | codex, claude | 11:37:23 → 11:43:51 (6m 26s summed) | 2.6M input, 31.6K output  | highest: fix-security-c1-blocking 111K (93% of limit) · near limit       |
| API & contract design        | no findings                                    | codex         | 11:43:51 → 11:45:59 (2m 6s summed)  | 694.9K input, 4.5K output | highest: review-api-c1-1 52.6K (44% of limit)                            |
| Performance & scalability    | 1 finding (1 blocking); 1 applied, 0 rejected  | codex, claude | 11:46:00 → 11:50:03 (4m 1s summed)  | 2.8M input, 15.4K output  | highest: fix-performance-c1-blocking 112.5K (94% of limit) · near limit  |
| Accessibility                | no findings                                    | codex         | 11:50:03 → 11:52:17 (2m 12s summed) | 622.3K input, 4.8K output | highest: review-accessibility-c1-1 61.1K (51% of limit)                  |
| Maintainability & clean code | 2 findings (1 blocking); 2 applied, 0 rejected | codex, claude | 11:52:18 → 11:57:45 (5m 25s summed) | 3.7M input, 23.1K output  | highest: fix-maintainability-c1-blocking 99.1K (83% of limit)            |

Peak context per session:
- Correctness & robustness: fix-correctness-c1-blocking 121.9K (102% of limit) · over limit
- Correctness & robustness: review-correctness-c1-1 75.3K (63% of limit)
- Correctness & robustness: review-correctness-c1-2 46.8K (39% of limit)
- Correctness & robustness: review-correctness-c1-whole 42.4K (35% of limit)
- Security & privacy: fix-security-c1-blocking 111K (93% of limit) · near limit
- Security & privacy: review-security-c1-1 68.2K (57% of limit)
- Security & privacy: review-security-c1-2 49.9K (42% of limit)
- Security & privacy: review-security-c1-whole 40.3K (34% of limit)
- API & contract design: review-api-c1-1 52.6K (44% of limit)
- API & contract design: review-api-c1-2 44.5K (37% of limit)
- API & contract design: review-api-c1-whole 34.3K (29% of limit)
- Performance & scalability: fix-performance-c1-blocking 112.5K (94% of limit) · near limit
- Performance & scalability: review-performance-c1-1 61.5K (51% of limit)
- Performance & scalability: review-performance-c1-2 47.4K (39% of limit)
- Performance & scalability: review-performance-c1-whole 29.4K (24% of limit)
- Accessibility: review-accessibility-c1-1 61.1K (51% of limit)
- Accessibility: review-accessibility-c1-2 48.7K (41% of limit)
- Accessibility: review-accessibility-c1-whole 27.4K (23% of limit)
- Maintainability & clean code: fix-maintainability-c1-blocking 99.1K (83% of limit)
- Maintainability & clean code: fix-maintainability-c1-non-blocking 90.4K (75% of limit)
- Maintainability & clean code: review-maintainability-c1-1 74.4K (62% of limit)
- Maintainability & clean code: review-maintainability-c1-2 52.5K (44% of limit)
- Maintainability & clean code: review-maintainability-c1-whole 33.4K (28% of limit)

Review ended: at the configured number (1 of 1 cycle(s) run)
Reviewed in 2 parts plus a whole-change pass

- Also repaired outside this issue: packages/workflow/cli/src/sync/payload.test.ts

run result: all 1 targets done

step-push: pushed implement for #207 to yaawn/207-overnight-runs-change-installed-yaawn-fi

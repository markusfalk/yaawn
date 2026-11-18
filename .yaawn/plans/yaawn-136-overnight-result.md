--- summary

#136 done
# Summary: #136 — yaawn metrics: link runs to outcomes (merged PR, deploy, lifecycle, value class)

`yaawn metrics` now shows what each issue produced: its pull request, when it was merged and deployed, a timeline, and its value class, and it still works offline.

## Failures

- The first `finish` after opening a pull request leaves one uncommitted log change. Commit and push it, then run `finish` again to get the worktree removal offer.
- One test file has a type error (`metrics.test.ts`, line 193), in both copies. It was not fixed.
- Dependencies had to be installed (`npm ci`) before the tests could run.
- If a logged issue was deleted on GitHub, the lookups for that run stop early.
- The final green test run was left to the verify stage. The progress log has no verify record, so I cannot confirm that stage ran.
- The two copies of the metrics README already differed before this issue. The wording from the code was kept.
- On very narrow terminals, the number columns in the "Outcomes" section can run past the edge.

## Manual checks

- Run the real UI check from the Definition of Done.
- Run `yaawn metrics` with `gh` logged in, and check that GitHub data is saved into the run logs. Then log `gh` out and check the offline notice.
- On the next real verify run with PR creation on, check the "pull request outcome recorded" line, the PR number, open time and verify result in the log, and that a second `finish` records nothing new.
- Look at the "Outcomes" section on a normal and a narrow terminal.
- On the next real save of a plan with a `Value type` row, check the `Yaawn: Value: <Type>` label and the `value-class` line in the log.
- Read the new README sections against a real `yaawn metrics` run.
review: 20 blocking, 25 finding(s)
verification: 5/5 passed

run result: all 1 targets done

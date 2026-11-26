#### What changes

Today a lane stops at the first problem it cannot pass. Verify gets at most 3 fix sessions, the other stages fail at once, and a usage limit longer than 5 hours ends the lane. After this change, every stage — implement, review, fix, and verify — runs inside one shared **repair loop**: code that tries the stage, works out why a try failed, repairs it, and tries again. Each stage plugs in three things: how to try, how to repair, and how to measure progress. Progress means more plan steps checked off (implement), more readable chunk reports (review), more fix steps checked off (fix), or the first failing command moving later in the list or reporting fewer problems (verify).

#### How a failed try is handled

```mermaid
flowchart TD
  A["Stage try"] -->|passes| P["Stage passed"]
  A -->|fails| C{"Cause check"}
  C -->|"outside: expired login, full disk, undeclared tool"| X["Lane ends"]
  C -->|"usage limit or outage"| W["Wait, then rerun"] --> A
  C -->|"inside the project"| M{"Behind remote main?"}
  M -->|"yes (not in review)"| G["Commit work, merge main"] --> A
  G -->|conflict| K["Conflict session"] --> A
  M -->|no| R["Repair session writes a verdict"] --> Q{"Guard and progress check"}
  Q -->|"progress, or budget left"| A
  Q -->|"budget used up or blocked"| F["Stage fails"]
```

The run first checks causes it can see on its own, so no agent session is spent on them. A **cause classifier** reads the output of all four agents (copilot, claude, vibe, codex). An expired login, a full disk, or a missing tool that no manifest or lockfile declares is outside the project: the lane ends and skips its remaining targets. A usage limit waits until the stated reset plus 30 seconds, or checks again with pauses growing to 30 minutes, with no overall limit. An outage (network error, HTTP 5xx, "overloaded") waits 1, 2, 4, 8, 15, then 30 minutes, and then ends the lane. A stop signal ends any wait at once.

Next, in implement, fix, and verify, the run fetches the remote main branch. If the branch is behind, the run commits the lane's work, merges main, and reruns the stage — main may already contain the fix. On a merge conflict, one conflict session may edit only the conflicting files. The run then checks and commits the merge itself, or aborts it and fails the lane, naming the files.

Only then does a repair session start: the stage's own prompt plus a shared repair block. The agent may repair anything inside the project, also outside the issue, and writes a one-line verdict: `repaired`, an outside cause, or `blocked`. The run treats that verdict as untrusted text. A missing verdict still counts; progress decides.

#### Guardrails

Before each repair or conflict session, the run takes a snapshot of the worktree. Afterwards a **repair guard** checks the change. The verification commands and CI config must stay the same. No test file may be deleted, and no skip or disable markers may be added. Dependency files may change only when the plan lists them. A broken rule restores the snapshot and counts as a session without progress. After a fix or verify stage that ran repairs, one read-only review session checks those saved repair changes for weakened tests.

#### Limits

A stage gives up after 2 repair sessions in a row without progress, or after 10 repair sessions in that stage. Merges and waits do not count. Two new settings stop hangs: `verifyCommandTimeoutMinutes` (default 60) for each verification command and `sessionTimeoutMinutes` (default 120) for each agent session. On timeout the run kills the process and counts a failed try.

#### What the developer sees

Review now compares against the point where the branch split from main, so committed work stays in the review after a merge. The result summary drops the 20-line failure output. It lists each repair made outside the issue as "Also repaired outside this issue: …". Every failed lane ends with one "**To unblock:**" line that names the fix, for example which verification command still fails.

#### Verification

The first step proves the idea: a verify suite that needs 4 repairs now passes, one more than the old limit of 3. Later steps add tests with a fake stage for the give-up rule, temporary git repositories for merges, conflicts, and the guard, a fake clock for waits and timeouts, and saved agent messages for the cause classifier.

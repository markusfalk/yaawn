Think of today's verification like a dishwasher you start before bed: one script runs every command in one long go, keeps the computer awake, and you check the result the next morning. The new version is more like washing dishes by hand while someone watches: the agent runs one command at a time and says "done" after each one.

#### How it works today

The verify skill calls one script, `overnight.ts run`. That script runs all verification commands back to back, keeps the machine awake with a keep-awake tool, streams output to the terminal, and writes a summary file at the end. The developer comes back later and asks for the result.

#### What changes

- **A new script, `verify.ts`, replaces verify's `overnight.ts`.** It keeps the parts that still matter: the preflight check, `finish`, worktree removal, label reset, and the summary writer. The long-running `run` command and all keep-awake code go away.
- **One command per call.** A new `step <issue> <n>` command runs exactly one verification command — the n-th line of `.yaawn/yaawn-verification-commands.md`. The command text is always read from that file by number, never taken from the agent. The full output goes only to a log file, and the script prints one short line: passed or failed, the command, and the log path.
- **A small state file keeps the order honest.** Each `step` writes its result to `yaawn-<issue>-verify-steps.txt`. A step refuses to run unless every earlier step passed. `step 1` wipes the old summary, logs, and state, so starting again always begins from scratch. If the run is interrupted (Ctrl+C), the running command is stopped and nothing is recorded.
- **A closing `summary` command.** It reads the state file, marks every command that never ran as `skipped`, and writes the same summary file as today — `Result: passed` only when everything passed, plus the tail of the failing log. A missing state file counts as failed.
- **The skill drives the loop.** The skill text tells the agent to call `step` for each command in a background shell, wait for it to finish, and pass on its one line. It stops at the first failure, then calls `summary`. On success it goes straight on to the manual checks; on failure it tells the developer to fix it and start again. The walk-away, power, and keep-editor-open warnings are removed.
- **The "already running" guard** now looks for a running `verify.ts step <issue>` process instead of the old overnight run.

#### Left alone

`/yaawn-implement-plan` still runs overnight and keeps its keep-awake script. Only comments, the glossary row, and the website text stop naming verify as an overnight user.

```mermaid
flowchart LR
    Skill[Verify skill in the conversation] -->|preflight| V[verify.ts]
    Skill -->|step 1..n, one at a time| V
    V -->|reads command by number| Cmds[verification-commands.md]
    V -->|full output| Logs[step logs]
    V -->|passed / failed| State[steps state file]
    V -->|one line per step| Skill
    Skill -->|summary| V
    State --> Summary[verify summary]
    Summary -->|passed| Manual[Manual checks]
    Summary -->|failed| Fix[Developer fixes and restarts]
```

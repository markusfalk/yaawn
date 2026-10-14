---
name: yaawn-implement-plan
description: Launch an unattended overnight implementation of the "Implementation Plan" of a GitHub issue, or of each parallel-labeled yaawn-split-story sub-issue in dependency order, as Copilot CLI sessions in a terminal (all tools allowed, never asks, Opus 5.5, medium effort), kept awake with caffeinate. Resolves open questions up front because the overnight sessions cannot ask. Never commits or pushes.
argument-hint: <issue-number>
disable-model-invocation: true
---

## What this produces

An orchestrator ([scripts/overnight.ts](./scripts/overnight.ts)) running in a background terminal, kept awake by `caffeinate`, plus two chat messages from you: the **start message** once it runs (step 4) and the **final result** once it ends (step 5).

The terminal stays quiet: the walk-away banner, one timestamped line `<ISO> #<target> <state>` each time a target starts, finishes, fails, or is skipped, and at the end the **final block** — each target's state and ELI5 summary, the last 20 output lines of every failed target, and one `run result:` line. Session output is not streamed; only each target's last 20 lines are kept for that block. The final block is also saved to `.yaawn/plans/yaawn-<issue>-overnight-result.md`, which is deleted at every launch so an earlier run's result never looks current. Ctrl+C stops everything and writes no result.

It picks the **targets** — splitting is optional, an unsplit issue runs in single mode:

- **Single mode** — no open sub-issues labeled `parallel`: the issue was never split, or its split is only marked in the acceptance criteria. One session for the issue itself.
- **Sub-issue mode** — the issue has open sub-issues labeled `parallel` (created by `yaawn-split-story`). One `copilot` session per sub-issue.

Each session gets [assets/session-prompt.md](./assets/session-prompt.md) as its prompt, with `<target>` filled in: implement the plan, keep the progress log, work every step to done (no blockers), collect manual checks for the human, write the ELI5 summary, never commit, push, or verify. In sub-issue mode, scheduling follows the `**Depends on:** #n` lines from `yaawn-split-story`:

- A target starts as soon as all its dependencies are **done** — independent targets run in parallel (max 10 sessions at once), dependent ones serially. Targets that touch the same files run serially too (`--serial`, see step 1).
- **done** = session exited 0 and every step in `.yaawn/plans/yaawn-<target>-progress.md` is `- [x]`. Anything else is **failed**, and every target depending on it is **skipped**. Independent branches keep running.
- Targets already **done** at launch are not rerun, so relaunching resumes.

The sessions have `--no-ask-user`. Anything they would need to ask must be settled **before** launch.

Out of scope: writing plans (`yaawn-save-plan`), verification (`yaawn-verify-executed-plan`), committing.

Run all commands from the repo root. If the human gave no issue number, ask for it first.

**Done** = the launch terminal shows the sleeping-creature banner and the first `#<target> running` lines, and you have posted the start message from step 4. Step 5 follows when the run ends or the human asks about it.

## 1. Pre-flight

```sh
npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts preflight <issue> [--serial <earlier>,<later>]...
```

It prints the mode, the dependency layers, and per target whether a plan is saved, which open questions have no answer in the issue's "Open Questions" table, and whether it depends on an open issue outside the run.

- Any `FAIL` line other than unanswered questions: stop and report it. A missing plan means run `yaawn-save-plan` on that target first.
- Uncommitted changes listed: show them and ask whether to continue. The overnight sessions edit the same working tree.
- Sub-issue mode only: read the file paths in the "LLM Plan" of every target. Targets that could run at the same time (no dependency path between them) and touch the same files must run one after the other: append `--serial <earlier>,<later>` for each such group to `preflight` and `run`, then rerun `preflight` — the layers now show the order. Tell the human which targets you serialized and why.

## 2. Resolve open questions now

The **Answer** column of the "Open Questions" table in the issue is the only place answers live. A question is resolved when its Answer cell is filled.

Ask the human every question pre-flight lists as unanswered, all targets in one ask, each question prefixed with `#<target>`. Write each answer into its Answer cell (escape `|` as `\|`):

```sh
gh issue view <target> --json body --jq .body > .yaawn/plans/yaawn-<target>-body.md
# fill the Answer cells in .yaawn/plans/yaawn-<target>-body.md
gh issue edit <target> --body-file .yaawn/plans/yaawn-<target>-body.md
```

Do not create a progress log — the session would treat it as an interrupted run.

Rerun `preflight` until it exits without `FAIL`. Do not launch before.

## 3. Launch

```sh
NO_COLOR=1 npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts run <issue> [--serial <earlier>,<later>]...
```

Run it in an **async**/background terminal so it keeps running in the editor. Always set `NO_COLOR=1`: you relay the banner into the chat, where color codes show as junk, and some harnesses run background commands in a pseudo-terminal. Launch it exactly once. Read the initial output:

- Sleeping-creature banner followed by `#<target> running` lines: launched. The banner appears only once `caffeinate` is active.
- The process exited, or a target went `failed` right after `running`: failed launch. Relay the final block verbatim (it carries the failed target's last output lines) and stop. Do not retry with other flags.

Session flag rationale (edit flags in `startSession` in [scripts/overnight.ts](./scripts/overnight.ts) only):

| Flag                                         | Why                                                                                            |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------- |
| `--yolo`                                     | All tools, paths, and URLs without confirmation                                                |
| `--no-ask-user`                              | Removes the ask tool — the run never blocks on input                                           |
| `--experimental`                             | All features, not the default subset                                                           |
| `--model claude-opus-5.5`, `--effort medium` | Requested model and reasoning effort                                                           |
| `--name <target>-<short-title>`              | Recognisable session name, e.g. `1234-add-export-button` (issue title slugified, max 50 chars) |
| _(no context flag)_                          | 827k context is the model default                                                              |
| `--share`                                    | Full transcript for review in the morning                                                      |

Gotchas:

- If the failure lines show the model id was rejected, run `copilot help config | grep -E '^\s+- "(claude|gpt)'` and report the valid ids. Do not pick another model yourself.
- `caffeinate -s` only prevents system sleep on AC power. That is why the banner says to plug it in.
- Closing the editor or the terminal ends the run. Leave both open overnight.
- Do not use `--continue`/`--resume`. If a run dies, run `run` again. **done** targets are skipped and each new session resumes from its target's progress log.
- Only `**Depends on:** #n` in the sub-issue body counts. A dependency outside the run that is still open fails pre-flight; a closed one is treated as satisfied.

## 4. Start message

The script owns the wording — relay its output, do not reword it. Reply with this template, filled in. Paste the banner exactly as the terminal printed it:

````markdown
Overnight run for #<issue> started.

```text
<the sleeping-creature banner, verbatim>
```

| Layer | Targets               |
| ----- | --------------------- |
| 0     | #<a>, #<b> (parallel) |
| 1     | #<c> (after #<a>)     |

Stop: Ctrl+C in the terminal (every session and caffeinate end with it; no result is reported).

Per target: `.yaawn/plans/yaawn-<target>-progress.md`, `.yaawn/plans/yaawn-<target>-summary.md`, transcript `.yaawn/plans/yaawn-<target>-overnight-session.md` (written when the session ends). I will post the final result here when the run ends.
````

Then end your turn and wait. Do not poll the terminal or the result file — the harness notifies you when the background process ends.

## 5. Final result

Reporting is read-only: never start, stop, or relaunch the run, never edit the issue or the plan, never commit or push, and never post anything to GitHub.

**When the run ends** (the harness notifies you that the background process exited): read `.yaawn/plans/yaawn-<issue>-overnight-result.md` and post it verbatim — render the summaries as markdown and keep each failed target's output lines in their code block. Then add the next steps:

- Review the diff.
- Do the manual checks listed in each summary.
- Run `/yaawn-verify-executed-plan <target>` for each **done** target.
- For each **failed** target: its output lines and progress log show why; relaunching resumes it and runs its **skipped** dependents.

If the process exited but the result file does not exist, the run was stopped before it ended (Ctrl+C) — say so and that launching it again resumes it.

**When the human asks about the run later**, in this chat or a new one, check in this order and stop at the first match:

1. `pgrep -f "overnight.ts run <issue>( |$)"` finds a process → say the run is still in progress. Never show a result file while the run is active — it can only be left over from an earlier run.
2. `.yaawn/plans/yaawn-<issue>-overnight-result.md` exists → post it and the next steps as above.
3. Otherwise → say the run was stopped before it ended and that launching it again resumes it.

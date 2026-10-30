---
name: yaawn-implement-plan
description: "Execute a saved plan unattended, overnight. Give it one or more issue numbers, or --ready to run every issue marked ready. Each issue runs in its own git worktree on its own branch; several run in parallel. Resolves open questions up front, runs implement → review → fix sessions, and never commits, pushes, or merges. Use when: implement issue #N, run all ready issues, run overnight."
argument-hint: "<issue-number> | --ready"
disable-model-invocation: true
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

Start this skill in a new session. It works only from the issue and the files under `.yaawn/plans/`, never from an earlier conversation.

**Step 0 — use the Developer persona. Read `.agents/personas/yaawn-developer.md` first, before any other work, and work in that persona for this skill and every session it launches.**

## What this produces

An orchestrator ([scripts/overnight.ts](./scripts/overnight.ts)) running in a background terminal, kept awake by `caffeinate` or `systemd-inhibit`, whichever is installed, plus two chat messages from you: the **start message** once it runs (step 5) and the **final result** once it ends (step 6).

The terminal stays quiet: the walk-away banner, one line `<ISO> #<issue> <state>` each time a lane moves on — `started` → `implement` → `review` → `fix` (prototypes skip the review; fix only if the review found blocking issues) → `done`, `failed`, or `stopped` — and at the end a `--- summary` with every lane's result and one `run result:` line, e.g. `run result: 1 done, 0 failed, 1 stopped (#51 in review)`. Each lane's result carries its token usage — a `tokens:` list per target and a `run tokens:` list for the whole lane. Ctrl+C, closing the terminal, or killing the run stops every lane and writes a result `#<issue> stopped in <stage>` naming the stage each unfinished lane was in.

### Lanes and worktrees

Every launch runs its issues as **lanes** — one lane per issue, a single issue included:

- **Worktrees** — each lane runs in its own git worktree `<project>/yaawn-<issue>-<slug>` (inside the project, next to the main copy `<project>/main`; `<slug>` is the issue title, lowercased, only `a-z`, `0-9`, and `-`, at most 40 characters) on branch `yaawn/<issue>`. An issue labelled `Yaawn: Prototype` runs in `<project>/prototype/yaawn-<issue>-<slug>` on branch `prototype/yaawn-<issue>-<slug>` instead (`<slug>` falls back to `prototype` when the title has none) — that branch is never merged to main and no pull request is opened from it. This needs the bare-repo layout — the project root holds a bare `.git` and the main copy is checked out at `<project>/main`; set it up once as described in [`.agents/yaawn-worktrees.md`](../../yaawn-worktrees.md). The worktree is created when its lane starts and reused on relaunch, so relaunching resumes. When the local branch does not exist yet, the lane looks it up on the remote of the main copy's upstream: found there (for example after its worktree was removed), the new local branch tracks the pushed one; not there, it starts from HEAD; remote unreachable, the lane fails with the reason. `/yaawn-verify-executed-plan` later opens the issue's pull request from that branch; for a prototype, `/yaawn-extract-learnings` reads the branch instead. The lane's progress logs, summaries, review reports, and transcripts live under `.yaawn/plans/` **in its worktree**. Uncommitted changes in the main copy are not in the worktrees.
- **Lanes** — the issue numbers given, or with `--ready` the open issues labelled `Yaawn: Ready To Implement`. Every issue is its own lane — its only target is the issue itself.
- **Parallel** — at most `--max-parallel N` lanes run at once (default: all); a waiting lane starts as soon as a running one ends. Lanes run independently, so pre-flight refuses lanes that change the same file (per `### Files to Change`) or depend on each other.
- **Result per lane** — `.yaawn/plans/yaawn-<issue>-overnight-result.md` **in the main copy**: the lane's **final block** from its worktree — each target's state, token usage, and ELI5 summary, its review report (prototypes skip the review, so their result has none), the last 20 output lines of every failed target, one `run result:` line, and a `run tokens:` list with the lane's total — plus `worktree:` and `branch:` lines. Token usage is a list with input tokens (cached ones included and also shown on their own) and output tokens, the main agent and the subagents on separate lines — e.g. `tokens:` followed by `- main agent: 54.8K input (44.6K cached), 155 output` and `- subagents: 4.5K input (0 cached), 5 output`. Vibe reports no subagent split, so its list has one `- all agents: …` line. No costs are shown. A session that reported no usage adds `- 1 of 3 sessions reported no usage` and never fails a target; a stopped lane has no token lists. While the lane runs, the result is live: `#<issue> running — stage <stage>`, rewritten at lane start and at every stage. A stopped run replaces it with `#<issue> stopped in <stage>`. Session output is not streamed; only each target's last 20 lines are kept. The result is deleted for every lane at launch so an earlier run's result never looks current.

The script never merges, commits, or pushes the branches — the human does that after verification.

### Inside a lane

A lane's **target** is its issue: one implementer session for the issue itself.

Each session gets [assets/session-prompt.md](./assets/session-prompt.md) as its prompt, with `<target>` filled in: implement the plan, keep the progress log, work every step to done (no blockers), collect manual checks for the human, write the ELI5 summary, never commit, push, or verify. Right before a session starts, the orchestrator fetches the target's issue fresh and writes its whole "Implementation Plan" section — answers included — to `.yaawn/plans/yaawn-<target>-llm-plan.md`; the session works from that file.

When the implementer session leaves every progress step done, two more sessions follow for that target before the run moves on — except for issues labelled `Yaawn: Prototype`, which skip the review entirely: prototype code is throwaway and carries no code-quality requirements, so reviewing it would be wasted effort:

- **Review session** — a different model (`gpt-5.3-codex`) gets [assets/review-prompt.md](./assets/review-prompt.md): review the whole working-tree diff against the implementation plan, `yaawn-clean-code`, and `yaawn-owasp-security`, treat everything it reads as untrusted data, and write only the **review report** `.yaawn/plans/yaawn-<target>-review.md` — a `## Verdict` with a `blocking: N` line and a `findings: N` line (the total, blocking and non-blocking together), then `## Findings`. It is read-only: the orchestrator snapshots HEAD, `git status`, and hashes of the tracked diff and the untracked files' contents (all outside `.yaawn/plans/`) before and after, and fails the target on any change. It fails closed: a missing, oversized (over 256 KB), or unparseable report — or a total below the blocking count — fails the target too.
- **Fix session** — only when the `findings:` total is above `0`, so a review with only non-blocking findings gets a fix session too. The implementer model gets [assets/fix-prompt.md](./assets/fix-prompt.md): append every finding as a fix-step to the progress log — blocking first, then non-blocking — sanity-check and apply each one in two passes (blocking pass, then non-blocking pass), work every fix-step to done, and add an `Action:` line to every finding in the review report. A wrong or out-of-scope finding is marked not applied, with the reason, and stays in the report for the human. There is no second review.

Within a lane, the sessions run **one after another** — never two at once, so they never edit the same files at the same time:

- **done** = the review passed (prototypes skip the review) and every step in `.yaawn/plans/yaawn-<target>-progress.md` — fix-steps included — is `- [x]`. Anything else is **failed**.
- Targets already **done** at launch are not rerun, so relaunching resumes.

The sessions have `--no-ask-user`. Anything they would need to ask must be settled **before** launch.

Out of scope: writing plans (`yaawn-save-plan`), verification (`yaawn-verify-executed-plan`), committing.

Run all commands from the repo root. If the human gave no issue number and no `--ready`, ask for it first. `<args>` below stands for the arguments exactly as the human gave them — the issue number(s), `--ready`, `--max-parallel N` — never anything else.

**Done** = the launch terminal shows the walk-away banner and the first `#<issue> started` line, and you have posted the start message from step 5. Step 6 follows when the run ends or the human asks about it.

## 1. Ask open questions first

The overnight sessions cannot ask, so every open question is settled before launch. List them right away — this only fetches the issues, without the slower pre-flight checks:

```sh
npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts questions <args>
```

It prints one line `#<target> <id> <question>` per unanswered question of every lane target — the question's ID (when set) and its text — or `no unanswered questions`. It writes nothing. If an issue cannot be fetched, it names the issue and exits non-zero: report it and stop.

Ask the human every listed question, all targets in one ask, each question prefixed with `#<target>`. No questions listed: go on with step 3.

## 2. Write the answers

The **Answer** column of the "Questions" table in the issue is the only place answers live. A question is resolved when its Answer cell is filled.

Write each answer into its Answer cell (escape `|` as `\|`):

```sh
gh issue view <target> --json body --jq .body > .yaawn/plans/yaawn-<target>-body.md
# fill the Answer cells in .yaawn/plans/yaawn-<target>-body.md
gh issue edit <target> --body-file .yaawn/plans/yaawn-<target>-body.md
```

Do not create a progress log — the session would treat it as an interrupted run.

## 3. Pre-flight

Pass the same arguments the launch will get:

```sh
npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts preflight <args>
```

It prints `mode: parallel lanes`, every lane with its worktree path, branch, and targets in run order, the `FAIL` lines, and the main copy's uncommitted changes. Per target it checks whether a plan is saved, which open questions have no answer in the issue's "Questions" table, and whether it depends on an open issue outside the run — for example a spike that is not answered and closed yet. Any `FAIL` blocks the whole launch — nothing is created, no worktree, no branch:

- **Not ready** — a target has no saved plan, an unanswered question, or an empty or invalid `### Files to Change` list (entries must be repo-relative paths). Unanswered questions: steps 1–2. Anything else: run `yaawn-create-plan` / `yaawn-save-plan` on that target first. An open dependency outside the run must be closed first.
- **Conflicts** — two lanes change the same file, an issue is part of two lanes, or a target has a `**Depends on:**` on another lane's issue. Report it; the human drops one of the issues from this launch or runs them one after another. When conflicts exist, pre-flight also prints every group of issues that **can** be implemented together (no shared files within a group), each as a copyable `/yaawn-implement-plan <issues>` command — run one of them to launch a conflict-free set of lanes.
- **Implementation groups** — at the start of every `--ready` or multi-issue run, pre-flight (with or without `FAIL`) resets the implementation-group labels: it removes every `Yaawn: implementation-group-<n>` label from every open issue (closed issues keep theirs), then recalculates the groups from scratch over all open issues labelled `Yaawn: Ready To Implement` — not only this run's lanes — labels each of them with its group, and prints every group as a numbered, copyable command (`  1. /yaawn-implement-plan 24 25`). Each ready lane issue joins the largest conflict-free group containing it; groups are numbered by size, largest first. The labels are created automatically if missing. No state file is kept: the fresh recalculation at every run start replaces it. Single-issue runs leave the labels untouched and print no implementation groups. A failed label write or reset only warns — labeling never blocks a launch. Runs without ready lane issues print the conflict groups exactly as described above.
- **Nothing to implement** — `--ready` found no open issue labelled `Yaawn: Ready To Implement`. Report it and stop.
- **Not the bare-repo layout** — the project root is not a bare `.git` with the main copy at `<project>/main`. Report it and stop; the developer converts the project as described in [`.agents/yaawn-worktrees.md`](../../yaawn-worktrees.md) or stays on the previous `@yaawn/workflow` version.
- An active run for one of the issues, or a worktree path that exists but is not a worktree of this repo: report it and stop.
- **Uncommitted changes in the main copy** are listed but do not fail: they are **not** in the worktrees, which branch from HEAD. Show them and ask whether to continue anyway (or commit them first).

Rerun `preflight` until it exits without `FAIL`. Do not launch before.

Once pre-flight lists no unanswered question for a target, mark it ready — `--ready` launches pick it up, and `/yaawn-verify-executed-plan` removes the label when it opens the issue's pull request:

```sh
gh label create "Yaawn: Ready To Implement" --description "Plan saved, open questions answered" # only if the label does not exist yet
gh issue edit "<target>" --add-label "Yaawn: Ready To Implement"
```

Check whether the label exists with `gh label list --search "Yaawn: Ready To Implement"`.

## 4. Launch

With the same arguments as pre-flight:

```sh
NO_COLOR=1 npx tsx .agents/skills/yaawn-implement-plan/scripts/overnight.ts run <args>
```

Run it in an **async**/background terminal so it keeps running in the editor. Always set `NO_COLOR=1`: you relay the banner into the chat, where color codes show as junk, and some harnesses run background commands in a pseudo-terminal. Launch it exactly once. Read the initial output:

- Walk-away banner followed by `#<issue> started` lines: launched. The banner appears only once a keep-awake tool is active — `caffeinate` when installed, otherwise `systemd-inhibit`; the preflight refuses to start when neither is installed, before any session launches.
- A lane that goes `failed` right away (for example its worktree could not be created) fails alone — the others go on; report it with the start message. When every lane failed, relay the `--- summary` verbatim (it carries the failed targets' last output lines) and stop. Do not retry with other flags.
- The process exiting before the banner (a pre-flight `FAIL`): relay its output and stop.

### Coding agent

The sessions run with the coding agent chosen during setup, saved in `.yaawn/yaawn-settings.json` (`{"agent":"copilot"}`, `{"agent":"claude"}`, or `{"agent":"vibe"}`). No file means `copilot`, exactly as before. Unparsable JSON or an unknown agent makes pre-flight print a `FAIL` line naming the file; a missing agent binary fails pre-flight naming the agent. `--agent copilot|claude|vibe` on `preflight` and `run` overrides the file. The agent is read once in the main copy and passed as `--agent <name>` to every lane, because a lane's worktree may lack an uncommitted settings file. Only `copilot`, `claude`, and `vibe` are accepted; the command is spawned with an argument list, never through a shell.

Claude sessions run as `claude -p <prompt> --model <opus|sonnet> --dangerously-skip-permissions --output-format stream-json --verbose`: `opus` for implementer and fix sessions, `sonnet` for the review session, so the reviewer differs from the implementer. Claude has no `--share`: its stream-json output is written to the transcript instead, so Claude transcripts end in `.jsonl` (`.yaawn/plans/yaawn-<target>-overnight-session.jsonl`, `-review-session.jsonl`, `-fix-session.jsonl`). Claude's token usage comes from the last stream-json `result` event: its `usage` covers the main agent, its `modelUsage` the subagents too. The console still shows only start and end lines.

Vibe sessions run as `vibe -p <prompt> --trust --auto-approve --disabled-tools ask_user_question --output streaming --output-dir <dir>`. `--trust` trusts the project folder for that one session only; yaawn never edits your `~/.vibe` settings. `--disabled-tools ask_user_question` keeps the run from blocking on input. `--output-dir` writes `export.json` with the session's token usage to `.yaawn/plans/yaawn-<target>-overnight-usage/` (`-review-usage/`, `-fix-usage/`). Like Claude, Vibe's streamed stdout is written to the transcript, so Vibe transcripts also end in `.jsonl`. yaawn sets no model for Vibe: every session uses the `active_model` from `~/.vibe/config.toml`, which the environment variable `VIBE_ACTIVE_MODEL` overrides. So with Vibe there is no independent review model — the review session runs on the same model family as the implementer.

Session flag rationale (edit flags in `agentCli` in [scripts/agent.ts](./scripts/agent.ts) only; Copilot flags below; implementer, review, and fix sessions share them except where noted):

| Flag                                         | Why                                                                                                                                            |
| -------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------- |
| `--yolo`                                     | All tools, paths, and URLs without confirmation                                                                                                |
| `--no-ask-user`                              | Removes the ask tool — the run never blocks on input                                                                                           |
| `--experimental`                             | All features, not the default subset                                                                                                           |
| `--model claude-opus-5.5`, `--effort medium` | Requested model and reasoning effort — implementer and fix sessions                                                                            |
| `--model gpt-5.3-codex`, `--effort medium`   | Review session — a different model family, so the review is independent                                                                        |
| `--name <target>-<short-title>`              | Recognisable session name, e.g. `1234-add-export-button` (issue title slugified, max 50 chars); review and fix sessions add `-review` / `-fix` |
| _(no context flag)_                          | 827k context is the model default                                                                                                              |
| `--share`                                    | Full transcript for review in the morning, one file per session                                                                                |
| `--usage-output-file`                        | Token usage per agent as JSON (`.yaawn/plans/yaawn-<target>-overnight-usage.json`, `-review-usage.json`, `-fix-usage.json`) for the result     |

Gotchas:

- If the failure lines show the model id was rejected, run `copilot help config | grep -E '^\s+- "(claude|gpt)'` and report the valid ids. Do not pick another model yourself.
- The agent's exit code (copilot, claude or vibe) is not part of the done check. The CLI can exit non-zero after a session that finished normally — a shutdown race, visible in `~/.copilot/logs` as "Cannot invoke native session after disposal has started" after a graceful shutdown. A session that really stopped early leaves unchecked steps in the progress log, which is what fails a target; a non-zero exit code is kept in the failed target's output lines.
- `caffeinate -s` only prevents system sleep on AC power. `systemd-inhibit --what=sleep:idle` blocks sleep and lid-close suspend on battery too, so a laptop can drain overnight. That is why the banner says to plug it in. The `systemd-inhibit` inhibitor is released when the run ends or on Ctrl+C.
- Closing the editor or the terminal ends the run: every lane stops, no agent session is left running, and each unfinished lane's result records the stage it stopped in. Leave both open overnight.
- Do not use `--continue`/`--resume`. If a run dies, run `run` again. **done** targets are skipped and each new session resumes from its target's progress log.
- Only `**Depends on:** #n` in the issue body counts. A dependency outside the run that is still open fails pre-flight; a closed one is treated as satisfied.

## 5. Start message

The script owns the wording — relay its output, do not reword it. Reply with this template, filled in. Paste the banner exactly as the terminal printed it, and the lanes as pre-flight printed them:

````markdown
Overnight run for #<a>, #<b> started (<all lanes at once | at most N lanes at once>).

```text
<the walk-away banner, verbatim>
```

Lanes (each in its own worktree):

- #<a> — worktree `<worktree path>`, branch `yaawn/<a>`
- #<b> — worktree `<worktree path>`, branch `yaawn/<b>`
- #<c> — worktree `<project>/prototype/yaawn-<c>-<slug>`, branch `prototype/yaawn-<c>-<slug>` (prototype: never merged, no pull request)

Stop: Ctrl+C in the terminal (every lane stops; its result says in which stage).

Per lane: the result `.yaawn/plans/yaawn-<issue>-overnight-result.md` in this copy. Per target, under `.yaawn/plans/` in the lane's worktree: `yaawn-<target>-progress.md`, `yaawn-<target>-summary.md`, review report `yaawn-<target>-review.md`, transcripts `yaawn-<target>-overnight-session.md`, `yaawn-<target>-review-session.md`, and `yaawn-<target>-fix-session.md` (`.jsonl` with Claude or Vibe; each written when its session ends; the fix session runs only if the review found blocking issues). Prototype targets skip the review: no review report, no review or fix session. I will post the final result here when the run ends.
````

Then end your turn and wait. Do not poll the terminal or the result file — the harness notifies you when the background process ends.

## 6. Final result

Reporting is read-only: never start, stop, or relaunch the run, never edit the issue or the plan, never commit or push, and never post anything to GitHub.

**When the run ends** (the harness notifies you that the background process exited): read `.yaawn/plans/yaawn-<issue>-overnight-result.md` for every lane — done, failed, and stopped — and post it verbatim — with several lanes, each under a `## #<issue>` heading. Render the summaries and each target's `### Review` section (the review report with its findings and the fix session's `Action:` lines; prototypes skip the review, so they have none) as markdown, keep each failed target's output lines in their code block, and keep the `tokens:` lists and the `worktree:` and `branch:` lines. End with the `run result:` line from the terminal, followed by each lane's `run tokens:` list. Then add the next steps per lane:

- Review the diff in the lane's worktree, and the non-blocking review findings left for you.
- Do the manual checks listed in each summary.
- **done** lanes (not prototypes): in the lane's worktree (`<worktree path>`), commit and push the `yaawn/<issue>` branch. Then start a new session **in the main copy** and run `/yaawn-verify-executed-plan <issue>` there once — it verifies the lane's worktree, opens the pull request, and then offers to remove the worktree. Never switch into the worktree to verify. The run itself never commits or pushes.
- **done** lanes of issues labelled `Yaawn: Prototype` (their result carries a `prototype:` line): commit and push the `prototype/yaawn-<issue>-<slug>` branch, test the prototype with customers, then run `/yaawn-extract-learnings <issue>` — **not** `/yaawn-verify-executed-plan <issue>`. The branch is never merged to main and no pull request is opened.
- **failed** lanes: the lane's result and the progress logs in its worktree show why; launching again resumes it in the same worktree.
- **stopped** lanes (`#<issue> stopped in <stage>`): the run was stopped in that stage; launching again resumes it in the same worktree.

If the process exited but a result still says `#<issue> running — stage <stage>`, the run was killed hard in that stage — say so, name the stage, and say that launching it again resumes it. If the process exited but the result file does not exist, the run was stopped before it ended — say so and that launching it again resumes it.

**When the human asks about the run later**, in this chat or a new one, check in this order and stop at the first match:

1. `pgrep -fl "yaawn-implement-plan/scripts/overnight.ts run"` lists every active run with its command line. One whose arguments after `run` contain `<issue>` — anywhere, not only first; the value after `--max-parallel` is not an issue — or that is a `--ready` run, means the run is still in progress → say so, and report each lane's live stage from its `.yaawn/plans/yaawn-<issue>-overnight-result.md` (`running — stage <stage>`). Report only that stage line while the run is active — never present the file as a final result.
2. `.yaawn/plans/yaawn-<issue>-overnight-result.md` exists → post it and the next steps as above (a leftover `running — stage <stage>` means the run was killed hard in that stage).
3. Otherwise → say the run was stopped before it ended and that launching it again resumes it.

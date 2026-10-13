---
name: yaawn-execute-plan
description: Launch an unattended overnight implementation of the "Implementation Plan" of a GitHub issue, or of each parallel-labeled yaawn-split-story sub-issue in dependency order, as Copilot CLI sessions in a terminal (all tools allowed, never asks, Opus 5.5, medium effort), kept awake with caffeinate. Resolves open questions up front because the overnight sessions cannot ask. Never commits or pushes.
argument-hint: <issue-number>
disable-model-invocation: true
---

## What this produces

An orchestrator ([scripts/overnight.ts](./scripts/overnight.ts)) running in a terminal, kept awake by `caffeinate`. All session output streams to that terminal, each line prefixed `[#<target>]`. It picks the **targets** — splitting is optional, an unsplit issue runs in single mode:

- **Single mode** — no open sub-issues labeled `parallel`: the issue was never split, or its split is only marked in the acceptance criteria. One session for the issue itself.
- **Sub-issue mode** — the issue has open sub-issues labeled `parallel` (created by `yaawn-split-story`). One `copilot` session per sub-issue.

Each session gets [assets/session-prompt.md](./assets/session-prompt.md) as its prompt, with `<target>` filled in: implement the plan, keep the progress log, work every step to done (no blockers), collect manual checks for the human, write the ELI5 summary, never commit, push, or verify. In sub-issue mode, scheduling follows the `**Depends on:** #n` lines from `yaawn-split-story`:

- A target starts as soon as all its dependencies are **done** — independent targets run in parallel (max 10 sessions at once), dependent ones serially. Targets that touch the same files run serially too (`--serial`, see step 1).
- **done** = session exited 0 and every step in `.yaawn/plans/yaawn-<target>-progress.md` is `- [x]`. Anything else is **failed**, and every target depending on it is **skipped**. Independent branches keep running.
- Targets already **done** at launch are not rerun, so relaunching resumes.

The sessions have `--no-ask-user`. Anything they would need to ask must be settled **before** launch.

Out of scope: writing plans (`yaawn-save-plan`), verification (`yaawn-verify-executed-plan`), committing.

Run all commands from the repo root. If the human gave no issue number, ask for it first.

**Done** = the launch terminal shows the sleeping-creature banner and the first `#<target> running` lines, and the human has the hand-off from step 4.

## 1. Pre-flight

```sh
npx tsx .agents/skills/yaawn-execute-plan/scripts/overnight.ts preflight <issue> [--serial <earlier>,<later>]...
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
npx tsx .agents/skills/yaawn-execute-plan/scripts/overnight.ts run <issue> [--serial <earlier>,<later>]...
```

Run it in an **async** terminal so it keeps running in the editor. Read the initial output:

- Sleeping-creature banner followed by `#<target> running` lines: launched. The banner appears only once `caffeinate` is active.
- The process exited or `[#<target>]` lines show an error: failed launch. Report the lines and stop. Do not retry with other flags.

Session flag rationale (edit flags in `startSession` in [scripts/overnight.ts](./scripts/overnight.ts) only):

| Flag | Why |
| --- | --- |
| `--yolo` | All tools, paths, and URLs without confirmation |
| `--no-ask-user` | Removes the ask tool — the run never blocks on input |
| `--experimental` | All features, not the default subset |
| `--model claude-opus-5.5`, `--effort medium` | Requested model and reasoning effort |
| `--name <target>-<short-title>` | Recognisable session name, e.g. `1234-add-export-button` (issue title slugified, max 50 chars) |
| *(no context flag)* | 827k context is the model default |
| `--share` | Full transcript for review in the morning |

Gotchas:

- If the terminal shows the model id was rejected, run `copilot help config | grep -E '^\s+- "(claude|gpt)'` and report the valid ids. Do not pick another model yourself.
- `caffeinate -s` only prevents system sleep on AC power. That is why the hand-off says to keep the Mac on power.
- Closing the editor or the terminal ends the run. Leave both open overnight.
- Do not use `--continue`/`--resume`. If a run dies, run `run` again. **done** targets are skipped and each new session resumes from its target's progress log.
- Only `**Depends on:** #n` in the sub-issue body counts. A dependency outside the run that is still open fails pre-flight; a closed one is treated as satisfied.

## 4. Report and hand off

Reply with this template, filled in:

```markdown
Overnight run for #<issue> started in the terminal.

| Layer | Targets |
| --- | --- |
| 0 | #<a>, #<b> (parallel) |
| 1 | #<c> (after #<a>) |

- Output: the launch terminal, lines prefixed `[#<target>]`; ends with each target's state and ELI5 summary
- Stop everything: Ctrl+C in that terminal (sessions and caffeinate end with it)
- Per target: `.yaawn/plans/yaawn-<target>-progress.md`, `.yaawn/plans/yaawn-<target>-summary.md`, transcript `.yaawn/plans/yaawn-<target>-overnight-session.md` (written when the session ends)

Keep the Mac on power and the editor open. In the morning, read the summary at the end of the terminal, review the diff, do the manual checks listed in each summary, then run `/yaawn-verify-executed-plan <target>` for each **done** target.
```

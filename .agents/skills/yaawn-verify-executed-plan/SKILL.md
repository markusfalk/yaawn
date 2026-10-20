---
name: yaawn-verify-executed-plan
description: "Final verification gate of the plan pipeline, run by the developer after /yaawn-implement-plan finishes — once per issue, or once for an issue and all its sub-issues. Assigns every Definition of Done step from .yaawn/yaawn-definition-of-done.md to a check, launches the project's verification commands from .yaawn/yaawn-verification-commands.md (set up by the install script, optional) as an unattended overnight task (kept awake with caffeinate, logs in .yaawn/plans/), lists the manual checks per target, and — once verified — opens a pull request for a single issue, or offers to close the sub-issues."
argument-hint: "GitHub issue number"
disable-model-invocation: true
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Verify Executed Plan

The last skill of the plan pipeline: `/yaawn-prepare-plan` → `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-implement-plan` → `/yaawn-verify-executed-plan`. Start it in a new session: it works only from the issue and the files under `.yaawn/plans/`, never from an earlier conversation. The developer runs it after `/yaawn-implement-plan` has finished. Like `/yaawn-implement-plan`, the long work runs as an unattended overnight task — when the project has verification commands configured: they run in a terminal kept awake by `caffeinate`, and the developer reads the results in the morning. Both `.yaawn/yaawn-verification-commands.md` and `.yaawn/yaawn-definition-of-done.md` are optional; without them, verification is the manual checklist only. It runs the verification steps that belong after execution — checking the plan itself is the earlier skills' job.

It takes the same issue number as `/yaawn-implement-plan` and resolves the same **targets**:

- **Single mode** — the issue has no open sub-issues besides spikes. The issue is the only target.
- **Sub-issue mode** — the issue has open sub-issues (spikes excluded). Every sub-issue is a target. The suites run **once** for all of them, after every target is done.

Out of scope: implementing or fixing anything, committing or pushing, writing or editing plans, editing the issue — step 7 is the only exception: in single mode it opens a pull request for the issue's branch and removes the issue's `Yaawn: Ready To Implement` and `Yaawn: implementation-group-<n>` labels; in sub-issue mode it offers to close the sub-issues and remove their label, then resets the parent issue's group labels. On failure, report and stop — fixing is `/yaawn-implement-plan`'s job.

Ask for the issue number if it is not given. Run all commands from the repo root.

## 1. Pre-flight

```sh
npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts preflight <issue>
```

In single mode it first checks where it runs. `/yaawn-implement-plan` runs every issue in its own git worktree inside the project (`<project>/yaawn-<issue>-<slug>`, branch `yaawn/<issue>`), next to the main copy `<project>/main` — the bare-repo layout described in [`.agents/yaawn-worktrees.md`](../../yaawn-worktrees.md):

- The issue has its own worktree and the session runs elsewhere: `FAIL` naming the worktree's path.
- The issue has no worktree of its own and the session runs in another issue's worktree: `FAIL` pointing to the main copy `<project>/main`.
- The issue has no worktree of its own (implemented before every run got one, or by hand) and the session runs in the main copy: `WARN #<issue> has no git worktree of its own — verifying the main copy`. Mention the warning to the developer and continue.

Sub-issue mode skips this check.

It prints the mode and the targets, the verification commands — or a note when none are configured — and checks `gh`, `caffeinate`, that no verification is already running for the issue, and that every target's plan is fully executed — every step in `.yaawn/plans/yaawn-<target>-progress.md` is `- [x]`. It also lists uncommitted changes (files under `.yaawn/plans/` are left out), because the suites run against the working tree.

- Any `FAIL` line: stop and report it. A worktree `FAIL` means: start a new session in the named directory and run this skill there. A plan that is not fully executed means `/yaawn-implement-plan` has not finished — finish it first.
- Uncommitted changes listed: show them and ask whether to continue.
- No verification commands configured: skip steps 3 and 4 — the manual checks are the verification.

## 2. Assign every Definition of Done step

`.yaawn/yaawn-definition-of-done.md` is the single source of truth for the standard steps — never read Definition of Done steps from the llm-plan file or the issue. If the file is missing or lists no steps, there are no standard steps to assign.

For each target, read `.yaawn/plans/yaawn-<target>-progress.md` to see which steps the overnight session already checked off or listed as manual checks.

Every standard Definition of Done step must, for every target, be accounted for in exactly one of three places:

- **Done in the progress log** — the overnight session turned a code-producing item (e.g. a regression test, API documentation, translations) into a step and checked it off.
- **Covered by the verification commands** (step 3) — a step about tests passing.
- **A manual check** (step 5) — every other step, keeping its wording and condition from the docs file (e.g. "if the UI changed"). The overnight session already lists verify-only items under the progress log's "Manual checks"; do not list them twice.

With no verification commands configured, a tests-passing step becomes a manual check too — the developer runs the suites by hand.

## 3. Launch the overnight verification

This step only applies when pre-flight printed verification commands.

An orchestrator ([scripts/overnight.ts](./scripts/overnight.ts)) runs the verification unattended in a terminal, kept awake by `caffeinate` — the same shape as `/yaawn-implement-plan`. All suite output streams to that terminal, each line prefixed `[#<issue>]`, and every suite also writes a log under `.yaawn/plans/`.

The orchestrator runs the commands in `.yaawn/yaawn-verification-commands.md`, in order — the skill does not assume, propose, or change a project's verification commands.

### The verification commands

The developer sets the commands up once, when running the install script (`npx @yaawn/agent-skills`). It adds them in run order to `.yaawn/yaawn-verification-commands.md`, one bullet per command — the same way it fills `.yaawn/yaawn-definition-of-done.md`:

```markdown
- `<shell command>`
- `<shell command>`
```

- Every `- ` bullet is one command, run through the shell. Backticks around the command are optional; any other line is ignored.
- The n-th command logs to `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`.

Do not write or edit this file. To enable the overnight verification, re-run `npx @yaawn/agent-skills` or edit the file.

### Launch

```sh
NO_COLOR=1 npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts run <issue>
```

Run it in an **async** terminal so it keeps running in the editor. Always set `NO_COLOR=1`: you relay its output into the chat, where color codes show as junk. Launch it exactly once. At launch, it deletes the summary of any earlier verification, so a leftover summary never looks current. Read the initial output:

- Walk-away banner followed by the first suite starting: launched. The banner appears only once `caffeinate` is active.
- The process exited or an error is shown: failed launch. Report the lines and stop. Do not retry with other flags.

The orchestrator runs the verification commands in order and **stops at the first failure** — the remaining suites are `skipped`.

Gotchas:

- `caffeinate -s` only prevents system sleep on AC power. That is why the hand-off says to keep the Mac on power.
- Closing the editor or the terminal ends the run. Leave both open overnight.
- If a run dies, run `run` again — the suites simply rerun.

### Start message

Reply with this template, filled in:

```markdown
Overnight verification for #<issue> started in the terminal.

- Targets: #<a>, #<b>
- Suites: the verification commands from `.yaawn/yaawn-verification-commands.md` — stops at the first failure
- Output: the launch terminal, lines prefixed `[#<issue>]`; ends with each suite's state and the summary
- Stop everything: Ctrl+C in that terminal (the running suite and caffeinate end with it)
- Results: `.yaawn/plans/yaawn-<issue>-verify-summary.md`, per-suite logs `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`

Keep the Mac on power and the editor open. I will report the results here when the run ends.
```

Then end your turn and wait. Do not poll the terminal or the summary file — the harness notifies you when the background process ends. Then continue with step 4.

**When the developer asks about the verification later**, in this chat or a new one, check in this order and stop at the first match:

1. `pgrep -f "yaawn-verify-executed-plan/scripts/overnight.ts run <issue>( |$)"` finds a process → say the verification is still running. Never report a summary while the run is active.
2. `.yaawn/plans/yaawn-<issue>-verify-summary.md` exists → continue with step 4.
3. Otherwise → say the verification was stopped before it ended and that launching it again reruns it.

## 4. Report the results

This step only applies when the overnight verification ran.

Read `.yaawn/plans/yaawn-<issue>-verify-summary.md`. Report one line per suite — pass/fail and the failing specs only. Do not paste full logs; they are in the per-suite log files.

If a suite failed: keep the working files, report the failures, and tell the developer to fix them (resuming `/yaawn-implement-plan` if a step has to be redone) and then start a new session and run this skill again. Do not continue to the manual checks.

## 5. Manual checks for the developer

The developer verifies by hand. Group the checklist by target. For each target, list:

- the "Manual checks" from its progress log, and
- the Definition of Done steps assigned to a manual check in step 2 that the progress log does not list yet, each with its own wording and condition.

## 6. Confirm with the developer

When every suite is green — or no suites were configured — present the manual checklist from step 5 and wait for the developer to confirm it. The plan is verified once the developer confirms. Leave the working files under `.yaawn/plans/` in place — the developer cleans them up manually.

## 7. Finish the issue

The plan is verified. What happens next depends on the mode pre-flight printed.

### Single mode: open the pull request

Tell the developer to commit and push the issue's branch, then — once they confirm — run:

```sh
npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts finish <issue>
```

It repeats the worktree check, requires the summary's `Result: passed` when verification commands are configured, and requires a branch other than the default branch, no uncommitted changes outside `.yaawn/plans/`, an upstream, and nothing unpushed. Then it finds the branch's open pull request or opens one (`Closes #<issue>`, assigned to the developer), removes the issue's `Yaawn: Ready To Implement` label together with its `Yaawn: implementation-group-<n>` labels (through `/yaawn-implement-plan`'s shared group-label reset — a failed reset only warns), and prints the link. It never commits or pushes.

Relay its output:

- `pull request opened: <url>` or `pull request already open: <url>`: report the link. The issue closes when the pull request is merged.
- Any `FAIL` line: report it and tell the developer what to do — commit and push, or switch to the issue's branch or worktree — and then run this step again.

Never commit or push yourself, and never offer to close the issue in single mode.

### Sub-issue mode: offer to close the sub-issues

Ask **one** question through the ask tool: "Close the sub-issues #<a>, #<b>, …?"

If the developer says yes, close each target, remove its `Yaawn: Ready To Implement` label (set by `/yaawn-implement-plan`), and report it:

```sh
gh issue close "<target>"
gh issue edit "<target>" --remove-label "Yaawn: Ready To Implement"
```

A target without the label makes the second command fail — ignore that error. After closing the targets, reset the parent issue's `Yaawn: implementation-group-<n>` labels through `/yaawn-implement-plan`'s shared group-label reset:

```sh
npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts reset-group-labels <issue>
```

It prints each removed label; a failed reset prints a `WARN` line and never fails — relay it. Close without a comment — closing, removing the Ready label, and resetting the group labels are the only changes this mode makes to an issue. If the developer says no, leave the sub-issues open and stop here.

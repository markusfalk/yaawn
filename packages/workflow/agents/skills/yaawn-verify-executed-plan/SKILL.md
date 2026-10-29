---
name: yaawn-verify-executed-plan
description: "The final gate after /yaawn-implement-plan. Give it an issue number. Checks every Definition of Done step, runs the project's verification commands overnight, walks the manual checks with you, then opens the pull request. Prototypes skip this — use /yaawn-extract-learnings instead. Use when: verify issue #N, open a pull request after implementation."
argument-hint: "<issue-number>"
disable-model-invocation: true
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

# Verify Executed Plan

The last skill of the plan pipeline: `/yaawn-prepare-plan` → `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-implement-plan` → `/yaawn-verify-executed-plan`. Start it in a new session: it works only from the issue and the files under `.yaawn/plans/`, never from an earlier conversation. The developer runs it after `/yaawn-implement-plan` has finished.

**Step 0 — use the Reviewer persona. Read `.agents/personas/yaawn-reviewer.md` first, before any other work, and work in that persona for the whole session. This skill verifies; it does not fix.**

Like `/yaawn-implement-plan`, the long work runs as an unattended overnight task — when the project has verification commands configured: they run in a terminal kept awake by `caffeinate` or `systemd-inhibit`, whichever is installed, and the developer reads the results in the morning. Both `.yaawn/yaawn-verification-commands.md` and `.yaawn/yaawn-definition-of-done.md` are optional; without them, verification is the manual checklist only. It runs the verification steps that belong after execution — checking the plan itself is the earlier skills' job.

It takes the same issue number as `/yaawn-implement-plan` and resolves the same **target**: the issue itself. Every issue is verified on its own.

Out of scope: implementing or fixing anything, committing or pushing, writing or editing plans, editing the issue — step 7 is the only exception: it opens a pull request for the issue's branch, removes the issue's `Yaawn: Ready To Implement` and `Yaawn: implementation-group-<n>` labels, and — only when the developer agrees — removes the issue's worktree and its local branch. On failure, report and stop — fixing is `/yaawn-implement-plan`'s job.

Prototypes (label `Yaawn: Prototype`) are never verified or merged — after `/yaawn-implement-plan`, they go to `/yaawn-extract-learnings` instead; pre-flight stops on them.

It works from any worktree of the project — like `/yaawn-save-plan`, the session does not have to run in the issue's worktree. The script resolves the issue's worktree itself and does all its work there. Start it in the main copy: only then can step 7 offer to remove the issue's worktree.

Ask for the issue number if it is not given. Run all commands from the root of the worktree the session runs in.

## 1. Pre-flight

First — before any worktree or branch lookup or other work — read the issue's labels:

```sh
gh issue view <issue> --json labels --jq '.labels[].name'
```

- The labels include exactly `Yaawn: Prototype`: stop — `#<issue> is a prototype — prototypes are never verified or merged. Extract its learnings with /yaawn-extract-learnings <issue> instead.` Do not offer to continue anyway, and never open a pull request.
- The labels cannot be read (`gh` fails, the issue is not found): stop and report the error — never continue without knowing the issue is not a prototype.

Then run the pre-flight script:

```sh
npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts preflight <issue>
```

It first resolves where to verify, wherever the session runs, and moves there. `/yaawn-implement-plan` runs every issue in its own git worktree inside the project (`<project>/yaawn-<issue>-<slug>`, branch `yaawn/<issue>`), next to the main copy `<project>/main` — the bare-repo layout described in [`.agents/yaawn-worktrees.md`](../../yaawn-worktrees.md):

- The issue has its own worktree: `worktree: verifying in the issue's worktree <path>`.
- The issue has no worktree of its own (implemented before every run got one, or by hand): `WARN #<issue> has no git worktree of its own — verifying the main copy`. Mention the warning to the developer and continue.
- The target cannot be resolved — the issue's worktree is locked or stale, the main copy is missing, or git fails: `FAIL` with the reason.

Everything after that — the progress log, uncommitted changes, the suites — is read and run in the resolved worktree. It prints the target, the verification commands — or a note when none are configured — and checks `gh`, a keep-awake tool (`caffeinate` when installed, otherwise `systemd-inhibit`; refused when neither is installed), that no verification is already running for the issue, and that the target's plan is fully executed — every step in `.yaawn/plans/yaawn-<target>-progress.md` is `- [x]`. It also lists uncommitted changes (files under `.yaawn/plans/` are left out), because the suites run against the working tree.

- Any `FAIL` line: stop and report it. A worktree `FAIL` means: fix what it names (unlock, restore, or prune the worktree), then run this skill again. A plan that is not fully executed means `/yaawn-implement-plan` has not finished — finish it first.
- Uncommitted changes listed: show them and ask whether to continue.
- No verification commands configured: skip steps 3 and 4 — the manual checks are the verification.

## 2. Assign every Definition of Done step

`.yaawn/yaawn-definition-of-done.md` is the single source of truth for the standard steps — never read Definition of Done steps from the llm-plan file or the issue. If the file is missing or lists no steps, there are no standard steps to assign.

For each target, read `.yaawn/plans/yaawn-<target>-progress.md` in the worktree pre-flight resolved to see which steps the overnight session already checked off or listed as manual checks.

Every standard Definition of Done step must, for every target, be accounted for in exactly one of three places:

- **Done in the progress log** — the overnight session turned a code-producing item (e.g. a regression test, API documentation, translations) into a step and checked it off.
- **Covered by the verification commands** (step 3) — a step about tests passing.
- **A manual check** (step 5) — every other step, keeping its wording and condition from the docs file (e.g. "if the UI changed"). The overnight session already lists verify-only items under the progress log's "Manual checks"; do not list them twice.

With no verification commands configured, a tests-passing step becomes a manual check too — the developer runs the suites by hand.

## 3. Launch the overnight verification

This step only applies when pre-flight printed verification commands.

An orchestrator ([scripts/overnight.ts](./scripts/overnight.ts)) runs the verification unattended in a terminal, kept awake by `caffeinate` or `systemd-inhibit`, whichever is installed — the same shape as `/yaawn-implement-plan`. All suite output streams to that terminal, each line prefixed `[#<issue>]`, and every suite also writes a log under `.yaawn/plans/`.

The orchestrator runs the commands in `.yaawn/yaawn-verification-commands.md`, in order — the skill does not assume, propose, or change a project's verification commands.

### The verification commands

The developer sets the commands up once, when running the install script (`npx @yaawn/workflow`). It adds them in run order to `.yaawn/yaawn-verification-commands.md`, one bullet per command — the same way it fills `.yaawn/yaawn-definition-of-done.md`:

```markdown
- `<shell command>`
- `<shell command>`
```

- Every `- ` bullet is one command, run through the shell. Backticks around the command are optional; any other line is ignored.
- The n-th command logs to `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`.

Do not write or edit this file. To enable the overnight verification, re-run `npx @yaawn/workflow` or edit the file.

### Launch

```sh
NO_COLOR=1 npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts run <issue>
```

Run it in an **async** terminal so it keeps running in the editor. Always set `NO_COLOR=1`: you relay its output into the chat, where color codes show as junk. Launch it exactly once. At launch, it deletes the summary of any earlier verification, so a leftover summary never looks current. Read the initial output:

- Walk-away banner followed by the first suite starting: launched. The banner appears only once `caffeinate` or `systemd-inhibit` is active.
- The process exited or an error is shown: failed launch. Report the lines and stop. Do not retry with other flags.

The orchestrator runs the verification commands in order and **stops at the first failure** — the remaining suites are `skipped`.

Gotchas:

- `caffeinate -s` only prevents system sleep on AC power. `systemd-inhibit --what=sleep:idle` blocks sleep and lid-close suspend on battery too, so a laptop can drain overnight. That is why the hand-off says to keep the computer on power.
- Closing the editor or the terminal ends the run. Leave both open overnight.
- If a run dies, run `run` again — the suites simply rerun.

### Start message

Reply with this template, filled in:

```markdown
Overnight verification for #<issue> started in the terminal.

- Target: #<issue>
- Suites: the verification commands from `.yaawn/yaawn-verification-commands.md` — stops at the first failure
- Output: the launch terminal, lines prefixed `[#<issue>]`; ends with each suite's state and the summary
- Stop everything: Ctrl+C in that terminal (the running suite and the keep-awake tool end with it)
- Results: `.yaawn/plans/yaawn-<issue>-verify-summary.md`, per-suite logs `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`

Keep the computer on power and the editor open. I will report the results here when the run ends.
```

Then end your turn and wait. Do not poll the terminal or the summary file — the harness notifies you when the background process ends. Then continue with step 4.

**When the developer asks about the verification later**, in this chat or a new one, first resolve the issue's worktree: the path pre-flight printed, or — in a new chat — the entry on branch `yaawn/<issue>` in `git worktree list`, falling back to the main copy `<project>/main` when the issue has none. Read every file below from there, never from the session's worktree. Then check in this order and stop at the first match:

1. `pgrep -f "yaawn-verify-executed-plan/scripts/overnight.ts run <issue>( |$)"` finds a process → say the verification is still running. Never report a summary while the run is active.
2. `<resolved worktree>/.yaawn/plans/yaawn-<issue>-verify-summary.md` exists → continue with step 4.
3. Otherwise → say the verification was stopped before it ended and that launching it again reruns it.

## 4. Report the results

This step only applies when the overnight verification ran.

Read `.yaawn/plans/yaawn-<issue>-verify-summary.md` in the resolved worktree. Report one line per suite — pass/fail and the failing specs only. Do not paste full logs; they are in the per-suite log files.

If a suite failed: keep the working files, report the failures, and tell the developer to fix them (resuming `/yaawn-implement-plan` if a step has to be redone) and then start a new session and run this skill again. Do not continue to the manual checks.

## 5. Manual checks for the developer

The developer verifies by hand. Group the checklist by target. For each target, list:

- the "Manual checks" from its progress log, and
- the Definition of Done steps assigned to a manual check in step 2 that the progress log does not list yet, each with its own wording and condition.

## 6. Confirm with the developer

When every suite is green — or no suites were configured — present the manual checklist from step 5 and wait for the developer to confirm it. The plan is verified once the developer confirms. Leave the working files under `.yaawn/plans/` in place — the developer cleans them up manually.

## 7. Finish the issue

The plan is verified. Open the pull request.

Tell the developer to commit and push the issue's branch, then — once they confirm — run:

```sh
npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts finish <issue>
```

It works from any worktree: it repeats the worktree check, moves into the issue's worktree (or the main copy), and checks the issue's branch there. It requires the summary's `Result: passed` when verification commands are configured, and requires a branch other than the default branch, no uncommitted changes outside `.yaawn/plans/`, an upstream, and nothing unpushed. Then it finds the open pull request for the issue's branch or opens one (titled `yaawn/<issue>-<slug>` — the slug the issue's worktree uses — with `Closes #<issue>`, assigned to the developer), removes the issue's `Yaawn: Ready To Implement` label together with its `Yaawn: implementation-group-<n>` labels (through `/yaawn-implement-plan`'s shared group-label reset — a failed reset only warns), and prints the link. It never commits or pushes.

Relay its output:

- `pull request opened: <url>` or `pull request already open: <url>`: report the link. The issue closes when the pull request is merged.
- Any `FAIL` line: report it and tell the developer what to do — commit and push in the issue's worktree, or fix the worktree the check names — and then run this step again. No removal is offered.

Once the pull request is open or found, `finish` prints one more line about the issue's worktree:

- `worktree removal: removable — <path> (local branch yaawn/<issue>)`: ask with the ask tool — `Remove worktree <path> and local branch yaawn/<issue>?` Say that the verification summary and logs under `.yaawn/plans/` and the git-ignored files (`node_modules`, build output, `.env`) go with it, and that it can be restored from the pushed branch with `git worktree add <path> yaawn/<issue>`. Options: **Remove** (recommended) and **Keep**.
  - **Remove**: run the command below and relay its output — the removed folder, the deleted local branch, and the restore command; or its `FAIL` line, which says why the worktree (or only the local branch) stays.

    ```sh
    npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts remove-worktree <issue>
    ```

    It checks everything again, because things can change while the developer decides — the worktree still clean and pushed, the session not inside it, no verification run or agent session still active in it — and removes nothing otherwise. It uses plain `git worktree remove` and `git branch -d`; it never forces either.
  - **Keep**: say the worktree and the local branch `yaawn/<issue>` stay.
- `worktree removal: stays — <reason>`: relay the reason; do not ask. When the session runs inside the issue's worktree, the reason says to run verification from the main copy to be offered the removal.

Verification sessions run from the main copy — that is where the removal can be offered.

Never commit or push yourself, and never offer to close the issue.

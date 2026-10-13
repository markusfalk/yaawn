---
name: yaawn-verify-executed-plan
description: 'Final verification gate of the plan pipeline, run by the developer after /yaawn-execute-plan finishes. Assigns every configured Definition of Done step from .yaawn/yaawn-definition-of-done.md to a check, launches the project''s verification commands from .yaawn/yaawn-verification-commands.md (set up by the install script, optional) as an unattended overnight task (kept awake with caffeinate, logs in .yaawn/plans/), and lists the manual checks (browser matrix, StyleGuide, translations, Backend Access Rules, API Documentation).'
argument-hint: 'GitHub issue number'
disable-model-invocation: true
---

# Verify Executed Plan

The last skill of the plan pipeline: `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-execute-plan` → `/yaawn-verify-executed-plan`. The developer runs it after `/yaawn-execute-plan` has finished. Like `/yaawn-execute-plan`, the long work runs as an unattended overnight task — when the project has verification commands configured: they run in a terminal kept awake by `caffeinate`, and the developer reads the results in the morning. Both `.yaawn/yaawn-verification-commands.md` and `.yaawn/yaawn-definition-of-done.md` are optional; without them, verification is the manual checklist only. It runs the verification steps that belong after execution — checking the plan itself is the earlier skills' job.

> Exempt from `.agents/instructions/yaawn-verification-gates.instructions.md`: the developer invoking this skill **is** the go-ahead. It runs the configured commands without asking again.

Out of scope: implementing or fixing anything, writing or editing plans, editing the issue. On failure, report and stop — fixing is `/yaawn-execute-plan`'s job.

## 1. Load the context

- Ask for the issue number if it is not given.
- Read the issue with `gh issue view <number>` and work from its "Implementation Plan" section.
- Read `.yaawn/plans/yaawn-<issue>-progress.md`.
- Read `.yaawn/yaawn-definition-of-done.md` — the source of truth for the standard Definition of Done steps, not the issue template. If the file is missing or lists no steps, there are no Definition of Done steps to assign.
- Read `.yaawn/yaawn-verification-commands.md` — the project's verification commands, in run order. If the file is missing or lists no commands, the overnight verification in step 3 is skipped.

## 2. Assign every Definition of Done step

`.yaawn/yaawn-definition-of-done.md` is the source of truth for the standard steps — not the issue template. Confirm the "#### Definition of Done" subsection of the issue's LLM Plan carries those steps. Every step — standard or customized by the plan — must be accounted for in exactly one of three places: marked done in the progress log, covered by a verification command in step 3, or a manual check in step 5. If the file is missing or lists no steps, there is nothing to assign — the checklist in step 5 then holds only the standing checks.

Assignment rule: a step about tests passing (the regression test) is covered by the verification commands in step 3. Every other step is a manual check in step 5, keeping its wording and condition from the docs file (e.g. "if the UI changed"). With no verification commands configured, a tests-passing step becomes a manual check too — the developer runs the suites by hand.

## 3. Launch the overnight verification

This step only applies when `.yaawn/yaawn-verification-commands.md` lists at least one command. If it is missing or empty, skip steps 3 and 4 and continue with the manual checks in step 5.

An orchestrator ([scripts/overnight.ts](./scripts/overnight.ts)) runs the verification unattended in a terminal, kept awake by `caffeinate` — the same shape as `/yaawn-execute-plan`. All suite output streams to that terminal, each line prefixed `[#<issue>]`, and every suite also writes a log under `.yaawn/plans/`.

The orchestrator runs the commands in `.yaawn/yaawn-verification-commands.md`, in order — the skill does not assume, propose, or change a project's verification commands. If `.yaawn/plans/yaawn-<issue>-verify-summary.md` exists, an overnight verification already finished — skip to step 4. To re-verify after fixes, delete that file first, then launch again.

Run all commands from the repo root.

### 3.1 The verification commands

The developer sets the commands up once, when running the install script (`npx @yaawn/agent-skills`). It adds them in run order to `.yaawn/yaawn-verification-commands.md`, one bullet per command — the same way it fills `.yaawn/yaawn-definition-of-done.md`:

```markdown
- `<shell command>`
- `<shell command>`
```

- Every `- ` bullet is one command, run through the shell. Backticks around the command are optional; any other line is ignored.
- The n-th command logs to `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`.

Do not write or edit this file. It is optional: if it is missing or lists no command, pre-flight reports that and the overnight verification is skipped — the manual checks in step 5 still apply. To enable the overnight verification, re-run `npx @yaawn/agent-skills` or edit the file.

### Pre-flight

```sh
npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts preflight <issue>
```

It prints the verification commands — or a note when none are configured — and checks `caffeinate`, that no verification is already running for the issue, and that the plan is fully executed — every step in `.yaawn/plans/yaawn-<issue>-progress.md` is `- [x]`. It also lists uncommitted changes, because the suites run against the working tree.

- Any `FAIL` line: stop and report it. A plan that is not fully executed means `/yaawn-execute-plan` has not finished — finish it first.
- Uncommitted changes listed: show them and ask whether to continue.
- No verification commands configured: continue with step 5 — the manual checks are the verification.

### Launch

Only when the pre-flight printed verification commands:

```sh
npx tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts run <issue>
```

Run it in an **async** terminal so it keeps running in the editor. Read the initial output:

- Sleeping-creature banner followed by the first suite starting: launched. The banner appears only once `caffeinate` is active.
- The process exited or an error is shown: failed launch. Report the lines and stop. Do not retry with other flags.

The orchestrator runs the verification commands in order and **stops at the first failure** — the remaining suites are `skipped`.

Gotchas:

- `caffeinate -s` only prevents system sleep on AC power. That is why the hand-off says to keep the Mac on power.
- Closing the editor or the terminal ends the run. Leave both open overnight.
- If a run dies, run `run` again — the suites simply rerun.

### Report and hand off

Reply with this template, filled in:

```markdown
Overnight verification for #<issue> started in the terminal.

- Suites: the verification commands from `.yaawn/yaawn-verification-commands.md` — stops at the first failure
- Output: the launch terminal, lines prefixed `[#<issue>]`; ends with each suite's state and the summary
- Stop everything: Ctrl+C in that terminal (the running suite and caffeinate end with it)
- Results: `.yaawn/plans/yaawn-<issue>-verify-summary.md`, per-suite logs `.yaawn/plans/yaawn-<issue>-verify-step-<n>.log`

Keep the Mac on power and the editor open. In the morning, read the summary at the end of the terminal, then continue with step 4.
```

## 4. Read the results in the morning

This step only applies when the overnight verification ran. With no verification commands configured, skip it — there is no summary to read.

Read `.yaawn/plans/yaawn-<issue>-verify-summary.md`. Report one line per suite — pass/fail and the failing specs only. Do not paste full logs; they are in the per-suite log files.

If a suite failed: keep the working files, report the failures, and tell the developer to fix them (resuming `/yaawn-execute-plan` if a step has to be redone) and relaunch this skill's step 3. Do not continue to the manual checks.

## 5. Manual checks for the developer

The developer verifies by hand. The checklist is the set of manual checks assigned in step 2 — each `.yaawn/yaawn-definition-of-done.md` step with its own wording and condition — plus the standing StyleGuide check. With no Definition of Done steps configured, the checklist is just the standing checks:

- [ ] StyleGuide compliance — https://zeroheight.com/2d8324aca

For the Browser matrix step, read `apps/web-app/.browserslistrc`, list the current targets for the developer, and verify the changed UI in every one of them.

## 6. Confirm with the developer

When every suite is green — or no suites were configured — present the manual checklist from step 5 and wait for the developer to confirm it. The plan is verified once the developer confirms. Leave the working files under `.yaawn/plans/` in place — the developer cleans them up manually.

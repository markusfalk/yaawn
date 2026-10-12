---
name: yaawn-verify-executed-plan
description: 'Final verification gate of the plan pipeline, run by the developer after /yaawn-execute-plan finishes. Assigns each Definition of Done step from .yaawn/yaawn-definition-of-done.md to a check, confirms the project''s verification commands with the developer and launches them as an unattended overnight task (kept awake with caffeinate, logs in .yaawn/plans/), and lists the manual checks (browser matrix, StyleGuide, translations, Backend Access Rules, API Documentation).'
argument-hint: 'GitHub issue number'
disable-model-invocation: true
---

# Verify Executed Plan

The last skill of the plan pipeline: `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-execute-plan` → `/yaawn-verify-executed-plan`. The developer runs it after `/yaawn-execute-plan` has finished. Like `/yaawn-execute-plan`, the long work runs as an unattended overnight task: the developer-confirmed verification commands run in a terminal kept awake by `caffeinate`, and the developer reads the results in the morning. It runs the verification steps that belong after execution — checking the plan itself is the earlier skills' job.

> Exempt from `.agents/instructions/yaawn-verification-gates.instructions.md`: the developer invoking this skill **is** the go-ahead. The only confirmation the skill asks for is the command list in step 3.1.

Out of scope: implementing or fixing anything, writing or editing plans, editing the issue. On failure, report and stop — fixing is `/yaawn-execute-plan`'s job.

## 1. Load the context

- Ask for the issue number if it is not given.
- Read the issue with `gh issue view <number>` and work from its "Implementation Plan" section.
- Read `.yaawn/plans/yaawn-<issue>-progress.md`.
- Read `.yaawn/yaawn-definition-of-done.md` — the source of truth for the standard Definition of Done steps, not the issue template.

## 2. Assign every Definition of Done step

`.yaawn/yaawn-definition-of-done.md` is the source of truth for the standard steps — not the issue template. Confirm the "#### Definition of Done" subsection of the issue's LLM Plan carries those steps. Every step — standard or customized by the plan — must be accounted for in exactly one of three places: marked done in the progress log, covered by a confirmed command in step 3, or a manual check in step 5.

Assignment rule: a step about tests passing (the regression test) is covered by the confirmed commands in step 3. Every other step is a manual check in step 5, keeping its wording and condition from the docs file (e.g. "if the UI changed").

## 3. Launch the overnight verification

An orchestrator ([scripts/overnight.ts](./scripts/overnight.ts)) runs the verification unattended in a terminal, kept awake by `caffeinate` — the same shape as `/yaawn-execute-plan`. All suite output streams to that terminal, each line prefixed `[#<issue>]`, and every suite also writes a log under `.yaawn/plans/`.

The orchestrator runs whatever commands the developer confirmed — the skill does not assume a project's verification commands. If `.yaawn/plans/yaawn-<issue>-verify-summary.md` exists, an overnight verification already finished — skip to step 4. To re-verify after fixes, delete that file first, then launch again.

Run all commands from the repo root.

### 3.1 Confirm the verification commands

The confirmed commands must cover the Definition of Done step about tests passing. Find the project's verification commands — read `package.json` scripts, and `nx.json` if the project uses nx — and propose them to the developer as an ordered list. Propose only commands that exist in the project. The run stops at the first failure, so order matters: cheapest and most likely to fail first (lint, typecheck, unit tests), e2e last.

For nx projects, propose:

1. `pnpm exec nx affected -t lint typecheck test`
2. `pnpm exec nx affected -t e2e e2e-user-journey` (chromium-only — this covers `apps/playwright-e2e` and `apps/smoke-tests`)

`nx affected` defaults to base `origin/main` (`defaultBase` in `nx.json`) — that covers the whole branch. Do not narrow the base to `HEAD~1`.

Present the list and **wait for the developer to confirm** — they can edit, add, remove, or reorder commands. Then write the confirmed list to `.yaawn/plans/yaawn-<issue>-verify-suites.json` (`mkdir -p .yaawn/plans` first):

```json
[
  {
    "name": "lint-typecheck-test",
    "command": "pnpm exec nx affected -t lint typecheck test"
  },
  {
    "name": "e2e",
    "command": "pnpm exec nx affected -t e2e e2e-user-journey"
  }
]
```

- `name`: short kebab-case — it becomes the log file name (`.yaawn/plans/yaawn-<issue>-verify-<name>.log`).
- `command`: the exact command, run through the shell.

This file is the record of what the overnight run executes — preflight and launch both read it.

### Pre-flight

```sh
pnpm exec tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts preflight <issue>
```

It prints the confirmed suites and checks `caffeinate`, that no verification is already running for the issue, that the confirmed suites file exists and is valid, and that the plan is fully executed — every step in `.yaawn/plans/yaawn-<issue>-progress.md` is `- [x]`. It also lists uncommitted changes, because the suites run against the working tree.

- Any `FAIL` line: stop and report it. A plan that is not fully executed means `/yaawn-execute-plan` has not finished — finish it first. A missing suites file means step 3.1 was skipped — confirm the commands first.
- Uncommitted changes listed: show them and ask whether to continue.

### Launch

```sh
pnpm exec tsx .agents/skills/yaawn-verify-executed-plan/scripts/overnight.ts run <issue>
```

Run it in an **async** terminal so it keeps running in the editor. Read the initial output:

- Sleeping-creature banner followed by the first suite starting: launched. The banner appears only once `caffeinate` is active.
- The process exited or an error is shown: failed launch. Report the lines and stop. Do not retry with other flags.

The orchestrator runs the confirmed suites in order and **stops at the first failure** — the remaining suites are `skipped`.

Gotchas:

- `caffeinate -s` only prevents system sleep on AC power. That is why the hand-off says to keep the Mac on power.
- Closing the editor or the terminal ends the run. Leave both open overnight.
- If a run dies, run `run` again — the suites simply rerun.

### Report and hand off

Reply with this template, filled in:

```markdown
Overnight verification for #<issue> started in the terminal.

- Suites: the confirmed commands from `.yaawn/plans/yaawn-<issue>-verify-suites.json` — stops at the first failure
- Output: the launch terminal, lines prefixed `[#<issue>]`; ends with each suite's state and the summary
- Stop everything: Ctrl+C in that terminal (the running suite and caffeinate end with it)
- Results: `.yaawn/plans/yaawn-<issue>-verify-summary.md`, per-suite logs `.yaawn/plans/yaawn-<issue>-verify-<name>.log`

Keep the Mac on power and the editor open. In the morning, read the summary at the end of the terminal, then continue with step 4.
```

## 4. Read the results in the morning

Read `.yaawn/plans/yaawn-<issue>-verify-summary.md`. Report one line per suite — pass/fail and the failing specs only. Do not paste full logs; they are in the per-suite log files.

If a suite failed: keep the working files, report the failures, and tell the developer to fix them (resuming `/yaawn-execute-plan` if a step has to be redone) and relaunch this skill's step 3. Do not continue to the manual checks.

## 5. Manual checks for the developer

Automated e2e stays chromium-only; do not propose Playwright runs for the other browsers. The developer verifies by hand. The checklist is the set of manual checks assigned in step 2 — each `.yaawn/yaawn-definition-of-done.md` step with its own wording and condition — plus the standing StyleGuide check:

- [ ] StyleGuide compliance — https://zeroheight.com/2d8324aca

For the Browser matrix step, read `apps/web-app/.browserslistrc`, list the current targets for the developer, and verify the changed UI in every one of them.

## 6. Confirm with the developer

When every suite is green, present the manual checklist from step 5 and wait for the developer to confirm it. The plan is verified once the developer confirms. Leave the working files under `.yaawn/plans/` in place — the developer cleans them up manually.

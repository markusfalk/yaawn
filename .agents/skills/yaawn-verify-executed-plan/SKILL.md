---
name: yaawn-verify-executed-plan
description: 'Final verification gate of the plan pipeline, run by the developer after /yaawn-execute-plan finishes. Assigns each Definition of Done step from docs/definition-of-done.md to a check, runs the affected lint, typecheck, unit, and e2e suites, and lists the manual checks (browser matrix, StyleGuide, translations, Backend Access Rules, API Documentation).'
argument-hint: 'GitHub issue number'
disable-model-invocation: true
---

# Verify Executed Plan

The last skill of the plan pipeline: `/yaawn-create-plan` → `/yaawn-save-plan` → `/yaawn-execute-plan` → `/yaawn-verify-executed-plan`. The developer runs it by hand after `/yaawn-execute-plan` has finished. It runs the verification steps that belong after execution — checking the plan itself is the earlier skills' job.

> Exempt from `.agents/instructions/yaawn-verification-gates.instructions.md`: the developer invoking this skill **is** the go-ahead. Run the suites below without asking again.

Out of scope: implementing or fixing anything, writing or editing plans, editing the issue. On failure, report and stop — fixing is `/yaawn-execute-plan`'s job.

## 1. Load the context

- Ask for the issue number if it is not given.
- Read the issue with `gh issue view <number>` and work from its "Implementation Plan" section.
- Read `tmp/plans/<issue>-progress.md`.
- Read `docs/definition-of-done.md` — the source of truth for the standard Definition of Done steps, not the issue template.

## 2. Assign every Definition of Done step

`docs/definition-of-done.md` is the source of truth for the standard steps — not the issue template. Confirm the "#### Definition of Done" subsection of the issue's LLM Plan carries those steps. Every step — standard or customized by the plan — must be accounted for in exactly one of three places: marked done in the progress log, covered by a command in step 3, or a manual check in step 4.

Assignment rule: a step about tests passing (the regression test) is covered by the automated suites in step 3. Every other step is a manual check in step 4, keeping its wording and condition from the docs file (e.g. "if the UI changed").

## 3. Run the verification suites (from /yaawn-parallelize-plan and /yaawn-execute-plan)

`nx affected` defaults to base `origin/main` (`defaultBase` in `nx.json`) — that covers the whole branch. Do not narrow the base to `HEAD~1`.

Run lint, typecheck, and unit tests in one combined command:

```bash
pnpm exec nx affected -t lint typecheck test
```

Then the e2e suites (chromium-only — this covers `apps/playwright-e2e` and `apps/smoke-tests`):

```bash
pnpm exec nx affected -t e2e e2e-user-journey
```

Report one line per suite — pass/fail and the failing specs only. Do not paste full logs. If a suite fails, stop before the next one: keep the working files, report the failures, and tell the developer to fix them (resuming `/yaawn-execute-plan` if a step has to be redone) and re-run this skill.

## 4. Manual checks for the developer

Automated e2e stays chromium-only; do not propose Playwright runs for the other browsers. The developer verifies by hand. The checklist is the set of manual checks assigned in step 2 — each `docs/definition-of-done.md` step with its own wording and condition — plus the standing StyleGuide check:

- [ ] StyleGuide compliance — https://zeroheight.com/2d8324aca

For the Browser matrix step, read `apps/web-app/.browserslistrc`, list the current targets for the developer, and verify the changed UI in every one of them.

## 5. Clean up (from /yaawn-execute-plan)

When every suite is green, present the manual checklist from step 4 and wait for the developer to confirm it. The plan is verified once the developer confirms. Then remove the working files:

```bash
rm tmp/plans/<issue>-progress.md tmp/plans/<issue>-llm-plan.md tmp/plans/<issue>-summary.md
```

If anything failed, keep them — the progress log is needed to resume.

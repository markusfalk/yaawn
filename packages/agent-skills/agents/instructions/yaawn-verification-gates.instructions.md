---
applyTo: '**'
description: 'Propose final verification steps (test suites, lint, e2e, smoke, builds) and wait for a go-ahead before running them.'
---

## Verification Gates

### When this applies

Whenever you implement an issue, a plan, a story, or a prompt. This includes every skill,
prompt, agent, and subagent involved in that work.

### The rule

**Propose final verification runs and wait for a go-ahead before starting them.**

Final verification steps are:

- Unit or integration test suites (`nx test`, `nx run <project>:test`, `nx run-many`, `nx affected -t test`)
- Lint runs (`nx lint`, `nx affected -t lint`)
- E2E and smoke test suites (Playwright, Cypress, `user-journey-e2e`, `smoke-tests`)
- Builds and type-checks whose purpose is to demonstrate completion, not to unblock current work

When the implementation is finished:

1. Summarise what changed.
2. List the exact commands you would run.
3. Ask whether to run them and wait for the answer.

### Still allowed without asking

- A single targeted run while you are working — one spec file, or `nx test <lib> -t "case"` —
  to close a red-green-refactor TDD cycle (a failing test made to pass) or confirm a
  hypothesis while debugging.
- Reading errors the editor already reports.
- Anything the human explicitly asks you to run in that message.

### Exempt

A skill whose entire purpose is running or repairing tests: `yaawn-verify-executed-plan`. Invoking
it **is** the approval — it runs without asking again.

### Why

Full suites, e2e, and smoke runs are slow and expensive, and the human decides when the work
is ready for them.

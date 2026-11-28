# Review: #180 — API & contract design, whole-change pass

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The parts fit together and are good enough to ship from an API view. `--agent`, the wizard options, the settings file, the model defaults and the link layout all check against the one registry, and the payload and the CLI fail closed the same way. One small gap: the `--agent` help text still writes the agent list out by hand.

## Findings

### 1. The `--agent` help text writes the agent list out by hand, while its error message reads it from the registry

- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:190`
- **What is wrong:** Design decision 3 makes `yaawn-agents.json` (part 1) the one agent list, and says #181 "adds exactly one JSON entry". Across the parts, every other place in the CLI's agent contract now follows that file. The `invalidAgent` error fills `{agents}` from `agents()` (`run.ts:226`, part 2). Tests pin the wizard's agent options to `agents()` (`config.test.ts:232`, `:268`). Tests also pin the link layout to `agents()` (`link.test.ts:831`, part 3). The `--agent` line of the help text (part 3) is the exception: it writes `claude, vibe or codex` out by hand, and `run.test.ts:67` checks that exact string. With one more registry entry, `--agent <new>` is accepted and the error message lists the new agent, but `--help` still names only three agents, and no test fails. So the documented CLI contract silently disagrees with the accepted one.
- **Suggested change:** In `packages/workflow/config/wizard.json`, replace `claude, vibe or\n                   codex` in the `help` message with an `{agents}` placeholder. In `packages/workflow/cli/src/cli/version.ts` `helpText`, fill it from `agents()`, the way `invalidAgent` already does. Change the assertion at `packages/workflow/cli/src/cli/run.test.ts:67` so it builds its expected text from `agents()` instead of the literal list.

# Review: #180 — Maintainability & clean code, whole-change pass

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The parts fit together: one registry, read by the payload (part 1) and the CLI (part 2), with consistent `retired-agent` fixtures and per-agent guards. Only two small seams show across parts: the twin name rules don't point at each other, and the registry comment claims more coverage than part 2's code gets. Good enough to ship.

## Findings

### 1. The twin agent-name rules in part 1 and part 2 do not point at each other

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/agents.ts:31`
- **What is wrong:** The registry format is written out twice. Part 2 has `AGENT_NAME_PATTERN` plus the non-empty and duplicate checks in `decodeAgentNames`. Part 1 has `namePattern` plus the same checks in `checkedAgentNames` (`packages/workflow/agents/lib/yaawn-agents.ts:17`). Earlier finding #9 added a test that keeps them in agreement. Still, neither source names its twin. The CLI comment names no payload reader, and the payload comment only says "the installer reads too". So someone editing one rule learns about the other only when the contract test fails. The CLI already has a convention for this kind of pair: `review-perspectives.ts:15` says "The same rules as the payload's own reader (agents/lib/yaawn-review-perspectives.ts)." The new pair breaks that convention (clean-code: keep related code discoverable, consistency).
- **Suggested change:** In `packages/workflow/cli/src/config/agents.ts`, add the same kind of comment above `AGENT_NAME_PATTERN`: "The same rules as the payload's own reader (agents/lib/yaawn-agents.ts, checkedAgentNames); a contract test in config.test.ts keeps them equal." In `packages/workflow/agents/lib/yaawn-agents.ts`, name `decodeAgentNames` in `cli/src/config/agents.ts` in the comment above `namePattern`.

### 2. The registry comment says contract tests cover every per-agent table, but part 2's tables are not covered

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-agents.ts:10`
- **What is wrong:** Part 1's comment says registry contract tests "run every name in agentNames through each table". It lists four test files: `agent.test.ts`, `usage.test.ts`, `session-usage.test.ts` and `failure-causes.test.ts`. Part 2's per-agent code works differently, and the comment does not describe it:
  - `sessionIdVariables` in `step-session.ts:80` is keyed by `AgentName` but leaves out Vibe on purpose.
  - `sessionLogFiles` (`step-session.ts:250`) and `windowRecord` (`step-usage.ts:451`) switch over the closed `AgentSession` union.

  None of these has an `it.each(agentNames)` test. A reader who trusts the comment will think that a new agent which passes those four suites is fully wired, but step usage would record nothing for it. The comment is misleading, and a hand-kept list of test files drifts as tables are added (clean-code comments: no misleading or redundant comments).
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-agents.ts`, drop the list of test file names. Reword the comment so it claims coverage only for the per-agent lookups that must hold an entry for every agent. Also say that the step-usage session readers (`step-session.ts`, `step-usage.ts`) key on the typed `AgentSession` union and need their own branch for a new agent.

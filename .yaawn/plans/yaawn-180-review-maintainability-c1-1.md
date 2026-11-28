# Review: #180 — Maintainability & clean code, part 1 of 3

## Verdict

blocking: 0
findings: 4
judged: yes
reviewed: all

The removal is clean: the Copilot code, fixtures, flags table, and docs are gone, with no dead helpers left in `peak.ts`, `session-specs.ts`, or `yaawn-tokens.ts`. What remains are small leftovers: a lookup table that no longer varies, an uneven missing-entry guard, and two misplaced or overclaiming test names. Good enough to ship.

## Findings

### 1. `usageExtensions` now maps every agent to "" — a lookup table with nothing left to look up

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:69`
- **What is wrong:** With Copilot's `.json` gone, `usageExtensions` holds `""` for claude, vibe, and codex alike. Yet the change keeps the table, the exported `usageExtension()` that goes through the `agentEntry` guard, and two new tests for it (`agent.test.ts`, the `usageExtension` describe), and every future agent must add an entry that has to be `""`. That is needless complexity and speculative generality (clean-code, simple-design-and-code-smells: YAGNI, dead code). The comment above the table is also out of date: it explains only Claude and Codex, while Vibe gets `""` too because its usage path is a directory.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, remove `usageExtensions` and `usageExtension`, and have `usageReportPath` in `session-files.ts` build `…-usage` with no suffix. Remove the `usageExtension` describe in `agent.test.ts`. If a per-agent suffix is wanted for a later agent, add it back then.

### 2. A missing per-agent entry is guarded four different ways

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts:85`
- **What is wrong:** `AgentName` is now `string`, so the change adds an `Object.hasOwn` guard in front of each per-agent table, and each guard behaves differently. `agentEntry` throws "no … for the X agent" (`agent.ts:305`), `agentToolFailure` returns that text as a failure (`agent.ts:295`), `agentCli` throws its own copy of the message (`agent.ts:571`), and `expiredLoginText` returns a fixed text that is tested never to name the agent. Meanwhile the `agent.ts` comment says naming an allow-listed agent "echoes no free text". The same rule is written out three times, under two opposite policies on whether the name may be shown. Readers cannot tell which policy holds (clean-code: DRY, consistency).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`, either name the agent like the `agent.ts` guards do, or add a one-line comment saying why this text must stay generic. In `agent.ts`, let `agentToolFailure` and `agentCli` use the same missing-entry check as `agentEntry`, for example a shared `hasAgentEntry(table, agent)`, so the rule exists once.

### 3. Tests about every agent sit in the `agentCli: codex` describe block

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:307`
- **What is wrong:** These new tests are not about Codex: "throws for an agent it has no command for instead of starting some other agent" and the registry contract `it.each(agentNames)("runs the registry agent %s on its own binary")`. They were still added inside `describe("agentCli: codex")`. Anyone looking for the registry contract or the unknown-agent guard will not find them under that heading (clean-code unit-tests: readable, one concept per block).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, move the two tests into the general `describe("agentCli")` block, or into a new `describe("agentCli: registry")`, next to the `transcriptExtension` and `usageExtension` registry tests.

### 4. Test title claims "any agent's error output" but runs only vibe

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts:314`
- **What is wrong:** The new table is named "classifies %s on any agent's error output", and its comment says the phrasings are matched against every agent's error output. But every row calls `classifySession("vibe", …)` and expects `expiredLogin("vibe")`. The title promises more than the test checks, so a reader cannot tell whether vibe is a stand-in or the only agent covered (clean-code unit-tests: descriptive names that match the behaviour tested).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`, either rename the test to "classifies %s on vibe's error output" and state in the comment that vibe stands in for every agent, or run the rows with `it.each` over the agents whose stderr is scanned unfiltered.

## Digest

- Part 1 removes Copilot from the payload core: `agent.ts` (args, sign-in check, transcript/usage extension, `transcriptFromStdout`, session name/id), `peak.ts` (Copilot peak readers, `copilotEventsPath`), `session-specs.ts` (`nameSuffix`, `sessionId`, `sessionName`), `yaawn-tokens.ts` (`copilotTokens`), `failure-causes.ts` (login command), and the model/effort defaults JSON.
- It adds the single agent registry `agents/lib/yaawn-agents.json` (`["claude","vibe","codex"]`). `yaawn-agents.ts` loads it, checks it with `checkedAgentNames` (fail closed, error names the position only), and exports `agentNames` plus `AgentName = string`.
- Because `AgentName` is now `string`, the per-agent tables in `agent.ts` and `failure-causes.ts` get `Object.hasOwn` guards, and `it.each(agentNames)` registry contract tests replace the compile-time coverage check.
- It switches every Copilot fixture in the part's tests to claude, vibe, or codex. It moves the generic symlink, FIFO, and oversize-line coverage from `copilotPeak` to `codexPeak`, and the shared classifier phrasings to a vibe-based table.
- Docs: the README, `SKILL.md`, `index.html`, and the Codex instruction file drop every Copilot mention, the Copilot flag table, the `.github` link rows, and the changelog's "Drop support" item. `index.html` keeps its changelog history.
- Wiring: `package.json` `test` and `eslint.config.mjs` include the new `packages/workflow/shipped-surfaces.test.ts` (part 3).
- Expects from the rest: the CLI (part 2/3) reads the same `yaawn-agents.json` with matching rules. `session-usage.ts`, `usage.ts`, and `step-usage.ts` (part 2) drop their Copilot branches and carry their own registry contract tests, which the `yaawn-agents.ts` comment names. `session-files.ts` still calls `usageExtension`.

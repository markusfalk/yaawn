# Review: #181 — Maintainability & clean code, part 1 of 3

## Verdict

blocking: 0
findings: 4
judged: yes
reviewed: all

Part 1 is clean and well named, its tests are readable, and the bridge copy follows design decision 6. The four findings are non-blocking structure and readability debt: related Antigravity code is spread across modules, a test checks several things at once, and two sibling helpers take their parameters in different orders. Good enough to ship.

## Findings

### 1. Antigravity pre-flight advisories are split between agent.ts and antigravity-warnings.ts, which imports generic version helpers back from agent.ts

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:668`
- **What is wrong:** The pre-flight advisories for Antigravity live in two modules. `antigravityEffortWarnings`, `antigravityEffortWarning` and `slugEffortOverride` (agent.ts:640–672) sit in the 895-line agent.ts, while the quota and version advisories sit in the new `antigravity-warnings.ts`. preflight.ts has to merge the two. `antigravity-warnings.ts` also imports the generic helpers `firstVersion` and `isVersionBelow` (agent.ts:135, 140) from agent.ts, so the small advisory module depends on the large session-command module just to parse a version. This breaks "Keep related code together" and SRP from the clean-code instructions: agent.ts now builds commands, checks sign-in, parses versions and writes advisory text.
- **Suggested change:** Move `firstVersion` and `isVersionBelow` out of `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` into a small module, for example `scripts/versions.ts`, and import them from there in agent.ts and antigravity-warnings.ts. Move `antigravityEffortWarnings`, `antigravityEffortWarning` and `slugEffortOverride` into `antigravity-warnings.ts` next to `antigravityWarnings`. agent.ts then exports only what they read: `sessionModel`, plus a narrow accessor for the saved effort, since `configuredEffort` is private today.

### 2. The binary-to-agent mapping is split between yaawn-agents.ts and yaawn-processes.ts

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-processes.ts:124`
- **What is wrong:** `yaawn-agents.ts` owns the rule "antigravity runs as agy" (`renamedBinaries`, `agentBinary`) and exports the raw inverse map `agentOfRenamedBinary`. `yaawn-processes.ts` then rebuilds a second set from it, `renamedAgents`, and keeps the rest of the rule in `agentNameOf`: a registry name whose agent has a renamed binary never counts as a binary. The comment "Agents whose binary is not named after the agent: Antigravity runs as agy" is repeated word for word in both files. The next renamed agent means editing the mapping in one file and checking the inverse logic in the other.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-agents.ts`, add `agentOfBinary(binary: string): AgentName | undefined` next to `agentBinary`. It returns the mapped agent for a renamed binary, `undefined` for a registry name that has a renamed binary, and the binary itself otherwise. Keep `agentOfRenamedBinary` private. In `packages/workflow/agents/lib/yaawn-processes.ts`, drop `renamedAgents` and the duplicated comment, and leave `agentNameOf` with only the codex release-binary case before it delegates to `agentOfBinary`.

### 3. One test checks three behaviors with two acts

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:978`
- **What is wrong:** "fails until agy signed in once, then passes with no version probe" acts twice and asserts three things: it fails without the folder, it passes once the folder exists, and it runs no version probe. A failure does not show which behavior broke. This breaks "One assert per test" and the AAA pattern from the clean-code instructions. The rest of the new antigravity tests keep to one behavior each.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, split the test into "passes once agy signed in" (create `agyHome`, expect `null`) and "runs no version probe for agy" (expect `execFileMock` not called). The not-signed-in case is already covered by "does not count a Gemini API key alone…" and the first test of the block.

### 4. Sibling effort helpers take model and kind in opposite orders

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:640`
- **What is wrong:** `antigravityEffortArgs(model, kind)` (agent.ts:636) and `slugEffortOverride(kind, model, effort)` (agent.ts:640) are neighbors that read the same slug pattern but take `model` and `kind` in opposite orders. Both are strings, so a swapped call type-checks and fails silently. Nearby helpers such as `configuredEffort(model, kind)` put `model` first.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, change `slugEffortOverride` to `(model, kind, effort)` to match `antigravityEffortArgs` and `configuredEffort`, and update its one caller in `antigravityEffortWarning`.

## Digest

- Part 1 adds `antigravity` to the agent registry (`yaawn-agents.json`), its default models and efforts, and `agentBinary`/`agentOfRenamedBinary` so the agent runs as `agy`.
- `yaawn-processes.ts` detects leftover `agy` processes as antigravity lane sessions and ignores a process named `antigravity`.
- `yaawn-tokens.ts` adds `antigravityTokens`, which turns a stream-json result `usage` into input, cached and output tokens, with thinking tokens counted as output.
- agent.ts adds the `agy -p … --output-format stream-json` command line: validated model and effort, `--effort` only for slugs without an effort suffix, `--print-timeout`, and `--conversation <id>` from `AgentSession.resumeConversation`.
- agent.ts adds the sign-in check (the agy home folder or `AGY_ADC_AUTH`, plus an optional `agy models` smoke behind `authSmoke`), the transcript extension, and `antigravityEffortWarnings`.
- agent.ts also adds the shared helpers `firstVersion` and `isVersionBelow`, now used for the claude version check too.
- `antigravity-resume.ts` offers `interruptedConversation(transcriptPath)`, `isSuccessResult` and `conversationIdPattern`.
- `antigravity-warnings.ts` offers `antigravityWarnings()`: the quota warning plus a version advisory.
- The new bridge `yaawn-antigravity.instructions.md` is added, and the Codex bridge now skips it. README, the implement SKILL.md, index.html and the glossary name Antigravity as experimental.
- It expects part 2 to call `agentToolFailure(agent, { authSmoke: true })` and both warning functions from preflight.ts, to set `resumeConversation` from `interruptedConversation` in the session runner, and to use `isSuccessResult` in session-retry.ts.
- It expects part 2 to read usage via `antigravityTokens`.
- It expects parts 2 and 3 to link `AGENTS.md` to the new bridge in the linker and wizard.

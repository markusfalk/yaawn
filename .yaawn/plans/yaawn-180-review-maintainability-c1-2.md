# Review: #180 — Maintainability & clean code, part 2 of 3

## Verdict

blocking: 0
findings: 7
judged: yes
reviewed: all

The removals are clean: no Copilot code is left dead, and every import that was only used by Copilot code went with it. What remains are readability nits: a second package-root rule, a filter trick in `install.ts`, and some leftovers from renaming the test fixtures. The part is good enough to ship.

## Findings

### 1. `agents.ts` adds a second, different package-root rule and a hidden module cache

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/agents.ts:66`
- **What is wrong:** `packageRoot()` works out the package root on its own from `import.meta.url`, with its own `dist`/source split. The CLI already has `resolvePackageRoot` in `cli/package-root.ts`, which `run.ts` passes through the session. The sibling agent-lib readers in `config.ts` read `yaawn-model-defaults.json`, `yaawn-effort-defaults.json` and `yaawn-review-perspectives.json` with `contain(packageRoot, AGENT_LIB_DIR, …)` and that passed-in root. Only the registry uses its own root rule plus a module-level `let registry` cache. So the build layout is now encoded in two places that can drift apart. It also means the registry ignores the root the test harness copies, while every other agent-lib file honours it. This breaks the clean-code rules on DRY, one source of truth, and hidden global state.
- **Suggested change:** In `packages/workflow/cli/src/config/agents.ts`, keep the source/`dist` rule but name and document it as the one place that knows both layouts. For example, rename it `moduleRelativePackageRoot` and add a comment that cross-references `resolvePackageRoot`, saying why the registry cannot take the session's `packageRoot` (`agents()` and `isAgent` have no parameter). Or let `registeredAgents` take the root once from `loadConfig`, like the other agent-lib files.

### 2. A filter trick builds the zero-or-one fallback agent list

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install.ts:151`
- **What is wrong:** `linked.length > 0 && this.requestedAgent === undefined ? linked : [this.requestedAgent].filter((agent) => agent !== undefined)` wraps a maybe-undefined value in an array and then filters it back out. The reader has to replay the steps to see that this means "the requested agent, else the linked ones". That is the kind of clever trick the declarative instructions warn about. The `linked.length > 0` guard is also redundant: when nothing is requested and nothing is linked, `linked` is already `[]`.
- **Suggested change:** In `packages/workflow/cli/src/cli/install.ts`, replace the whole expression with `repoAgents: this.requestedAgent === undefined ? linked : [this.requestedAgent],`. It gives the same result in all three cases.

### 3. The fixture switch left two near-identical Claude window-usage tests and two ways to the same transcript

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts:145`
- **What is wrong:** The former Copilot test "logs a … step's usage from its start marker to its finish, main agent and subagents together" now covers the same ground as "logs a Claude step's usage over the window, each message once, subagent transcripts included" (`:820`): the same Claude transcript, window and subagent folder. `beforeEach` now also creates `-Users-dev-yaawn` and `transcriptPath`, while `claudeProject()` (`:742`) creates that folder again. Tests at `:821` and `:1188` rebuild `path.join(claudeProject(), `${claudeSessionId}.jsonl`)`, which is `transcriptPath`. That duplication makes a reader wonder whether the paths differ.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`, keep one of the two window-usage tests, or make `:145` test only what `:820` does not. Replace `claudeProject()` and the rebuilt paths with `transcriptPath` and `path.dirname(transcriptPath)`.

### 4. `context()` now silently means "a Claude session without its session id"

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts:107`
- **What is wrong:** The comment says `context()` is "a command run in a session whose agent names no session, like Vibe". Most tests now pair it with `startInClaude(…)`. A Claude session without `CLAUDE_CODE_SESSION_ID` is a state `step-session.ts` says Claude Code never produces. The reader cannot tell from the test which tests depend on the missing id, like "no session id picks one", and which use it by accident.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`, update the comment on `context` to say the tests use it for a Claude session whose id is deliberately unknown. Or let `startInClaude` default to `claudeContext(startedAt)` and pass `context(...)` only in the tests that need an unnamed session.

### 5. The new registry tests copy the production error text into a negative assertion

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts:161`
- **What is wrong:** "has a peak reader for the registry agent %s" asserts `tail` does not contain a hand-copied `no peak from the review-1 session: no peak reader for the ${agent} agent`. "has a usage reader…" (`usage.test.ts:129`) does the same with `.not.toThrow(...)`. The message literal now lives in both the source and the tests. A negative assertion on a copy keeps passing after the wording changes, so a reader cannot trust what these tests guard.
- **Suggested change:** In `session-usage.test.ts` and `usage.test.ts`, assert on a stable fragment shared with the source, e.g. `expect(tail.join("\n")).not.toMatch(/no peak reader/)` and `.not.toThrow(/no usage reader/)`. Add a positive check next to it in the same test, the way the `retired-agent` test does for the throw.

### 6. The `retired-agent` usage test writes a leftover Copilot-shaped fixture

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts:121`
- **What is wrong:** The test writes `{ agentMetrics: {} }`, which is the shape of the removed Copilot usage report, to a file. Its title says "without reading the usage path", but nothing shows why the file exists or that it is never read. The fixture is noise left over from deleted code.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts`, drop the `writeFileSync` and pass a path that does not exist (e.g. `path.join(dir, "missing.json")`). The expected "no usage reader" error then shows that the path was never read.

### 7. A mechanical rename left an ungrammatical fixture comment

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts:312`
- **What is wrong:** "Every stage runs on the vibe the boundary acts out." comes from a search-and-replace of "the copilot". It no longer reads as a sentence, so it is a small clean-code naming and comment nit.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`, change it to "Every stage runs on Vibe, the agent the boundary acts out."

## Digest

- Removes Copilot from the overnight-run scripts: sessions and the session-id variable (`step-session.ts`), window usage and peak (`step-usage.ts`), usage report (`usage.ts`), peak dispatch (`session-usage.ts`), and the session name, transcript and session-id args passed to `agentCli` (`sessions.ts`).
- `sessions.ts` now always writes the transcript from stdout. It expects part 1's `agentCli` and `SessionSpec` to drop `name`, `sessionId`, `nameSuffix` and `transcriptFromStdout`.
- `readSessionUsage` and `sessionPeak` now fail closed for an agent without a reader. New `it.each(agentNames)` tests cover every agent in the registry.
- CLI: `config/agents.ts` reads `agents/lib/yaawn-agents.json` (part 1) and exports `AGENTS_FILE`, `AGENT_LIB_DIR` and `decodeAgentNames` for `config.ts`/`index.ts` (part 3). `Agent` is now `string`, and `DEFAULT_AGENT` and `AGENT_COPILOT` are gone.
- `install.ts` has no default agent any more: with no flag and no links, the wizard asks (AC-2). `helpText` fills `{agents}` from the registry, which expects `wizard.json` (part 3) to hold the placeholder (AC-4).
- `yaawn-grilling.md` and `yaawn-instructions/SKILL.md` drop their Copilot mentions (AC-6).
- Tests switch their Copilot fixtures to claude/vibe/codex. CLI tests cover `--agent copilot` rejected with the registry list (AC-3), help without copilot, and no preselected agent.
- Expects part 3's linker to give codex its `.agents/skills/<skill>` links. The install and uninstall tests check them.

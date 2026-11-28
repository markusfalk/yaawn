# Review: #181 — Maintainability & clean code, part 2 of 3

## Verdict

blocking: 0
findings: 7
judged: yes
reviewed: all

The part adds Antigravity as small, consistent branches beside the existing agents and is good enough to ship. The findings are non-blocking: a duplicated record check, a duplicated home path, a side effect hidden in an argument, repeated test fixtures, one overloaded test, and two unclear signatures or docblocks.

## Findings

### 1. antigravityResultErrorLines re-implements the file's isRecord check inline and casts twice

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:271`
- **What is wrong:** The new function checks `typeof event !== "object" || event === null || Array.isArray(event)`, then `event as Record<string, unknown>`, and runs the same check again by hand for `fields.error` with another cast. `session-retry.ts:648` already declares the `isRecord` type guard for exactly this. The duplicate check breaks DRY, and the casts hide what the guard would narrow for free.
- **Suggested change:** In `session-retry.ts`, start with `if (!isRecord(event)) return [];` and work on the narrowed `event`. Compute the nested message as `const nestedError = isRecord(event.error) ? event.error.message : undefined;` and drop both `as Record<string, unknown>` casts.

### 2. The agy home path is hard-coded a second time instead of shared like codexHome()

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:787`
- **What is wrong:** `path.join(homedir(), ".gemini", "antigravity-cli")` is written out here and again in `agent.ts:330` (the sign-in check). Codex keeps the same knowledge in one place, `codexHome()` in `codex-rollout.ts`. If agy moves its home, both literals have to change together. That is duplicated knowledge (DRY) and a magic path.
- **Suggested change:** In `step-usage.ts`, replace the inline `path.join(...)` with a named `antigravityHome()` helper, exported from one module (e.g. next to the other Antigravity helpers). Have the sign-in check in `agent.ts` call the same helper, so the path lives in one place.

### 3. resumedConversation hides a tail write and an ordering constraint inside an argument expression

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts:111`
- **What is wrong:** `resumeConversation: resumedConversation(spec, tail)` sits inside the `agentCli` options literal, but it does two more things. It pushes a line to `tail`, which is a side effect in what reads as a query (command-query separation). It also must run before `writeTranscript` truncates the same file a few lines below. That temporal coupling is visible only from the comment above the helper, not from `startSession` itself, so moving the property or reordering `startSession` would silently break resume.
- **Suggested change:** In `sessions.ts`, hoist the call to the top of `startSession` as a named step: `const resumeConversation = resumedConversation(spec, tail); // before writeTranscript truncates the transcript`. Pass the const into `agentCli`, so the order and the side effect show at the orchestration site.

### 4. A third verbatim copy of the SessionHandle literal and the SessionSpec cast in the recordUsage tests

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts:142`
- **What is wrong:** The new antigravity test repeats the same 11-line `SessionHandle` object (timeouts, AbortController, empty maps) and the `{ agent, target, label, usagePath } as unknown as SessionSpec` cast that the two tests above already spell out. Only `laneAgent` and the spec fields differ. The noise buries what the test varies and makes the fixtures change in three places (test readability, DRY).
- **Suggested change:** In `session-usage.test.ts`, extract `handleFor(laneAgent: AgentName): SessionHandle` and `specFor(agent, title, usagePath): SessionSpec` helpers at the top of the `recordUsage` describe, and use them in all three tests.

### 5. One Antigravity step-usage test packs four behaviours behind hand-summed expectations

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts:1147`
- **What is wrong:** The test checks the window bounds, skipping a non-JSON line, skipping a line without a timestamp, skipping a negative count, and the null peak, all in one fixture. The expected `4_000` / `2_400` / `120` make the reader find and add up the two in-window turns, among nine lines, to see which lines were dropped and why. That breaks the project rule "one assert per test / each test should verify one specific behavior" and is hard to read.
- **Suggested change:** In `step-usage.test.ts`, keep this test on the window (two in-window turns, one before, one after) and move the malformed-line cases (`"not json"`, no timestamp, `input_tokens: -1`) into a separate test named e.g. "skips malformed agy transcript lines without hiding the valid ones", with a single valid turn as the expected total.

### 6. Installer.linkedAgents takes `readonly string[]` for values already narrowed to Agent, under a name that differs from the callee's

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install.ts:183`
- **What is wrong:** The caller at `install.ts:115` filters with `isAgent`, so the values are `Agent[]`, but the parameter widens them back to `string[]`. It is called `stageAgents` here and `claimed` in `link/uninstall.ts`'s `linkedAgents`, so one concept goes by two names across the call. The docblock ("counting each saved stage agent that holds a link it shares with another agent") also needs the implementation to make sense.
- **Suggested change:** In `install.ts`, type the parameter as `readonly Agent[]` and give it one name used on both sides (e.g. `savedStageAgents`). Name the filtered value at the call site (`const savedStageAgents = Object.values(previousAgents ?? {}).filter(isAgent);`). Reword the docblock as "…, also counting a shared link as held by every saved stage agent that places it".

### 7. linkAgents docblock is hard to follow and wraps mid-sentence

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/install.ts:13`
- **What is wrong:** "gets the target of the agent the other yields to" names a yielding rule the reader cannot find in this file, and the run-on paragraph now breaks after "A failure is", leaving one orphaned clause per line. The comment explains less than it costs to read (comments rule: a comment must be clear and earn its place).
- **Suggested change:** In `link/install.ts`, split the docblock into short sentences and name the rule concretely. For example: "When Codex and Antigravity are both selected, AGENTS.md points to Antigravity's bridge, and shared links such as .agents/skills are placed and reported once." Then re-wrap the failure sentence as one paragraph.

## Digest

- Part 2 wires Antigravity into the overnight lane scripts and the CLI's config/link layer.
- failure-causes.ts: login fix text for antigravity ("run `agy` and sign in again").
- preflight.ts: auth smoke (`agentToolFailure(agent, { authSmoke: true })`) at pre-flight only; async `printAgentWarnings` adds agy quota/version warnings and slug-overrides-effort warnings.
- session-retry.ts: auth and quota patterns for agy, and error lines read from a non-success agy result event.
- sessions.ts: watches agy's stdout result event; resumes an interrupted agy conversation through `resumeConversation`.
- usage.ts / session-usage.ts: agy usage as `allAgents` from the result event; no peak context.
- step-session.ts / step-usage.ts: agy sessions found under `~/.gemini/antigravity-cli/brain/<uuid>/`; windowed usage read from `transcript.jsonl`.
- CLI: `AGENT_ANTIGRAVITY`, antigravity in `EFFORT_AGENTS`, `linkSuperseded` message key, `LINK_SUPERSEDED` reporting with readers/outdated, and `linkAgents` passes the selection to `link`/`unlink` so shared links are handled.
- Expects from part 1: `agentCli` accepting `resumeConversation`, `antigravityEffortWarnings`, `antigravityWarnings`, `interruptedConversation`, `isSuccessResult`, `antigravityTokens`, and the agents registry and model/effort defaults listing antigravity.
- Expects from part 3: `linker.link/unlink(agent, selected)`, `linkedAgents(..., claimed)`, and the `LinkResult` variants with `readers` and `outdated` in `link/types.ts`; the `linkSuperseded` text in `wizard.json`.

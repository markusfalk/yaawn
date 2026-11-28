# Review: #180 — Maintainability & clean code, part 3 of 3

## Verdict

blocking: 0
findings: 5
judged: yes
reviewed: all

The removal is clean: dead Copilot paths ("either" mode, agentDefault, agentsMultiselectSection) are gone without leftovers in callers, and the test rewrites stay readable. Only small leftovers and test duplication remain; good enough to ship.

## Findings

### 1. decodeAgentNames rejection cases are listed twice in config.test.ts

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:1091`
- **What is wrong:** The `decodeAgentNames` table and the `registry format contract` table (line 1111) list mostly the same documents: an object, an empty list, a non-string name, an empty name, an upper-case name, a 33-character name and a duplicate name. Since the contract table already runs every one through `decodeAgentNames`, the same rule is written down twice. A new rule has to be added in two places, and a reader has to compare the two tables to see what each one adds (clean code: DRY, one concept per test).
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, keep in the `decodeAgentNames` table only the cases the contract table lacks (`__proto__`, `../claude`) plus the order-preserving happy path. Leave the shared rejection cases to the `registry format contract` table. Or turn the contract table into the one source and have it also assert `decodeAgentNames` throws `ValidationError` for the "throws" rows.

### 2. linksEntries and linksPath are now exact opposites, and linkGroup spells out linksPath by hand

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:165`
- **What is wrong:** Both predicates existed because the removed "either" mode was both at once. Now `linksEntries(g)` is `mode === "entries"` and `linksPath(g)` is `mode !== "entries"`, so one is always the negation of the other. In the same file, `linkGroup` (line 288) tests `group.mode === "folder" || isFile`, which is `linksPath(group)` written out again. That leaves three spellings of one two-way split (clean code: dead complexity left over from a removal, DRY).
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, keep one predicate (e.g. `linksEntries`), write `!linksEntries(group)` where `linksPath` is used, and use the same predicate in `linkGroup` instead of `group.mode === "folder" || isFile`.

### 3. The now-Partial LAYOUT is handled two different ways in neighbouring functions

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:192`
- **What is wrong:** LAYOUT became `Partial<Record<Agent, …>>`. `pinnedSource` copes with the possible `undefined` values through `.flatMap((groups) => groups ?? [])`. Right below it, `managingAgent` casts `Object.entries(LAYOUT) as [Agent, readonly LinkGroup[]][]`, which hides the same `undefined`. A reader cannot tell which of the two is the intended contract, and the cast silences the compiler exactly where the Partial was meant to make it check (clean code: consistency, no type-erasing casts).
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, handle the Partial the same way in both places. For example, add one small helper `layoutEntries()` that returns `Object.entries(LAYOUT)` with undefined values filtered out and typed `[Agent, readonly LinkGroup[]][]`, and use it in `managingAgent` and `pinnedSource`.

### 4. The payload test header comment now says "the payload by applyTo:", which names no reader

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/sync/payload.test.ts:8`
- **What is wrong:** Copilot was the reader of `applyTo:`. Replacing it with "the payload" makes the sentence say the payload scopes its own instructions, so it no longer explains why both globs must match. The actual reader is the `yaawn-instructions` bridge skill, which reads `applyTo` for agents without native rules (clean code: misleading comments).
- **Suggested change:** In `packages/workflow/cli/src/sync/payload.test.ts`, reword it to e.g. "Claude Code scopes an instruction by paths:, the yaawn-instructions skill by applyTo:, so both must name the same globs".

### 5. "No agent checked by default" is asserted three times in wizard.test.ts

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:559`
- **What is wrong:** The new test "checks no agent when none is requested, linked or saved" asserts `repoAgentsSection()?.selectedValues()` is `[]`. The same fact is also asserted at line 313 (`selectedRepoAgents([])` is `[]`) and in "offers only Claude Code, Mistral Vibe and OpenAI Codex … checking none" (line 590, last assertion). The offers test thus checks two concepts, and a change to the default breaks three tests for one reason (clean code: one concept per test).
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, keep the dedicated test at line 559. Drop the `selectedValues()` assertion and the ", checking none" title suffix from the offers test at line 590, and drop the duplicate assertion at line 313.

## Digest

- Part 3 covers the CLI config, link, wizard and metrics code and tests, wizard.json, the package description, the metrics README, tsconfig and the new `shipped-surfaces.test.ts` guard.
- config: drops `agentDefault`/`agentsMultiselectSection`. The agents-multiselect section now joins `NO_DEFAULT_KINDS`, so it has no default and the setup asks when no agent is requested, linked or saved. `EFFORT_AGENTS` is claude and codex.
- config/index re-exports `AGENTS_FILE` and `decodeAgentNames`. It takes `AGENT_LIB_DIR` from `agents.ts` (part 2), which reads the agent registry `agents/lib/yaawn-agents.json` (part 1).
- link: the Copilot layout and the "either" link mode are removed. LAYOUT is Partial. A new `groupsOf` throws `MissingLinkLayoutError` for a registry agent with no layout, and `layoutAgents()` lets tests compare the layout with the registry.
- wizard/build: no fallback to a default agent. wizard.json drops the copilot options and default. The help text gets an `{agents}` placeholder, which the CLI (part 2) must fill.
- Tests: Copilot fixtures replaced by claude/vibe/codex or "retired-agent". The new registry tests check that the CLI decoder agrees with the payload decoder `checkedAgentNames` (part 1).
- shipped-surfaces.test.ts scans the shipped folders for "copilot", allowing only the three rejection tests. tsconfig includes it.
- Expects from other parts: `checkedAgentNames`/`agentNames` exported by `agents/lib/yaawn-agents.ts`, defaults JSON without copilot, and the CLI filling `{agents}`.

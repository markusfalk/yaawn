# Review: #180

## Verdict

blocking: 1
findings: 28

- Correctness & robustness, cycle 1, part 1 of 3: Part 1 removes the Copilot machinery cleanly and follows plan steps 3–5 and 7 (AC-6, AC-7, AC-8, AC-9, AC-10 hold for these files). Unknown agents now fail closed at runtime with tests. Two tests are missing; neither blocks the merge.
- Correctness & robustness, cycle 1, part 2 of 3: Part 2 is good enough to ship from a correctness view: the registry decoder and the no-default picker work correctly, and the Copilot-only code is gone without breaking the Claude, Vibe or Codex paths. Every Copilot test fixture was switched to a supported agent, and AC-1 to AC-5 have tests that cover their behaviour.
- Correctness & robustness, cycle 1, part 3 of 3: The removal in this part is correct: the linker, wizard config, preselection and tests are consistent, and today no scanned file outside the allow-list mentions copilot. But the new mention guard never runs under `npm test`, and links left by earlier Copilot installs are no longer cleaned up.
- Correctness & robustness, cycle 1, whole-change pass: The parts fit together: the registry, the CLI decoder, the defaults files, the wizard, install.ts and the linker agree on claude, vibe and codex. AC-1 to AC-10 are met across parts, and the only Copilot mentions left in index.html sit in the changelog. The one gap that shows only across parts: the installer's link layout no longer fails closed for a registry agent it has no entry for.
- Security & privacy, cycle 1, part 1 of 3: Good enough to ship from a security view. Agent names now come from validated JSON (pattern, unique, frozen) and the settings value is still checked against that list. Every per-agent lookup is guarded with Object.hasOwn and fails closed. Prompts still go to the agents as argv or stdin, never through a shell. The Copilot credential probing (token env names, config read, gh auth) is gone entirely.
- Security & privacy, cycle 1, part 2 of 3: Good enough to ship from a security view. The new agent registry is read only from the package root through `contain()`, accepts only names matching `^[a-z][a-z0-9-]{0,31}$`, and throws on errors instead of continuing. Removing Copilot leaves the symlink, UUID, and bounded-read guards for the other session logs in place, and their tests are kept.
- Security & privacy, cycle 1, part 3 of 3: From a security view, part 3 is ready to ship. The linker now looks up an agent's layout with own keys only (`Object.hasOwn`) and fails closed with `MissingLinkLayoutError`. The removed "either" mode takes away a link path and adds none. `removeLink` still rejects paths it does not manage. No secrets, personal data, or embedded instructions were found.
- Security & privacy, cycle 1, whole-change pass: The parts fit together securely: the payload and CLI validate one registry with the same name pattern, uniqueness and non-empty checks. Lookups for unknown or retired agents fail closed on both sides (Object.hasOwn, MissingLinkLayoutError, UnmanagedLinkError). The registry ships under `agents/`, and Copilot credential and env reads are gone. Good enough to ship.
- API & contract design, cycle 1, part 1 of 3: The Copilot removal leaves the CLI docs, settings format and payload contracts consistent and ready to ship. Two non-blocking points: AgentName widened to string with no test of per-agent coverage, and uneven errors.
- API & contract design, cycle 1, part 2 of 3: Good enough to ship from an API view. `--agent` and the settings file now accept only registry agents, the help text says "else you are asked" as plan decision 5 asks, and an agent without a link layout fails with a named `MissingLinkLayoutError`. The package ships only a bin, so removing the exported Copilot symbols breaks no public API. Two small contract gaps remain.
- API & contract design, cycle 1, part 3 of 3: Good enough to ship from an API view. The CLI contract (`--agent` help, no default agent, "else you are asked"), the wizard.json format (agents section without `default`, which the loader accepts), the package description and the metrics log docs all match plan steps 2, 6 and 8 and design decisions 5, 6 and 9. The log format is unchanged, and old lines that name copilot still read.
- API & contract design, cycle 1, whole-change pass: The parts fit together and are good enough to ship from an API view. `--agent`, the wizard options, the settings file, the model defaults and the link layout all check against the one registry, and the payload and the CLI fail closed the same way. One small gap: the `--agent` help text still writes the agent list out by hand.
- Performance & scalability, cycle 1, part 1 of 3: This part mostly takes work away: no Copilot sign-in probe, no `randomUUID()` per session spec, no event-log scans. The new guards (`checkedAgentNames` runs once at module load over 3 names, plus O(1) `Object.hasOwn` lookups) cost almost nothing. Good enough to ship from a performance view.
- Performance & scalability, cycle 1, part 2 of 3: The part mostly deletes Copilot code paths: one fewer session home scanned per step, and one fewer branch on each usage and peak read. The new registry read in `config/agents.ts` happens lazily, once per process, and is cached, so `isAgent` and `agents()` stay cheap. Good enough to ship from a performance view.
- Performance & scalability, cycle 1, part 3 of 3: This part only removes code paths and data (the Copilot layout, the "either" link mode, the agents default) and adds constant-time lookups over a three-entry layout; nothing adds work per item, per request, or on a hot path. Good enough to ship from a performance view.
- Performance & scalability, cycle 1, whole-change pass: Across the parts, the change mostly removes work: no Copilot sign-in probe and one session home fewer to scan per step. The shared registry costs almost nothing. The payload validates it once from a static JSON import, and the CLI reads it once, lazily, and caches it. Both check at most a few names. Good enough to ship from a performance view.
- Accessibility, cycle 1, part 1 of 3: The user-facing changes in this part only remove Copilot markup, rows, columns and messages; the remaining markup (tab button and its `h2`, `aria-controls`, copy buttons, the model list), the README tables, and the new terminal fallback text stay well-formed and readable. Good enough to ship from this perspective.
- Accessibility, cycle 1, part 2 of 3: The user-facing changes in this part — the `--help` agent list now filled from the registry, the shorter agent-to-tool table in yaawn-grilling.md, the skill description, and the first-install agent question with nothing preselected — stay readable in the terminal and can still be used from the keyboard. Good enough to ship from the accessibility side.
- Accessibility, cycle 1, part 3 of 3: This part changes terminal output: the `--help` text, the agent options and the no-default Coding agents step. An empty submit still shows the "none selected" warning on screen and is rejected inline, and the key help line still names space and enter. The help text keeps its width under 80 columns. Good enough to ship from an accessibility view.
- Accessibility, cycle 1, whole-change pass: The parts fit: the README, the `--help` text and the wizard all name the same three agents and say "you are asked" when none is set. Nothing is preselected, and an empty submit gets an inline warning. Good enough to ship.
- Maintainability & clean code, cycle 1, part 1 of 3: The removal is clean: the Copilot code, fixtures, flags table, and docs are gone, with no dead helpers left in `peak.ts`, `session-specs.ts`, or `yaawn-tokens.ts`. What remains are small leftovers: a lookup table that no longer varies, an uneven missing-entry guard, and two misplaced or overclaiming test names. Good enough to ship.
- Maintainability & clean code, cycle 1, part 2 of 3: The removals are clean: no Copilot code is left dead, and every import that was only used by Copilot code went with it. What remains are readability nits: a second package-root rule, a filter trick in `install.ts`, and some leftovers from renaming the test fixtures. The part is good enough to ship.
- Maintainability & clean code, cycle 1, part 3 of 3: The removal is clean: dead Copilot paths ("either" mode, agentDefault, agentsMultiselectSection) are gone without leftovers in callers, and the test rewrites stay readable. Only small leftovers and test duplication remain; good enough to ship.
- Maintainability & clean code, cycle 1, whole-change pass: The parts fit together: one registry, read by the payload (part 1) and the CLI (part 2), with consistent `retired-agent` fixtures and per-agent guards. Only two small seams show across parts: the twin name rules don't point at each other, and the registry comment claims more coverage than part 2's code gets. Good enough to ship.

## Blocking findings

### 3. The mention guard is never run by `npm test` or the publish workflow

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/shipped-surfaces.test.ts:47`
- **What is wrong:** The root `test` script is `vitest run packages/workflow/agents packages/workflow/cli packages/workflow/issue-templates scripts/sync-self`. Vitest treats these as path filters, and none of them matches `packages/workflow/shipped-surfaces.test.ts`. The publish workflow (`.github/workflows/publish-workflow.yml`) and the verify stage both run `npm test`, so the guard never executes. A later copilot mention in `agents/`, `cli/src/`, `config/`, `github/`, `yaawn/`, `package.json` or `README.md` would ship unnoticed. That makes plan step 8 ("it fails when `/copilot/i` appears…") ineffective. The progress log maps AC-6 and AC-10 to this test, so in practice neither criterion is guarded. Today `grep -rli copilot` over the scanned paths finds only the three allow-listed rejection tests, so the guard would pass if it ran.
- **Suggested change:** Add `packages/workflow/shipped-surfaces` to the root `package.json` `test` script, next to `packages/workflow/issue-templates`, so `npm test` and the publish workflow run the guard. Do not move the file into a scanned folder: it must stay outside them because it contains its own pattern.
- **Action:** fixed — added `packages/workflow/shipped-surfaces` to the root `test` script next to `packages/workflow/issue-templates`, so `npm test` and the publish workflow run the guard (`package.json`)

## Non-blocking findings

### 1. The fail-closed validation of yaawn-agents.json has no test

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-agents.ts:13`
- **What is wrong:** `validated()` is new behaviour. On load it rejects an empty list, a list that is not an array, a name that is not a string or breaks `^[a-z][a-z0-9-]{0,31}$`, and a duplicate name. These names end up in file paths, session labels, and process checks, so this guard protects them. No payload test covers any of these branches: there is no `yaawn-agents.test.ts`, and `config.test.ts` only imports `agentNames` to compare it with the CLI's own decoder. If a later edit loosens the pattern or drops the duplicate check, no test fails. The persona's subject includes missing tests for changed behaviour.
- **Suggested change:** in `packages/workflow/agents/lib/yaawn-agents.ts`, export `validated` (or a small `parseAgentList`) and add `packages/workflow/agents/lib/yaawn-agents.test.ts`. Cover each branch with a literal input: not an array, `[]`, a non-string entry, a name with an upper-case letter or `/`, a 33-character name, a duplicate. Also add one passing case that returns `["claude", "vibe", "codex"]` frozen.
- **Action:** fixed — exported the validator as `checkedAgentNames` (behaviour unchanged) and added `yaawn-agents.test.ts` covering every rejection branch, the no-echo promise and the frozen passing case (`packages/workflow/agents/lib/yaawn-agents.ts`, `packages/workflow/agents/lib/yaawn-agents.test.ts`)

### 2. Removing the Copilot classifier tests left live classifier patterns untested

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts:249`
- **What is wrong:** the `classifySession for copilot` block was the only coverage for several alternations that `session-retry.ts` still matches for every agent: `no authentication information found`, `authentication failed`, `authorization error` (expired login), `fetch failed` and `infrastructure error` (outage), and the classification of a reset stated as `on <date>`. Those regexes did not change (`session-retry.ts:143`, `:145`, `:147`), so they still decide whether a lane waits, retries, or stops. A later regex edit that breaks one of them now passes the suite. The patterns either still matter for the remaining agents, in which case they need tests, or they are Copilot-only leftovers that the plan's "remove the copilot branches" step meant to delete.
- **Suggested change:** in `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`, add neutral-fixture cases to the agent-agnostic `classifySession check order and limits` block (for example with `vibe`, whose evidence is its stderr). Cover one line per alternation listed above, each expecting `expiredLogin("vibe")` or `outage`, plus one rate-limit line with an `on November 28, 2026 at 3:05 PM` reset that expects `usageLimit(at(10, 28, 15, 5))`. If the patterns are Copilot-only, raise their removal from `session-retry.ts` with the part that owns that file instead.
- **Action:** fixed — added a vibe-stderr `it.each` to `classifySession check order and limits` covering each login and outage alternation and an `on <date>` rate-limit reset; the regexes stay, as they apply to every agent (`packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`)

### 4. Links from an earlier Copilot install are no longer found, removed, or listed on uninstall

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:84`
- **What is wrong:** `LAYOUT[AGENT_COPILOT]` is gone, so `findInstalledLinks`, `unlink` and `linkedAgents` no longer see `.github/instructions/yaawn` or `.github/skills` (or the per-skill links in a real `.github/skills/`). A project that had Copilot checked keeps these yaawn-created links after an update. An uninstall then deletes `.yaawn/` but leaves the links dangling, even though the help text promises uninstall "removes only the files and agent links yaawn installed". Design decisions 7 and 8 choose a hard cut without migration (pre-1.0, ADR installer-0003), so this may be accepted. Their rationale ("settings and links are always updated together") assumes the links get updated, but nothing removes these ones any more. Hence non-blocking: the human should confirm the leftover is intended.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, either keep a removal-only legacy list for `.github/instructions/yaawn` and `.github/skills` (and entries directly inside a real `.github/skills/` that are own links into `.yaawn`), which `findInstalledLinks` and the unlink of every install remove but never create, with a test in `link.test.ts`; or record in the plan's design decisions that leftover Copilot links are left for the user to delete.
- **Action:** fixed — recorded design decision 9 in the plan: leftover Copilot links are left for the user to delete, no removal-only legacy list, per the hard cut of decisions 7 and 8 (`.yaawn/plans/yaawn-180-llm-plan.md`)

### 5. A registry agent without a link layout entry crashes every install, unguarded and untested

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:84`
- **What is wrong:** Part 1 makes `yaawn-agents.json` the one agent list and turns `AgentName` into `string`. Part 2 does the same for the CLI's `Agent`. Before, `LAYOUT: Record<Agent, …>` was keyed by the `AGENTS` union, so the compiler made every agent have a layout entry. Now it is `Record<string, …>` and nothing checks it. `link/install.ts:25` and `link/uninstall.ts:33` loop over `agents()`, which is the registry, and call `link`/`unlink`/`installed`. Those run `for (const group of LAYOUT[agent])` (`linker.ts:209`, `:226`). For a registry name with no layout entry, that throws `TypeError: … is not iterable` on every install and uninstall, even when the user never picked that agent. Part 1 added fail-closed guards with "retired-agent" tests for the payload (`agentCli`, `transcriptExtension`, `sessionPeak`, …). The CLI side got no matching guard and no contract test. Design decision 3 says "#181 later adds exactly one JSON entry", and with this code that one entry is enough to break the installer. Nothing breaks today: the registry and `LAYOUT` both hold exactly claude, vibe and codex. That is why this is non-blocking.
- **Suggested change:** in `packages/workflow/cli/src/link/linker.ts`, type `LAYOUT` as `Readonly<Partial<Record<Agent, readonly LinkGroup[]>>>`. Replace `LAYOUT[agent]` in `link` and `installed` with a helper that throws a clear error naming the agent when the entry is missing. In `packages/workflow/cli/src/link/link.test.ts`, add a contract test that `Object.keys(LAYOUT)` (export it, or a `layoutAgents()` helper) equals `agents()`, so a registry entry with no layout fails the suite instead of failing at install time.
- **Action:** fixed — `LAYOUT` is now `Partial`, every lookup goes through `groupsOf` (own keys only) which throws `MissingLinkLayoutError` naming the agent, and `link.test.ts` adds a `layoutAgents()` = `agents()` contract test plus guard tests (`packages/workflow/cli/src/link/linker.ts`, `errors.ts`, `index.ts`, `link.test.ts`)

### 6. AgentName widened to string drops the compile-time per-agent coverage with no test to replace it

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-agents.ts:8`
- **What is wrong:** The exported `AgentName` changed from the literal union `"copilot" | "claude" | "vibe" | "codex"` to plain `string`, because a JSON import cannot carry literal types (Design Decision 3). Every per-agent table keyed by it — `transcriptExtensions`, `usageExtensions`, `signInFailures` in `agent.ts`, `loginCommands` in `failure-causes.ts`, the `agentCli` branches, the `sessionPeak` switch in `session-usage.ts` — used to fail type-checking when an agent was missing. Now they compile with any entry missing and only throw at run time, mid-run. Decision 3 says #181 "adds exactly one JSON entry": with this contract, that one entry type-checks and passes `yaawn-agents.test.ts`, and the gap shows up only when an overnight session starts. The tests only check a made-up `retired-agent` (`agent.test.ts:306-328`, `:661`). No test runs every name in `agentNames` through these tables.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, add a contract test that runs `it.each(agentNames)` and checks that `transcriptExtension`, `usageExtension`, `agentCli` (with a minimal session) and `agentToolFailure` never return or throw the "no … for this agent" error for any shipped agent. Add a similar test for `loginCommands` and the peak reader in the parts that own them. In `yaawn-agents.ts`, extend the comment to say exhaustiveness is now checked by those tests, not by the type.
- **Action:** fixed — registry contract tests `it.each(agentNames)` for `transcriptExtension`, `usageExtension`, `agentCli`, `agentToolFailure` (agent.test.ts), `loginCommands` via `unblockText` (failure-causes.test.ts), the peak reader via `readPeakContext` (session-usage.test.ts) and `readSessionUsage` (usage.test.ts); comment in `packages/workflow/agents/lib/yaawn-agents.ts` says those tests check coverage, not the type

### 7. The new "unknown agent" errors do not name the agent, unlike the sibling error

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:294`
- **What is wrong:** The fail-closed errors added in this change are worded unevenly. `agentToolFailure` returns `no sign-in check for this agent`. `agentEntry` throws `no transcript extension for this agent` / `no usage extension for this agent` (`agent.ts:306`). `agentCli` throws `no command for this agent` (`agent.ts:568`). All three leave out the agent's name. Meanwhile `session-usage.ts:112` throws `no peak reader for the ${spec.agent} agent`, and the settings reader names the bad value and the allowed list. The name has already passed the allow-list, so echoing it is safe. Without it, a run log cannot tell which stage's agent lacks the entry.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, include the agent name in these messages, matching `session-usage.ts` (e.g. `no command for the ${agent} agent`). Update the expectations in `agent.test.ts:306-328` and `:661` to match.
- **Action:** fixed — the missing-entry errors now name the agent (`no sign-in check / transcript extension / usage extension / command for the ${agent} agent`), matching session-usage.ts; expectations updated, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, `agent.test.ts`

### 8. `readSessionUsage` now ends in a generic runtime throw that does not name the agent

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts:171`
- **What is wrong:** The Copilot reader used to be the final fallback, and it is now `throw new Error("no usage reader for this agent")`. `AgentName` is now `string` (part 1), so the compiler no longer checks that every registry agent has a usage reader. Plan decision 3 says #181 adds "exactly one JSON entry". That entry would compile and pass the suite, and then every session of that agent would record "no usage from the … session: no usage reader for this agent" in the lane tail (`session-usage.ts:89`). The message does not say which agent has no reader, unlike the CLI's new `MissingLinkLayoutError` ("no link layout for coding agent X"). Part 1's API finding about the widened `AgentName` covers the payload tables in `agent.ts`, `session-usage.ts` and `failure-causes.ts`, but not this dispatch.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts`, name the agent in the error, e.g. ``throw new Error(`no usage reader for agent ${agent}`)``. The name has already passed the registry pattern, so it is safe to print. Include `readSessionUsage` in the payload's registry contract test, so a registry agent without a usage reader fails the suite.
- **Action:** fixed — `readSessionUsage` throws `no usage reader for the ${agent} agent` and is covered by the registry contract test, `packages/workflow/agents/skills/yaawn-implement/scripts/usage.ts`, `usage.test.ts`

### 9. The format rules of `yaawn-agents.json` are defined twice, and only the shipped file is checked for agreement

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/agents.ts:68`
- **What is wrong:** `yaawn-agents.json` is a new shared file format that both the installer and the payload read. The CLI decodes it with its own `AGENT_NAME_PATTERN` plus non-empty and duplicate checks in `decodeAgentNames`. The payload decodes it with a separate `namePattern` in `checkedAgentNames` (`agents/lib/yaawn-agents.ts`). The contract test at `config.test.ts:1076` only checks that both sides read the shipped file to the same list. It does not check that both sides accept and reject the same inputs. If one pattern is edited later, a registry entry could pass the installer (which links and saves it) and then fail the payload on load, or the other way round. The plan's goal is "both sides always agree on the same list". It is non-blocking because the two rule sets are identical today.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, add one table of edge inputs: `[]`, a non-array, a non-string, an upper-case name, a name with `/`, a 33-character name, a duplicate, and a valid list. For each input, assert that `decodeAgentNames` and the payload's `checkedAgentNames` either both accept it with the same result or both throw. That pins the shared format to one contract.
- **Action:** fixed — `registry format contract` table (accepted and rejected edge inputs) asserts `decodeAgentNames` and the payload's `checkedAgentNames` give the same names or both throw, `packages/workflow/cli/src/config/config.test.ts`

### 10. The `--agent` help text writes the agent list out by hand, while its error message reads it from the registry

- **Perspective:** API & contract design
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:190`
- **What is wrong:** Design decision 3 makes `yaawn-agents.json` (part 1) the one agent list, and says #181 "adds exactly one JSON entry". Across the parts, every other place in the CLI's agent contract now follows that file. The `invalidAgent` error fills `{agents}` from `agents()` (`run.ts:226`, part 2). Tests pin the wizard's agent options to `agents()` (`config.test.ts:232`, `:268`). Tests also pin the link layout to `agents()` (`link.test.ts:831`, part 3). The `--agent` line of the help text (part 3) is the exception: it writes `claude, vibe or codex` out by hand, and `run.test.ts:67` checks that exact string. With one more registry entry, `--agent <new>` is accepted and the error message lists the new agent, but `--help` still names only three agents, and no test fails. So the documented CLI contract silently disagrees with the accepted one.
- **Suggested change:** In `packages/workflow/config/wizard.json`, replace `claude, vibe or\n                   codex` in the `help` message with an `{agents}` placeholder. In `packages/workflow/cli/src/cli/version.ts` `helpText`, fill it from `agents()`, the way `invalidAgent` already does. Change the assertion at `packages/workflow/cli/src/cli/run.test.ts:67` so it builds its expected text from `agents()` instead of the literal list.
- **Action:** fixed — help line uses an `{agents}` placeholder ("one of: {agents}.") filled from `agents()` in `helpText`; run.test.ts checks the listed agents equal `agents()`, `packages/workflow/config/wizard.json`, `packages/workflow/cli/src/cli/version.ts`, `packages/workflow/cli/src/cli/run.test.ts`

### 11. `usageExtensions` now maps every agent to "" — a lookup table with nothing left to look up

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:69`
- **What is wrong:** With Copilot's `.json` gone, `usageExtensions` holds `""` for claude, vibe, and codex alike. Yet the change keeps the table, the exported `usageExtension()` that goes through the `agentEntry` guard, and two new tests for it (`agent.test.ts`, the `usageExtension` describe), and every future agent must add an entry that has to be `""`. That is needless complexity and speculative generality (clean-code, simple-design-and-code-smells: YAGNI, dead code). The comment above the table is also out of date: it explains only Claude and Codex, while Vibe gets `""` too because its usage path is a directory.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, remove `usageExtensions` and `usageExtension`, and have `usageReportPath` in `session-files.ts` build `…-usage` with no suffix. Remove the `usageExtension` describe in `agent.test.ts`. If a per-agent suffix is wanted for a later agent, add it back then.
- **Action:** fixed — `usageExtensions`/`usageExtension()` removed, `usageReportPath` builds `…-usage` with no suffix and lost its unused agent parameter, `usageExtension` describe removed, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, `session-files.ts`, `session-specs.ts`, `session-files.test.ts`, `agent.test.ts`

### 12. A missing per-agent entry is guarded four different ways

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts:85`
- **What is wrong:** `AgentName` is now `string`, so the change adds an `Object.hasOwn` guard in front of each per-agent table, and each guard behaves differently. `agentEntry` throws "no … for the X agent" (`agent.ts:305`), `agentToolFailure` returns that text as a failure (`agent.ts:295`), `agentCli` throws its own copy of the message (`agent.ts:571`), and `expiredLoginText` returns a fixed text that is tested never to name the agent. Meanwhile the `agent.ts` comment says naming an allow-listed agent "echoes no free text". The same rule is written out three times, under two opposite policies on whether the name may be shown. Readers cannot tell which policy holds (clean-code: DRY, consistency).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/failure-causes.ts`, either name the agent like the `agent.ts` guards do, or add a one-line comment saying why this text must stay generic. In `agent.ts`, let `agentToolFailure` and `agentCli` use the same missing-entry check as `agentEntry`, for example a shared `hasAgentEntry(table, agent)`, so the rule exists once.
- **Action:** fixed — one `hasAgentEntry`/`missingAgentEntry` pair used by `agentEntry`, `agentToolFailure` and `agentCli` (now an `agentCommands` table); `expiredLoginText` names the agent like its siblings, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, `failure-causes.ts`, `failure-causes.test.ts`

### 13. Tests about every agent sit in the `agentCli: codex` describe block

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:307`
- **What is wrong:** These new tests are not about Codex: "throws for an agent it has no command for instead of starting some other agent" and the registry contract `it.each(agentNames)("runs the registry agent %s on its own binary")`. They were still added inside `describe("agentCli: codex")`. Anyone looking for the registry contract or the unknown-agent guard will not find them under that heading (clean-code unit-tests: readable, one concept per block).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, move the two tests into the general `describe("agentCli")` block, or into a new `describe("agentCli: registry")`, next to the `transcriptExtension` and `usageExtension` registry tests.
- **Action:** fixed — the unknown-agent and registry binary tests moved into a new `describe("agentCli: registry")`, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`

### 14. Test title claims "any agent's error output" but runs only vibe

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts:314`
- **What is wrong:** The new table is named "classifies %s on any agent's error output", and its comment says the phrasings are matched against every agent's error output. But every row calls `classifySession("vibe", …)` and expects `expiredLogin("vibe")`. The title promises more than the test checks, so a reader cannot tell whether vibe is a stand-in or the only agent covered (clean-code unit-tests: descriptive names that match the behaviour tested).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`, either rename the test to "classifies %s on vibe's error output" and state in the comment that vibe stands in for every agent, or run the rows with `it.each` over the agents whose stderr is scanned unfiltered.
- **Action:** fixed — table renamed "classifies %s on vibe's error output", comment says vibe stands in for the agents whose stderr is matched unfiltered, `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.test.ts`

### 15. `agents.ts` adds a second, different package-root rule and a hidden module cache

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/agents.ts:66`
- **What is wrong:** `packageRoot()` works out the package root on its own from `import.meta.url`, with its own `dist`/source split. The CLI already has `resolvePackageRoot` in `cli/package-root.ts`, which `run.ts` passes through the session. The sibling agent-lib readers in `config.ts` read `yaawn-model-defaults.json`, `yaawn-effort-defaults.json` and `yaawn-review-perspectives.json` with `contain(packageRoot, AGENT_LIB_DIR, …)` and that passed-in root. Only the registry uses its own root rule plus a module-level `let registry` cache. So the build layout is now encoded in two places that can drift apart. It also means the registry ignores the root the test harness copies, while every other agent-lib file honours it. This breaks the clean-code rules on DRY, one source of truth, and hidden global state.
- **Suggested change:** In `packages/workflow/cli/src/config/agents.ts`, keep the source/`dist` rule but name and document it as the one place that knows both layouts. For example, rename it `moduleRelativePackageRoot` and add a comment that cross-references `resolvePackageRoot`, saying why the registry cannot take the session's `packageRoot` (`agents()` and `isAgent` have no parameter). Or let `registeredAgents` take the root once from `loadConfig`, like the other agent-lib files.
- **Action:** fixed — `packageRoot()` renamed `moduleRelativePackageRoot()` and documented as the one place knowing both layouts, cross-referencing `resolvePackageRoot` and why the registry cannot take the session root; module cache documented, `packages/workflow/cli/src/config/agents.ts`

### 16. A filter trick builds the zero-or-one fallback agent list

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install.ts:151`
- **What is wrong:** `linked.length > 0 && this.requestedAgent === undefined ? linked : [this.requestedAgent].filter((agent) => agent !== undefined)` wraps a maybe-undefined value in an array and then filters it back out. The reader has to replay the steps to see that this means "the requested agent, else the linked ones". That is the kind of clever trick the declarative instructions warn about. The `linked.length > 0` guard is also redundant: when nothing is requested and nothing is linked, `linked` is already `[]`.
- **Suggested change:** In `packages/workflow/cli/src/cli/install.ts`, replace the whole expression with `repoAgents: this.requestedAgent === undefined ? linked : [this.requestedAgent],`. It gives the same result in all three cases.
- **Action:** fixed — `repoAgents: this.requestedAgent === undefined ? linked : [this.requestedAgent]`, `packages/workflow/cli/src/cli/install.ts`

### 17. The fixture switch left two near-identical Claude window-usage tests and two ways to the same transcript

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts:145`
- **What is wrong:** The former Copilot test "logs a … step's usage from its start marker to its finish, main agent and subagents together" now covers the same ground as "logs a Claude step's usage over the window, each message once, subagent transcripts included" (`:820`): the same Claude transcript, window and subagent folder. `beforeEach` now also creates `-Users-dev-yaawn` and `transcriptPath`, while `claudeProject()` (`:742`) creates that folder again. Tests at `:821` and `:1188` rebuild `path.join(claudeProject(), `${claudeSessionId}.jsonl`)`, which is `transcriptPath`. That duplication makes a reader wonder whether the paths differ.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`, keep one of the two window-usage tests, or make `:145` test only what `:820` does not. Replace `claudeProject()` and the rebuilt paths with `transcriptPath` and `path.dirname(transcriptPath)`.
- **Action:** fixed — both tests kept (each checks something the other does not), the former one renamed to what only it checks; `claudeProject()` replaced by `transcriptPath`/`path.dirname(transcriptPath)`, `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`

### 18. `context()` now silently means "a Claude session without its session id"

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts:107`
- **What is wrong:** The comment says `context()` is "a command run in a session whose agent names no session, like Vibe". Most tests now pair it with `startInClaude(…)`. A Claude session without `CLAUDE_CODE_SESSION_ID` is a state `step-session.ts` says Claude Code never produces. The reader cannot tell from the test which tests depend on the missing id, like "no session id picks one", and which use it by accident.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`, update the comment on `context` to say the tests use it for a Claude session whose id is deliberately unknown. Or let `startInClaude` default to `claudeContext(startedAt)` and pass `context(...)` only in the tests that need an unnamed session.
- **Action:** fixed — the `context` comment says it stands for Vibe and, here, a Claude session whose id is deliberately unknown; id-passing tests use `claudeContext`, `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.test.ts`

### 19. The new registry tests copy the production error text into a negative assertion

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-usage.test.ts:161`
- **What is wrong:** "has a peak reader for the registry agent %s" asserts `tail` does not contain a hand-copied `no peak from the review-1 session: no peak reader for the ${agent} agent`. "has a usage reader…" (`usage.test.ts:129`) does the same with `.not.toThrow(...)`. The message literal now lives in both the source and the tests. A negative assertion on a copy keeps passing after the wording changes, so a reader cannot trust what these tests guard.
- **Suggested change:** In `session-usage.test.ts` and `usage.test.ts`, assert on a stable fragment shared with the source, e.g. `expect(tail.join("\n")).not.toMatch(/no peak reader/)` and `.not.toThrow(/no usage reader/)`. Add a positive check next to it in the same test, the way the `retired-agent` test does for the throw.
- **Action:** fixed — assertions use shared fragments `/no usage reader/` and `/no peak reader/` with positive `retired-agent` checks next to them, `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts`, `session-usage.test.ts`

### 20. The `retired-agent` usage test writes a leftover Copilot-shaped fixture

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts:121`
- **What is wrong:** The test writes `{ agentMetrics: {} }`, which is the shape of the removed Copilot usage report, to a file. Its title says "without reading the usage path", but nothing shows why the file exists or that it is never read. The fixture is noise left over from deleted code.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts`, drop the `writeFileSync` and pass a path that does not exist (e.g. `path.join(dir, "missing.json")`). The expected "no usage reader" error then shows that the path was never read.
- **Action:** fixed — no fixture written; the test passes a missing path so the "no usage reader" error proves it was never read, `packages/workflow/agents/skills/yaawn-implement/scripts/usage.test.ts`

### 21. A mechanical rename left an ungrammatical fixture comment

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts:312`
- **What is wrong:** "Every stage runs on the vibe the boundary acts out." comes from a search-and-replace of "the copilot". It no longer reads as a sentence, so it is a small clean-code naming and comment nit.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`, change it to "Every stage runs on Vibe, the agent the boundary acts out."
- **Action:** fixed — comment reads "Every stage runs on Vibe, the agent the boundary acts out.", `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`

### 22. decodeAgentNames rejection cases are listed twice in config.test.ts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:1091`
- **What is wrong:** The `decodeAgentNames` table and the `registry format contract` table (line 1111) list mostly the same documents: an object, an empty list, a non-string name, an empty name, an upper-case name, a 33-character name and a duplicate name. Since the contract table already runs every one through `decodeAgentNames`, the same rule is written down twice. A new rule has to be added in two places, and a reader has to compare the two tables to see what each one adds (clean code: DRY, one concept per test).
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, keep in the `decodeAgentNames` table only the cases the contract table lacks (`__proto__`, `../claude`) plus the order-preserving happy path. Leave the shared rejection cases to the `registry format contract` table. Or turn the contract table into the one source and have it also assert `decodeAgentNames` throws `ValidationError` for the "throws" rows.
- **Action:** fixed — every registry document listed once in shared `validRegistries`/`invalidRegistries`; `decodeAgentNames` keeps its order test and the `ValidationError` check over the invalid list, the contract table runs over both, `packages/workflow/cli/src/config/config.test.ts`

### 23. linksEntries and linksPath are now exact opposites, and linkGroup spells out linksPath by hand

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:165`
- **What is wrong:** Both predicates existed because the removed "either" mode was both at once. Now `linksEntries(g)` is `mode === "entries"` and `linksPath(g)` is `mode !== "entries"`, so one is always the negation of the other. In the same file, `linkGroup` (line 288) tests `group.mode === "folder" || isFile`, which is `linksPath(group)` written out again. That leaves three spellings of one two-way split (clean code: dead complexity left over from a removal, DRY).
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, keep one predicate (e.g. `linksEntries`), write `!linksEntries(group)` where `linksPath` is used, and use the same predicate in `linkGroup` instead of `group.mode === "folder" || isFile`.
- **Action:** fixed — only `linksEntries` remains; `managingAgent`, `ownLinks` and `linkGroup` use it or its negation, `packages/workflow/cli/src/link/linker.ts`

### 24. The now-Partial LAYOUT is handled two different ways in neighbouring functions

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:192`
- **What is wrong:** LAYOUT became `Partial<Record<Agent, …>>`. `pinnedSource` copes with the possible `undefined` values through `.flatMap((groups) => groups ?? [])`. Right below it, `managingAgent` casts `Object.entries(LAYOUT) as [Agent, readonly LinkGroup[]][]`, which hides the same `undefined`. A reader cannot tell which of the two is the intended contract, and the cast silences the compiler exactly where the Partial was meant to make it check (clean code: consistency, no type-erasing casts).
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, handle the Partial the same way in both places. For example, add one small helper `layoutEntries()` that returns `Object.entries(LAYOUT)` with undefined values filtered out and typed `[Agent, readonly LinkGroup[]][]`, and use it in `managingAgent` and `pinnedSource`.
- **Action:** fixed — `pinnedSource` and `managingAgent` both go through `layoutAgents()` + `groupsOf()`, the cast and `?? []` removed, `packages/workflow/cli/src/link/linker.ts`

### 25. The payload test header comment now says "the payload by applyTo:", which names no reader

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/sync/payload.test.ts:8`
- **What is wrong:** Copilot was the reader of `applyTo:`. Replacing it with "the payload" makes the sentence say the payload scopes its own instructions, so it no longer explains why both globs must match. The actual reader is the `yaawn-instructions` bridge skill, which reads `applyTo` for agents without native rules (clean code: misleading comments).
- **Suggested change:** In `packages/workflow/cli/src/sync/payload.test.ts`, reword it to e.g. "Claude Code scopes an instruction by paths:, the yaawn-instructions skill by applyTo:, so both must name the same globs".
- **Action:** fixed — header reads "Claude Code scopes an instruction by paths:, Vibe and Codex by applyTo:, so …", `packages/workflow/cli/src/sync/payload.test.ts`

### 26. "No agent checked by default" is asserted three times in wizard.test.ts

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:559`
- **What is wrong:** The new test "checks no agent when none is requested, linked or saved" asserts `repoAgentsSection()?.selectedValues()` is `[]`. The same fact is also asserted at line 313 (`selectedRepoAgents([])` is `[]`) and in "offers only Claude Code, Mistral Vibe and OpenAI Codex … checking none" (line 590, last assertion). The offers test thus checks two concepts, and a change to the default breaks three tests for one reason (clean code: one concept per test).
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, keep the dedicated test at line 559. Drop the `selectedValues()` assertion and the ", checking none" title suffix from the offers test at line 590, and drop the duplicate assertion at line 313.
- **Action:** fixed — only the dedicated no-default test asserts it; the offers test lost its `selectedValues()` assertion and ", checking none" suffix, the duplicate `selectedRepoAgents([])` line removed, `packages/workflow/cli/src/wizard/wizard.test.ts`

### 27. The twin agent-name rules in part 1 and part 2 do not point at each other

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/agents.ts:31`
- **What is wrong:** The registry format is written out twice. Part 2 has `AGENT_NAME_PATTERN` plus the non-empty and duplicate checks in `decodeAgentNames`. Part 1 has `namePattern` plus the same checks in `checkedAgentNames` (`packages/workflow/agents/lib/yaawn-agents.ts:17`). Earlier finding #9 added a test that keeps them in agreement. Still, neither source names its twin. The CLI comment names no payload reader, and the payload comment only says "the installer reads too". So someone editing one rule learns about the other only when the contract test fails. The CLI already has a convention for this kind of pair: `review-perspectives.ts:15` says "The same rules as the payload's own reader (agents/lib/yaawn-review-perspectives.ts)." The new pair breaks that convention (clean-code: keep related code discoverable, consistency).
- **Suggested change:** In `packages/workflow/cli/src/config/agents.ts`, add the same kind of comment above `AGENT_NAME_PATTERN`: "The same rules as the payload's own reader (agents/lib/yaawn-agents.ts, checkedAgentNames); a contract test in config.test.ts keeps them equal." In `packages/workflow/agents/lib/yaawn-agents.ts`, name `decodeAgentNames` in `cli/src/config/agents.ts` in the comment above `namePattern`.
- **Action:** fixed — each validator's comment names its twin and the contract test, `packages/workflow/cli/src/config/agents.ts`, `packages/workflow/agents/lib/yaawn-agents.ts`

### 28. The registry comment says contract tests cover every per-agent table, but part 2's tables are not covered

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-agents.ts:10`
- **What is wrong:** Part 1's comment says registry contract tests "run every name in agentNames through each table". It lists four test files: `agent.test.ts`, `usage.test.ts`, `session-usage.test.ts` and `failure-causes.test.ts`. Part 2's per-agent code works differently, and the comment does not describe it:
  - `sessionIdVariables` in `step-session.ts:80` is keyed by `AgentName` but leaves out Vibe on purpose.
  - `sessionLogFiles` (`step-session.ts:250`) and `windowRecord` (`step-usage.ts:451`) switch over the closed `AgentSession` union.

  None of these has an `it.each(agentNames)` test. A reader who trusts the comment will think that a new agent which passes those four suites is fully wired, but step usage would record nothing for it. The comment is misleading, and a hand-kept list of test files drifts as tables are added (clean-code comments: no misleading or redundant comments).
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-agents.ts`, drop the list of test file names. Reword the comment so it claims coverage only for the per-agent lookups that must hold an entry for every agent. Also say that the step-usage session readers (`step-session.ts`, `step-usage.ts`) key on the typed `AgentSession` union and need their own branch for a new agent.
- **Action:** fixed — test-file list dropped; the comment claims coverage only for the per-agent lookups and says the step-usage readers key on the typed `AgentSession` union and need their own branch, `packages/workflow/agents/lib/yaawn-agents.ts`

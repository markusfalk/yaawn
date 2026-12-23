# Review: #209

## Verdict

blocking: 0
findings: 4

- Correctness & robustness, cycle 1, part 1 of 1: The change follows every LLM Plan step and design decision: vibeArgs passes the resolved effort as `--thinking` behind a plain-word guard, the defaults JSON and EFFORT_AGENTS move in lockstep, and tests pin resolution order, guard, tag, mid-run change, and the wizard. The installed Vibe lists `--thinking` with `max` among its levels. Good enough to ship; two small gaps remain.
- Security & privacy, cycle 1, part 1 of 1: Good enough to ship from a security view. The Vibe effort reaches `vibe` as its own argv entry (no shell). An anchored plain-word pattern that rejects a leading `-` blocks flag injection, and an invalid value stops the session. The error shows a bounded JSON-quoted value, and the console tag still drops unprintable segments.
- API & contract design, cycle 1, part 1 of 1: Good enough to ship. The public contracts change consistently with Design Decisions 4, 7, 9 and 11: `vibe` gets `--thinking <level>` as its own argument, the defaults JSON and `EFFORT_AGENTS` gain `vibe` together, and the settings format stays the same. The error wording matches the codex and agy guards, and README, SKILL.md and index.html describe the same flag, guard and defaults.
- Performance & scalability, cycle 1, part 1 of 1: The only runtime change, `vibeArgs` in `agent.ts`, adds one `sessionEffort` call per Vibe session start. That call reads two small JSON files once and tests one regex, the same per-session cost the Claude and Codex paths already have. The other files are tests, docs and defaults data. Good enough to ship from this perspective.
- Accessibility, cycle 1, part 1 of 1: The user-facing changes reuse the existing thinking-effort input for Vibe stages, add a Vibe effort error that matches the wording of the Codex and Antigravity errors, and add plain prose with `<code>` in `index.html`. The change is fine to ship from an accessibility view.
- Maintainability & clean code, cycle 1, part 1 of 1: The change is small, follows the plan, and updates the stale comments and docs (README, SKILL.md, index.html) together. It is good enough to ship. The two findings are optional cleanups: a third near-copy of the validate-and-throw helper, and one test that hardcodes values the rest of its file reads from the bundled defaults.

## Blocking findings

No findings.

## Non-blocking findings

### 1. No decoder test pins that a defaults file without the `vibe` entry fails closed

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/config/config.test.ts:2080`
- **What is wrong:** The diff removes the `unsupported agent` case, which pinned the old behaviour, and adds `vibe` to the remaining failing fixtures, but no case now proves the new requirement of Design Decision 11 (strict decoding: every effort agent, `vibe` included, must be present). The `missing agent` case holds only `claude`, so it fails because codex and antigravity are missing too: dropping `AGENT_VIBE` from `EFFORT_AGENTS` again would keep every decoder test green. The plain-word guard and wizard tests cover the payload side, but the installer's strict requirement for `vibe` stays unpinned. There is also no test like the one for codex at line 2030 that reads Vibe's bundled defaults from the package.
- **Suggested change:** In `packages/workflow/cli/src/config/config.test.ts`, add a `'missing vibe'` row to the fail-closed `it.each` with `claude`, `codex` and `antigravity` set to `allStages('high')` and no `vibe` key. Optionally add a test that `loadConfig(packageRoot).effortDefaults(packageRoot).vibe` equals `{ implement: 'high', summarize: 'medium', review: 'max', fix: 'high', verify: 'max' }`.
- **Action:** fixed — added a `'missing vibe'` fail-closed decoder row and a test reading vibe's bundled per-stage defaults from the package, `packages/workflow/cli/src/config/config.test.ts`

### 2. SKILL.md still calls Codex "the one exception" to unchecked effort values

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:205`
- **What is wrong:** The rewritten paragraph says "Effort values are not checked … Codex is the one exception", then adds that a Vibe effort must be a plain word that does not start with `-` (and Antigravity's check follows). The docs now describe the guard this change adds as something that does not exist. A reader who trusts "the one exception" would expect a flag-like Vibe effort to reach the CLI, when it really stops the session before launch (`vibeEffort` in `agent.ts:663`).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, replace "Codex is the one exception: it reads" with wording that names all the checked agents, e.g. "Codex, Vibe and Antigravity are the exceptions: Codex reads …".
- **Action:** fixed — the Thinking effort paragraph now names Codex, Vibe and Antigravity as the exceptions to unchecked effort values, `packages/workflow/agents/skills/yaawn-implement/SKILL.md`

### 3. `vibeEffort` is a third near-copy of the plain-word validate-and-throw helper

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:661`
- **What is wrong:** `vibeEffort` (lines 661–670) repeats the body of `codexEffort` (lines 674–683) line for line: resolve `sessionEffort`, test it against a regex, and throw ``<agent> effort must be a plain word (…), got ${shownValue(…)}``. `agyValue` (line 708) does the same thing a third time. `vibeEffortPattern` also equals `agyValuePattern` without the `.`. Every new guarded agent copies the block again, and the three error texts must be kept in sync by hand. This breaks the clean-code DRY rule. Per Design Decision 8 the guard "mirrors" the other two, which explains the copy but does not require it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, extract one helper, e.g. `plainWordOrThrow(label: string, value: string, pattern: RegExp, allowed: string): string`. It tests the value and throws `${label} must be a plain word (${allowed}), got ${shownValue(value)}`. Then let `vibeEffort`, `codexEffort` and `agyValue` call it, so each one only names its pattern and its label. Keep the existing error texts so the current tests still match.
- **Action:** fixed — extracted `plainWordOrThrow(label, value, pattern, allowed)`; `vibeEffort`, `codexEffort` and `agyValue` call it with their own pattern and unchanged error texts, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`

### 4. Vibe wizard test hardcodes the default efforts that sibling tests read from `bundledEffortDefaults`

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:1689`
- **What is wrong:** The new test builds a local `vibeEfforts` object literal (implement `high`, summarize `medium`, review `max`, fix `high`, verify `max`) and compares the effort prompts against it. In the same `flatMap`, the model prompt reads `bundledModelDefaults.vibe[stage]`, and every other effort test in this file reads `bundledEffortDefaults.<agent>[stage]` (e.g. lines 1476, 1517, 1608, 1634). Within one test, one value comes from the defaults file and the other is a copy, so a reader stops to ask why. The copy also duplicates the pin that `config.test.ts` ("reads vibe's default effort per stage from the package") already owns, so changing a shipped default means editing two tests instead of one.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, remove the `vibeEfforts` literal and use `default: bundledEffortDefaults.vibe[stage]` for the effort prompt, the same way the model prompt and the codex/claude tests do.
- **Action:** fixed — removed the `vibeEfforts` literal; the effort prompt now expects `bundledEffortDefaults.vibe[stage]`, `packages/workflow/cli/src/wizard/wizard.test.ts`

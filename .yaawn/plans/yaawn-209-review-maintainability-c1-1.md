# Review: #209 — Maintainability & clean code, part 1 of 1

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The change is small, follows the plan, and updates the stale comments and docs (README, SKILL.md, index.html) together. It is good enough to ship. The two findings are optional cleanups: a third near-copy of the validate-and-throw helper, and one test that hardcodes values the rest of its file reads from the bundled defaults.

## Findings

### 1. `vibeEffort` is a third near-copy of the plain-word validate-and-throw helper

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:661`
- **What is wrong:** `vibeEffort` (lines 661–670) repeats the body of `codexEffort` (lines 674–683) line for line: resolve `sessionEffort`, test it against a regex, and throw ``<agent> effort must be a plain word (…), got ${shownValue(…)}``. `agyValue` (line 708) does the same thing a third time. `vibeEffortPattern` also equals `agyValuePattern` without the `.`. Every new guarded agent copies the block again, and the three error texts must be kept in sync by hand. This breaks the clean-code DRY rule. Per Design Decision 8 the guard "mirrors" the other two, which explains the copy but does not require it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, extract one helper, e.g. `plainWordOrThrow(label: string, value: string, pattern: RegExp, allowed: string): string`. It tests the value and throws `${label} must be a plain word (${allowed}), got ${shownValue(value)}`. Then let `vibeEffort`, `codexEffort` and `agyValue` call it, so each one only names its pattern and its label. Keep the existing error texts so the current tests still match.

### 2. Vibe wizard test hardcodes the default efforts that sibling tests read from `bundledEffortDefaults`

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:1689`
- **What is wrong:** The new test builds a local `vibeEfforts` object literal (implement `high`, summarize `medium`, review `max`, fix `high`, verify `max`) and compares the effort prompts against it. In the same `flatMap`, the model prompt reads `bundledModelDefaults.vibe[stage]`, and every other effort test in this file reads `bundledEffortDefaults.<agent>[stage]` (e.g. lines 1476, 1517, 1608, 1634). Within one test, one value comes from the defaults file and the other is a copy, so a reader stops to ask why. The copy also duplicates the pin that `config.test.ts` ("reads vibe's default effort per stage from the package") already owns, so changing a shipped default means editing two tests instead of one.
- **Suggested change:** In `packages/workflow/cli/src/wizard/wizard.test.ts`, remove the `vibeEfforts` literal and use `default: bundledEffortDefaults.vibe[stage]` for the effort prompt, the same way the model prompt and the codex/claude tests do.

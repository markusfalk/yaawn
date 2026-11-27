# Review: #175 — Maintainability & clean code, part 3 of 3

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The grouping data, the `WizardGroup` type and the new tests are clean, well named and follow the plan's Design Decisions 3, 4 and 12. Two small non-blocking points: positional section indexes in reordered test assertions, and one unread field. Good enough to ship.

## Findings

### 1. Reordered buildWizard assertions address sections by magic indexes, now out of sequence

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.test.ts:306`
- **What is wrong:** moving the sections into group order renumbered every positional lookup in "builds every section from the project and package files". The assertions now jump `sections[0]`, `[6]`, `[7]`, `[8]`, `[1]`, `[9]`, `[3]`, so the reader has to work out the asking order to see which section each index means. The same happens at `wizard.test.ts:663`, where `sections[3]`, `[4]` and `[5]` changed from `[1]`, `[2]` and `[3]`. Any later regrouping in `wizard.json` breaks these tests again on their indexes instead of on behaviour. Clean-code rules (unit-tests.md readability, meaningful names) prefer intention-revealing lookups to magic numbers.
- **Suggested change:** in `packages/workflow/cli/src/wizard/wizard.test.ts`, add a small helper such as `sectionById(wizard, id)` that returns `wizard.sections.find((section) => section.id === id)`. Use it with the wizard.json ids (`"stage-choices"`, `REVIEW_PERSPECTIVES_SECTION_ID`, `REVIEW_CYCLES_SECTION_ID`, `"definition-of-done"`, `PULL_REQUEST_SECTION_ID`, `"user-roles"`) in both tests. Keep the asking order in the new grouping tests, which already check it.

### 2. `WizardGroup.id` is carried but never read

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/wizard/wizard.ts:62`
- **What is wrong:** `askedGroups` in `build.ts` copies the config group's `id` into every `WizardGroup`. No production code or test reads `group.id`: the screen prompts use `title`, `sharing` and `sections`, and the tests compare titles. Duplicate ids are already caught when the config is validated, so the field is unneeded surface on an exported type (YAGNI / dead code).
- **Suggested change:** in `packages/workflow/cli/src/wizard/wizard.ts`, drop `readonly id: string` from `WizardGroup`, and drop the `id: group.id` copy in `askedGroups` (part 2). Or, if a consumer is planned, say in the interface doc what reads it.

## Digest

- `wizard.json` gains a top-level `groups` array: three groups (`coding-agents`, `team-content`, `overnight-run`), each with `title`, `sharing` text and ordered section ids. The `sections` array is reordered into group order.
- `wizard.json` messages: the help text now describes the full-screen mode, the 80×24 minimum, `YAAWN_INLINE=1` and the three groups. The outro gains the closing note (AC-16/17). New keys: `screenGroupOpening`, `screenGroupSteps`, `screenStepHeading`, `screenHelpChoices`, `screenHelpText`, `screenMoreChoices`, `screenTextHidden`, `terminalTooSmall`, `terminalTooSmallAfterInstall`. Each is read in part 1 or part 2.
- `wizard.ts` exports `WizardGroup` (id, title, sharing, asked sections). `Wizard` gains a readonly `groups` that defaults to `[]` for ungrouped test wizards.
- Offers to the rest: `Wizard.groups` with only the asked sections, which `runWizard` hands on as `PromptContext.step.groups`.
- Expects from the rest: part 1's config decoder validates and types `groups` (`SectionGroup`, strict keys, group order). Part 2's `askedGroups` resolves the groups against the asked sections, and `ScreenPrompts` renders the openings, counters and breadcrumb.
- `wizard.test.ts`: renumbers the positional section assertions for the new order and adds grouping tests for AC-1 to AC-4, AC-7, AC-8, AC-10, AC-11, AC-14 and AC-18. A `RecordingPrompts` fake checks AC-13's questions, choices and presets in group order, and that every prompt receives the wizard's groups. `EMPTY_TEAM_LISTS` prefixes the scripted inputs, because the team lists are now asked before the overnight stages.

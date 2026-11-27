# Review: #175 — Performance & scalability, part 2 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The per-key path in `ScreenPrompts.interact` computes the frame head once per prompt and only rebuilds the small body per key; choice lists are windowed, and the per-prompt lookups (`positionOf`, `currentItems`, `itemLines`) are linear over a dozen sections or a handful of items. Nothing here does needless work that matters; good enough to ship from this perspective.

## Findings

No findings.

## Digest

- `wizard.json` gains a `groups` array (Coding agents, Team content, Overnight run) with title, sharing text and section ids; sections are reordered to follow the groups.
- `wizard.ts` adds `WizardGroup` and an optional `groups` list on `Wizard` (default `[]`, ungrouped).
- `prompts.ts` adds `PromptStep` (section, groups, optional notes) to `PromptContext`; `runWizard` builds a context per section with `step`, and item/role/stage prompts pass their current items or keep hints as `notes`. Inline clack prompts still log those lines; cancellation now uses the shared `promptCancelled()` from display.
- `section.ts` adds `currentItems()` — existing, added and added-role file names — so notes reflect items added in the session.
- `screen-prompts.ts` (new) implements `Prompts` on the full-screen `Screen`: breadcrumb of groups, group opening on a group's first step, per-group step heading, collapsible description/notes, windowed choice lists (8 by default), checkbox hints, input with default/validation, ctrl+c rejecting with the cancellation error.
- Tests: `screen-prompts.test.ts` (new) and `wizard.test.ts` cover the screen prompts, grouping and the step context.
- Expects from part 1: `display` to export `Screen` (`render`, `readKeys`), `ContentLine`, `BreadcrumbGroup`, `Key`, `promptCancelled`; `config` to load groups into `Wizard` and supply the `screen*` messages; `build.ts` to pass only asked groups.

# Review: #175 — Security & privacy, part 2 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Good enough to ship from a security view. Typed input rejects every control character, all drawn text goes through `Screen`'s `sanitize`, ctrl+c fails closed with no write, and the "stays on this machine" group lines match the shipped `.yaawn/gitignore` (`yaawn-settings.json`). No secrets, no new dependencies, and no embedded instructions.

## Findings

No findings.

## Digest

- `screen-prompts.ts` (new): `ScreenPrompts` implements `Prompts` (select, checkbox, input) on the full-screen `Screen`. Each prompt redraws the breadcrumb of groups, the group opening on the first prompt of a group's first step, the "Step n of m" heading, the description, the notes, the prompt, and the help bar.
- Typed input only accepts keys whose sequence matches `/^\P{Cc}+$/u` with no ctrl or meta, so escape sequences type nothing. Ctrl+c rejects with `ExitPromptError`; a key-reader error or a resize error rejects through `readKeys`' fail callback.
- It relies on `Screen.render` (part 1) to sanitize every text: titles, lines, choice names, hints, warnings and help. `screen.ts` does that through `display/sanitize.ts`.
- `wizard.ts`: adds `WizardGroup` (id, title, line, sections) and an optional `groups` argument on `Wizard`. Without groups, the sections are asked ungrouped.
- `section.ts`: adds `currentItems()` (existing, added, and role file names) for display. `prompts.ts` (part 1) sanitizes it before printing.
- `wizard.json`: adds three groups (Coding agents, Team content, Overnight run) with lines saying whether answers are shared or local. Team-content sections now come before the overnight sections. It adds the screen message keys and `terminalTooSmall`, a rewritten help text, and an outro note on local answers.
- It expects part 1 to validate the groups (`config/wizard.ts`), build the asked groups (`build.ts`), pass `PromptStep` and its groups to the prompts, and enter and leave the alternate screen around the wizard.
- Tests (`screen-prompts.test.ts`, `wizard.test.ts`) use in-memory streams and temp project fixtures only.

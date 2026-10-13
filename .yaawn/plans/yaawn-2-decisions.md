# Decision Log — Issue #2: Improve interactive setup UX in the installer

## Facts (reconnaissance)

### Domain brief
- Single domain: the **installer** (`packages/agent-skills/scripts/`). No CONTEXT.md, ARCHITECTURE.md, or ADRs exist.
- Two files in the domain: `install.js` (orchestration, loop control) and `ui.js` (terminal UI kit, text input rendering).
- Root project is a private dev shell (lint/typecheck only, excludes `packages/`). The only publishable artifact is `packages/agent-skills` (npm `@yaawn/agent-skills`).
- No test/lint CI workflow. Only a Pages deploy workflow.
- AGENTS.md: `.agents/`, `.yaawn/*.md`, `.github/ISSUE_TEMPLATE/` are working copies; `packages/agent-skills/{agents,yaawn,github}/` are published copies — every edit must be applied to both.
- No tests exist for the installer. No `test` script in either package.json.

### Seam brief
- `ui.js:427-483` — `text({ message, placeholder, hint })`: placeholder shown dimmed inside input area when input is empty (lines 438-439). Hint rendered on a second dim line below (lines 446-448). Keypress: Ctrl+C→hardExit (457-459), Esc→finish(null) (460-462), Enter→finish(input) (463-465), Backspace/Ctrl+U/printable chars (466-476).
- `install.js:220-242` — `runCustomItemLoop(ui, { message, placeholder, isDuplicate })`: empty Enter→`return collected` (232-234, finishes loop). Esc→`ui.text` resolves null→`return null` (228-230, aborts whole setup). Hint: `'enter to add, empty to finish, esc to skip setup'` (225).
- Result flow: `runCustomItemLoop` → `runDefinitionOfDoneSetup` (254) / `runVerificationCommandsSetup` (290) → `runInteractiveSetup` (325) → `main()` (332).
- Ctrl+C: handled inside `ui.js` `text()` and `multiselect()` via `hardExit()` (exit 130). Not in install.js.
- No feature-flag mechanism exists. CLI flags only: `--help`, `--version`, `--yes`, `--no-color`, `--no-motion`.
- Non-interactive: `interactive = Boolean(process.stdin.isTTY && process.stdout.isTTY)` (install.js:45). Else branch in main() (368-375) skips setup — already works.
- `multiselect` prompt exists in ui.js but is never called by install.js.
- `hintKeys()` (ui.js:195-204) and `printHelp` keyboard section (install.js:124-131) document `esc skips setup` — will need updating.

## Decisions

- Wizard UI: interactive setup shows both steps (Definition of Done, Verification Commands) as a navigable wizard — replaces linear Esc-to-finish flow
- Step navigation: Tab / Shift+Tab switch between steps with wrap-around; steps are independent (user can fill either or both)
- Arrow keys (↑↓←→): reserved for text input use — not claimed by wizard navigation; current input is append-only so arrows are unused today, available for future cursor movement
- Esc: exits the wizard, saves all items entered across steps, proceeds to outro — maps to original AC "loop finishes and proceeds with items"
- Ctrl+C: cancels entire install (unchanged, via hardExit in ui.js)
- Empty Enter: stays in prompt with a hint (unchanged intent, hint text updated for new key model)
- Placeholder: moved out of input area to a dim hint below the prompt (per existing design decision #3)
- Feature flag: none — CLI tooling change; the published npm version is the rollout mechanism. No flag provider, no runtime toggle, no branch-by-abstraction.
- Saving: atomic — all items from both steps are collected in memory and written to disk only when the wizard finishes (Esc). Ctrl+C mid-wizard writes nothing.
- Visual theme: inspired by the yaawn landing page (index.html/styles.css) — dark surface, blue accent ramp (#0096ff active, #4fb8ff hover, #8fd6ff highlights, #003e8f deep), card-style bordered panels using box-drawing characters, numbered steps (1, 2), muted gray (#a1a1aa) for inactive/secondary text. Standard TUI layout — no sleeping-dog animation in the wizard, no custom yaawn diamond/pointer branding.
- Testing: manual verification only — no automated tests for this issue. Plan lists explicit manual test paths. Test infrastructure is a separate follow-up concern.
- Non-terminal (CI/piped): unchanged — installer detects `!process.stdin.isTTY || !process.stdout.isTTY` and skips interactive setup with plain `[agent-skills]` output.
- Domain: single bounded context — the installer (`packages/agent-skills/scripts/`). No cross-domain calls. Changes touch only `ui.js` and `install.js`.
- Seam: `text()` in `ui.js:427-483` (input rendering + keypress handling) and `runCustomItemLoop()` in `install.js:220-242` (loop control flow). These two functions are the swap point between old linear flow and new wizard.
- text() return contract: structured result — `{ action: 'submit', value }` (Enter), `{ action: 'navigate', direction: 'next' | 'prev' }` (Tab/Shift+Tab), `{ action: 'finish' }` (Esc). Ctrl+C stays internal (hardExit). Only caller is `runCustomItemLoop()` which is being replaced.
- Help text: `printHelp()` keyboard section (install.js:124-131) and `hintKeys()` (ui.js:195-204) updated to reflect new key model (tab/shift+tab navigate, esc finishes, ctrl+c cancels).

## Open Questions

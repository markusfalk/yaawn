# Summary: #2 — Improve interactive setup UX in the installer

## The short version

The installer's setup used to be one long form with no way back. Now it works like a two-page form. Page one is "Definition of Done". Page two is "Verification Commands". You can move between the pages, and nothing is saved until you finish.

## What changed

- **The text box is cleaner.** The example text used to sit inside the input box. It now appears as a faint `e.g. …` line under the box, like the grey placeholder text in a web form.
- **Pressing Enter on an empty box does nothing harmful.** You stay where you are and see a reminder: type an item, or press Esc to finish.
- **Tab and Shift+Tab move between pages.** Tab goes to the next page. Shift+Tab goes back. From the last page, Tab takes you back to the first one. The items you already typed stay put.
- **A step header shows where you are.** A bordered box lists both steps with numbers. The current step is bright blue. Steps that already have items get a checkmark and an item count. The other steps are grey.
- **Esc saves everything at once.** Items are kept in memory until you press Esc. Esc then writes all of them to their files in one go.
- **Ctrl+C walks away.** It cancels the install, and no files are written.
- **Without a terminal, nothing changes.** In CI or with piped output, the installer still skips setup and prints plain `[agent-skills]` lines.
- **Help text and README are updated.** `--help`, the key hint under the input box, and `packages/agent-skills/README.md` all describe the new keys: `enter`, `tab`/`shift+tab`, `esc`, `ctrl+c`.

## Files touched

- `packages/agent-skills/scripts/ui.js`: `text()` now returns `{ action: 'submit' | 'navigate' | 'finish' }`. Also adds `renderSteps()` and changes `hintKeys()`.
- `packages/agent-skills/scripts/install.js`: `runSetupWizard` replaces the old item loops. `printHelp()` is updated.
- `packages/agent-skills/README.md`: describes the new keyboard controls and the typed-in steps.

## Blocked

- **Step 5 — Manual verification. BLOCKED:** someone has to try it in a real terminal, and this overnight run was not allowed to run the installer or any tests. Please try:
  - `node packages/agent-skills/scripts/install.js` in a terminal. Check Tab/Shift+Tab with wrap-around, empty Enter, the faint example line, Esc saving both files, and Ctrl+C writing nothing.
  - `echo | node packages/agent-skills/scripts/install.js`. Check that it prints the plain `[agent-skills]` output.

## Worth a look

- The step box border uses dark blue `#003e8f`. It may be hard to see on dark terminals.
- The wizard keeps the old rule that a step whose file is missing is skipped with a warning.

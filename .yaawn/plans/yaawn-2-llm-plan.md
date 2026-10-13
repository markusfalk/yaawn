## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of the installer's interactive setup like a two-page form: one page for "what counts as done" and one for "how to check your work." Right now it's a single endless page — you type items, and pressing Esc throws away everything. There's no way to flip between pages.

The plan turns this into a proper wizard with two tabs. The change happens in two files inside `packages/agent-skills/scripts/`:

- **`ui.js`** — the terminal drawing kit. The `text()` function is the input field. We move the example text out of the field into a faint hint below it (like a web form's placeholder). We add Tab and Shift+Tab as "next page" and "previous page." The function now returns a structured answer — it tells the caller whether the user typed something, pressed Tab, or pressed Esc — instead of just a string or null.

- **`install.js`** — the form's controller. The old `runCustomItemLoop()` (an endless loop) gets replaced by a wizard that shows both pages. You type items on one page, press Tab to flip to the other, and your items stay in memory. When you press Esc, everything is saved at once — like hitting "Submit" on the whole form. When you press Ctrl+C, nothing is saved — like walking away.

No feature flag is needed. This is a command-line tool, not a website. The npm package version is the on/off switch — when users update, they get the new wizard.

The look mirrors the yaawn landing page: dark background, blue highlights on the active step, card-like boxes with borders.

```mermaid
flowchart TD
    A[Interactive Setup] --> B[Step 1: Definition of Done]
    A --> C[Step 2: Verification Commands]
    B <--> |Tab / Shift+Tab| C
    B --> D[Text input: Enter adds item]
    C --> D
    D --> E{Esc?}
    E -->|Yes| F[Save all items to files]
    E -->|Ctrl+C| G[Cancel - nothing saved]
    F --> H[Outro]
```

### Open Questions

No open questions — all design branches are resolved.

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Key to finish setup | **Esc** | Already a "stop" gesture; Ctrl+C remains for full cancel; avoids introducing an obscure shortcut. Esc now finishes the entire wizard (not just one loop) and saves all items. |
| 2 | Empty Enter behavior | **Stay in prompt with hint** | Prevents accidental exits; user must deliberately press Esc to finish |
| 3 | Placeholder text | **Move example out of input area** | Reduces visual noise; example appears as a dim hint below the prompt instead |
| 4 | Full-screen / adaptive layout | **Removed from scope** | Dropped per product decision; story focuses on placeholder noise and input behavior only |
| 5 | Wizard UI | **Two-step navigable wizard** | Replaces linear Esc-to-finish flow; steps are independent — user can fill either or both |
| 6 | Navigation keys | **Tab / Shift+Tab** | Standard wizard "next/previous field" pattern; keeps all four arrow keys free for text input use |
| 7 | Arrow keys | **Reserved for text input** | Not claimed by wizard navigation; current input is append-only so arrows are unused today, available for future cursor movement |
| 8 | Feature flag | **None** | CLI tooling change; the published npm version is the rollout mechanism — no flag provider, no runtime toggle |
| 9 | Saving | **Atomic on Esc** | All items collected in memory, written to disk only when the wizard finishes; Ctrl+C mid-wizard writes nothing |
| 10 | Visual theme | **Website-inspired (index.html/styles.css)** | Dark surface, blue accent ramp (#0096ff active, #4fb8ff, #8fd6ff, #003e8f), card-style bordered panels, numbered steps, muted gray (#a1a1aa) for inactive text |
| 11 | Seam | `text()` at `ui.js:427` + `runCustomItemLoop()` at `install.js:220` | Single swap point between old linear flow and new wizard; only caller of `text()` is being replaced |
| 12 | Testing | **Manual verification only** | No test framework exists; test infrastructure is a separate follow-up concern |

### LLM Plan

1. **[installer/ui]** Modify `text()` in `packages/agent-skills/scripts/ui.js:427-483` — move placeholder text out of the input area (render as dim hint below the prompt); add Tab/Shift+Tab keypress handling; change return contract from `string | null` to a structured result (`{ action: 'submit', value }`, `{ action: 'navigate', direction: 'next' | 'prev' }`, `{ action: 'finish' }`); Ctrl+C stays internal via `hardExit()`; arrow keys remain unclaimed (ignored as today, available for future cursor movement).

2. **[installer/ui]** Add a wizard step-indicator renderer to `packages/agent-skills/scripts/ui.js` — website-inspired card layout with numbered steps, active step highlighted in `#0096ff`, completed steps marked with a checkmark, inactive steps in muted gray (`#a1a1aa`), bordered panels using box-drawing characters. Export as part of `createUi()`.

3. **[installer]** Replace `runCustomItemLoop()` (`install.js:220-242`), `runDefinitionOfDoneSetup()` (`install.js:254`), `runVerificationCommandsSetup()` (`install.js:290`), and `runInteractiveSetup()` (`install.js:325-330`) with a unified wizard controller in `packages/agent-skills/scripts/install.js` — shows both steps (Definition of Done, Verification Commands) with Tab/Shift+Tab wrap-around navigation; collects items per step in memory; saves all items atomically on Esc; Ctrl+C mid-wizard writes nothing.

4. **[installer]** Update `printHelp()` keyboard section (`install.js:124-131`) and `hintKeys()` (`ui.js:195-204`) to reflect the new key model: `enter` adds item, `tab`/`shift+tab` navigate steps, `esc` finishes setup, `ctrl+c` cancels install.

5. **[installer]** Manual verification — run `node packages/agent-skills/scripts/install.js` in a terminal and exercise: Tab/Shift+Tab navigation between steps with wrap-around, Esc to finish and save items to both files, Ctrl+C to cancel with no files written, empty Enter shows hint and stays in prompt, clean input area (example text appears as dim hint below), non-terminal skip (`echo | node install.js` prints plain `[agent-skills]` output).

Follow-up (separate issue): add automated smoke tests for the installer using `node:test` with a pseudo-TTY.

#### Definition of Done

- [ ] [Clean Code](https://gpcoder.gitbook.io/clean-code)


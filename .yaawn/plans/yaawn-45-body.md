<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want accessibility instructions for HTML, CSS, and JavaScript based on the A11Y Project checklist (https://www.a11yproject.com/checklist/), so that people with disabilities can use what I build — without me having to memorize or look up the rules myself.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** my project uses HTML, CSS, or JavaScript
  - [ ] **When** the skill set is installed
    - [ ] **then** for each of those languages, a matching accessibility instruction is installed, based on the A11Y Project checklist with the checklist linked as its source
- [ ] **Given** the accessibility instructions are installed
  - [ ] **When** I review what they cover
    - [ ] **then** together they cover all of the checklist's areas: content, global code, keyboard, images, headings, lists, controls, tables, forms, media, video, audio, appearance, animation, color contrast, and mobile and touch
    - [ ] **then** each instruction covers the areas that apply to its language
- [ ] **Given** I am creating or editing HTML, CSS, or JavaScript with my agent
  - [ ] **When** the work touches content the checklist has rules for
    - [ ] **then** the agent applies the matching checklist rules without me asking for each one (for example: images have alternative text, form inputs have labels, tables use header cells, there is exactly one top-level heading, links and buttons work with a keyboard alone, text has sufficient color contrast)
  - [ ] **When** I review the finished page against the A11Y Project checklist
    - [ ] **then** I find no violations

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of this change as adding three new rulebooks to a starter kit, plus one small fix to the kit's packing logic.

#### What gets built

Three new instruction files are written, one per language: `yaawn-accessibility.html.instructions.md`, `yaawn-accessibility.css.instructions.md`, and `yaawn-accessibility.javascript.instructions.md`. An instruction file is a markdown document that tells an AI agent how to write code on one topic. Each file is organized by the areas of the A11Y Project checklist (a rulebook for building accessible websites) and links that checklist as its source. The HTML file holds markup rules, like alternative text for images and labels for form inputs. The CSS file holds presentation rules, like color contrast and touch-target sizes. The JavaScript file holds behavior rules, like keyboard support and focus management.

Every file is written twice. The working copy lives in `.agents/instructions/`. The published copy lives in `packages/agent-skills/agents/instructions/`. A repo rule says both copies must stay byte-identical, so a `diff -r` check proves it.

#### The installer fix

The installer is the program that copies the starter kit into a user's project. During setup, users pick languages. A file tagged with a language is only installed when that language is picked. Until now, picking TypeScript did not install JavaScript-tagged files. That is wrong, because JavaScript is a subset of TypeScript — a TypeScript project still needs the JavaScript rules. The fix has three parts:

- `packages/agent-skills/config/settings.json` gains a `languageImplications` key: picking `ts` or `typescript` also installs files tagged `js` or `javascript`. One direction only — picking JavaScript does not install TypeScript files.
- `packages/agent-skills/cli/internal/config/settings.go` reads and checks the new key.
- `packages/agent-skills/cli/internal/sync/plan.go` expands the picked languages when it plans the install, so the JavaScript files ride along with TypeScript.

Go tests in `packages/agent-skills/cli/internal/sync/sync_test.go` prove the new behavior.

#### The small extras

- `index.html` gets three new cards in the "Instructions & output styles" grid, and the intro count goes from "seven instructions" to "ten instructions". `styles.css` needs no change.
- `.yaawn/yaawn-project-glossary.md` gains one term, "Language-tagged instruction". The identical copy in `packages/agent-skills/yaawn/yaawn-project-glossary.md` gains it too.
- `.yaawn/yaawn-verification-commands.md` gains one bullet, `` `cd packages/agent-skills/cli && go test ./...` ``, so the Go tests run as part of every verification. The copy shipped to consumer projects stays unchanged, because consumer projects have no Go code to test.

#### How it ships

The change ships directly, with no feature flag. The repo has no feature-flag mechanism, and this is mostly a content change. If something goes wrong, the fix is a revert.

#### Overview

```mermaid
flowchart TD
    Checklist[A11Y Project checklist] --> Files[Three instruction files: HTML, CSS, JavaScript]
    Files --> Working[.agents/instructions/]
    Files --> Package[packages/agent-skills/agents/instructions/]
    Package --> Installer[Installer copies them into consumer projects]
    Settings[settings.json: languageImplications] --> Installer
    Installer -->|TypeScript picked also installs JavaScript files| Project[Consumer project]
    Files --> Website[index.html: three new cards, count seven to ten]
```

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision              | Choice                                                                                               | Rationale                                                                                                                                                                                            |
| --- | --------------------- | ---------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy      | Ship directly (no flag)                                                                              | Content/docs plus installer-config change; the repo has no feature-flag mechanism and the flag rules forbid planning a new one — no runtime switch-off; rollback means a revert                       |
| 2   | Domain access         | Instruction payload owns the a11y files; website/docs owns the site; installer owns the gating change | Each change stays in its bounded context; the payload is consumed through the installer's existing discovery — no cross-domain calls                                                                |
| 3   | Language tagging      | Each a11y file tagged with its language (`html`, `css`, `javascript`)                                 | Consistent with the existing per-language instructions; installed when the language is selected, all with `--yes`                                                                                    |
| 4   | Implication mechanism | `languageImplications` map in `packages/agent-skills/config/settings.json`, expanded at Plan time     | Policy stays in config next to `languageLabels`; future implications need no code change                                                                                                             |
| 5   | Implication semantics | Selecting `ts`/`typescript` also installs `js`/`javascript`-tagged files; one direction only           | JavaScript is a subset of TypeScript — a TS project must get the JS a11y instruction (AC1); JS-only projects get no TS-tagged files                                                                  |
| 6   | Content structure     | Each file organized by A11Y-checklist area with language-layer rules                                  | AC2 coverage is auditable area-by-area                                                                                                                                                              |
| 7   | Verification          | Manual review + repo checks + Go tests; `go test` bullet added to this repo's verification commands    | The installer change is Go code, which the npm scripts do not cover                                                                                                                                 |

### Files to Change

- `.agents/instructions/yaawn-accessibility.html.instructions.md`
- `.agents/instructions/yaawn-accessibility.css.instructions.md`
- `.agents/instructions/yaawn-accessibility.javascript.instructions.md`
- `packages/agent-skills/agents/instructions/yaawn-accessibility.html.instructions.md`
- `packages/agent-skills/agents/instructions/yaawn-accessibility.css.instructions.md`
- `packages/agent-skills/agents/instructions/yaawn-accessibility.javascript.instructions.md`
- `packages/agent-skills/config/settings.json`
- `packages/agent-skills/cli/internal/config/settings.go`
- `packages/agent-skills/cli/internal/sync/plan.go`
- `packages/agent-skills/cli/internal/sync/languages.go`
- `packages/agent-skills/cli/internal/sync/sync_test.go`
- `index.html`
- `styles.css`
- `.yaawn/yaawn-project-glossary.md`
- `packages/agent-skills/yaawn/yaawn-project-glossary.md`
- `.yaawn/yaawn-verification-commands.md`

### LLM Plan

1. **[Instruction payload]** Author `.agents/instructions/yaawn-accessibility.html.instructions.md` — frontmatter `applyTo: '**/*.{html,tsx,jsx}'` and a description linking https://www.a11yproject.com/checklist/ as its source; body organized by the checklist areas that apply to HTML (content, keyboard, images, headings, lists, controls, tables, forms, media, video, audio, mobile/touch) with markup-level rules: alternative text for images, exactly one top-level heading, header cells in tables, labels for form inputs, captions markup, `lang` attribute.
2. **[Instruction payload]** Author `.agents/instructions/yaawn-accessibility.css.instructions.md` — `applyTo: '**/*.css'`; CSS-layer rules for the applicable areas (appearance, animation, color contrast, mobile/touch): sufficient color-contrast ratios, `prefers-reduced-motion` support, visible focus styles, responsive layout and touch-target sizing.
3. **[Instruction payload]** Author `.agents/instructions/yaawn-accessibility.javascript.instructions.md` — `applyTo: '**/*.{js,jsx,ts,tsx,mts}'`; JS-layer rules for the applicable areas (global code, keyboard, controls, media, animation): keyboard-operable custom controls, focus management, accessible media-player controls, respecting reduced-motion, escaping rendered content.
4. **[Instruction payload]** Mirror all three files byte-identically into `packages/agent-skills/agents/instructions/` per the AGENTS.md dual-copy rule, then verify with `diff -r .agents/instructions packages/agent-skills/agents/instructions`.
5. **[Installer]** Add `"languageImplications": {"ts": ["js", "javascript"], "typescript": ["js", "javascript"]}` to `packages/agent-skills/config/settings.json`; parse and validate the key in `packages/agent-skills/cli/internal/config/settings.go`; expand the selected tags at Plan time in `packages/agent-skills/cli/internal/sync/plan.go` (a small helper in `packages/agent-skills/cli/internal/sync/languages.go` is fine) so selecting TypeScript also installs `js`/`javascript`-tagged files — one direction only.
6. **[Installer]** Extend `packages/agent-skills/cli/internal/sync/sync_test.go` with tests for the implication — selecting `ts`/`typescript` installs `js`/`javascript`-tagged files; selecting JavaScript alone does not install TypeScript-tagged files; `--yes` still installs all tags — and run `go test ./...` in `packages/agent-skills/cli`.
7. **[Website/docs]** Add three `skill-cell` cards for the new instructions to the "Instructions & output styles" grid in `index.html`, matching the existing card structure, and update the intro count from "seven instructions" to "ten instructions"; confirm `styles.css` needs no change (the grid reuses `.skill-cell`).
8. **[Project glossary]** Add `- **Language-tagged instruction** — an instruction file named yaawn-<topic>.<language>.instructions.md whose language tag gates installation on the consumer's selected languages.` to `.yaawn/yaawn-project-glossary.md` in alphabetical order, and mirror it byte-identically in `packages/agent-skills/yaawn/yaawn-project-glossary.md` (verify with `diff`).
9. **[Verification commands]** Add the bullet `` `cd packages/agent-skills/cli && go test ./...` `` to `.yaawn/yaawn-verification-commands.md`, placed with the unit tests after `npm test`; the consumer-facing seed copy stays unchanged.
10. **[Review]** Review each new instruction file area-by-area against the A11Y Project checklist: together the three files cover all 15 areas (content, global code, keyboard, images, headings, lists, controls, tables, forms, media, video, audio, appearance, animation, color contrast, mobile/touch), each file covers the areas that apply to its language, and each links the checklist as its source; keep overlapping rules consistent with the existing semantic-HTML instruction — complement, not contradict.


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

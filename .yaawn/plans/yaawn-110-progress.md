# Progress: #110 — Save-plan: concise Human Readable summary with fitting Mermaid chart types

## Steps
- [x] Step 1 — rewrote step 3 of `.yaawn/skills/yaawn-save-plan/SKILL.md`: concise rules (one short paragraph per aspect, say each thing once, ELI5 kept), one diagram per visible structure via a fixed structure→chart-type table, prose when linear, high-level/valid diagrams
  - mapping table uses only GitHub-stable types (flowchart, sequenceDiagram, stateDiagram-v2, erDiagram, classDiagram, timeline, mindmap, gitGraph); architecture maps to `flowchart` with `subgraph`, not `architecture-beta`, because beta types may not render on GitHub
  - security lens: no routing match (prompt wording only); baked in "no file lists, code, file contents, or secrets" in diagrams
  - step 2 must mirror the whole step-3 section verbatim into the package twin (twin's other wording may differ, e.g. paths — check with diff)
- [x] Step 2 — mirrored step 3 verbatim into `packages/workflow/agents/skills/yaawn-save-plan/SKILL.md`; twins now byte-identical
  - pre-check `diff` showed step 3 as the only difference, so the whole file was copied (no other twin wording lost)
  - security lens: no routing match (prompt wording only)
- [x] Step 3 — strengthened the last ELI5 writing rule in `.yaawn/output-styles/yaawn-eli5.instructions.md`: "as short as possible", say each thing once, one analogy per idea, accuracy still outranks brevity
  - replaced the single "Keep the answer as short as the question allows" bullet with four bullets; no other lines touched
  - security lens: no routing match (prompt wording only); "never drop … a warning" keeps security warnings intact
  - step 4 must mirror the Writing rules section into the package twin (check with `diff`)
- [x] Step 4 — mirrored the ELI5 writing-rules change into `packages/workflow/agents/output-styles/yaawn-eli5.instructions.md`; twins now byte-identical
  - pre-check `diff` showed the step-3 bullets as the only difference, so the whole file was copied
  - security lens: no routing match (prompt wording only)
- [x] Step 5 — updated the "Human Readable summary" glossary row (line 131) in `.yaawn/yaawn-glossary.md` and its twin: concise (one short paragraph per aspect, nothing said twice), one best-fitting high-level Mermaid diagram per visible structure, prose when linear
  - both rows byte-identical; twins still differ only in pre-existing padding of the "Agent persona"/"User roles" rows (lines 149-150) — not mine, left untouched
  - security lens: no routing match (docs wording only)
- [x] Step 6 — updated the three save-plan summary descriptions in `index.html` (stage list ~564, flow step "Write the plain-language summary" ~881, skill cell ~1329): concise, one high-level diagram of the best-fitting type per visible structure, prose when linear
  - flow-step label kept unchanged; only the description texts changed, no markup/structure touched
  - security lens: no routing match (static website text, no user input or rendering logic)
- [x] Step 7 — ran read-only `diff -r packages/workflow/agents .yaawn`: #110 twins (save-plan SKILL.md, ELI5 instruction) byte-identical; glossary differs only in pre-existing padding (lines 149-150); `npm test` and the `/yaawn-save-plan` re-run handed to Manual checks
  - `diff -r` also shows 24 pre-existing file diffs (frontmatter quote style `"` vs `'` in instructions etc.) beyond the `Only in .yaawn:` lines — not from #110, left untouched
  - `npm test` not run: overnight session rules forbid running tests; `/yaawn-save-plan` not run: it writes to the GitHub issue and needs a human judging the summary
  - security lens: no routing match (verification only, no code)

## AC → tests
- n/a — wording-only change that no code executes; verified manually by saving a plan and reading the summary, `diff -r` for twins, `npm test` for payload frontmatter

## Manual checks (for the human, after the run)
- AC-1: save a plan — the Human Readable summary is short, explains the implementation at concept level only, and no explanation repeats another
- AC-2: the saved summary keeps the plain-language ELI5 writing style
- AC-3: for a plan with a visible structure (flow, architecture, sequence, states), the summary has one high-level Mermaid diagram of the best-fitting chart type per visible structure, and it renders on GitHub
- AC-4: for a plan that is a simple linear flow, the summary stays prose — no diagram is forced in
- Step 7: run `npm test` (payload frontmatter/link checks) and confirm it passes
- Step 7: run `/yaawn-save-plan` on one existing plan and check the written summary against AC-1…AC-4
- Step 7: `diff -r packages/workflow/agents .yaawn` shows 24 pre-existing frontmatter quote-style diffs (not from #110) — decide whether they are expected
- manual ui test (Definition of Done) — no app UI changes; check the website `index.html` save-plan descriptions render correctly

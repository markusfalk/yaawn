# Decisions: #110 — Save-plan: concise Human Readable summary with fitting Mermaid chart types

## Decisions

- Persona: Maintainer — The role file describes improving the yaawn workflow project itself (from issue)
- Problem: Human-readable summaries of saved plans are too long — Costs reading time on every save; evidenced by the Maintainer's runs (from issue)
- Solution: Change the plan-saving skill itself — External docs would drift out of sync with the workflow (from issue)
- Scope: Only the Human Readable section changes — The skill's own wording is machine-read and must not lose information (from issue)
- Splitting: Keep as one story — SPIDER assessment proposed two slices; the user declined the split (from issue)
- Diagrams: One best-fitting high-level Mermaid diagram per visible structure — High-level overview; prose when the flow is linear (from issue)
- Style: Keep the ELI5 plain-language style — Conciseness must not drop the current writing style (from issue)
- Value type: Efficiency — Less reading and faster grasp of saved plans for the Maintainer (from issue)

## Questions

## Facts: Domain

- Issue #110 changes only the "Human Readable" summary that /yaawn-save-plan writes into the GitHub issue; owner module is the save-plan skill, not the workflow CLI.
- Skill lives in two copies: `.yaawn/skills/yaawn-save-plan/SKILL.md` and `packages/workflow/agents/skills/yaawn-save-plan/SKILL.md` (plus `scripts/`). SKILL.md files are currently byte-identical; scripts differ only in prettier formatting.
- Step 3 of the SKILL.md ("Write the Human Readable summary") is pure LLM prose: it writes `.yaawn/plans/yaawn-<issue>-human-readable.md` following `.yaawn/output-styles/yaawn-eli5.instructions.md`; current text already says "short", concept-level, "add a mermaid diagram" if applicable — the issue tightens this to best-fitting chart type per visible structure, prose when linear.
- Scripts that place the summary: `scripts/save-plan.ts` `readNewContent()` reads the human-readable file verbatim into the `Human Readable` map entry (save-plan.ts:299-305); `scripts/plan-body.ts` `buildBody()`/`replaceSubsections()` replace the whole `### Human Readable` block and `demoteHeadings()` shifts any heading shallower than `####` (fence-aware, so mermaid fences are untouched).
- No script code depends on summary wording or mermaid content: plan-body.test.ts uses a mermaid flowchart only as a fixture proving `##` headings get demoted and fences are ignored; it asserts structure, never diagram semantics. Summary is free-form LLM output placed under the fixed `### Human Readable` heading (`humanReadableTitle` in plan-body.ts).
- Public API / cross-domain: `packages/workflow/package.json` ships `agents/` (minus `*.test.ts`) as the published `@yaawn/workflow` payload; `cli/src/sync/` (install/apply/plan) copies `agents/` → `.yaawn/` in consumer projects. So `packages/workflow/agents/skills/yaawn-save-plan/` IS the public surface of the workflow domain; per ADR package/yaawn-0001 both copies must be edited in the same change.
- No automated test guards the two copies: `cli/src/sync/payload.test.ts` validates only frontmatter (`paths:` vs `applyTo:` globs) and that relative links in `agents/**` resolve after install — not full-content identity. `sync.test.ts` tests copy mechanics on fixtures. Identity of `.yaawn/` vs `packages/workflow/agents/` is guarded only by the manual `diff -r packages/workflow/agents .yaawn` required by ADR package/yaawn-0001.
- Website: `index.html` describes the summary at line 564 ("plain-language summary"), lines 881-886 (flow step "Write the plain-language summary" — "short sentences, everyday words, no jargon"), line 1329 (skill card), line 1738 (ELI5 output-style card). No mention of "Human Readable" heading or mermaid; per ADR website/yaawn-0002, if the concept changes, index.html belongs in `### Files to Change` via /yaawn-create-plan.
- Output style: `.yaawn/output-styles/yaawn-eli5.instructions.md`, twin at `packages/workflow/agents/output-styles/yaawn-eli5.instructions.md` (byte-identical); also shipped in the package payload and described on the website (index.html:1738).
- Glossary: `.yaawn/yaawn-glossary.md:131` defines "Human Readable summary" (short ELI5 version under "Implementation Plan" → "Human Readable").

<!-- end Domain -->

## Decisions

- Rollout strategy: Ship directly (no flag) — wording-only change to a skill file; no runtime switch-off exists for prompt text; rollback is a revert
- Seam exploration: n/a — ship directly uses no flag
- Chart-type rule: Explicit mapping of visible structure to fitting Mermaid chart type (flow → flowchart, sequence → sequenceDiagram, states → stateDiagram, architecture → high-level overview), kept conceptual (superseded)
- Conciseness rule: Structural — one short paragraph per plan aspect, no explanation repeats another, ELI5 style kept; no hard word count

## Decisions

- Domain ownership: workflow domain owns `.yaawn/skills/yaawn-save-plan/SKILL.md` step 3; package domain owns the twin `packages/workflow/agents/skills/yaawn-save-plan/SKILL.md` plus the ELI5 output-style twin `packages/workflow/agents/output-styles/yaawn-eli5.instructions.md` — all edited in the same change per ADR package/yaawn-0001; cross-domain rule: payload copies are the workflow domain's public surface
- Website sync: `index.html` (lines 564, 881-886, 1329) and the "Human Readable summary" definition in `.yaawn/yaawn-glossary.md:131` are updated — per ADR website/yaawn-0002 the concept change ships with the website
- Chart selection: one high-level diagram per visible structure, chart type chosen from all Mermaid diagram types (official list: https://mermaid.js.org/intro/#diagram-types); linear flow or no visible structure → prose only (supersedes the explicit 4-type mapping)
- Test seams: n/a — the change is wording in skill/style files that no code executes; verified manually by running /yaawn-save-plan on a plan and checking the summary against the acceptance criteria, plus manual `diff -r packages/workflow/agents .yaawn` for the twins and `npm test` for payload frontmatter; no new automated test
- Data flow: no script change — `plan-body.ts`/`save-plan.ts` place the free-form summary verbatim under the fixed `### Human Readable` heading and demote too-shallow headings fence-aware (mermaid fences untouched); no interface change, no existing caller breaks
- Data migration: n/a — wording-only change, nothing to migrate

## Decisions

- ELI5 conciseness: global — the strengthened "as short as possible" rule applies to every ELI5 answer in `.yaawn/output-styles/yaawn-eli5.instructions.md` (and its twin), not only saved summaries; the diagram/chart rules stay in the save-plan skill step 3 only (accuracy still outranks brevity per the ELI5 file)
- Chart mapping: fixed mapping table in skill step 3 — visible structure → best-fitting chart type chosen from the official Mermaid diagram types (https://mermaid.js.org/intro/#diagram-types; external scheme links are skipped by payload.test.ts so the link is safe); one high-level diagram per visible structure; linear flow or no structure → prose only; diagrams must be valid, renderable, high-level Mermaid with no file dumps
- Edge cases: multiple visible structures → one diagram each; unmapped structure or linear flow → prose; `plan-body.ts` heading demotion is fence-aware so mermaid blocks and the issue heading structure are never altered — no script change
- Glossary: the "Human Readable summary" definition at line 131 of `.yaawn/yaawn-glossary.md` and its twin `packages/workflow/agents/yaawn-glossary.md` (line identical in both; the files otherwise differ only in trailing whitespace on two rows) gains the concise + best-fitting-diagram mention
- Domain exploration: ran — see `## Facts: Domain` above

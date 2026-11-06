--- summary

#110 done

# Summary: #110 — Save-plan: concise Human Readable summary with fitting Mermaid chart types

## What this was for

Think of a plan summary like a map legend: it should be short and show the shape of the trip at a glance. Before, the summary that `/yaawn-save-plan` writes into an issue (the "Human Readable summary") could run long and was text-only. Now it is short, plain, and shows the plan's shape as a diagram when one fits.

## What changed

- **The save-plan skill (step 3).** This is the step that writes the summary. Its new rules: one short paragraph per aspect of the plan, nothing said twice, plain ELI5 wording kept. When the plan has a visible structure (a flow, an architecture, a sequence, states), it adds one high-level Mermaid diagram per structure. A fixed table picks the chart type. The table uses only types that render reliably on GitHub, so an architecture becomes a `flowchart` with `subgraph`, not the beta `architecture-beta` type. A purely linear plan stays prose. Diagrams never contain file lists, code, file contents, or secrets.
- **The ELI5 writing style.** Its brevity rule got stronger, and it applies to every ELI5 answer: be as short as possible, say each thing once, use one analogy per idea. Accuracy still outranks brevity, so no fact, caveat, or warning is dropped.
- **The glossary.** The "Human Readable summary" entry now describes the concise style and the one-diagram-per-structure rule.
- **The website (`index.html`).** The three save-plan descriptions now say the same thing. Only the text changed, not the markup.

The skill, the ELI5 style, and the glossary each live in two copies: `.yaawn/...` and a packaged twin under `packages/workflow/agents/...`. Every change was copied into its twin. The skill and ELI5 twins are now byte-identical. The glossary twins still differ only in old padding on two rows ("Agent persona", "User roles"), which this change did not touch.

## Files changed

- `.yaawn/skills/yaawn-save-plan/SKILL.md` and `packages/workflow/agents/skills/yaawn-save-plan/SKILL.md`
- `.yaawn/output-styles/yaawn-eli5.instructions.md` and `packages/workflow/agents/output-styles/yaawn-eli5.instructions.md`
- `.yaawn/yaawn-glossary.md` and `packages/workflow/agents/yaawn-glossary.md`
- `index.html`

The untracked files under `.yaawn/plans/` are the plan, the progress log, and the overnight session logs.

## Why it was done this way

- The rules live in the skill itself, so outside docs cannot drift away from the workflow.
- Only step 3 changed. The rest of the skill is read by machines and must not lose information.
- It ships directly with no feature flag. It is a wording change, and undoing it is a revert.
- There are no automated tests for it, because no code runs this wording. A human checks it by saving a plan and reading the result.

## Manual checks

- AC-1: save a plan — the Human Readable summary is short, explains the implementation at concept level only, and no explanation repeats another
- AC-2: the saved summary keeps the plain-language ELI5 writing style
- AC-3: for a plan with a visible structure (flow, architecture, sequence, states), the summary has one high-level Mermaid diagram of the best-fitting chart type per visible structure, and it renders on GitHub
- AC-4: for a plan that is a simple linear flow, the summary stays prose — no diagram is forced in
- Step 7: run `npm test` (payload frontmatter/link checks) and confirm it passes
- Step 7: run `/yaawn-save-plan` on one existing plan and check the written summary against AC-1…AC-4
- Step 7: `diff -r packages/workflow/agents .yaawn` shows 24 pre-existing frontmatter quote-style diffs (not from #110) — decide whether they are expected
- manual ui test (Definition of Done) — no app UI changes; check the website `index.html` save-plan descriptions render correctly

### Review

# Review: #110

## Verdict

blocking: 0
findings: 0

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: Reviewed all listed chunk files against the plan, matched clean-code instructions, and OWASP security lens; the changes are in scope and consistent with the documented design decisions and LLM plan steps. No partial areas remain in this chunk.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-110-save-plan-concise-human-readable-summary

branch: yaawn/110

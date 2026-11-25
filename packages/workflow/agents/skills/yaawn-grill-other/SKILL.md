---
name: yaawn-grill-other
description: Grilling session that stress-tests an "other change" issue — work that matches none of story, refactor, spike, bug report, or prototype — over its goal, why now, and done means, in rounds of questions, until the user and agent share an understanding of what changes and why now, and no assumption stays unstated. Use when the user wants to stress-test such a change before finalizing it. For how the change will be built, use /yaawn-grill-design.
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`).

Grill the change itself — goal, why now, done means. Never settle code, files, or the technical approach: when the open grill reaches them, record them as open questions owned by `/yaawn-grill-design`, which grills how the issue will be built.

Interview the user relentlessly until you reach a shared understanding. Map the change as a decision tree — every decision branches into the decisions that depend on it — and walk every branch until no assumption stays unstated.

Load [`.yaawn/yaawn-grilling.md`](../../../.yaawn/yaawn-grilling.md) and follow it — scope check, open grill, focused grill, rounds, bulk round, the ask tool, and ending the session. Load [references/other-checklist.md](./references/other-checklist.md) only for the focused grill, once the open grill's frontier is empty. It lists the branches the decision tree must cover.

Load [`.yaawn/yaawn-adr.md`](../../../.yaawn/yaawn-adr.md) and follow it for a concept grill — infer the domain, read its Architecture Decision Records before the first round, surface the accepted ones a question touches, and ask whether one an answer contradicts should be reversed — updated in place. Never write ADR files.

**Re-route:** if an answer reveals that the work matches a story, a refactor, a spike, a bug report, or a prototype, it is not an other change. Stop grilling, say which type it matches, and send it back to the type picker — `/yaawn-refine` routes it.

## Fact sources

The issue and its comments, linked issues, the project glossary `.yaawn/yaawn-project-glossary.md`, yaawn's glossary `.yaawn/yaawn-glossary.md`, and the ADRs in `.yaawn/adr/<domain>/`. Never look up code or the technical design. Only read the project glossary — `/yaawn-grill-design` keeps it current.

## Result

The refined fields: goal, why now, and done means. This skill writes no files. Hand the refined fields to `/yaawn-write-other` or the issue; a calling skill may keep its own decision log.

End the result with two sections, so `/yaawn-design` does not re-ask what is settled — `/yaawn-refine` hands them to the writer skill, which saves them into the issue's `### Design Decisions` and `### Questions` tables:

- `## Decisions` — one line per settled topic (goal, why now, done means): `- <topic>: <decision> — <reason>`.
- `## Questions` — one line per unresolved point: `- <question> — owner: <who>`. Write `- none` when nothing is unresolved.

Keep every entry on a single line: no line breaks, and escape `|` as `\|`.

Append ` [ADR]` to a `## Decisions` line whose decision passes all three ADR gates, so `/yaawn-grill-design` can promote it.

## Examples

- **Fuzzy language** — "update," "set up," "the docs," "housekeeping": "You said 'update the docs' — do you mean the setup guide, the changelog, or the website?"
- **Scenarios** — "If nobody does this, what goes wrong and when?" "Once it is done, what would someone check to see it is done?"
- **Questions talking cannot settle** — how a result should look or read; record it as an open question to settle with a draft.

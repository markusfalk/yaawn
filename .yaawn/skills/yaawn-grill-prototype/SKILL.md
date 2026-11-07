---
name: yaawn-grill-prototype
description: Grilling session that stress-tests a prototype issue — the experiment's goal and success criteria, and what will be built to test it — in rounds of questions, until the user and agent share an understanding of what the experiment must teach and how its result is judged, and no assumption stays unstated. Use when the user wants to stress-test a prototype before finalizing it. For how the prototype will be built, use /yaawn-grill-design.
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`).

Grill the experiment itself — goal, success criteria, and what will be built. Never settle code, files, or the technical approach: when the open grill reaches them, record them as open questions owned by `/yaawn-grill-design`, which grills how the prototype will be built.

Interview the user relentlessly until you reach a shared understanding. Map the prototype as a decision tree — every decision branches into the decisions that depend on it — and walk every branch until no assumption stays unstated.

Load [`.yaawn/yaawn-grilling.md`](../../../.yaawn/yaawn-grilling.md) and follow it — scope check, open grill, focused grill, rounds, bulk round, the ask tool, and ending the session. Load [references/prototype-checklist.md](./references/prototype-checklist.md) only for the focused grill, once the open grill's frontier is empty. It lists the branches the decision tree must cover.

Load [`.yaawn/yaawn-adr.md`](../../../.yaawn/yaawn-adr.md) and follow it for a concept grill — infer the domain, read its Architecture Decision Records before the first round, surface the accepted ones a question touches, and ask whether one an answer contradicts should be reversed — updated in place. Never write ADR files.

**Re-route:** if an answer reveals that the outcome is already known and the work is to build it for real, it is a story; if the question can be answered by research without building anything, it is a spike. Stop grilling, say which type it matches, and send it back to the type picker — `/yaawn-prepare-plan` routes it.

## Fact sources

The issue and its comments, linked issues, the project glossary `.yaawn/yaawn-project-glossary.md`, yaawn's glossary `.yaawn/yaawn-glossary.md`, and the ADRs in `.yaawn/adr/<domain>/`. Never look up code or the technical design. Only read the project glossary — `/yaawn-grill-design` keeps it current.

## Result

The refined fields: goal (with success criteria) and what will be built. This skill writes no files. Hand the refined fields to `/yaawn-write-prototype` or the issue; a calling skill may keep its own decision log.

End the result with two sections, so `/yaawn-create-plan` does not re-ask what is settled — `/yaawn-prepare-plan` hands them to the writer skill, which saves them into the issue's `### Design Decisions` and `### Questions` tables:

- `## Decisions` — one line per settled topic (goal, success criteria, what will be built): `- <topic>: <decision> — <reason>`.
- `## Questions` — one line per unresolved point: `- <question> — owner: <who>`. Write `- none` when nothing is unresolved.

Keep every entry on a single line: no line breaks, and escape `|` as `\|`.

Append ` [ADR]` to a `## Decisions` line whose decision passes all three ADR gates, so `/yaawn-grill-design` can promote it.

## Examples

- **Fuzzy language** — "see if users like it," "validate," "engagement," "a quick demo": "You said 'see if users like it' — what would they do differently if they liked it, and how many of them must do it?"
- **Scenarios** — "Three of five customers get stuck on the first screen — is that a finding about the idea or just about this build?" "The results split down the middle — do the success criteria still give a clear answer?"
- **Questions talking cannot settle** — how customers will actually react; that is what the prototype is for. Record anything else talking cannot settle as an open question.

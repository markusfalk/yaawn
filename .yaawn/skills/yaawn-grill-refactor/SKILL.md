---
name: yaawn-grill-refactor
description: Grilling session that stress-tests a refactor issue — goal, why now, done means, and value type — in rounds of questions, until the user and agent share an understanding of what improves and why now, and no assumption stays unstated. Use when the user wants to stress-test a refactor before finalizing it. For how the refactor will be built, use /yaawn-grill-design.
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`).

Grill the refactor itself — goal, why now, done means, value type. Never settle code, files, or the technical approach: when the open grill reaches them, record them as open questions owned by `/yaawn-grill-design`, which grills how the issue will be built.

Interview the user relentlessly until you reach a shared understanding. Map the refactor as a decision tree — every decision branches into the decisions that depend on it — and walk every branch until no assumption stays unstated.

Load [`.yaawn/yaawn-grilling.md`](../../../.yaawn/yaawn-grilling.md) and follow it — scope check, open grill, focused grill, rounds, bulk round, the ask tool, and ending the session. Load [references/refactor-checklist.md](./references/refactor-checklist.md) only for the focused grill, once the open grill's frontier is empty. It lists the branches the decision tree must cover.

Load [`.yaawn/yaawn-adr.md`](../../../.yaawn/yaawn-adr.md) and follow it for a concept grill — infer the domain, read its Architecture Decision Records before the first round, surface the accepted ones a question touches, and ask whether one an answer contradicts should be reversed — updated in place. Never write ADR files.

**Re-route:** if an answer reveals that the work changes user-visible behavior, it is a story, not a refactor. Stop grilling, say so, and send it back to the type picker — `/yaawn-prepare-plan` routes it.

## Fact sources

The issue and its comments, linked issues, the project glossary `.yaawn/yaawn-project-glossary.md`, yaawn's glossary `.yaawn/yaawn-glossary.md`, and the ADRs in `.yaawn/adr/<domain>/`. Never look up code or the technical design. Only read the project glossary — `/yaawn-grill-design` keeps it current.

## Result

The refined fields: goal, why now, done means, and value type. This skill writes no files. Hand the refined fields to `/yaawn-write-refactor` or the issue; a calling skill may keep its own decision log.

End the result with two sections, so `/yaawn-create-plan` does not re-ask what is settled — `/yaawn-prepare-plan` hands them to the writer skill, which saves them into the issue's `### Design Decisions` and `### Questions` tables:

- `## Decisions` — one line per settled topic (goal, why now, done means, value type): `- <topic>: <decision> — <reason>`.
- `## Questions` — one line per unresolved point: `- <question> — owner: <who>`. Write `- none` when nothing is unresolved.

Keep every entry on a single line: no line breaks, and escape `|` as `\|`.

Append ` [ADR]` to a `## Decisions` line whose decision passes all three ADR gates, so `/yaawn-grill-design` can promote it.

## Examples

- **Fuzzy language** — "clean up," "simplify," "the module," "tech debt": "You said 'clean up checkout' — do you mean one place for the checkout rules, fewer steps to change a price rule, or something else?"
- **Scenarios** — "If this waits three months, what breaks or slows down?" "After the change, how would a reviewer tell that users see nothing different?"
- **Questions talking cannot settle** — whether the change is small enough without trying it, how long the change cycle really is today.

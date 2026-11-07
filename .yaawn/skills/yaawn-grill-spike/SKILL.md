---
name: yaawn-grill-spike
description: Grilling session that stress-tests a spike issue — the question, why it blocks, timebox, and exit criteria — in rounds of questions, until the user and agent share an understanding of what must be found out and when the spike is done, and no assumption stays unstated. Use when the user wants to stress-test a spike before finalizing it. Never answers the spike question itself.
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

Work in the product owner persona (`.yaawn/personas/yaawn-product-owner.md`).

Grill the spike itself — question, why it blocks, timebox, exit criteria. Never settle code, files, or a proposed solution — when the open grill reaches them, record them as open questions owned by `/yaawn-grill-design` — and never answer the spike question yourself — the spike exists because the answer is not known yet.

Interview the user relentlessly until you reach a shared understanding. Map the spike as a decision tree — every decision branches into the decisions that depend on it — and walk every branch until no assumption stays unstated.

Load [`.yaawn/yaawn-grilling.md`](../../../.yaawn/yaawn-grilling.md) and follow it — scope check, open grill, focused grill, rounds, bulk round, the ask tool, and ending the session. Load [references/spike-checklist.md](./references/spike-checklist.md) only for the focused grill, once the open grill's frontier is empty. It lists the branches the decision tree must cover.

Load [`.yaawn/yaawn-adr.md`](../../../.yaawn/yaawn-adr.md) and follow it for a concept grill — infer the domain, read its Architecture Decision Records before the first round, surface the accepted ones a question touches, and ask whether one an answer contradicts should be reversed — updated in place. Never write ADR files.

**Re-route:** if an answer reveals that the answer is already known and the work is to build something, it is not a spike. Stop grilling, say so, and send it back to the type picker — `/yaawn-prepare-plan` routes it.

## Fact sources

The issue and its comments, linked issues, the project glossary `.yaawn/yaawn-project-glossary.md`, yaawn's glossary `.yaawn/yaawn-glossary.md`, and the ADRs in `.yaawn/adr/<domain>/`. Never look up code or the technical design. Only read the project glossary — `/yaawn-grill-design` keeps it current.

## Result

The refined fields: question, why it blocks, timebox, and exit criteria. This skill writes no files. Hand the refined fields to `/yaawn-write-spike` or the issue; a calling skill may keep its own decision log.

End the result with two sections, so `/yaawn-create-plan` does not re-ask what is settled — `/yaawn-prepare-plan` hands them to the writer skill, which saves them into the issue's `### Design Decisions` and `### Questions` tables:

- `## Decisions` — one line per settled topic (question, why it blocks, timebox, exit criteria): `- <topic>: <decision> — <reason>`.
- `## Questions` — one line per unresolved point: `- <question> — owner: <who>`. Write `- none` when nothing is unresolved.

Keep every entry on a single line: no line breaks, and escape `|` as `\|`.

Append ` [ADR]` to a `## Decisions` line whose decision passes all three ADR gates, so `/yaawn-grill-design` can promote it.

## Examples

- **Fuzzy language** — "look into," "evaluate," "the options," "performance": "You said 'look into caching' — is the question whether to cache at all, which approach to pick, or how much it would gain?"
- **Scenarios** — "The timebox runs out with half an answer — what happens to the blocked work?" "The answer is 'no' — which work changes?"
- **Questions talking cannot settle** — none should remain open by design: a spike's question is itself the open question. Record anything else talking cannot settle as an open question.

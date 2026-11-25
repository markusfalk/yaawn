---
name: yaawn-grill-design
description: Grilling session that stress-tests the implementation design behind an issue — architecture, data flow, interfaces, edge cases, security, and testing — in rounds of questions, until the user and agent share an understanding and no technical assumption stays unstated. Records each decision and keeps the project glossary current. Use when /yaawn-design grills an issue's implementation design, or when the user wants to stress-test how something will be built.
metadata:
  github-repo: https://github.com/markusfalk/yaawn
  author: markusfalk
---

Work in the developer persona (`.yaawn/personas/yaawn-developer.md`). Load the `yaawn-owasp-security` background lens and apply it silently to every recommended answer — bake mitigations in, and raise a security question only when a risk cannot be mitigated without the user's input.

Grill how the issue will be built. Treat the story as settled input. If the design exposes a flaw in the story, raise it as a question; never silently rewrite the story. The open grill still questions everything about the design, not only the checklist's branches; story points it reaches are recorded as questions owned by the issue type's concept grill. To grill the story itself, use `/yaawn-grill-story`.

Interview the user relentlessly until you reach a shared understanding. Map the design as a design tree — every decision branches into the decisions that depend on it — and walk every branch until no assumption stays unstated.

Load [`.yaawn/yaawn-grilling.md`](../../../.yaawn/yaawn-grilling.md) and follow it — scope check, open grill, focused grill, rounds, bulk round, the ask tool, and ending the session. Load [references/design-checklist.md](./references/design-checklist.md) only for the focused grill, once the open grill's frontier is empty. It lists the branches the design tree must cover.

Load [`.yaawn/yaawn-adr.md`](../../../.yaawn/yaawn-adr.md) and follow it for the design grill — infer the domain, read its Architecture Decision Records before the first round, surface the accepted ones a question touches, and ask whether one an answer contradicts should be reversed — updated in place.

## Fact sources

The codebase, the issue and its comments, linked issues, the project glossary `.yaawn/yaawn-project-glossary.md`, yaawn's glossary `.yaawn/yaawn-glossary.md`, and the ADRs in `.yaawn/adr/<domain>/`.

Read the issue with `gh issue view <number> --comments`. Standalone without an issue, the user's description of what is being built is the story.

When the user states how something works, check whether the code agrees and surface contradictions: "Your code cancels entire orders, but you just said partial cancellation is possible — which is right?"

## Write in the issue's worktree

Every file this skill writes belongs to an issue and goes to that issue's worktree, never to the main copy — a change in the main copy is on no issue's branch, so it never reaches a pull request or the remote. `<worktree>` below is:

- **Called by a skill:** the worktree the calling skill names (`/yaawn-design` does).
- **Standalone with an issue number:** the path `npx tsx .yaawn/skills/yaawn-implement/scripts/issue-worktree.ts <issue>` prints as `worktree: <path>` — it creates the issue's worktree or reuses it. If it prints `FAIL <reason>`, stop and show the reason.
- **Standalone without an issue:** there is no worktree. Write no file — list the glossary terms and the ADR candidates in the result instead.

Read the project glossary and the ADRs from the same worktree, so what you read and what you write is one copy. The session itself may keep running in the main copy; only the file paths change.

## Record decisions

- **Called by a skill** (e.g., `/yaawn-design`): append each decision to the calling skill's decision log the moment it is made, in the format that skill defines.
- **Standalone**: write no decision log. Present the decisions in chat when the session ends, in the format under "Result". Standalone is for a quick stress-test: if the frontier is still growing after three rounds, say so and recommend `/yaawn-design`. Continue only if the user insists.

## Keep the project glossary current

The project glossary `<worktree>/.yaawn/yaawn-project-glossary.md` holds the project's domain vocabulary. It is separate from `.yaawn/yaawn-glossary.md`, which is yaawn's own glossary and is overwritten on install — never write project terms there.

- Add each project term to the glossary in the issue's worktree the moment it settles — create the file there if it does not exist yet.
- Write each entry as `- **Term** — definition` and keep the list in alphabetical order.
- Record terms and short definitions only — no implementation details, file paths, or decisions.
- When a term the user uses conflicts with an existing entry, tell the user and ask which meaning holds. Never overwrite an entry silently.

## Record architecture decisions

When a decision passes all three ADR gates — or is an `[ADR]` candidate from a concept grill that still passes them — propose writing an ADR and wait for the user's answer. On yes, write `<worktree>/.yaawn/adr/<domain>/yaawn-<number>-<title>.adr.md` with the MADR 4.x template from `.yaawn/yaawn-adr.md`. When the user agrees to reverse an ADR, update the existing ADR in place in the issue's worktree — same file and number, fresh date, `accepted` status — as `.yaawn/yaawn-adr.md` describes under Reversing. Never overwrite an existing ADR for a new topic — a new topic always gets the next number.

## Result

The resolved design decisions. Before presenting them, check and fix any slip first:

- Every heading in the design checklist has a decision or is marked `n/a` with a reason.
- If you wrote to the project glossary this session: entries in alphabetical order, every line matching `- **Term** — definition`.

Standalone, present them as:

```markdown
## Decisions

- <topic>: <decision> — <reason>

## Accepted in bulk

- <topic>: <decision> — <reason>

## Questions

- <question> — owner: <who>
```

This skill writes only the calling skill's decision log, the project glossary, and confirmed ADRs in `<worktree>/.yaawn/adr/<domain>/` — all in the issue's worktree, no other files, and nothing in the main copy.

## Examples

- **Fuzzy language** — "the service," "the handler," "the data," "the cache": "You said 'the cache' — do you mean the HTTP response cache or the in-memory session store?"
- **Scenarios** — "What happens when the API times out halfway through the import?" "What if two requests update the same record simultaneously?"
- **Questions talking cannot settle** — whether a library is fast enough, whether an API behaves as documented.

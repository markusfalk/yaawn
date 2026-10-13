---
name: yaawn-grill-with-docs
description: Grilling session that challenges your plan against the existing domain model, sharpens terminology, and updates documentation (GLOSSARY.md, CONTEXT.md, ADRs) inline as decisions crystallise. Use when user wants to stress-test a plan against their project's language and documented decisions.
---

<what-to-do>

Interview me relentlessly about every aspect of this plan until we reach a shared understanding. Walk down each branch of the design tree, resolving dependencies between decisions one-by-one.

If a question can be answered by exploring the codebase, explore the codebase instead.

## Ask with tools, not text

Never ask grilling questions in plain text. Use your agent's interactive ask tool so the user can answer by clicking instead of typing. Tool names by agent:

| Agent | Ask tool |
| --- | --- |
| Vibe | `ask_user_question` |
| Claude Code | `AskUserQuestion` |
| GitHub Copilot (VS Code) | `ask_user` |
| Other agents | use your interactive question/prompt tool |

For each question:

- Provide your recommended answer as one of the options, marked in the description (e.g., "Recommended: ...")
- Offer 2-4 options with short labels (1-5 words) and optional descriptions
- Use multi-select when multiple answers are valid
- Keep the free-text "Other" option available as a fallback — don't hide it
- Ask one question at a time, waiting for the answer before continuing
- Use the header/tag field (max 20 chars) to label the topic area (e.g., "Domain model", "API design")

If your agent has no interactive ask tool, fall back to plain-text questions.

</what-to-do>

<supporting-info>

## Domain awareness

During codebase exploration, also look for existing documentation. None of these files are guaranteed to exist — the user's project may have none of them. Treat every doc file as optional: read it if present, skip it if not, and never block the session on a missing file.

### File structure

Most repos have a single context:

```
/
├── GLOSSARY.md                       ← optional project-wide glossary
├── CONTEXT.md
├── docs/
│   └── adr/
│       ├── 0001-event-sourced-orders.md
│       └── 0002-postgres-for-write-model.md
└── src/
```

If a `CONTEXT-MAP.md` exists at the root, the repo has multiple contexts. The map points to where each one lives:

```
/
├── GLOSSARY.md                       ← optional project-wide glossary
├── CONTEXT-MAP.md
├── docs/
│   └── adr/                          ← system-wide decisions
├── src/
│   ├── ordering/
│   │   ├── CONTEXT.md
│   │   └── docs/adr/                 ← context-specific decisions
│   └── billing/
│       ├── CONTEXT.md
│       └── docs/adr/
```

`GLOSSARY.md` and `CONTEXT.md` are different files. `GLOSSARY.md` is the project-wide glossary — terms shared across every context. `CONTEXT.md` documents one bounded context; its `## Language` section holds only that context's specific terms. A project may have a `GLOSSARY.md`, `CONTEXT.md` files, both, or neither.

Create files lazily — only when you have something to write. If no `GLOSSARY.md` exists, create one when the first project-wide term is resolved. If no `CONTEXT.md` exists, create one when the first context-specific term is resolved. If no `docs/adr/` exists, create it when the first ADR is needed.

## During the session

### Reconsider existing plans

When the issue already has an "Implementation Plan" section, do not ignore it and do not treat it as disposable. Read it first. Present a summary of the existing plan to the user, then grill it: challenge each step, verify it still matches the current codebase and domain model, and refine it. The existing plan is input to the session, not an obstacle to it. Never silently discard a prior plan — if a step no longer holds, explain why and propose the revision.

### Challenge against the glossary (if one exists)

The glossary is optional — the user's project may not have one, and it is not the same thing as `CONTEXT.md`. Look for a `GLOSSARY.md` (project-wide terms) and the `## Language` section of the relevant `CONTEXT.md` (context-specific terms); read each for what it holds. Challenge the user's terms against whichever exists: when the user uses a term that conflicts with the existing language, call it out immediately. "Your glossary defines 'cancellation' as X, but you seem to mean Y — which is it?" If neither exists, there is nothing to challenge against — sharpen terms from the conversation alone and create the relevant file lazily once the first term is resolved (see "File structure").

### Sharpen fuzzy language

When the user uses vague or overloaded terms, propose a precise canonical term. "You're saying 'account' — do you mean the Customer or the User? Those are different things."

### Discuss concrete scenarios

When domain relationships are being discussed, stress-test them with specific scenarios. Invent scenarios that probe edge cases and force the user to be precise about the boundaries between concepts.

### Cross-reference with code

When the user states how something works, check whether the code agrees. If you find a contradiction, surface it: "Your code cancels entire Orders, but you just said partial cancellation is possible — which is right?"

### Update the docs inline

When a term is resolved, update the right file right there: a project-wide term goes into `GLOSSARY.md`, a context-specific term into the `## Language` section of that context's `CONTEXT.md` — if the file exists. If it does not exist yet, create it when the first term of its kind is resolved (see "File structure" above). Don't batch these up — capture them as they happen. Use the format in [CONTEXT-FORMAT.md](./CONTEXT-FORMAT.md) for `CONTEXT.md`; give `GLOSSARY.md` entries the same term format.

`CONTEXT.md` should be totally devoid of implementation details. Do not treat `CONTEXT.md` as a spec, a scratch pad, or a repository for implementation decisions. It documents the context and nothing else.

### Offer ADRs sparingly

Only offer to create an ADR when all three are true:

1. **Hard to reverse** — the cost of changing your mind later is meaningful
2. **Surprising without context** — a future reader will wonder "why did they do it this way?"
3. **The result of a real trade-off** — there were genuine alternatives and you picked one for specific reasons

If any of the three is missing, skip the ADR. Use the format in [ADR-FORMAT.md](./ADR-FORMAT.md).

</supporting-info>

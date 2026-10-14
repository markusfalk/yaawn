---
name: yaawn-grill-with-docs
description: Grilling session that challenges your plan against the existing domain model, sharpens terminology, and updates documentation (ADRs) inline as decisions crystallise. Use when user wants to stress-test a plan against their project's language and documented decisions.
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

```
/
├── docs/
│   └── adr/
│       ├── 0001-event-sourced-orders.md
│       └── 0002-postgres-for-write-model.md
└── src/
```

Create files lazily — only when you have something to write. If no `docs/adr/` exists, create it when the first ADR is needed.

## During the session

### Reconsider existing plans

When the issue already has an "Implementation Plan" section, do not ignore it and do not treat it as disposable. Read it first. Present a summary of the existing plan to the user, then grill it: challenge each step, verify it still matches the current codebase and domain model, and refine it. The existing plan is input to the session, not an obstacle to it. Never silently discard a prior plan — if a step no longer holds, explain why and propose the revision.

### Sharpen fuzzy language

When the user uses vague or overloaded terms, propose a precise canonical term. "You're saying 'account' — do you mean the Customer or the User? Those are different things."

### Discuss concrete scenarios

When domain relationships are being discussed, stress-test them with specific scenarios. Invent scenarios that probe edge cases and force the user to be precise about the boundaries between concepts.

### Cross-reference with code

When the user states how something works, check whether the code agrees. If you find a contradiction, surface it: "Your code cancels entire Orders, but you just said partial cancellation is possible — which is right?"

### Offer ADRs sparingly

Only offer to create an ADR when all three are true:

1. **Hard to reverse** — the cost of changing your mind later is meaningful
2. **Surprising without context** — a future reader will wonder "why did they do it this way?"
3. **The result of a real trade-off** — there were genuine alternatives and you picked one for specific reasons

If any of the three is missing, skip the ADR. Use the format in [ADR-FORMAT.md](./ADR-FORMAT.md).

</supporting-info>

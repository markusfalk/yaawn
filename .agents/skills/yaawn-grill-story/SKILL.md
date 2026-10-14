---
name: yaawn-grill-story
description: Grilling session that challenges a user story — persona, story text, acceptance criteria, INVEST compliance, and value classification — until it is precise, testable, and free of implementation leakage. Use when the user wants to stress-test a story before finalizing it.
---

<what-to-do>

Interview the user relentlessly about every aspect of this story until you reach a shared understanding. Walk down each branch — persona, goal, benefit, acceptance criteria, value type — resolving open questions one by one.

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
- Use the header/tag field (max 20 chars) to label the topic area (e.g., "Persona", "Acceptance criteria")

If your agent has no interactive ask tool, fall back to plain-text questions.

</what-to-do>

<supporting-info>

## What to grill

Grill the story, never the implementation. Challenge these dimensions, one question at a time:

### Persona

- Is the persona a real, specific role — not a generic "user" or a job title?
- Does the perspective stay consistent across the story and its acceptance criteria?

### Story text

- Does "I want to" describe intent, not features, UI, or technology?
- Does "so that" state a real benefit — not a restatement of the goal?
- Is the story completely free of code, file names, and implementation details?

### Acceptance criteria

- Are all criteria in Given / When / Then format?
- Is each criterion clear, testable, and outcome-focused — verifiable by a non-developer?
- Are duplicate **When** lines under the same **Given** consolidated?

### INVEST

Run the INVEST checklist from `/yaawn-write-user-story`. If any criterion fails, propose a concrete fix — don't just flag it.

### Value type

Can the story be classified into one of the five value types (Commercial, Efficiency, Market, Customer, Future)? If not, question whether it belongs on the backlog.

### Splitting

Is the story compound or too large for one sprint? If so, propose a split using `/yaawn-split-story`.

## During the session

### Reconsider existing content

When the draft or issue already has story content, do not ignore it. Read it first, summarize it in one or two lines, then grill it — challenge each part and refine it. Never silently discard prior content.

### Sharpen fuzzy language

When the user uses vague terms ("the system," "the page," "users"), propose a precise alternative. "You said 'the page' — do you mean the document hub, the search results, or the settings screen?"

### Stress-test with scenarios

Invent concrete scenarios that probe edge cases. "What happens when the search returns zero results?" "What if two users edit the same document simultaneously?"

</supporting-info>

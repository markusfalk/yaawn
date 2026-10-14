---
name: yaawn-grill-story
description: Grilling session that stress-tests a user story — persona, story text, acceptance criteria, INVEST compliance, and value classification — or the implementation design behind it, in rounds of questions, until the user and agent share an understanding and no assumption stays unstated. Use when the user wants to stress-test a story before finalizing it, or when /yaawn-create-plan grills an issue's implementation design.
---

<what-to-do>

Interview the user relentlessly until you reach a shared understanding. Map the subject as a design tree — every decision branches into the decisions that depend on it — and walk every branch until no assumption stays unstated.

## Pick the subject

- **Story** (default): grill the story itself — persona, goal, benefit, acceptance criteria, value type. Never grill the implementation.
- **Design**: grill how the issue will be built — when the user asks for it, or when a calling skill such as `/yaawn-create-plan` runs this session on an implementation plan. Treat the story as settled input. If the design exposes a flaw in the story, raise it as a question; never silently rewrite the story.

## Ask in rounds

Each round asks the whole **frontier**: every open decision whose prerequisites are already settled, and nothing else.

- Never put two questions in the same round when one depends on the other — the dependent question belongs to a later round.
- After each round, work out the next frontier from scratch, based on the answers.
- If an answer turns out to change another answer from the same round, reopen that branch in the next round.
- If the user asks for one question at a time, switch to that for the rest of the session.

## Facts versus decisions

- **Facts are your job.** If the codebase, the issue and its comments, linked issues, or `.agents/glossary.md` can answer a question, look it up instead of asking. Delegate larger lookups to a subagent; only the questions that depend on its result wait — the rest of the round goes out.
- **Decisions are the user's.** Never answer your own decision questions, however confident you are. Give a recommendation and wait for the answer.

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
- Use the header/tag field (max 20 chars) to label the topic area (e.g., "Persona", "Acceptance criteria")

Send a round in as few calls as the tool allows. If it accepts several questions per call, send the round together, splitting it across calls only when the tool caps the count. If it accepts one question per call, ask the round's questions back to back without re-planning between them.

If your agent has no interactive ask tool, fall back to plain text: number and title each question behind `❓`, follow with the question body, then put your recommended answer alone on a `➡️` line, so the user can answer the whole round by number.

## End the session

The session ends when the frontier is empty: every branch is visited and nothing is left as an unstated assumption. Present the result — the refined story, or the resolved design decisions — and wait for the user to confirm the understanding is shared before writing, saving, or implementing anything. If a calling skill defines what happens when the grill ends, follow the calling skill instead.

This skill writes no files. Hand the refined story to `/yaawn-write-user-story` or the issue; a calling skill may keep its own decision log.

</what-to-do>

<supporting-info>

## Before the first round

### Check the scope

A compound or oversized subject makes the session drift and the questions get worse. If the story is compound or too large for one sprint, stop and recommend `/yaawn-split-story` before the first round, then grill each slice in its own session. Skip this check when a calling skill has already assessed the split (e.g., `/yaawn-create-plan` step 2).

### Reconsider existing content

When the draft or issue already has story content or an implementation plan, do not ignore it. Read it first, summarize it in one or two lines, then grill it — challenge each part and refine it. Never silently discard prior content; if a part no longer holds, explain why and propose the revision.

## What to grill: story

Walk the story's design tree in dependency order: persona, then "I want to", then "so that", then acceptance criteria. INVEST and value type judge the whole story, so they come last.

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

## What to grill: design

A calling skill may add topics the session must resolve — raise them as questions too, never decide them silently.

### Scope

- Does every part of the design trace back to the story or an acceptance criterion?
- Is anything in the design not needed by the story?

### Approach

- Were real alternatives considered, and why does this one win?
- Does the design reuse the codebase's existing abstractions and patterns, or invent new ones without need?

### Domain

- Which bounded context owns each change?
- Does any change reach across a domain boundary?

### Failure and edge cases

- What happens on errors, empty data, concurrent access, and missing permissions?

### Rollout

- Can the change ship incrementally and be switched off or rolled back?
- Does it need a data migration, and is that migration reversible?

### Verification

- How will each acceptance criterion be proven, and at which test level?

## During the session

### Sharpen fuzzy language

When the user uses vague or overloaded terms ("the system," "the page," "users," "account"), propose a precise alternative. "You said 'the page' — do you mean the document hub, the search results, or the settings screen?"

### Stress-test with scenarios

Invent concrete scenarios that probe edge cases. "What happens when the search returns zero results?" "What if two users edit the same document simultaneously?"

### Cross-reference with code

When grilling a design and the user states how something works, check whether the code agrees. Surface contradictions: "Your code cancels entire orders, but you just said partial cancellation is possible — which is right?"

### Treat "I don't know" as an answer

When the user doesn't know, record the point as an open question with an owner and move on. Do not guess on the user's behalf and do not keep rephrasing the question.

### Stop on questions talking cannot settle

Some questions need something to react to — how an empty state should look, whether a flow feels right, whether a library is fast enough. Stop grilling that branch, record it as an open question to settle with a prototype or spike, and continue with the rest of the frontier.

### Watch for nodding along

If the user accepts every recommendation for two rounds in a row, say so once and ask whether any of those decisions deserves a closer look. A session without pushback produces the agent's opinion, not the user's.

</supporting-info>

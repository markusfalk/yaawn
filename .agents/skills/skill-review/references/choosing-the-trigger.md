# Choosing the Trigger

> Source: [The Missing Manual: How to Write Great Skills — Matt Pocock](https://www.youtube.com/watch?v=UNzCG3lw6O0)

How a skill is invoked is a real design decision — neither option is free.

## User-Invoked vs Model-Invoked

- **Model-invoked**: the skill's `description` is placed in the agent's context as a _context pointer_. The agent decides when to follow it and load `SKILL.md`.
- **User-invoked**: the description is hidden from the model (e.g., `disable-model-invocation: true`); only the user can trigger the skill. Any skill can always be invoked manually — the model-visible description is the optional part.

## The Two Loads

Every model-invoked skill increases the **context load** on the agent: its description costs tokens on every request and adds one more thing for the agent to weigh. A hundred model-invoked skills means a hundred descriptions in every context window.

Every user-invoked skill increases the **cognitive load** on the user: one more skill the pilot must know deeply and remember to trigger at the right moment.

## The Unpredictability Cost

A context pointer may simply not be followed — even when the skill is perfect for the task, the model may choose not to invoke it. This unpredictability is why model-invoked skills need trigger evaluation ("does it fire at the right times?"). User invocation removes this class of problem entirely, at the price of more cognitive load.

## Review Questions

- Has the invocation mode been consciously chosen rather than defaulted?
- If model-invoked: is the description worth its permanent token cost, and does the skill fire at the right times?
- If user-invoked: does the user have enough guidance to remember when to reach for the skill?

# Steering with Leading Words

> Source: [The Missing Manual: How to Write Great Skills — Matt Pocock](https://www.youtube.com/watch?v=UNzCG3lw6O0)

When "the agent doesn't do what I want" despite seemingly clear instructions, the fix is usually better steering, not more prose.

## Leading Words

A leading word is a term that packs a lot of meaning into a small space — e.g., **vertical slice** instead of a paragraph explaining "don't code layer by layer; build something small end-to-end first, then expand." The term triggers the agent's prior knowledge of the concept.

- Choose terms with strong, well-known meaning in the domain
- Repeat them consistently throughout the skill — inconsistent phrasing dilutes the signal
- The agent echoes leading words back in its reasoning and output, re-emphasizing the behavior to itself

## Verify in Reasoning Traces

Leading words are testable: watch the agent's thinking traces. If "vertical slice" appears there ("Okay, we'll do this as a thin vertical slice"), the word has taken hold. If the agent still isn't behaving as intended, make the leading words more consistent, more powerful, or look for better candidates — agents are good at suggesting them.

## Leg Work: Hide Future Steps

When the agent under-invests in a step, it is usually because it can see the end goal and rushes toward it. Classic case: "ask clarifying questions, then create a plan" — the questions always get shallow treatment because the plan is visible.

The fix is to split the skill so the agent sees only the current step: a clarifying skill that completes fully before a separate planning skill starts. Hiding the future goal is the most reliable way to increase leg work on the current phase. Not every skill needs splitting — use it where a step consistently gets shallow treatment.

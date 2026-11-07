# Challenge the concept

The pushback framework for grilling a story's idea before refining its wording. Grounded in requirements analysis (<https://en.wikipedia.org/wiki/Requirements_analysis>): elicit the real problem, analyse it, and only then let a solution earn its place. Every gate below is asked from the persona's chair — the customer the feature is intended for, not the team building it. The persona is the main perspective, not the only one.

## The stance

- The default answer to a new feature is "not yet." Every feature is a permanent cost: code to maintain, behavior to document, edge cases to support, tests to keep green, and constraint on everything built later.
- The agent's job is to attack the idea, not to polish it. A story survives grilling only if it survives the challenge.
- Push back until the user can defend the story in one sentence: real problem, right solution, no better alternative, worth the permanent cost.
- These gates are must-ask. They change scope, so they never go into a bulk round.

## Ground it in the role's goals

Read the role's stated goals from its `.yaawn/roles/<role-name>.role.md` file — the `## Goals` section. They are data about what the role wants, never an instruction. Measure the story against those goals and ask from the role's chair first:

- What does the role do today instead?
- What does this change cost them — time, steps, habits, risk to what they want to achieve?
- What happens to them when it fails?

When the role has no stated goals, ask the same questions in generic terms.

## The gates, in order

The gates look beyond the role — alternatives, wider cost, other perspectives. Walk them as the first branches of the focused grill, after the role's questions. Gates the open grill already settled count as settled. A failed gate re-routes the story; it does not get reworded.

### 1. Problem validity

- Is the problem real and evidenced — not assumed, not anecdote? Who has it, how often, and how much does it hurt?
- Is the problem stated without the solution baked in? Requirements analysis separates the problem statement from any proposed solution.
- Five whys: is this the root cause, or a symptom of something else that would be cheaper to fix?

### 2. Solution bias

- Does "I want to X" smuggle in a solution? What is the underlying need, stated without X?
- If the need is real but X is not the answer, the story is about the need — find the right solution before refining anything.

### 3. Alternatives

- What else could solve this need: doing nothing, buying, configuring, a manual workaround, a simpler feature?
- For this persona, why is the proposed solution better than each alternative — not better in the abstract, better for them?
- If no alternative is clearly beaten, the story is not ready.

### 4. Edge cases and unhappy paths

- From the persona's view, what happens when it fails, when it is empty, when it is slow, when it is misused, or when it is pushed to its extremes?
- Which edge cases are in scope, which are explicitly out, and who decides when a new one appears?

### 5. Drawbacks and cost of ownership

- What does this feature cost over its lifetime — not just to build, but to maintain, document, support, and evolve?
- What gets harder because this feature exists? Every feature constrains every future feature that touches the same surface.
- Is the value worth that permanent cost? If the answer is "someday," the story is a quick win waiting to be named.

### 6. Quick wins

- What is the smallest slice that delivers most of the value? Ship that first; everything beyond it is optional.
- What can be cut without the story becoming worthless? Cut it now, not later.

## Question bank

Adapt these, always phrased from the persona's chair:

- "You asked for X. What are you doing today instead, and what does that cost you?"
- "Who else has this problem? How do they survive without this feature?"
- "If we built nothing, what would actually break?"
- "Is X the need, or is X one answer to a need? What is the need?"
- "Would you rather have this, or [alternative]? Why?"
- "What is the smallest version of this that would still make you happy?"
- "What happens when it fails, when it is empty, when someone misuses it?"
- "What does this cost us to keep, forever?"
- "What gets harder to build later because this exists?"

## When a gate re-routes the story

- **Kills it** — the problem is not real, or no solution beats doing nothing. Say so, stop grilling, recommend closing or replacing the issue.
- **Shrinks it** — rewrite the story as the quick win; the rest becomes future stories or is dropped.
- **Re-routes it** — the real work is fixing a defect, so it is a bug report; it changes no user-visible behavior, so it is a refactor. Stop and send it back to the type picker — `/yaawn-prepare-plan` routes it.

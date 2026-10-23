# What to grill: story

Challenge the concept before grilling the wording — [concept-challenge.md](./concept-challenge.md) lists the gates. The challenge comes first: if it kills the story, stop; if it shrinks the story, grill the quick win instead. Only a story that survives the challenge gets its wording grilled.

Walk the story's decision tree in dependency order: concept challenge, then persona, then "I want to", then "so that", then acceptance criteria. INVEST and value type judge the whole story, so they come last.

## Concept challenge

Gate the story on the pushback framework in [concept-challenge.md](./concept-challenge.md):

- **Problem validity** — is the problem real, evidenced, and stated without the solution baked in?
- **Solution bias** — is "I want to" a need, or a solution looking for a problem?
- **Alternatives** — what else solves this need, including doing nothing? Why this one, for this persona?
- **Edge cases** — the unhappy paths from the persona's view: failure, empty, slow, misuse, extremes.
- **Drawbacks and cost of ownership** — the permanent cost of maintenance, documentation, support, and constraint.
- **Quick wins** — the smallest slice that delivers most of the value.

If the challenge kills the story, stop — don't refine a dead idea. If it reveals a bug or a refactor, stop and send it back to the type picker.

## Persona

- Is the persona a real, specific role from `.yaawn/yaawn-user-roles.md` — not a generic "user" or a job title?
- Do the role's stated goals ground the perspective — does the story serve what that role wants to achieve?
- Does the perspective stay consistent across the story and its acceptance criteria?

## Story text

- Does "I want to" describe intent, not features, UI, or technology?
- Does "so that" state a real benefit — not a restatement of the goal?
- Is the story completely free of code, file names, and implementation details?

## Acceptance criteria

- Are all criteria in Given / When / Then format?
- Is each criterion clear, testable, and outcome-focused — verifiable by a non-developer?
- Are duplicate **When** lines under the same **Given** consolidated?

## INVEST

Run the INVEST checklist from `/yaawn-write-user-story`. If any criterion fails, propose a concrete fix — don't just flag it.

## Value type

Can the story be classified into one of the five value types (Commercial, Efficiency, Market, Customer, Future)? If not, question whether it belongs on the backlog.

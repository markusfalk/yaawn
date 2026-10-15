# What to grill: story

Walk the story's decision tree in dependency order: persona, then "I want to", then "so that", then acceptance criteria. INVEST and value type judge the whole story, so they come last.

## Persona

- Is the persona a real, specific role — not a generic "user" or a job title?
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

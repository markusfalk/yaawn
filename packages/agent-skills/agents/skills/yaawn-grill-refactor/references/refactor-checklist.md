# What to grill: refactor

Walk the refactor's decision tree in dependency order: goal, then why now, then done means. The value type judges the whole refactor, so it comes last.

## Goal

- Is the goal one outcome, or several refactors bundled together? If bundled, propose the split — one issue per outcome.
- Does the goal state the outcome inside the product, not the technique?
- Is the goal free of code, file names, and implementation steps?
- Does anything in the goal change what users see or do? If so, re-route — it is a story.

## Why now

- Is "why now" a real trigger — a feature it unblocks, a recurring defect, a slow change cycle — or could this wait?
- What does it cost to wait, and who pays that cost?
- Is the trigger stated as a problem, not as a solution?

## Done means

- Can every condition be checked by a reviewer without reading the code plan?
- Does "done means" promise no behavior change for users — and does every other condition keep that promise?
- Is any condition vague ("cleaner," "better")? Propose an observable replacement.

## Value type

Does the value type hold — is it one of the [five types of value](../../yaawn-write-user-story/references/five-types-of-value.md) (Commercial, Efficiency, Market, Customer, Future), with a reason that follows from the goal and the trigger? If none fits, question whether the refactor belongs on the backlog.

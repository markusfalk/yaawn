# What to grill: other change

Walk the change's decision tree in dependency order: goal, then why now, then done means. Whether the work really is an other change is settled first — every later branch depends on it.

## Goal

- Is the goal one change, in plain words — or several changes bundled together? If bundled, propose the split — one issue per change.
- Does the goal state what changes, not the technique, and is it free of code, file names, and implementation steps?
- Does the work match a story (new user-visible behavior), a refactor (an inside improvement users do not see), a spike (an open question), or a bug report (a defect)? If so, re-route.

## Why now

- Does "why now" name a real trigger — a deadline, a dependency, a recurring cost — or could this wait?
- Is the trigger stated as a reason, not as a solution?

## Done means

- Is every condition observable — could someone other than the author check it without reading the code plan?
- Is any condition vague ("tidy," "up to date")? Propose an observable replacement.

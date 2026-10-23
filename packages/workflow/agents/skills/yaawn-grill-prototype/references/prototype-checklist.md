# What to grill: prototype

Walk the prototype's decision tree in dependency order: goal, then success criteria, then what will be built. Whether the work really is a prototype is settled first — every later branch depends on it. What will be built comes last because it must produce the results the success criteria measure.

## Goal

- Is it one real learning goal — something we do not know yet and want to find out — or a feature in disguise? If the outcome is already known and the work is to build it for real, re-route — it is a story.
- Does finding it out need something customers can try? If research or reading alone can answer it, re-route — it is a spike.
- Is the goal one experiment, in plain words — or several experiments bundled together? If bundled, propose the split — one issue per experiment.
- Is it free of code, file names, and implementation steps?

## Success criteria

- Is every criterion measurable — a count, a share, a yes/no someone can observe — not "users like it"?
- Are they decided before the test, so the result cannot be argued afterwards?
- Who tries the prototype, how many of them, and how is their reaction observed?

## What will be built

- Does it actually run the experiment — would the success criteria be observable with it?
- Is it the thinnest experiment that does so, or does it creep toward the full feature?
- Does it describe what customers see and do, not the implementation?
- Is everyone clear that it is thrown away — built on a `prototype/` branch, never merged — and that only the learnings carry over?

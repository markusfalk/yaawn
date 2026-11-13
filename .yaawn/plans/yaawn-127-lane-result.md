--- summary

#127 done
# Summary: #127 — Launches skip blocked issues via native GitHub blocking chains instead of failing entirely

A launch now skips only the issues that GitHub marks as blocked by an open issue, names each blocker and the chain, and still implements every other issue — instead of stopping the whole launch.

## Failures

No step failed. Notes worth knowing:

- An issue blocked by an issue in another repository now stops the launch with a FAIL. The run cannot follow that chain, so it refuses to guess.
- A blocker that is already closed does not block, even if it sits in a loop of blocking links.
- The questions overview shows the blocked line but not the chain arrows. The plan asked only for the line.
- Old "Depends on" lines in existing issue bodies are now ignored, but they are not removed from those issues.
- When split-story cannot set a blocking link, it prints a warning that tells you to add the link by hand, then carries on.
- The new glossary row was not re-aligned to the table width. A formatter may re-pad that table.

## Manual checks

- manual ui test (Definition of Done) — this change touches CLI skill scripts and docs only, no UI; confirm it does not apply.
review: 3 blocking, 3 finding(s)
verification: 5/5 passed

run result: all 1 targets done

--- summary

#130 done
# Summary: #130 — Move the feature flag decision from create-plan to prepare-plan

The product owner now decides "Does this change need a feature flag?" in `/yaawn-prepare-plan`, and `/yaawn-create-plan` reads that recorded answer instead of asking again.

## Failures

No failures. All five steps finished. Two notes worth knowing:

- The cleanup follow-up issue for `flag: yes` is not created with the split-story helper script, as you might expect. That script refuses to link the follow-up to the original issue and adds a "Split from" comment. So prepare-plan creates the follow-up issue and its blocked-by link itself.
- The edited glossary table cells were not re-padded to the table's column width. No formatter ran. The table may look uneven in plain text.

## Manual checks

- manual ui test — no UI changed (prompt text in payload skill files only); confirm it does not apply
- AC-1: in a `/yaawn-prepare-plan` run on a non-spike item, the approve step asks "Does this change need a feature flag?" with both cost lines
- AC-2: the answer and reason land as a `Rollout flag` row in the issue's `### Design Decisions` table
- AC-3: a `/yaawn-create-plan` run on an issue with a `Rollout flag` row never asks the flag question again
- AC-4: with `flag: yes`, planning asks only branch-by-abstraction + flag vs flag-only
- AC-5: with `flag: no`, the plan ships directly
- AC-6: with no `Rollout flag` row, planning does not ask and records ship directly with that reason
- AC-7: a re-prepare shows the recorded row and keeps it unless changed explicitly
- AC-8: when the recorded decision contradicts the codebase, planning records an open question owned by the PO
review: 0 blocking, 1 finding(s)
verification: 5/5 passed

run result: all 1 targets done

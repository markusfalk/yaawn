--- summary

#124 done
# Summary: #124 — Review reports the issue run-metrics log as a blocking out-of-scope change

The review now skips the metrics folder, so an implement run's own run log no longer fails the review as an unplanned change.

## Failures

- No failed attempts and no workarounds.
- The tests were not run during the night. The overnight rules allowed only a check that the new test fails before the fix. That check failed as expected. The full green run is still open.
- One trade-off from the plan: if a review session changes a run log, the review no longer notices it.

## Manual checks

- Manual UI test: most likely not needed, because no screen or user interface changed. Please confirm.
- Run `npm test` and check that everything passes. The night's run skipped this step on purpose.
review: 0 blocking, 0 finding(s)
verification: 5/5 passed

run result: all 1 targets done

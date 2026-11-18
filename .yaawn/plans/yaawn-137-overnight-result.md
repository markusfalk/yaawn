--- summary

#137 done
# Summary: #137 — Auto-commit metrics changes at the end of each workflow step

Yaawn now saves its usage records as their own commit when each workflow step ends, so you no longer have to commit them by hand.

## Failures

- The progress log has no verify record, so I could not confirm that the verify stage ran or passed.

## Manual checks

- Confirm the UI check does not apply. This change touches only workflow scripts, not the UI.
- Decide whether these automatic metric commits should be allowed to move an issue branch forward before launch. Right now they can stop that step, and the issue branch may stay behind its base.
review: 2 blocking, 3 finding(s)
verification: 5/5 passed

run result: all 1 targets done

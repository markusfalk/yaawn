# Review: #207 — API & contract design, part 1 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The new failure cause, repair verdict fields, and result sections are coherent from the API and contract design perspective.

## Findings

No findings.

## Digest

This part defines installed payload paths and adds a shared path matcher.
It supplies writing sessions with rules for reporting installed-file defects.
Repair verdicts can report defects and a new outside failure cause.
The run records installed-file changes and presents them in target results.
It expects the other part to parse verdicts and propagate the cause and results through the lane and metrics.

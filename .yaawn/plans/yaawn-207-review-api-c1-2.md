# Review: #207 — API & contract design, part 2 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The interface changes in this part are good enough to ship from the API and contract design perspective.

## Findings

No findings.

## Digest

This part extends repair verdicts with installed-file defect details and a defect cause.
It carries defects and installed-file checks through target outcomes and verification.
It adds the yaawn-defect failure cause to CLI metrics and documents the cause.
It supplies writing sessions with installed-payload rules and exposes linker paths for a consistency check.
It relies on the shared installed-path matcher, watcher, prompt rules, and result reporting in the rest of the change.

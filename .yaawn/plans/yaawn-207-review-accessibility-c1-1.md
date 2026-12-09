# Review: #207 — Accessibility, part 1 of 2

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The changed run-result output is readable and conveys its status in text. This part is good enough to ship from the accessibility perspective.

## Findings

No findings.

## Digest

This part defines installed yaawn paths, adds rules for writing sessions, and detects changes to installed files.
It records reported defects and changed or unchecked files in the target result, with a specific unblock message for a yaawn defect.
It supplies path matching, prompts, detection, and result formatting to the rest of the change; the other part connects these to session handling and metrics.

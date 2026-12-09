# Review: #197 — Correctness & robustness, part 2 of 2

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The token calculations retain their values, but the longer outcomes heading makes a previously fitting table wrap at a standard terminal width.

## Findings

### 1. The outcomes table overflows when a PR state is unknown

- **Severity:** blocking
- **Location:** `packages/workflow/config/wizard.json:389`
- **What is wrong:** The longer `tokens processed` heading adds 11 columns to the work-item table. When a recorded PR has an unknown state, the additional `PR state unknown` column makes its fixed columns 86 characters wide before the name; even at 80 columns every row wraps, breaking alignment and making the figures difficult to associate with their headings. The previous heading allowed this case to fit at 80 columns. This undermines AC-6's outcomes view.
- **Suggested change:** In `packages/workflow/config/wizard.json`, shorten other work-item table headings enough to accommodate the full `tokens processed` heading at 80 columns, and cover the unknown-state case in the metrics report tests.

## Digest

This part updates metrics labels, input/output bars, issue detail columns, picker totals, and documentation.
It checks the payload and CLI context-limit rules agree at their boundaries.
It expects existing usage records to retain their input, cached, and output format and totals.

# Review: #210 — API & contract design, part 1 of 1

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The settings-format change keeps the `effort.<stage>.default` shape and treats leftover `models` like any unknown key on read and write, as Design Decisions 3, 4 and 7 and ADR 0005 settle. The exported `configuredEffort(kind)` and `StageEffort` changes have every caller updated, and the README states the new contract accurately. Good enough to ship from a contract view.

## Findings

No findings.

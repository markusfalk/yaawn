# Review: #190 — Maintainability & clean code, part 1 of 1

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The change is good enough to ship from the maintainability perspective; one validation detail would be simpler to maintain using Git's own rules.

## Findings

### 1. Avoid maintaining a second implementation of Git's branch rules

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-changed-domains.ts:38`
- **What is wrong:** The ten regular expressions duplicate Git's branch-name validation, creating a separate set of rules that maintainers must compare with Git and keep in sync. This adds complexity contrary to the clean-code skill's guidance to reuse established functionality.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-changed-domains.ts`, use Git's `check-ref-format --branch` through the existing Git runner for validation, retaining explicit checks needed to reject option-like names and branch shorthand before invoking it.

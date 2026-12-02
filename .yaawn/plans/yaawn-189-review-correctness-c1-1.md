# Review: #189 — Correctness & robustness, part 1 of 1

## Verdict

blocking: 1
findings: 1
judged: yes
reviewed: all

The ignored-directory fix covers the requested cases, but the new staging flow fails on valid Git filenames that are not UTF-8.

## Findings

### 1. Preserve non-UTF-8 filenames when staging

- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-verification.ts:202`
- **What is wrong:** Git permits filenames containing arbitrary non-NUL bytes, but decoding `ls-files -z` as UTF-8 replaces invalid byte sequences. The rewritten name passed to `update-index` does not exist, so fingerprinting throws and the verify stage cannot write its record. The previous `git add` passed filenames entirely within Git. This violates the plan's expected behavior that nothing else changes.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-verification.ts`, retain the NUL-delimited filename list as bytes, filter the excluded ASCII path prefixes without lossy decoding, and pass the original bytes to `update-index`; cover a non-UTF-8 filename with a regression test.

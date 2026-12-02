# Review: #189

## Verdict

blocking: 1
findings: 1

- Correctness & robustness, cycle 1, part 1 of 1: The ignored-directory fix covers the requested cases, but the new staging flow fails on valid Git filenames that are not UTF-8.
- Security & privacy, cycle 1, part 1 of 1: The changes are good enough to ship from the security and privacy perspective.
- API & contract design, cycle 1, part 1 of 1: The changed fingerprinting interface is good enough to ship from the API and contract design perspective.
- Performance & scalability, cycle 1, part 1 of 1: The changes are good enough to ship from the performance and scalability perspective.
- Accessibility, cycle 1, part 1 of 1: The changes do not add or change user-facing output or controls.
- Maintainability & clean code, cycle 1, part 1 of 1: The changes are good enough to ship from the maintainability and clean code perspective.

## Blocking findings

### 1. Preserve non-UTF-8 filenames when staging

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** blocking
- **Location:** `packages/workflow/agents/lib/yaawn-verification.ts:202`
- **What is wrong:** Git permits filenames containing arbitrary non-NUL bytes, but decoding `ls-files -z` as UTF-8 replaces invalid byte sequences. The rewritten name passed to `update-index` does not exist, so fingerprinting throws and the verify stage cannot write its record. The previous `git add` passed filenames entirely within Git. This violates the plan's expected behavior that nothing else changes.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-verification.ts`, retain the NUL-delimited filename list as bytes, filter the excluded ASCII path prefixes without lossy decoding, and pass the original bytes to `update-index`; cover a non-UTF-8 filename with a regression test.
- **Action:** fixed — `workingTreeFingerprint` decodes git output and encodes update-index stdin as latin1 (lossless byte round-trip) instead of UTF-8; regression test added, skipped on filesystems that reject non-UTF-8 names, `packages/workflow/agents/lib/yaawn-verification.ts`, `packages/workflow/agents/lib/yaawn-verification.test.ts`

## Non-blocking findings

No findings.

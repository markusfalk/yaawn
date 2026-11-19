# Review: #140 — chunk 33 of 66

## Verdict

blocking: 2
findings: 2

Reviewed all 24 assigned files against the implementation plan, applicable clean-code rules, and security axis. The website sweep is incomplete, and the renamed verification tests retain prohibited internal-logic mocks; no security vulnerabilities were found.

## Findings

### 1. Website changelog still names removed commands

- **Severity:** blocking
- **Location:** `index.html:2491`
- **What is wrong:** The website rename leaves `/yaawn-prepare-plan` and `/yaawn-create-plan` at lines 2491–2492, `/yaawn-verify-executed-plan` at line 2553, and another `/yaawn-prepare-plan` at line 2995. Line 2531 also retains the old prepare/create/save step labels. This misses LLM Plan step 6 and design decisions 9–10: the website is an explicitly included surface, and release notes are not among the recorded historical exceptions.
- **Suggested change:** In `index.html`, replace those remaining command references with `/yaawn-refine`, `/yaawn-design`, and `/yaawn-verify`, respectively, and change the changelog's five-step sequence to refine, design, document, implement, verify. Preserve the release dates and other release information.

### 2. Renamed tests retain mocks of the logic they should exercise

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.test.ts:82`
- **What is wrong:** The renamed suite retains mocks that force `defaultBranchFailure` to return `null`, `pushedStateFailures` to return `[]`, and `readVerifyResult` to return `"passed"`. These replace project-owned guard logic rather than an external boundary, so finish tests bypass the actual branch and verification checks. Similarly, `settings.test.ts:16` replaces `mainCopy` with a test-written implementation. This is carried-over refactoring debt that violates the applicable clean-code instruction's explicit prohibition on mocking the project's own modules.
- **Suggested change:** In `.yaawn/skills/yaawn-verify/scripts/verify.test.ts`, keep the pure guards and verification-result parser real, providing controlled git/gh boundary responses and temporary summary-file fixtures instead. In `.yaawn/skills/yaawn-verify/scripts/settings.test.ts`, exercise the real `mainCopy` implementation and control its git-process boundary rather than reconstructing it in the module mock.

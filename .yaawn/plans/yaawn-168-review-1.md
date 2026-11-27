# Review: #168 — chunk 1 of 2

## Verdict

blocking: 2
findings: 2

The review found two blocking deviations in pre-flight and acceptance-criteria section handling. Tests were not run, as required by the review contract.

## Findings

### 1. Pre-flight clears ticks while another verification is active

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-verify/scripts/verify.ts:278`
- **What is wrong:** The plan's pre-flight decision says an active run or other non-overnight failure must leave boxes unchanged. However, `executionFailures` can already contain an active-run failure when a matching failed overnight record is found, and this unconditional clear still edits the issue. It can erase ticks while another verification is in progress.
- **Suggested change:** In `.yaawn/skills/yaawn-verify/scripts/verify.ts`, clear for a failed overnight record only when no other pre-flight failure has already been detected.

### 2. Commented headings change the criteria section boundaries

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/criteria-ticks.ts:100`
- **What is wrong:** The plan requires HTML comments to be ignored and only the actual first Acceptance Criteria section to be changed. `findSection` recognizes headings inside HTML comments, so a commented `## Notes` inside the section ends it early, leaving subsequent real boxes unticked or uncleared. A commented `## Acceptance Criteria` before the real heading can instead select the wrong section and change boxes outside the real one. The matching `.yaawn/` copy has the same issue.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/criteria-ticks.ts`, exclude commented headings when locating the section and its boundary while preserving original line positions and body bytes.

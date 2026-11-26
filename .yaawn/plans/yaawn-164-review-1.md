# Review: #164 — chunk 1 of 17

## Verdict

blocking: 2
findings: 2

The merge helper can fetch an outdated default branch and can commit unresolved conflict markers. Both issues affect the planned recovery path.

## Findings

### 1. Discover the current remote default branch before using the cached ref

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-merge.ts:218`
- **What is wrong:** The plan's main-source decision requires fetching the remote's default branch, but this prefers the local `refs/remotes/<remote>/HEAD` symbolic ref. Git does not automatically update that ref when the remote changes its default branch. If the old branch remains, the lane fetches and merges the wrong branch; if it was deleted, the check is skipped. The same selection also supplies the review base, so committed changes may be reviewed against the wrong branch.
- **Suggested change:** In `.yaawn/lib/yaawn-main-merge.ts`, discover the remote's advertised HEAD before falling back to cached local information, and use that current branch for the fetch.

### 2. Detect all Git conflict marker forms before committing

- **Severity:** blocking
- **Location:** `.yaawn/lib/yaawn-main-merge.ts:93`
- **What is wrong:** The marker pattern only recognizes exactly seven `<`, `=`, or `>` characters and does not recognize the `|||||||` diff3 base marker. Git supports a configurable `conflict-marker-size` attribute, so a file using a larger marker size can retain every marker and still pass `checkResolution`; a diff3 base marker left behind after partial resolution also passes. The run then stages and commits unresolved conflict text, violating plan step 11 and the conflict guardrail.
- **Suggested change:** In `.yaawn/lib/yaawn-main-merge.ts`, recognize diff3 base markers and marker lengths used by Git, including lengths other than seven, before accepting a resolution.

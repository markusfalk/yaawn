# Review: #185 — Performance & scalability, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The new marker builders and parsers run per lane output line, per step, and per finding; their regexes are anchored on a fixed prefix with disjoint alternatives (linear, no catastrophic backtracking), and text is folded and capped. The extra review-report read per fix turn is negligible. Good enough to ship from this perspective.

## Findings

No findings.

## Digest

- `stages.ts` adds four lane markers — `yaawn-step:`, `yaawn-fix:`, `yaawn-finding:`, `yaawn-unblock:` — each with a builder and a strict parser that accepts only the exact marker of the lane's own issue.
- Marker text is folded (non-printable runs and whitespace to one space), trimmed, and capped: step 240, finding 400, failure cause and hint 240 characters each.
- Parsers use bounded, prefix-anchored regexes and then rebuild the line to check the exact form; cause excludes em dashes so " — " splits cause from hint.
- `stages.ts` also renders the nested launcher lines: `stepBullet`, `fixLine` (with optional agent tag via `withAgentTag`), `findingBullet`, and `failedLine` (`#<n> failed — <cause> — to unblock: <hint>`).
- `sessions.ts` adds `announceStep`, `announceFix`, `announceFinding`, and `announceUnblock`, which print those markers to the lane's stdout.
- `target-run.ts` announces the summarize step, prints the fix marker before the fix stage marker, lists one finding bullet per turn finding via `turnFindingNotes` (failure to read the report is swallowed), and announces only the lane's first blocker as the unblock marker.
- Expects from part 1: the launcher (`parallel.ts` / progress output) to call the parsers on lane output lines and render the bullets and failed line; `review-report.ts` to provide `turnFindingNotes`.
- Expects from part 3: `unblock.ts` to provide `Blocker` and `unblockLineNote` mapping a blocker to a `FailureNote` (cause and hint).
- The tests cover marker round-trips, caps, rejection of malformed or foreign-issue markers, and the lane's announce order.

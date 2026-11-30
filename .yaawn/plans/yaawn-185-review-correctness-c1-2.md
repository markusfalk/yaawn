# Review: #185 — Correctness & robustness, part 2 of 2

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

This part is correct and ready to ship. The marker grammar round-trips: the emitters fold and cap the text, and the parsers accept only what an emitter would rebuild. The lane emits steps, fix counts, and findings in the order the launcher expects. Only one fallback path lacks a test.

## Findings

### 1. No test for the fix line's fallback when the review report cannot be read

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.ts:192`
- **What is wrong:** `announceFindings` swallows any error from `readReviewReport`/`turnFindingNotes`. The lane still emits `yaawn-fix:` with the turn's counts, but no `yaawn-finding:` bullets, and the fix stage goes on. This is new behaviour on the fix path (AC-4), and the persona calls a missing test for changed behaviour a finding. The new "fix markers" test in `target-run.test.ts` covers only the readable report with one finding. Nothing pins that an unreadable or missing report leaves the fix running with no bullets, and nothing checks that several findings are emitted in number order. A regression that rethrows here would stop the fix stage on a purely cosmetic read, and no test would catch it.
- **Suggested change:** in `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`, under `describe("fix markers")`, add two cases. (1) The review report is removed or made unreadable before the fix turn. Assert that `yaawn-fix: 97 …` and `yaawn-stage: 97 fix` are still printed, that no `yaawn-finding: 97 …` line follows, and that the fix session still runs. (2) A turn with two findings. Assert that one `yaawn-finding:` is printed per finding, in number order.

## Digest

- `stages.ts` adds the lane↔launcher marker grammar for `yaawn-step:` (implement/summarize/verify, step ≥ 1, text ≤ 240), `yaawn-fix:` (counts, blocking ≤ findings), and `yaawn-finding:` (finding ≥ 1, text ≤ 400).
- Each parser checks bounded fields and then rebuilds the line. The emitters fold control, format, and separator characters into single spaces, trim the text, and cap it with "…".
- Renderers: `withAgentTag`, `stepBullet` (2-space indent), `fixLine` (5-space indent, `fix` under `review`), `findingBullet` (7-space indent), and `failedLine` (`#n failed — cause — to unblock: hint`, falling back to the bare line).
- `target-run.ts` emits the fixed summarize bullet after the summarize stage marker. In the fix stage it emits `yaawn-fix:` before the fix stage marker, then the review-turn marker, then one `yaawn-finding:` per finding from `turnFindingNotes`. The fix text comes from the report's Suggested change, a deviation the progress log records because the `Fix N` lines do not exist yet at fix start.
- `verify-stage.ts` announces each verification command as a verify step before it runs. Step numbers restart at 1 on every repair attempt. It now takes the `SessionHandle` instead of `RunOptions`.
- `unblock.ts` only exports `unblockLead`, so `lane-results.ts` (part 1) can split the To-unblock line into cause and hint.
- Expects from part 1: `sessions.ts` `announceStep`/`announceFix`/`announceFinding` print the markers. `parallel.ts` `watchStages` parses them, keeps the counts pending until the next fix stage marker, caps the bullets at the announced count, and shows step bullets only for the current stage. `review-report.ts` provides `turnFindingNotes`. `agent.ts` provides the tag.

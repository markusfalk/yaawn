# Review: #185 — Accessibility, part 2 of 3

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The new terminal lines read in plain words, are sanitized to one printable line, and are capped with a visible ellipsis. Two non-blocking issues weaken how the hierarchy and numbering come across: the fix line's indent is fixed at five spaces, and finding bullets reuse the `#<n>` notation that issue numbers already use.

## Findings

### 1. The fix line lines up under "review" only for three-digit issue numbers

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:265`
- **What is wrong:** `fixLineIndent` is a constant of five spaces, and `findingBulletIndent` is seven. The parent review line is always `#<issue> review — …` (`parallel.ts` `stageLine`), so the word "review" starts at column `issue digits + 2`. Design Decision 15 says the word fix aligns under the word review, and that alignment is how a reader sees that the fix belongs to its review turn. It holds only for issues #100–#999. For `#7 review …`, "fix" lands two columns to the right of "review". For `#1234 review …` it lands one column to the left, and for `#12345` two columns left, so the fix line reads as less nested than the review line it belongs to. The test at `stages.test.ts:445` checks only `#185`, so the gap goes unnoticed.
- **Suggested change:** in `stages.ts`, give `fixLine` and `findingBullet` the lane's issue number, or the review line's prefix width, and derive the indents from it. For example, use `" ".repeat(\`#${issue} \`.length)` for the fix line and two more spaces for the finding bullets. Pass the issue in from `parallel.ts`. In `stages.test.ts`, extend the alignment test to cover issues with one, three, and five digits.

### 2. Finding bullets use `#<n>`, the notation issue numbers already use in the same output

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:281`
- **What is wrong:** `findingBullet` renders `       * #2 Unbounded read — fix: …`. Every top-level line in the same terminal stream uses `#<n>` for the issue: `#185 review …`, `#185 failed — …`. The nested lines carry no issue prefix (Design Decision 15), so in an interleaved parallel run a bullet like `* #2 …` reads as if it belonged to issue #2. That confusion is worse for a screen-reader user, who hears "number 2" with no indentation cue, and for anyone scanning the log with grep or a search for `#2`. The number itself is useful because it maps the bullet to `### 2.` in the review report (review finding #7). Only its notation clashes.
- **Suggested change:** in `stages.ts`, have `findingBullet` render the number in a form that names what it counts, for example `       * finding 2 — Unbounded read — fix: …` or `       * Finding 2: Unbounded read — fix: …`. Update the expectation in `stages.test.ts:457`, plus the `parallel.test.ts` expectations that part 1 owns.

## Digest

- Part 2 holds the marker grammar and the renderers for the live progress lines (`stages.ts`), the lane-side emitters (`sessions.ts`), and the source of the finding bullet text (`review-report.ts`).
- `stages.ts` adds bounded, exact-rebuild emitters and parsers for `yaawn-step:`, `yaawn-fix:`, `yaawn-finding:`, and `yaawn-unblock:`. Each accepts only the lane's own issue. Text fields are printable only, whitespace is folded, and length is capped (step 240, finding 400, cause/hint 240) with a trailing `…`.
- The renderers `stepBullet` (`  * Step <n> — <text>`), `fixLine` (`     fix (N finding(s), M blocking) [tag]`), `findingBullet` (`       * #<n> <text>`), `failedLine` (`#<n> failed — <cause> — to unblock: <hint>`, or the bare `#<n> failed`), and `withAgentTag` build every new terminal line from a parsed mark only.
- `sessions.ts` adds `announceStep`, `announceFix`, `announceFinding`, and `announceUnblock`, each printing its marker for the lane's issue. `announceUnblock` uses part 3's `unblockLineNote`.
- `review-report.ts` adds `turnFindingNotes`: a turn's findings in number order, each with its title plus the first sentence of its Suggested change, capped at 100 code points.
- From the other parts, part 2 expects part 1's `parallel.ts` to parse these markers and print only the rebuilt lines, the implement, verify, and fix stages to call the announce functions, and part 3's `unblock.ts` to supply the run-authored cause and hint.
- `target-run.test.ts` covers the lane-side emission order of the fix counts and finding markers.

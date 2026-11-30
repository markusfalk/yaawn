# Review: #185 — API & contract design, whole-change pass

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

Across the parts, the marker grammar (part 2) and the launcher and announce functions (part 1) fit: same names, same types, and the ordering contract holds. Both parts already report the unblock-marker split. One non-blocking contract point remains: the step and finding numbers travel on the wire but never reach the bullets. Good enough to ship.

## Findings

### 1. Step and finding numbers travel in the markers, but the bullets drop them, so the step bullets differ by stage

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/stages.ts:248`
- **What is wrong:** Part 2's protocol carries a validated number in `StepMark.step` and `FindingMark.finding`: `parseStepMarker` rejects a step below 1, and `parseFindingMarker` rejects a finding below 1. Part 1's launcher (`parallel.ts` `showStep`/`showFinding`) renders through `stepBullet`/`findingBullet`, and those print only `mark.text`. So the number is never part of the output contract. Each emitter has worked around this in its own way. The implement emitter puts the number into the text a second time (`progress-log.ts` `chunkBulletText`: `Step ${chunk.index} — …`, and its `chunk.index` also goes into the step field). The verify emitter (`verify-stage.ts` `announceStep(handle, "verify", step, suite.command)`) sends the bare command, and summarize sends a bare phrase. The result is one "step bullet" (glossary: Progress line) in three formats: `* Step 3 — …` under implement, `* npm test` with no number under verify. The implement number lives in two fields that can drift apart. Finding bullets drop the review report's `### N.` number (`review-report.ts` `findingNote` leaves it out of `text`), so a reader cannot match a live bullet to the finding in the report.
- **Suggested change:** in `stages.ts`, let `stepBullet` render the number from the mark (for example `  * step ${mark.step} — ${mark.text}`) and `findingBullet` render `       * #${mark.finding} ${mark.text}`. In `progress-log.ts`, drop the `Step ${chunk.index} — ` prefix from `chunkBulletText`, so every emitter sends bare text and the number travels in its field only. Then update the expectations in `stages.test.ts`, `progress-log.test.ts`, and `parallel.test.ts`. Alternatively, if the numbers are not meant to be shown, remove them from the `yaawn-step:`/`yaawn-finding:` grammar so the wire format carries no field without a consumer.

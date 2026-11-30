# Review: #185 — Accessibility, whole-change pass

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

Across the parts, the live output reads in plain, bounded, one-line text and is good enough to ship. One gap shows only when you put the parts together. Part 3's verify emitter re-announces its steps on every repair attempt, and part 1 prints them under the same verify line, so a rerun looks like the same steps repeating, with no cue that it is a rerun.

## Findings

### 1. A verify rerun after a repair session repeats the same step bullets under one verify line, with no cue that it is a rerun

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/verify-stage.ts:144`
- **What is wrong:** Part 3's `runSuites` announces `Step <index+1> — <command>` for each suite as it starts. `verifyWithFixes` calls `runAttempt` → `runSuites` again after every repair session (`runRepairLoop`, line 363). The repair session prints no line of its own, and the verify stage marker is not sent again. Part 1's `watchStages` prints every step marker it receives, so the reader sees `#185 verify [tag]`, then `* Step 1 — npm run lint`, `* Step 2 — npm test`, `* Step 1 — npm run lint`, `* Step 2 — npm test`. Nothing says that step 2 failed, that a fix session ran, or that this is attempt 2. A sighted reader may take it for duplicated output. A screen-reader user hears the same lines again with no context. AC-2 asks that the bullet state "what is being worked on right now", and here it hides that the run is repairing and retrying. Neither part could see this alone: the emitter is in part 3, and the printing is in parts 1 and 2.
- **Suggested change:** in `verify-stage.ts`, have `runFixSession` (or the `attempt` callback in `verifyWithFixes`) announce what the run is doing before each rerun. One option is one step bullet per repair, such as `announceStep(handle, "verify", step, \`fixing the failed command, attempt ${fix}\`)`. Another is to put the attempt in the rerun's step text, for example `npm test (attempt 2)`. A first attempt keeps its current text. Add a `parallel.test.ts` or `target-run.test.ts` case that pins the lines of a failed-then-passed verify.

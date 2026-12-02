# Review: #193 — Maintainability & clean code, part 1 of 1

## Verdict

blocking: 0
findings: 4
judged: yes
reviewed: all

The refactor follows the plan's steps and reads better overall: the website's frame player, the YAML escape decoders, the verify command map and the session retry helpers are clear. Four non-blocking readability nits remain: a hidden mutation, repeated reduce chains, a chained helper, and a duplicated exit-code rule. Good enough to ship.

## Findings

### 1. nextVibeLevel looks like a query but also marks the children visited

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:461`
- **What is wrong:** `nextVibeLevel(level, links, visited)` returns the next level and, as a hidden side effect, adds every child it returns to the caller's `visited` set (`next.forEach((childId) => visited.add(childId))`). Its name reads as a pure query, so the walk in `vibeSessionDirs` (line 476) only works because of a mutation the call site does not show. Only the comment above the function warns about it. This breaks the clean-code rules "no side effects" and command-query separation (`functions.md`). Before the extraction, the mutation and the loop sat in the same function, so the reader saw it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`, make `nextVibeLevel` a pure query that only filters out `visited` and returns `next`. Then do the marking in the `vibeSessionDirs` loop: `level = nextVibeLevel(level, links, visited); level.forEach((childId) => visited.add(childId));`. Drop the "they are marked visited" part of the comment.

### 2. The arrow wrappers repeat the same map/reduce token-sum chain in three files, one of them as a 156-character line

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/metrics/perspectives.ts:134`
- **What is wrong:** The S7727 wrappers spell out `sessions.map((session) => sessionSplit(session)).reduce((total, part) => addSplits(total, part)…)` at `perspectives.ts:134`, `issue-picker.ts:112` and `report.ts:393`. They also repeat `(total, part) => addSplits(total, part)` at `report.ts:416` and `issue-details.ts:399`. The duplication was already there, but the wrappers make every copy longer. `perspectives.ts:134` grew to 156 characters, with a ternary, a call, a map and a reduce on one line, so the intent "the total tokens of these sessions" gets lost. This breaks DRY and the declarative rule "a name can declare the outcome".
- **Suggested change:** In `packages/workflow/cli/src/metrics/report.ts`, next to `sessionSplit` and `addSplits`, export a named helper, for example `sumSessionSplits(sessions: readonly LoggedSession[]): TokenSplit`, that returns `sessions.map((session) => sessionSplit(session)).reduce((total, part) => addSplits(total, part), EMPTY_SPLIT)`. Use it in `totalRow` (`report.ts:393`), `issue-picker.ts:112` and `perspectives.ts:134`; the last two guard against empty input already, so the `EMPTY_SPLIT` seed changes no result.

### 3. repairTurn hands off to repairSession, and the streak counters are now updated in three helpers

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts:186`
- **What is wrong:** `repairTurn` ends with `return repairSession(stage, budget, position)`, so one step calls the next and passes the same three arguments along. That is the counter-example in `yaawn-function-coupling.typescript.instructions.md`. Because of it, `runRepairLoop` no longer shows the whole flow (stop check → sync main → give up → repair → re-attempt). The budget updates are spread out as well: `budget.repairs` changes at :142 and :173, and `budget.withoutProgress` at :147 and :196. A reader has to open three helpers to follow the no-progress streak. The nested discriminants `{ end: 'ended', result: { end: 'stopped' | 'gave-up' } }` (:118, :133, :178) make it harder still. The `gave-up` result at :178 is written inline, while `stopped` has a helper.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`, let `repairTurn` return a distinct `{ end: 'needs-repair' }` instead of calling `repairSession`. Call `repairSession` from the `runRepairLoop` loop, so the loop orchestrates every step. Add a `gaveUp(failure, reason, repairs)` helper next to `stopped`. Consider renaming the outer `'ended'` tag (for example `kind: 'done'`) so it does not share the `end` key with the result it wraps.

### 4. The verify step handler repeats passOrFail's exit-code rule

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:850`
- **What is wrong:** `passOrFail` exists to hold the rule "a command that passes or fails sets the exit code to 0 or 1". The `step` entry of `commandHandlers` writes the rule out again: `process.exitCode = (await step(issue, stepNumber)) ? 0 : 1`. A future change to the exit-code convention then has to edit two places (DRY).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`, make `passOrFail` take `(invocation: Invocation) => Promise<boolean>`. The plain commands become `passOrFail(({ issue }) => preflight(issue))`. Write `step` as `passOrFail(({ issue, stepNumber }) => { if (stepNumber === null) throw new Error(usage); return step(issue, stepNumber); })`.

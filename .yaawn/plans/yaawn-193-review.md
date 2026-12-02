# Review: #193

## Verdict

blocking: 0
findings: 5

- Correctness & robustness, cycle 1, part 1 of 1: The restructured loops, extracted helpers, dispatch map, SessionTimeout.start(), arrow wrappers and the owl-frame flattening all keep the old behaviour. One non-blocking concern: the localeCompare comparator changes the sort order the refactor promised to keep. Good enough to ship.
- Security & privacy, cycle 1, part 1 of 1: Behaviour-preserving refactors only: the YAML escape decoder still rejects raw line breaks, bad hex and surrogates; Vibe child ids are still UUID-checked before becoming path segments; verify.ts dispatch via a Map avoids prototype lookups; the repair guard's undone path is kept. No secrets, injection, or fail-open paths added. Good enough to ship from this perspective.
- API & contract design, cycle 1, part 1 of 1: The only interface additions are the internal `compareStrings` exports (code-unit order, the same as a bare `sort()`); the verify.ts command dispatch keeps its CLI contract (same commands, the same usage error for an unknown command or a `step` with no number). Every other change is an internal refactor. Good enough to ship from this perspective.
- Performance & scalability, cycle 1, part 1 of 1: The changes are behaviour-preserving refactors: explicit sort comparators, wrapped reduce/map callbacks, extracted helpers (repair loop, session retry, Vibe child walk, YAML unquoting) and a frame player in index.html. None adds asymptotic work, blocking calls, or memory growth on a hot path; good enough to ship from this perspective.
- Accessibility, cycle 1, part 1 of 1: The owl animation refactor in `index.html` keeps the same frames and timings and still sits behind the `prefers-reduced-motion` early return; the copy button and flow modal changes (`dataset` reads) leave keyboard, focus, and labels unchanged. The script and CLI changes alter no terminal output text or list order. Good enough to ship from this perspective.
- Maintainability & clean code, cycle 1, part 1 of 1: The refactor follows the plan's steps and reads better overall: the website's frame player, the YAML escape decoders, the verify command map and the session retry helpers are clear. Four non-blocking readability nits remain: a hidden mutation, repeated reduce chains, a chained helper, and a duplicated exit-code rule. Good enough to ship.

## Blocking findings

No findings.

## Non-blocking findings

### 1. localeCompare comparator silently changes and localises the sort order of the refactored sort() calls

- **Perspective:** Correctness & robustness
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-sort.ts:3`
- **What is wrong:** The plan's premise is "what the code does stays exactly the same", but `a.localeCompare(b)` is not the code-unit order the bare `sort()` used. Upper case no longer sorts before lower case: `['README.md', 'packages/a.ts']` now becomes `['packages/a.ts', 'README.md']`, and camelCase keys reorder (`onDemand`/`once`). Punctuation weights differ too (ICU puts `_` before `-`, `.` and `/`). Without a locale argument the order also depends on the runtime's default locale. That undercuts `sortedKeys` ("for deterministic validation", `packages/workflow/cli/src/config/strict-json.ts:124`), whose first-match `.find()` callers in config/settings/tasks may now report a different invalid key on a different machine. The same applies to `packages/workflow/cli/src/compare-strings.ts:2` and `scripts/sync-self.mjs:110`. No existing test pins mixed-case or punctuation ordering (`sync-self.test.ts` and `repair-guard.test.ts` use lowercase paths only), so the suite cannot catch the drift. The plan chose localeCompare explicitly (Questions #2), and the effect is limited to the order of listed files and reported errors, so this is non-blocking. The human should still decide.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-sort.ts` and `packages/workflow/cli/src/compare-strings.ts`, make `compareStrings` keep the old order: `(a, b) => (a < b ? -1 : a > b ? 1 : 0)`. That still satisfies S2871. Use the same inline comparator in `scripts/sync-self.mjs:110`. Alternatively, keep localeCompare with a fixed locale (`a.localeCompare(b, 'en')`) and record the intended order change in the plan.
- **Action:** fixed — `compareStrings` now compares by UTF-16 code unit (`<`/`>`, -1/1/0), the same order as a bare `sort()`, in `packages/workflow/agents/lib/yaawn-sort.ts` and `packages/workflow/cli/src/compare-strings.ts`; `scripts/sync-self.mjs` uses a matching local `compareStrings` for the drift sort

### 2. nextVibeLevel looks like a query but also marks the children visited

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts:461`
- **What is wrong:** `nextVibeLevel(level, links, visited)` returns the next level and, as a hidden side effect, adds every child it returns to the caller's `visited` set (`next.forEach((childId) => visited.add(childId))`). Its name reads as a pure query, so the walk in `vibeSessionDirs` (line 476) only works because of a mutation the call site does not show. Only the comment above the function warns about it. This breaks the clean-code rules "no side effects" and command-query separation (`functions.md`). Before the extraction, the mutation and the loop sat in the same function, so the reader saw it.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`, make `nextVibeLevel` a pure query that only filters out `visited` and returns `next`. Then do the marking in the `vibeSessionDirs` loop: `level = nextVibeLevel(level, links, visited); level.forEach((childId) => visited.add(childId));`. Drop the "they are marked visited" part of the comment.
- **Action:** fixed — `nextVibeLevel` is now a pure query (UUID check, dedupe, visited filter, first-found order kept) and the `vibeSessionDirs` loop marks the returned level visited, `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`

### 3. The arrow wrappers repeat the same map/reduce token-sum chain in three files, one of them as a 156-character line

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/metrics/perspectives.ts:134`
- **What is wrong:** The S7727 wrappers spell out `sessions.map((session) => sessionSplit(session)).reduce((total, part) => addSplits(total, part)…)` at `perspectives.ts:134`, `issue-picker.ts:112` and `report.ts:393`. They also repeat `(total, part) => addSplits(total, part)` at `report.ts:416` and `issue-details.ts:399`. The duplication was already there, but the wrappers make every copy longer. `perspectives.ts:134` grew to 156 characters, with a ternary, a call, a map and a reduce on one line, so the intent "the total tokens of these sessions" gets lost. This breaks DRY and the declarative rule "a name can declare the outcome".
- **Suggested change:** In `packages/workflow/cli/src/metrics/report.ts`, next to `sessionSplit` and `addSplits`, export a named helper, for example `sumSessionSplits(sessions: readonly LoggedSession[]): TokenSplit`, that returns `sessions.map((session) => sessionSplit(session)).reduce((total, part) => addSplits(total, part), EMPTY_SPLIT)`. Use it in `totalRow` (`report.ts:393`), `issue-picker.ts:112` and `perspectives.ts:134`; the last two guard against empty input already, so the `EMPTY_SPLIT` seed changes no result.
- **Action:** fixed — new exported `sumSessionSplits` next to `sessionSplit` in `packages/workflow/cli/src/metrics/report.ts`, used by `totalRow`, `issue-picker.ts` and `perspectives.ts` (the 156-character line is now ~85); the agent-usage sums at `report.ts:416` and `issue-details.ts:399` sum something other than sessions and stay as they are

### 4. repairTurn hands off to repairSession, and the streak counters are now updated in three helpers

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts:186`
- **What is wrong:** `repairTurn` ends with `return repairSession(stage, budget, position)`, so one step calls the next and passes the same three arguments along. That is the counter-example in `yaawn-function-coupling.typescript.instructions.md`. Because of it, `runRepairLoop` no longer shows the whole flow (stop check → sync main → give up → repair → re-attempt). The budget updates are spread out as well: `budget.repairs` changes at :142 and :173, and `budget.withoutProgress` at :147 and :196. A reader has to open three helpers to follow the no-progress streak. The nested discriminants `{ end: 'ended', result: { end: 'stopped' | 'gave-up' } }` (:118, :133, :178) make it harder still. The `gave-up` result at :178 is written inline, while `stopped` has a helper.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`, let `repairTurn` return a distinct `{ end: 'needs-repair' }` instead of calling `repairSession`. Call `repairSession` from the `runRepairLoop` loop, so the loop orchestrates every step. Add a `gaveUp(failure, reason, repairs)` helper next to `stopped`. Consider renaming the outer `'ended'` tag (for example `kind: 'done'`) so it does not share the `end` key with the result it wraps.
- **Action:** fixed — `repairTurn` became `prepareRepair`, which returns `{ kind: 'needs-repair' }`; `runRepairLoop` now calls `repairSession` itself; a `gaveUp` helper sits next to `stopped`; the turn union's key is now `kind`, with `'done'` replacing `'ended'`, `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`

### 5. The verify step handler repeats passOrFail's exit-code rule

- **Perspective:** Maintainability & clean code
- **Cycle:** 1
- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts:850`
- **What is wrong:** `passOrFail` exists to hold the rule "a command that passes or fails sets the exit code to 0 or 1". The `step` entry of `commandHandlers` writes the rule out again: `process.exitCode = (await step(issue, stepNumber)) ? 0 : 1`. A future change to the exit-code convention then has to edit two places (DRY).
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`, make `passOrFail` take `(invocation: Invocation) => Promise<boolean>`. The plain commands become `passOrFail(({ issue }) => preflight(issue))`. Write `step` as `passOrFail(({ issue, stepNumber }) => { if (stepNumber === null) throw new Error(usage); return step(issue, stepNumber); })`.
- **Action:** fixed — `passOrFail` takes `(invocation: Invocation) => Promise<boolean>`; the plain commands wrap their call in an arrow; `step` goes through `passOrFail`, so the exit-code rule lives in one place, `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`

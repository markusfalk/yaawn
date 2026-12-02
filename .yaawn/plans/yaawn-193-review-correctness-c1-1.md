# Review: #193 — Correctness & robustness, part 1 of 1

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The restructured loops, extracted helpers, dispatch map, SessionTimeout.start(), arrow wrappers and the owl-frame flattening all keep the old behaviour. One non-blocking concern: the localeCompare comparator changes the sort order the refactor promised to keep. Good enough to ship.

## Findings

### 1. localeCompare comparator silently changes and localises the sort order of the refactored sort() calls

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/lib/yaawn-sort.ts:3`
- **What is wrong:** The plan's premise is "what the code does stays exactly the same", but `a.localeCompare(b)` is not the code-unit order the bare `sort()` used. Upper case no longer sorts before lower case: `['README.md', 'packages/a.ts']` now becomes `['packages/a.ts', 'README.md']`, and camelCase keys reorder (`onDemand`/`once`). Punctuation weights differ too (ICU puts `_` before `-`, `.` and `/`). Without a locale argument the order also depends on the runtime's default locale. That undercuts `sortedKeys` ("for deterministic validation", `packages/workflow/cli/src/config/strict-json.ts:124`), whose first-match `.find()` callers in config/settings/tasks may now report a different invalid key on a different machine. The same applies to `packages/workflow/cli/src/compare-strings.ts:2` and `scripts/sync-self.mjs:110`. No existing test pins mixed-case or punctuation ordering (`sync-self.test.ts` and `repair-guard.test.ts` use lowercase paths only), so the suite cannot catch the drift. The plan chose localeCompare explicitly (Questions #2), and the effect is limited to the order of listed files and reported errors, so this is non-blocking. The human should still decide.
- **Suggested change:** In `packages/workflow/agents/lib/yaawn-sort.ts` and `packages/workflow/cli/src/compare-strings.ts`, make `compareStrings` keep the old order: `(a, b) => (a < b ? -1 : a > b ? 1 : 0)`. That still satisfies S2871. Use the same inline comparator in `scripts/sync-self.mjs:110`. Alternatively, keep localeCompare with a fixed locale (`a.localeCompare(b, 'en')`) and record the intended order change in the plan.

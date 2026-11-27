# Repair review: #174 — verify

## Verdict

weakened: 0

None of the three repairs leaves the project with fewer or looser checks: every assertion, test case and expected value stays as it was. Repair 1 lets a test helper handle the empty starting position instead of crashing. Repair 2 rewrites two regular expressions into exact equivalents. Repair 3 gives a suite of real-git integration tests the same kind of suite timeout that the repo's other real-git suites already use.

## Findings

No findings.

Notes on the borderline cases (reviewed against their `packages/workflow/agents/` paths; the `.yaawn/` hunks are synced copies of the same change):

- **Repair 1:** `packages/workflow/agents/skills/yaawn-implement/scripts/review-turns.test.ts`. `lastTurnOf` now returns `"no turn"` for a saved position with no turns. Before, it threw a `TypeError` on the fresh position `steps.saved[0]` (`turns: []`), which `steps.saved.map(lastTurnOf)` in "stores a sat-out turn as finished" always hits. The `toContain("b c2 sat out finished")` assertion is unchanged. The two `toEqual` assertions slice the fresh position away, so they still fail on any position without a turn. A separate test still checks the fresh position exactly (`toEqual({ … turns: [] … })`). The change to `target-run.ts` is not test code.
- **Repair 2:** `packages/workflow/cli/src/cli/run-metrics-picker.test.ts`. `/^  review(\s|$)/` → `/^ {2}review(\s|$)/` and `/^  fix(\s|$)/` → `/^ {2}fix(\s|$)/` match exactly the same strings, so the check is not looser.
- **Repair 3:** `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`. The `lane start` suite gets `{ timeout: 30_000 }` in place of vitest's 5 s default. Each test builds a bare remote, lane worktrees and real git merges, and the test settlers resolve right away, so nothing is waiting on a hang. `target-run.test.ts` sets the same kind of suite timeout (20–60 s) on its real-git suites. The suite's assertions are unchanged. This is room for real-git work, not a timeout raised to hide a hang.

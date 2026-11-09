# Progress: #124 — Review reports the issue run-metrics log as a blocking out-of-scope change

## Steps

- [x] Step 1 — `review-diff.ts` imports `metricsDir` from `./metrics.js`; shared pathspec renamed `outsidePlansDir` → `outsidePlansAndMetrics` with `:!.yaawn/metrics` (used by changedFiles, treeSnapshot, untrackedFilesHash); new `describe("changedFiles")` temp-git-repo fixture in `review-diff.test.ts`
  - no import cycle: metrics.ts never imports review-diff.ts
  - fixture commits with `-c user.name/user.email/commit.gpgsign=false` so `git diff HEAD` has a HEAD; step 2 can reuse its `write`/`git` helpers
  - green run not executed in this session (session rules forbid running tests beyond red confirmation) — verification runs later
  - red confirmed: review-diff.test.ts#skips a changed metrics run log but still collects a changed source file failed with changedFiles() returning `.yaawn/metrics/runs/yaawn-9.jsonl` instead of []
- [x] Step 2 — `review-diff.test.ts` gains changedFiles tests (nested metrics paths incl. untracked `runs/yaawn-10.jsonl` + `README.md` skipped, `.yaawn/plans/` skipped, `.yaawn/yaawn-settings.json` + `.yaawn/metrics-notes.md` + source still collected) and a `describe("treeSnapshot")` proving metrics/plans edits keep `snapshotsMatch` true while a source edit breaks it
  - test-only step: behaviour already shipped in step 1, so no production code and no `red confirmed:` line
  - `git`/`write` fixture helpers hoisted to module scope, shared by both temp-repo describes
  - `.yaawn/metrics-notes.md` guards against a prefix-match bug in the pathspec (sibling name must still be collected)
  - tests not run in this session (session rules) — verification runs later
- [x] Step 3 — `npm run sync:self` mirrored the payload; only `.yaawn/skills/yaawn-implement-plan/scripts/review-diff.ts` and `review-diff.test.ts` changed, byte-identical to the package source (cmp)
  - `npm test` not run in this session (session rules forbid tests beyond red confirmation) — left to `/yaawn-verify-executed-plan` and the manual check below
  - plan file has no `## Acceptance Criteria` section, so the AC → tests n/a line stays

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test — likely not applicable: the change only touches the review orchestrator script (`review-diff.ts`), no UI changed; confirm.
- `npm test` (vitest over `packages/workflow/agents` plus the `scripts/sync-self` drift guard) runs all green — plan step 3's test run was deferred by the overnight session rules.

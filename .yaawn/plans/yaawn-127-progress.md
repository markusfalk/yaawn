# Progress: #127 — Launches skip blocked issues via native GitHub blocking chains instead of failing entirely

## Steps

- [x] Step 1 — [issue lib] `Issue.blockedBy` (default `[]`), `fetchBlocking` (aliased `gh api graphql`, paged + expanded to closure), `evaluateBlocked`, `chainView`, `withBlockedBy`; `ghRepositoryGraphql` in yaawn-gh.ts
  - API: `fetchBlocking(numbers) → BlockingGraph {states, blockedBy}`; `evaluateBlocked(candidates, graph) → {issue, openBlockers}[]` (throws `FAIL: blocking cycle #a → #b → #a` / `FAIL: cannot determine the blocking state of #n — …`); `chainView(candidates, graph) → ["#5 → #10 → #12"]`; `withBlockedBy(issues, graph)` fills `Issue.blockedBy` — step 2 must wire it, `fetchIssue`/`resolveTargets` still leave it `[]`
  - expansion follows only OPEN blockers (closed = satisfied, its blockers irrelevant); a cycle through a closed issue is therefore not a FAIL; only direct open blockers block a candidate
  - secure default: a blocker in another repository fails closed (`FAIL: #n is blocked by owner/repo#m outside this repository`) since its chain cannot be expanded by number; null nodes, missing state/cursor/issue, or any gh error fail closed naming the issue (first line of gh's message only)
  - GraphQL values only as variables: integers via `-F`, strings (cursors) via `-f` so `@`/placeholders are never interpreted; query text built from alias indices only
  - added `blockedBy: []` to the Issue literals in verify.test.ts, verify-stage.test.ts, target-run.test.ts, groups.test.ts (required field); `dependsOn`/`externalDependsOn` left for step 4
  - only the single end-to-end test was written (per plan); cycle/closed-blocker/chain cases still need tests in later steps (AC-3, AC-8, AC-9)
  - red confirmed: yaawn-issues.test.ts#reports a candidate with an open native blocker as blocked, naming the blocker failed with `[]` instead of `[{ issue: 10, openBlockers: [5] }]` (stubbed lib returned no blocked issues)
- [x] Step 2 — [launch pipeline] `resolveLanes` fetches blocking once for all candidates, drops blocked ones before any lane (targets get `withBlockedBy`); `printBlocked`/`blockedLine` in lane-output.ts; nothing-to-launch FAIL line when all blocked
  - `resolveLanes` now returns `ResolvedLanes { value, failures, blocking: { blocked, chains } }`; step 3 can reuse `blockedLine` from lane-output.ts for the overview
  - lib errors start with `FAIL:`; lanes.ts strips that prefix because `printFailures` adds `FAIL ` again; cycle/unresolved/listing failures return no lanes and no blocked lines (fail closed)
  - all blocked → `FAIL nothing to launch: every issue is blocked by an open issue` and `checkedLanes` returns null (non-zero exit in every mode); empty ready list keeps the old `nothing to implement` line; blocked line itself never says FAIL
  - chain view prints under a `blocking chains:` header, each chain indented two spaces
  - group-labels' `readyLanes` (non-ready multi-issue runs) still resolves every ready issue incl. blocked ones for grouping — left for step 4 (grouping edges)
  - red-first done by temporarily copying HEAD versions of lanes.ts/preflight.ts/lane-output.ts over the edits, then copying the edits back
  - red confirmed: preflight.test.ts#skips blocked ready issues, names their blockers and the chain, and launches the rest failed with lanes `[5, 10, 12]` instead of `[5]` (pre-flight built lanes for blocked issues)
- [x] Step 3 — [launch pipeline] `questions` overview (`listQuestions`, now exported) fetches blocking for the lane issues, prints `blockedLine` per blocked issue, skips their questions
  - blocking evaluated on lane issues (same candidates as `resolveLanes`), not on sub-issue targets; no chain view in the overview (plan asks only for the blocked line)
  - fails closed: cycle/unreadable blocker throws the lib's first-line `FAIL:` message → non-zero exit; SKILL.md step 1 paragraph updated in the payload copy only (step 7 syncs)
  - red confirmed: overnight.test.ts#lists blocked ready issues as blocked and skips their questions failed with printed lines lacking `#10 — blocked by open #5 (picked up once #5 closes)` (overview did not evaluate blocking)
- [x] Step 4 — [launch pipeline] removed `parseDependsOn`, `dependsOn`/`externalDependsOn`, `splitDependencies`, `isOpen`, `executionOrder`, `openExternalDependencyFailures`; groups/lane-conflicts/target-run read `blockedBy`
  - `dependsOnLine` (+ its pattern) kept in the lib: save-plan still uses it — step 5 removes it; create-issue's own `parseDependsOn` (CLI flag parser) left for step 5
  - `resolveTargets` returns `[parent]`, so dropping `executionOrder` changes no order; `issueFailures`/`targetFailures`/`laneFailures` in targets.ts/preflight.ts became synchronous (nothing awaited any more)
  - target-run gating: a target is skipped only when a blocker that is itself a target of this run is not done — blockers outside the run are ignored (pre-flight already dropped lanes with open blockers); target-run does not re-read blocking (no extra gh call in the lane process)
  - group-labels `readyLanes` (non-ready multi-issue runs) now reads blocking once via `fetchBlocking` for the other ready issues and `resolvedLane(issue, graph)` fills `blockedBy`; a read failure throws into the existing `WARN implementation groups not labeled` path (labeling never blocks a launch)
  - grouping/conflict edges keep the old semantics: any `blockedBy` entry owned by another lane (open or closed) adds an edge / conflict line
  - red confirmed: groups.test.ts#connects a lane to the lane owning its native blocker failed with `expected false to be true` (conflictGraph read `externalDependsOn`, not `blockedBy`)
- [x] Step 5 — [write side] lib `addBlockedBy(issue, blocker)` + `fetchBlockedBy(issue)` (direct blockers, paged), `ghGraphql` in yaawn-gh.ts; create-issue `linkBlockers` sets native links, no `## Dependencies` section; save-plan compares native `blockedBy`
  - `addBlockedBy` reads node IDs via `gh issue view --json id --jq .id`, runs the mutation through new `ghGraphql` (no owner/name vars; IDs via `-f`), and throws unless GitHub confirms the issue number; mutation shape checked by introspection (`issueId`, `blockingIssueId`)
  - create-issue: links are set right after `gh issue create`, before the origin comment (a comment failure throws, links must not be lost); a failed link prints `warning: #13 is not linked as blocked by #11 — add the link by hand: <first line>` and continues; `--depends-on` flag kept (now means "blocked by"); the body is passed to gh as-is (no copy under plans dir any more, `split-issue-body.md` gone) — step 6 docs must update split-story SKILL.md lines 122/136/143
  - save-plan: `preview` writes `yaawn-<n>-blocked-by-current.json` (direct blockers incl. closed); `save` compares it with a fresh `fetchBlockedBy`; missing/invalid snapshot or unreadable links (incl. cross-repo blocker) count as changed → group labels reset (secure default: a needless reset only regroups); `dependsOnLine` removed from the lib
  - "stops preserving the body line": save-plan no longer reads or compares it; it does not strip an existing line from old issues (the body outside the plan section stays untouched per save-plan's guarantee, decision 9 says no migration)
  - red confirmed: create-issue.test.ts#sets a native addBlockedBy link from the new issue to each of its blockers failed with `expected [] to deeply equal [ { issueId: 'I_node13', … } … ]` (stubbed `linkBlockers` set no link)
  - red confirmed: save-plan.test.ts#reports a change of the native blockedBy set, but not a new order of the same blockers failed with `expected false to be true` (stub compared only Files to Change)
- [x] Step 6 — [docs] glossary `## Dependencies` row → `Blocking link` row; implement-plan pre-flight/conflicts/notes, save-plan group-label reset, split-story create-issue/template/overnight text describe native blocking links (payload copies only — step 7 syncs)
  - implement-plan pre-flight: blocked lines + `blocking chains:` described; new FAIL bullets for unreadable links (cycle/unreadable/cross-repo) and every-issue-blocked; "open dependency outside the run" FAIL removed
  - split-story proposal template line renamed `**Depends on:**` → `**Blocked by:**`; create-issue warning wording documented; glossary "dependency order"/"files or dependencies" reworded to blocking
  - glossary row's definition cell is not re-padded to the table width (no formatter run per overnight rules) — prettier may re-pad the table
  - docs only: no test, no security-relevant change
- [x] Step 7 — [payload] `npm run sync:self` regenerated `.yaawn/` from `packages/workflow/agents/`; `diff -rq` of lib/skills/instructions shows no drift
  - last step: every AC-1…AC-11 of the plan already has an `AC → tests` line; no change needed
- [x] Fix 1 — PR blockers are not ignored and can falsely block or fail a launch — blocking query requests `__typename`; nodes GitHub types as non-`Issue` are dropped before state/repo checks; synced to `.yaawn/lib/yaawn-issues.ts` (secure default: a node without `__typename` is read as an Issue, so an odd response fails closed)
- [x] Fix 2 — Pull-request blockers are treated as issue blockers instead of being ignored — same change as Fix 1 in the payload copy (`isNonIssueNode` filter in `parseBlockingPage`), covers `fetchBlocking` and `fetchBlockedBy`
- [x] Fix 3 — Questions overview does not print blocking chains — `listQuestions` computes `chainView` on the fetched graph and prints via `printBlocked` (`blocking chains:` + indented arrows, same as pre-flight); implement-plan SKILL.md step 1 documents it; both copies synced

## AC → tests

- AC-1 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#skips blocked ready issues, names their blockers and the chain, and launches the rest
- AC-2 ← packages/workflow/agents/lib/yaawn-issues.test.ts#reports a candidate with an open native blocker as blocked, naming the blocker; packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#skips blocked ready issues, names their blockers and the chain, and launches the rest
- AC-3 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#skips blocked ready issues, names their blockers and the chain, and launches the rest
- AC-4 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#skips blocked ready issues, names their blockers and the chain, and launches the rest
- AC-5 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#launches the unblocked issues of an explicit run with one blocked issue
- AC-6 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#reports nothing to launch when every ready issue is blocked
- AC-7 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#reports nothing to launch when the single named issue is blocked
- AC-8 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#picks up a ready issue once its blocker is closed
- AC-9 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/preflight.test.ts#stops the launch with a failure naming a blocking cycle
- AC-10 ← packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts#lists blocked ready issues as blocked and skips their questions
- AC-11 ← packages/workflow/agents/skills/yaawn-split-story/scripts/create-issue.test.ts#sets a native addBlockedBy link from the new issue to each of its blockers; packages/workflow/agents/skills/yaawn-split-story/scripts/create-issue.test.ts#warns naming the issue and the missing link when a link fails, and links the rest; packages/workflow/agents/skills/yaawn-save-plan/scripts/save-plan.test.ts#ignores a Depends-on line in the body

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done) — this change touches CLI skill scripts and docs only, no UI; confirm it does not apply.

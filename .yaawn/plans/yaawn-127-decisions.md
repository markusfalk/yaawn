# Decisions: #127 — Launches skip blocked issues via native GitHub blocking chains instead of failing entirely

## Decisions

- Persona: Developer — the role that starts launches experiences the whole-launch failure and the skip behavior (from issue)
- Problem validity: Whole-launch FAIL on any open dependency is real — frequent and costly today; the current workaround is manual re-runs (from issue)
- Need: Both launch-survives and visibility — unblocked work must proceed and the blocking structure must be visible (from issue)
- Solution: Skip blocked issues per-lane with a report, launch the rest — beats a better FAIL message and doing nothing for this role (from issue)
- Scope: All launch modes: ready, multi-issue, single explicit — consistent per-lane behavior everywhere (from issue)
- Single blocked explicit issue: Skipped, nothing-to-launch reported, non-zero exit — same as an empty ready run today (from issue)
- Cycle or unresolvable blocker: Hard FAIL naming the cycle or dependency — the launch stops; never silently skips (from issue)
- Auto-pickup: Blocked issues keep the ready label — picked up automatically once the blocker closes (from issue)
- Report: Per-issue blocked lines naming the open blocker, plus a chain view — worded as a wait instruction, not a command suggestion (from issue)
- Source of relationships: Native GitHub blocking links only — the Depends-on body line is ignored from now on; existing lines are not migrated (from issue)
- Write side: In scope: split-created issues get native links — the body line is no longer written or preserved (from issue)
- Cost of ownership: Docs/glossary rewrites for the old convention accepted — nothing else gets harder (from issue)
- Acceptance criteria: All launch-behavior criteria plus the write-side criterion — one coherent behavior, kept whole (from issue)
- Benefit wording: Unblocked issues run, blockers visible, no whole-launch failure — confirmed as the real benefit (from issue)
- Value type: Efficiency — removes wasted launches and manual re-runs (from issue)
- Split: Declined by the user — the blocking-chain behavior stays one story (from issue)
- Blocked definition: An issue is blocked iff any native blocker is open, regardless of the blocker's labels or assignee; a closed blocker counts as satisfied — settled in the research grilling (research/yaawn-implement-plan-blocking-chains.md) (from issue)
- Self-blocking: Counts as a cycle and FAILs naming it — a cycle includes self-blocking (from issue)
- Skip mechanics: A blocked issue gets no worktree and no lane, just one printed line; pre-flight exits 0 and launches the unblocked lanes — per-lane failure replaces the whole-launch FAIL (from issue)
- Blocked line wording: Blocked lines never use the word FAIL — FAIL stays reserved for checks that stop the launch (from issue)
- Re-check at launch: The run re-checks blockers automatically at launch via the same pre-flight — no separate launch-time check is needed (from issue)
- Report surfaces: Blocked lines also appear in the step-5 start message; the chain view covers the ready set plus all transitive blockers — visibility before and during the run (from issue)
- End-of-run summary: Unchanged — covers only lanes that actually ran — blocked issues never ran, so they stay out of the summary (from issue)
- Ripple: All dependency handling switches from the Depends-on body line to native links; execution order becomes moot (lanes have a single target) — follows from the source decision (from issue)
- Docs: Glossary Dependencies entry and the SKILL.md files of implement-plan, save-plan, and split-story documenting Depends-on get rewritten — part of dropping the old convention (from issue)
- Reading blockers: GraphQL `blockedBy` connection via `gh api graphql`; the `Issue` model gains a `blockedBy` field — REST only exposes `issue_dependencies_summary` counts, so `gh issue view --json` cannot list blockers (from issue)
- Writing links: `addBlockedBy` mutation; node IDs from `gh issue view --json id`; split-story's create-issue sets the edges, save-plan stops preserving the body line — native edges replace the Depends-on line on the write side (from issue)
- Consumers: The external-dependency FAIL, cross-lane conflict detection, dependency edges in grouping, and per-target gating all switch from the parsed body line to `blockedBy` — the old body-line parser had exactly these consumers beyond reading (from issue)
- Launch re-check: The run re-evaluates the same pre-flight at launch (parallel run calls the checked-lanes pre-flight) — any check added to pre-flight is re-evaluated at launch time automatically (from issue)

## Questions

- How are native blocking links read and written technically (API surface, failure modes)? — owner: /yaawn-grill-design — answer: Read via GraphQL `blockedBy` through `gh api graphql`; written via the `addBlockedBy` mutation with node IDs from `gh issue view --json id` — see decisions 26–28 (from issue)

## Decisions

- Rollout strategy: Ship directly (no flag) — tooling/docs change to yaawn's own skill scripts; no runtime switch-off exists, rollback is a revert; reason recorded per the ship-directly path
- Seam exploration: n/a — ship directly uses no feature flag
- BlockedBy read mechanics: One aliased GraphQL query for all candidate issues via `gh api graphql`, wired into the existing issue-fetch path so pre-flight and the launch re-check see the same data — single round-trip, one fail-closed failure point
- Write-side link failure: `addBlockedBy` failure in split-story's create-issue warns and continues without the link — never silent; the warning names the issue and the missing link
- Security (A05): GraphQL calls pass all values as variables (JSON via `gh api graphql -F` / stdin), never interpolated into the shell command string — issue-derived data cannot inject shell commands
- Security (A10): gh/GraphQL failures fail closed and print only the issue number and error message — never the token, auth headers, or raw request
## Facts: Domain
- Issue model & fetch: `packages/workflow/agents/lib/yaawn-issues.ts` — `Issue {number,title,body,labels,dependsOn,externalDependsOn}`, private `parseDependsOn` (body line `**Depends on:** #n`), exported `dependsOnLine`, `fetchIssue` (`gh issue view --json number,title,body,labels`), `resolveTargets` (splits `dependsOn` into in-run vs `externalDependsOn`), `isOpen` (REST `gh api repos/.../issues/N --jq .state`), `isDone`, `issueRefs`. Sole gh wrapper: `agents/lib/yaawn-gh.ts` `gh(args)` / `succeeds` / `ghFailure` over `execFile`; no `gh api graphql` call exists anywhere yet.
- Launch entry & read-only overview: `agents/skills/yaawn-implement-plan/scripts/overnight.ts` — commands `questions` (read-only `listQuestions`), `preflight` (`preflightMany`), `run` (`runMany`), internal `lane`; args via `launch-request.ts` (`LaunchRequest`, `parseLaunchRequest`: issue numbers / `--ready` / `--max-parallel` / `--debug`).
- Lane resolution: `scripts/lanes.ts` — `TitledLane`, `resolveLanes(request)` → `Lookup<TitledLane[]>`, `readyLaneIssues()` (`gh issue list --label <readyLabel> --assignee @me --state open`), `lookup`, `laneWorktreeAndBranchFor`; per-lane targets via `executionOrder` from `targets.ts`. `readyLabel` lives in `agents/lib/yaawn-labels.ts`.
- Pre-flight: `scripts/preflight.ts` — `checkedLanes(request, choice)` runs all checks, prints mode line + one line per lane (`printLanes`) + `FAIL` lines, returns `{lanes, changes} | null`; `preflightMany`. Per-target checks: `targets.ts` `issueFailures` = missing plan + unanswered questions (via `agents/lib/yaawn-markdown.ts`) + `openExternalDependencyFailures` (`isOpen` per `externalDependsOn`, fails closed); plus `filesFailures` (uses `groups.ts` `filesToChange`). `parallel.ts` `runMany` re-calls `checkedLanes` → any new check is re-evaluated at launch for free.
- Cross-lane conflicts & grouping: `scripts/lane-conflicts.ts` `crossLaneConflicts` (its `dependencyConflicts` reads `target.externalDependsOn`), `printCompatibleSuggestion`; `scripts/groups.ts` pure `Lane`/`conflictGraph` (dep edges at line ~115 from `externalDependsOn`)/`assignGroups`/`allCompatibleGroups`; `scripts/group-labels.ts` `implementationGroups` writes `Yaawn: implementation-group-<n>` labels via gh.
- Per-target gating: `scripts/target-run.ts` `run`/`runInOrder` — `target.dependsOn.some(dep => states.get(dep) !== "done")` marks "skipped" (line 134); `executionOrder` in `targets.ts` throws on cycles.
- Terminal launch output & start message: `parallel.ts` ends with `console.log(combinedResult(runs))`; `scripts/lane-results.ts` `combinedResult`/`printSummary` (`--- summary`, `run result:`); `scripts/run-result.ts` `reportFinalResult` per lane; `scripts/lane-output.ts` `printFailures` prints `FAIL …` lines. The step-5 start message is the template in `yaawn-implement-plan/SKILL.md` §5 relaying the launch output verbatim — so blocked lines printed by pre-flight appear there.
- Write side: `yaawn-split-story/scripts/create-issue.ts` — `Options.dependsOn`, `dependenciesSection`/`withDependencies` write the `## Dependencies` body section, `createIssue` via `gh issue create`; `yaawn-save-plan/scripts/save-plan.ts:392` `groupingInputsChanged` compares `dependsOnLine(oldBody)` vs new body to invalidate group labels.
- Docs: `agents/yaawn-glossary.md:35` (`## Dependencies` entry); SKILL.md mentions at `yaawn-implement-plan/SKILL.md:118,182`, `yaawn-save-plan/SKILL.md:111`, `yaawn-split-story/SKILL.md:101,143`. Agent payload is kept in two copies (ADR yaawn-0001): repo-root `.yaawn/…` mirrors `packages/workflow/agents/…` (synced by root `scripts/sync-self.mjs`) — both copies must change.
- Consumers of the parsed `**Depends on:**` line today: `targets.ts` (executionOrder + external-dep FAIL), `lane-conflicts.ts:43`, `groups.ts:115`, `target-run.ts:134`, `save-plan.ts:392`, write side `create-issue.ts` — matches the research file's list.
- Cross-module access this change needs: `Issue` gains `blockedBy` read via GraphQL `blockedBy` through the existing `gh()` wrapper (`gh api graphql`; REST cannot list blockers); blocked-status evaluation must be reachable from `lanes.ts`/`preflight.ts` so blocked issues drop out before conflict checks get lanes; `lane-output.ts` needs a non-FAIL "blocked" line kind; `create-issue.ts` needs node IDs (`gh issue view --json id`) + `addBlockedBy` mutation for the write side.
- No feature-flag mechanism exists in the repo (only CLI arg parsing in `create-issue.ts`/`launch-request.ts`); there is no flag provider to plug into.
- Tests: vitest; pure functions unit-tested directly (e.g. `create-issue.test.ts` tests only `parseOptions`); gh is mocked by `vi.mock("node:child_process")` around the `execFile` inside `yaawn-gh.ts` (pattern in `target-run.test.ts`), plus `vi.stubEnv`/console spies; `yaawn-gh.test.ts` covers only error mapping.
<!-- end Domain -->

## Decisions

- Chain view: Transitive closure with arrow chains — expand `blockedBy` transitively (iterate the aliased GraphQL query over newly found open blockers until closure; a cycle found during expansion FAILs per decisions 7/18), render each root-to-leaf path as `#5 → #10 → #12`
- Blocked line format: `#10 — blocked by open #5 (picked up once #5 closes)` — names the open blocker, worded as a wait instruction, never uses FAIL
- Open-blocker detail: Only Issue nodes with state OPEN count as blockers — PR nodes are ignored (extends decision 17); `blockedBy` connections paginate past 100 nodes

## Decisions

- Domain ownership: Confirmed — `agents/lib/yaawn-issues.ts` + `yaawn-gh.ts` own `Issue.blockedBy`, the aliased GraphQL read, and the `addBlockedBy` write as the lib's public API; implement-plan launch scripts (`lanes.ts`, `preflight.ts`, `targets.ts`, `lane-conflicts.ts`, `groups.ts`, `target-run.ts`, `lane-output.ts`) own blocked evaluation, skipping, and report lines; split-story's `create-issue.ts` and save-plan's `save-plan.ts` own the write side; glossary + the three SKILL.md files own docs; cross-module calls go through the lib's public API only; every change lands in both payload copies (`packages/workflow/…` and root `.yaawn/…`, synced by `sync-self.mjs` per ADR yaawn-0001)
- Dropout point: In pre-flight, before lane resolution — `checkedLanes` evaluates blocked status right after fetching targets, filters blocked issues out before `resolveLanes` creates any lane or worktree, prints one blocked line each, then proceeds with the unblocked lanes

## Decisions

- Standalone preflight: prints the same blocked lines and exits 0 when unblocked lanes remain — same behavior as the launch pre-flight (bulk)
- Questions overview: the read-only `questions` command reuses the lib fetch + blocked evaluation and lists blocked targets with the same blocked line (bulk)
- Nothing-to-launch: when every candidate is blocked, output lists the blockers plus "nothing to launch" and exits non-zero in every mode, matching today's empty ready run (bulk)
- Verification: vitest unit tests for the pure parts (blocked evaluation, transitive closure, cycle detection, line/chain formatting) plus gh-mocked tests (`vi.mock("node:child_process")`) for the GraphQL read/write wrappers; tests live next to the scripts in both payload copies (bulk)
- Grouping invalidation: save-plan's `groupingInputsChanged` compares the issue's native blockedBy set instead of the parsed body line (bulk)
- GraphQL read shape: one query under `repository(owner, name)` with one alias per candidate issue — no node IDs needed for reads; write side gets node IDs via `gh issue view --json id` per decision 27 (bulk)
- Body-line parser removal: `Issue` drops `dependsOn`/`externalDependsOn`, `parseDependsOn` is removed, all in-repo consumers switch to `blockedBy`; existing body lines ignored, not migrated; no external callers break (bulk)
- Checklist coverage: Scope — every design part traces to an acceptance criterion (write side + docs serve the write-side AC); Approach — reuses the existing `gh()` wrapper, pre-flight structure, and vitest pattern, no new abstractions; Data flow — `Issue.blockedBy` added (additive), `dependsOn` fields removed with all callers in-repo and updated; Failure/edge — cycle/self-block FAIL (decisions 7/18), unresolvable state fails closed (7), write-side warns (round 1), PR blockers ignored, >100 blockers paginate, gh/GraphQL errors print no token details (bulk)

## Decisions

- New lib API symbols: `evaluateBlocked` (open-Issue-node rule; a cycle, including self-blocking, throws a FAIL-naming error) and `chainView` (arrow chains over the ready set plus transitive blockers) as pure exported functions in `yaawn-issues.ts`; the aliased GraphQL query goes through the `gh()` wrapper in `yaawn-gh.ts`
- Payload sync: all edits land in `packages/workflow/agents/` only, then `npm run sync:self` (`scripts/sync-self.mjs`) regenerates the maintainer copy — per ADR yaawn-0001, the sync runs before committing and `sync-self.test.ts` guards drift

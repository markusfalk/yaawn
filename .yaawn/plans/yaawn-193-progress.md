# Progress: #193 — Refactor: clear all open CRITICAL/MAJOR SonarCloud findings

## Steps

- [x] Step 1 — index.html owl timers flattened into `playFrames(frames, done)` + `scheduleBlink`/`scheduleFlap` frame lists (S2004); `data-copy`/`data-flow` reads switched to `.dataset` (S7761 x2)
  - Flagged lines had shifted: data reads now at ~:3515 and ~:3990, nested flap timers inside `scheduleFlap` of the owl IIFE
  - Behavior kept: each frame's timeout checks `isReading` and stops the sequence; done callback reschedules only after the last frame shows
  - `npx prettier --check index.html` warns only on pre-existing prose wrapping (lines ~2714–2806), not the script — left untouched per working-tree rules
- [x] Step 2 — `scripts/sync-self.mjs:110` `drift.sort()` → `drift.sort((a, b) => a.localeCompare(b))` (S2871)
  - Only the flagged line 110 changed; the `.sort()` at :52 is not in the plan's finding list — left for the Step 10 rescan to confirm
  - Security lens: in-memory string ordering only, no OWASP routing match
- [x] Step 3 — added `packages/workflow/agents/lib/yaawn-sort.ts` (`compareStrings`) and passed it to the six agents-side `sort()` calls in `yaawn-main-merge.ts`, `issue-worktree.ts`, `repair-guard.ts` (x2), `unguarded-files.ts` (x2) (S2871)
  - `issue-worktree.ts` `modeOf` sorts flags into map keys (`--unattended --update`); `localeCompare` orders these the same as the default sort, so the lookup keys stay valid
  - `localeCompare` can order mixed-case or punctuated paths differently from the default code-unit sort; the verify stage's full suite is the check that no test pins code-unit order
  - Imports inserted in alphabetical position; no test file added (plan's `No tests` row), no manifest lists `lib/` files
  - Security lens: in-memory string ordering only, no OWASP routing match
- [x] Step 4 — added `packages/workflow/cli/src/compare-strings.ts` (`compareStrings`) and passed it to `sortedKeys` in `cli/src/config/strict-json.ts` and the `others` sort in `cli/src/metrics/aggregates.ts` `valueClassRowsOf` (S2871 x2)
  - Separate cli copy of the agents-side helper because cli's tsconfig rootDir=src forbids importing `agents/`; same one-line body
  - `sortedKeys` feeds validation order in `config.ts`, `settings.ts`, `tasks.ts`; `localeCompare` can reorder mixed-case keys vs. code-unit sort — the verify stage's full suite is the check that no test pins code-unit order
  - Imports placed first among the relative imports (no import-order lint rule configured); no test added (plan's `No tests` row)
  - Security lens: in-memory string ordering only, no OWASP routing match
- [x] Step 5 — `cli/src/sync/projects.ts`: `findProjectsLine` loop is now `while (lineStart < content.length)` with `index++` at the body end (S1994); `unquoteDouble` split into `decodeToken` → `decodeEscape` → `decodeHexEscape` + `isUnicodeScalar`, returning a `DecodedToken { text, length }` (S3776)
  - Token `length` counts from the backslash (plain 1, simple escape 2, hex 2 + digits) — same advance as the old `index++`/`index += 1 + length` plus the for-loop increment
  - `unquoteDouble` uses a `while` loop too, so no loop counter is reassigned inside a `for` body (avoids trading S3776 for S2310)
  - Trailing lone backslash still fails (`''` is in neither escape table); surrogate/out-of-range rejection kept via `isUnicodeScalar`
  - Existing `projects.test.ts` pins behavior; no test added (plan's `No tests` row)
  - Security lens (A05 input parsing): escape validation and the reject-on-invalid path are unchanged; the parser still fails closed
- [x] Step 6 — wrapped iterator function references in arrows (S7727 x3): `list.map((entry, index) => checkedEntry(entry, index))` in `yaawn-review-perspectives.ts`, `counts.reduce((total, tokens) => addTokens(total, tokens), noTokens)` in `yaawn-tokens.ts`, `.map((finding, index) => parsePartFinding(finding, index))` in `review-report.ts`
  - `checkedEntry` and `parsePartFinding` both take the element index (used in error messages / numbering), so the arrows forward it explicitly — dropping it would change behavior
  - `npx prettier --check` warns on all three files, but they already warned at HEAD — left unformatted per working-tree rules
  - No test added (plan's `No tests` row); security lens: in-memory callbacks only, no OWASP routing match
- [x] Step 7 — wrapped iterator function references in arrows in cli metrics (S7727 x5): `reduce((total, part) => addSplits(total, part))` at `issue-details.ts:399`, `issue-picker.ts:112`, `perspectives.ts:134`, `report.ts:393` and `:416`; `map((session) => sessionSplit(session))` / `map((usage) => agentSplit(usage))` on the same lines
  - Wrapped every bare reference on the flagged lines (both `map` and `reduce`), since Sonar's line can point at either; `addSplits`/`sessionSplit`/`agentSplit` take no index/array param, so behavior is unchanged
  - Arrow params named `part`, not `split`, to avoid shadowing the outer `const split` in `issue-picker.ts` and `report.ts`
  - Unflagged `map(sessionSplit)` at `issue-details.ts:278` and `:341` left as is — Step 10 rescan confirms
  - `npx prettier --check` warns on all four files, but they already warned at HEAD — left unformatted per working-tree rules
  - No test added (plan's `No tests` row); security lens: in-memory callbacks only, no OWASP routing match
- [x] Step 8 — S3776 helpers extracted: `runRepairLoop` → `repairTurn`/`repairSession`/`attemptAfterRepair`/`stopped` (turn union `ended|merged|undone|repaired`); `runSession` → `attemptVerdict` + `SessionRetry` context; `vibeSessionDirs` → `vibeChildrenByParent`/`vibeChildCandidates`/`isVibeChildId`/`nextVibeLevel`; verify `main` → `commandHandlers` Map + `passOrFail`
  - repair loop state rules kept: merge keeps `undone` and sets `mergedSinceRepair`; undone session sets `undone = violations`, no rerun; resolved conflict counts as one repair; `budget.repairs += 1` still precedes `stage.repair`
  - verify dispatch uses a `Map`, not a `Record`, so `constructor` etc. still hit the usage error; `step` without a step number throws `usage` as before; the file has 9 commands, not 11
  - `SessionTimeout` / `waitUnlessAborted` untouched (Step 9); `CauseWaiter` still built once before the retry loop, waits under the original label
  - `nextVibeLevel` keeps first-found order, UUID check, visited-once and depth bound (security lens A01/path: only UUIDs become path segments); new iterator callbacks wrapped in arrows to avoid fresh S7727 (TS 5.7 infers the `isVibeChildId` predicate through the arrow)
  - No test added (plan's `No tests` row); type check not run — `tsc` is not installed in the worktree, so the verify stage is the compile check
- [x] Step 9 — `SessionTimeout` timer kickoff moved from the constructor into `start()`; `runSession` calls `timeout.start()` right after `new SessionTimeout(...)` (S7059)
  - Only caller is in `sessions.ts` (`stopLeftovers` takes the instance, never constructs one); start runs before `handle.current` is set, same order as before
  - `start()` reads `this.handle.timeouts.sessionMs` — same object the constructor read, so the deadline is unchanged; constructor is now empty with parameter properties only
  - No test added (plan's `No tests` row); security lens: process-timeout lifecycle unchanged, the kill/escalation path is untouched — no OWASP routing match
- [x] Step 10 — the 27 open BLOCKER/HIGH SonarCloud findings (fetched read-only from the public API) match the plan's list exactly, and the working tree addresses each one; a post-change rescan waits for the push (manual check)
  - No SonarCloud MCP is connected and no `sonar-scanner` is installed. A scan only sees pushed code, so this step pulled the current open-issue list from `sonarcloud.io/api/issues/search` (GET, project key only, no credentials) and checked it against the working tree
  - The issue's "27 CRITICAL/MAJOR" is the **impact** severity filter `impactSeverities=BLOCKER,HIGH` (27). The legacy `severities=CRITICAL,MAJOR` filter returns 109, mostly newer rules (S8786, S4782, S9440 CSS, S6959, S7785…). Those are outside the plan's scope, so none were fixed
  - Local spot checks: `getAttribute("data-…")` is gone from `index.html` (only aria/href reads remain); no flagged `sort()` lacks a comparator; `drift.sort` at `sync-self.mjs:110` uses `localeCompare`; `projects.ts` uses `while (lineStart < content.length)`; `SessionTimeout.start()` is called at `sessions.ts:448`; all 21 plan files are modified
  - Unflagged string-array `sort()` calls (`sync-self.mjs:52`, `codex-rollout.ts:83`, `peak.ts:257`, `step-session.ts:213`) are not in the 27 and stay unchanged. Sonar does not flag them today
  - Security lens: read-only GET to the service that already hosts the project; no secrets or personal data sent, and nothing was written. No OWASP routing match for code changes
- [x] Fix 1 — localeCompare comparator silently changes and localises the sort order of the refactored sort() calls — `compareStrings` in `agents/lib/yaawn-sort.ts` and `cli/src/compare-strings.ts`, plus a local `compareStrings` in `scripts/sync-self.mjs` (drift sort), now compare by UTF-16 code unit with `<`/`>` (no nested ternary), keeping the bare `sort()` order, locale-independent [correctness c1]
- [x] Fix 2 — nextVibeLevel looks like a query but also marks the children visited — `nextVibeLevel` in `step-usage.ts` is now a pure query (UUID check, `Set` dedupe, visited filter, first-found order kept); the `vibeSessionDirs` loop marks the returned level visited itself [maintainability c1]
- [x] Fix 3 — The arrow wrappers repeat the same map/reduce token-sum chain in three files, one of them as a 156-character line — new exported `sumSessionSplits` in `cli/src/metrics/report.ts` (seeded with `EMPTY_SPLIT`), used by `totalRow`, `issue-picker.ts` `totalOf` and `perspectives.ts` `costOf` (both already guard empty input); agent-usage sums at `report.ts:416`/`issue-details.ts:399` left as is [maintainability c1]
- [x] Fix 4 — repairTurn hands off to repairSession, and the streak counters are now updated in three helpers — `repairTurn` renamed `prepareRepair` and returns `{ kind: 'needs-repair' }`; `runRepairLoop` now calls `repairSession` itself with the same position; new `gaveUp` helper next to `stopped`; turn tag key `end`→`kind`, outer `'ended'`→`'done'` (file-private, no outside users); state rules and fail-closed stop/give-up/undone paths unchanged [maintainability c1]
- [x] Fix 5 — The verify step handler repeats passOrFail's exit-code rule — `passOrFail` in `verify.ts` now takes `(invocation) => Promise<boolean>`; plain commands pass `issue` via arrow wrappers, `step` goes through `passOrFail` (usage error on missing number still rejects before any exit code is set; Map dispatch kept) [maintainability c1]

## AC → tests

- n/a — Pure refactor — the existing suite pins behavior, no new tests

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done) — applies: Step 1 changes the inline script of `index.html` (owl animation, `.dataset` reads); open the site and check the owl animation and data-attribute driven behavior still work
- SonarCloud rescan (plan Step 10 / issue done-ness check): after the branch is pushed and analysed, confirm `impactSeverities=BLOCKER,HIGH` shows 0 open issues for project `markusfalk_yaawn` on the branch/PR. Before the change it showed 27, all from the plan's list. The legacy `severities=CRITICAL,MAJOR` filter shows 109, mostly newer rules outside this issue's scope; decide whether they need a follow-up issue

## Verification fixes

- verify-fix-1 — `npm run typecheck` — `runRepairLoop` in `repair-loop.ts` (Fix 4 refactor) had `position`, `prepared`, and `turn` inferred circularly through the reassigned `failure` (TS7022); annotated them as `LoopPosition<Failure>`, `PreparedTurn<Failure, StopReason>`, `RepairTurn<Failure, StopReason>` — no behavior change, no checks loosened; changed tests: none
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`

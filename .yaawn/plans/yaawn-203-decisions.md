# Decisions: #203 — Workflow steps lose an issue's worktree after the issue is renamed

## Decisions

- Scope: Every workflow step that opens an issue's existing worktree, not only the overnight lane — A renamed issue must keep working end to end (from issue)
- Steps to reproduce: Start from a refined, designed, and documented issue; the worktree is created when refine ends — The overnight run only picks up a planned issue (from issue)
- Already-stuck issues: No migration; issues stuck today are fixed by hand — The developer already fixed the older runs (from issue)
- Names after a rename: Branch and worktree keep their names from before the rename — Settled by ADR git-0001: the name is fixed at creation (from issue)
- Missing local worktree: A step opens a worktree from the existing remote branch under its old name — Earlier work is never left behind (from issue)
- Two matches: A step stops and names every worktree or branch it found for the issue — Nothing is guessed (from issue)
- Unusable worktree at launch: Pre-flight skips that issue with one line naming the reason and what to do, before the walk-away banner; the other issues launch — The developer learns it while still at the keyboard, like a blocked issue (from issue)
- Title and Summary: Widened from the overnight lane to all workflow steps — They match the wider scope (from issue)
- Step 2 wording: The rename changes the start of the title, the part the branch name was built from (bulk) — States exactly what triggers the bug (from issue)
- Environment: System lists all workflow steps; version 1.0.1 and macOS 26.7.3 stay (bulk) — Matches the wider scope (from issue)
- Reproducibility: Reproduces every time (bulk) — Every relaunch fails the same way (from issue)
- Rollout flag: flag: no — Bug fix, revert is enough (from issue)

## Questions

- Do design, document, verify, and the step recorders also miss the worktree after a rename today? Settle it by trying the steps. — owner: /yaawn-grill-design (from issue)

## Decisions

- Rollout strategy: ship directly — flag: no, bug fix, revert is enough (from issue)
- Seam exploration: n/a — ship directly uses no flag
- Shared name: branch `yaawn/<n>-<slug>` and folder `yaawn-<n>-<slug>` share one name fixed at creation; never rename after creation; old slugless `yaawn/<n>` branches are not looked up — settled by yaawn-0001-issue-worktrees-live-inside-the-project.adr.md (from ADR)
- Step push: green steps commit and push the issue branch; the push never acts on the main copy or default branch — settled by yaawn-0002-green-steps-push-the-issue-branch-automatically.adr.md (from ADR)
- Taking in main: an existing issue worktree takes in main by merge, never rebase — settled by yaawn-0003-issue-branches-take-in-main-by-merge.adr.md (from ADR)

## Decisions

- Identity: every step finds the issue's branch by issue number — any `yaawn/<n>-*` branch (`prototype/yaawn-<n>-*` for a prototype): local checkout, then local branch, then remote branch; the title-derived name is used only when none exists — no stored state that can drift
- Two matches: count distinct branch names across local checkouts, local branches, and remote branches; the same name locally and on the remote is one match; two distinct names stop the step and name both — nothing is guessed

## Facts: Domain

Paths relative to `packages/workflow/agents/`.
- **Root cause of #201 (confirmed):** lane child `skills/yaawn-implement/scripts/overnight.ts:60` `runLaneCommand` calls `runsInOwnWorktree(parent, title, labels)` (title-derived via `worktreePath`, `lib/yaawn-worktrees.ts:108,170`) and throws `lane #<n> must run in its worktree <new-title path>` (:62). The orchestrator spawned it in the OLD checkout (`parallel.ts:744` `newLaneRun` → `lanes.ts:140` `laneWorktreeAndBranch`, prefix-aware), so path ≠ toplevel → exit 1 before any stage marker. ~7 s = lane-start update (`parallel.ts:717` `bringMainIn`) + npx tsx + `fetchIssue` gh call.
- Why "unknown": `main().catch` (overnight.ts:171) writes the message to stderr → kept only in `run.tail` (`parallel.ts:302` `keepTail`). `finishLane` (parallel.ts:574) → `lane-results.ts:106` `failedLaneResult` omits `run.tail`; `failedLaneCause`/`failureNote` (:140,:152) map `lane-ended` at `laneStartedLabel` to cause `unknown` and `failure-causes.ts:143` "the lane ended without a result before its first stage — relaunch the lane". `run.tail` is shown only for stopped lanes (`parallel.ts:356` `failureLines`).
- #201 artifacts: `main/.yaawn/metrics/runs/yaawn-201.jsonl` 09:20:01 implement failed, cause unknown, no stage, worktree `…/yaawn-201-use-the-whole-yaawn-workflow-on-native-w`, branch `yaawn/201-…-native-w` (orchestrator resolved the old checkout). 09:59 done run: worktree dir moved by hand to `…-on-windows` but branch still `yaawn/201-…-native-w` — only the path check mattered. Today: local branch `yaawn/201-…-on-windows`, remote `origin/yaawn/201-…-native-w`.
- **Title-derived call sites:** overnight.ts:60,62 (`runsInOwnWorktree`, `worktreePath` — only callers); `yaawn-worktrees.ts:151-159` fallback of `laneWorktreeAndBranch` (`worktreePathFor` + `branchName`) when no checkout exists; `yaawn-porcelain.ts:128` exact `branchName` tried first in `issueEntryFromPorcelain`. `laneWorktreePath` (:123) has no non-test caller.
- **Existing-checkout call sites:** refine/design/document/implement step-usage finish → `step-usage.ts:793` `ensureIssueWorktree` → `issue-worktree.ts:69` `laneWorktreeAndBranch`+`ensureWorktree` (design/document `--update` and the lane-start/pre-launch update `lane-update.ts:31` run the same script). Overnight: preflight `preflight.ts:154,175` + `leftover-sessions.ts:41` + `parallel.ts:744,709` via `laneWorktreeAndBranchFor`. Verify: `verify.ts:211` `worktreeCheckPasses` → `lib/yaawn-worktree-check.ts:101` `issueWorktreeFromPorcelain`; verify step-usage `step-usage.ts:794` `anyIssueWorktreeFromPorcelain` (never creates). Document plan lookup `save-plan.ts:132` `anyIssueWorktreeFromPorcelain`, `:170-174` own `issueBranchPattern` (:60). Removal `lib/yaawn-worktree-removal.ts:54` `isIssueBranch` (prefix), step-push `lib/yaawn-step-push.ts:126` `isIssueBranch` (prefix); metrics-commit/lane-metric take the worktree from callers. state-label, main-copy-sync: no worktree naming.
- **Remote/local-branch lookup (Q3):** only `lib/yaawn-start-point.ts` `readStartPointFacts` — `show-ref refs/heads/<branch>` (:77) and `ls-remote --exit-code <remote> refs/heads/<branch>` (:122), for the EXACT branch handed in, which is title-derived when no checkout exists. No `for-each-ref`/prefix ls-remote anywhere → an unchecked-out local `yaawn/<n>-<old>` or `origin/yaawn/<n>-<old>` is missed; `ensureWorktree` creates a fresh `yaawn/<n>-<new>` from HEAD (`worktreeAddArgs` 'head'), leaving earlier work behind.
- **Two matches (Q4):** first-wins, never an error: `issueEntryFromPorcelain` (exact, else first prefix in porcelain order), `anyIssueWorktreeFromPorcelain` (first `yaawn/<n>-`|`prototype/yaawn-<n>-`, else slugless `yaawn/<n>`). A new-title checkout beside the old one silently wins as "exact". Only `save-plan.ts` `resolvePlanDir`/`inferIssue` stop on several plan holders/issues.
- **Pre-flight (Q5):** `preflight.ts:263` `checkedLanes` → `launchFailures` (:235) → `laneFailures` (:166) = `targetFailures` + `worktreeFailures` (:153, only "exists but is not a git worktree"); any failure prints `FAIL <msg>` (`lane-output.ts:13` `printFailures`) and blocks the WHOLE launch (returns null). Per-issue skip exists only for (a) blocked issues: `resolveLanes` drops them, `lane-output.ts:18` `blockedLine` `#<n> — blocked by open #<m> (picked up once #<m> closes)`; (b) `parallel.ts:680` `updateBeforeLaunch` → `notLaunchedLine` (:650) `#<n> not launched — <why>`, printed by `runMany` (:790) before `printWalkAwayBanner` (:795) and again at the end (:805). No pre-flight check mirrors the lane child's own-worktree check.
- **Bounded contexts (Q6):** owner = `lib/yaawn-worktrees.ts` (public: `laneWorktreeAndBranch`, `ensureWorktree`, `worktreePath`, `runsInOwnWorktree`, `listPorcelain`), over `lib/yaawn-porcelain.ts` (parsing) + `lib/yaawn-worktree-names.ts` (naming) + `lib/yaawn-start-point.ts`. Reaching into porcelain directly: `skills/yaawn-document/scripts/save-plan.ts:30-33` (+ duplicate `issueBranchPattern`), `skills/yaawn-implement/scripts/step-usage.ts:63,794`, `lib/yaawn-worktree-check.ts:6,101`; own branch-prefix copies in `yaawn-step-push.ts:126` and `yaawn-worktree-removal.ts:54`. Must change: overnight.ts lane check, `laneWorktreeAndBranch` fallback + `ensureWorktree`/start-point (prefix local+remote lookup, ambiguity error), preflight (new skip line), verify/document/step-usage lookups (ambiguity).
- `ensureWorktree` (yaawn-worktrees.ts:183) and `worktreeFailures` (preflight.ts:155) compare `registeredWorktrees()` by raw string, not `samePath`.

<!-- end Domain -->

## Decisions

- Domain exploration: done — brief above
- Open question 1 (do design, document, verify, and the step recorders also miss the worktree after a rename?): answered by code reading — with a local checkout they find it (prefix match, but first-match-wins and an exact new-title checkout silently wins); without a local checkout they miss an old local or remote branch and start a fresh `yaawn/<n>-<new>` from HEAD (`yaawn-start-point.ts` looks up only the exact title-derived name); only the overnight lane child fails hard (`overnight.ts:60` title-derived `runsInOwnWorktree`). Tests in the plan prove each step after a rename
- Domain boundaries: one public number-based resolver in `lib/yaawn-worktrees.ts` (owner: worktree domain); issue-worktree.ts (refine/design/document/lane start), the lane child check, pre-flight, verify's worktree check (`lib/yaawn-worktree-check.ts`), `save-plan.ts`, and `step-usage.ts` all call it instead of reading porcelain with their own rules; the branch-prefix checks in `yaawn-step-push.ts` and `yaawn-worktree-removal.ts` stay — they classify a branch, not look one up
- Remote lookup: one unattended, time-bounded `git ls-remote <remote> refs/heads/<prefix>*` per resolve, against the main copy's upstream remote as `yaawn-start-point.ts` picks it today; unreachable remote stops the step with the reason, as the start-point lookup does today; no upstream remote → remote part is empty, as today — authoritative, and remote-tracking refs are never pruned so they would cause false two-match stops
- Early lane death reason: out of scope — a lane that dies before its first stage still reports the generic text; recorded as an open question for the product owner to file a separate issue — keeps this bug to the rename; adding it changes acceptance criteria owned by /yaawn-refine

## Questions

- Should a separate issue make a lane that dies before its first stage name its reason in the result and metrics (today the child's stderr goes only to `run.tail` and is dropped by `failedLaneResult`, so the cause is `unknown`)? — owner: product owner
- Verify without a local checkout: when the resolver finds the issue's branch only locally or on the remote, verify opens the worktree from it (under the branch's name) and verifies there instead of warning and verifying the main copy; with no branch at all, today's main-copy fallback stays — follows the settled "Missing local worktree" decision, which names verify
- Security (A05/A01): only branches named exactly `<prefix><slug>` with a slug of `[a-z0-9-]+` (the names `branchName` builds) count as issue branches; every ref name read from `ls-remote` or `for-each-ref` passes `assertBranchName` and goes to git as an argv element, never through a shell; the folder for a found branch is derived from that validated name, so a remote ref can never put `/` or `..` into a path
- Lane child check: `overnight.ts` `runLaneCommand` calls the same number-based resolver as the orchestrator and requires its toplevel to be the one resolved checkout; `runsInOwnWorktree`/`worktreePath` (title-derived) go away with their last caller — both sides share one rule, and the guard against running in the main copy or a wrong folder stays
- Pre-flight skip: every resolver failure that belongs to one issue — two branches, a stale or missing checkout folder, a found branch whose folder is taken, and today's whole-launch "exists but is not a git worktree" — skips only that issue with `#<n> not launched — <reason>; <what to do>` (the `notLaunchedLine` format) before the walk-away banner, and the other issues launch; project-wide failures (remote unreachable, no bare layout) still block the whole launch with `FAIL`
- Nodding-along check: user confirmed every round 1–2 decision holds
- Open grill: frontier empty; focused grill over the design checklist follows
- Scope: every design part traces to the issue's expected behavior; nothing beyond it — the early-death reason is a follow-up question
- Approach: number-based lookup over a stored branch name or exact-title-first — no state to drift, and the settled two-match stop rules out exact-first; reuses `laneWorktreeAndBranch`, `ensureWorktree`, `resolveStartPoint`, `notLaunchedLine`, and verify's stale/locked messages
- Interfaces: `laneWorktreeAndBranch` becomes the resolver with a discriminated result (existing checkout / branch to open / none → title-derived / ambiguous / fail); `ensureWorktree` and `resolveStartPoint` are reused for the found branch name; dead `worktreePath`, `runsInOwnWorktree`, `laneWorktreePath`, and save-plan's own `issueBranchPattern` are removed; all callers are internal and change in the same pull request (bulk)
- Stale checkout: a matching checkout whose folder is missing or prunable stops with "restore it or run `git worktree prune`" (verify's existing message); never auto-prune (bulk)
- Folder taken: a found branch whose derived folder exists but is not its worktree stops, naming the folder and saying to move it away (bulk)
- Two-match message: `FAIL #<n> has more than one branch — <branch> (worktree <path> | on <remote> only), …; keep one, then rerun` (bulk)
- Recorder ambiguity: with two branches, step-usage prints one `step-usage:` line naming them, records, commits, and pushes nothing, and never blocks — the recorder rule "never blocks the step" (bulk)
- Number-only callers: callers that know only the number search both `yaawn/<n>-` and `prototype/yaawn-<n>-`; a hit on each is two matches (bulk)
- Slugless branch: `yaawn/<n>` matches only as the title-derived name when the caller passes the title, never by number alone — ADR git-0001 (bulk)
- Pre-flight remote listing: one `ls-remote` per launch for all issues' prefixes, not one per issue (bulk)
- Locked checkout: each caller keeps its existing locked handling (verify fails with its unlock message) (bulk)
- Migration: n/a — no data or layout change; already-stuck issues are fixed by hand (from issue)
- Verification: unit tests on the resolver against the temp bare-repo fixture (`lib/yaawn-bare-layout.fixture.ts`): renamed issue with a local checkout, a local branch only, a remote branch only, the same name locally and remotely (one match), two distinct names (stop), prototype prefix, a non-slug branch ignored, unreachable remote; `issue-worktree.ts` test opening the old branch after a rename; `overnight.ts` lane check passes in the old checkout after a rename; `preflight`/`parallel` test that a two-branch issue prints the not-launched line before the banner while another issue launches; verify worktree check, save-plan, and step-usage tests for a renamed issue and for two branches
- Security (A10): every resolver failure fails closed with a reason and the fix to apply; the lookup never guesses, never auto-prunes, and never deletes a branch or folder
- Plan review: ADR git-0002 (step push) and git-0003 (merge main) get their own Design Decisions rows — the resolved branch keeps its old name for the push and the merge — self-check: every (from ADR) decision is reflected
- Plan review: the remote listing uses `gitLsRemoteUnattended` (`lib/yaawn-git.ts`) and `upstreamRemote()` (`lib/yaawn-start-point.ts`), both existing; the resolver's result kinds are named `checkout`, `open`, `none`, `ambiguous`, `fail`; resolver tests go in a new `lib/yaawn-worktrees.test.ts`; `lib/yaawn-bare-layout.fixture.ts` joins Files to Change, as remote-only and two-branch cases may need it extended — self-check: every path and symbol in the plan appears in the log

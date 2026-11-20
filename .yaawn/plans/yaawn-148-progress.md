# Progress: #148 — Issue branches carry the same name as their worktree and pull request

## Steps

- [x] Step 1 — `branchName()` returns `yaawn/<n>-<slug>` for non-prototypes (fallback `yaawn/<n>` on empty slug); names tests updated
  - red confirmed: yaawn-worktree-names.test.ts#branchName names the issue branch yaawn/<n>-<slug> (+3 siblings) failed with Received "yaawn/25" — branchName still returned the slugless name and did not validate the issue number
  - security (A05): slug reuses `titleSlug` (only `[a-z0-9-]`, no `..`/`/`/leading dash in the ref); non-prototype path now calls `assertIssueNumber` too, so `yaawn/NaN`/`yaawn/0` refs are rejected
  - callers that pass no title (e.g. `branchName(issue)`) still get the slugless `yaawn/<n>` — later steps (lookup, cleanup, PR, tests) adapt them; tests were not re-run per the red-first-only rule
- [x] Step 2 — lookup matches exact `yaawn/<n>-<slug>` first, then any `yaawn/<n>-*` (or `prototype/yaawn-<n>-*` for prototypes); number-only lookup matches either prefix; porcelain tests updated
  - red confirmed: yaawn-porcelain.test.ts#finds a non-prototype issue's worktree on a branch from an earlier title (+ renamed non-prototype, number-only `yaawn/<n>-*`, old-style slugless) failed with null / old-style match — lookup had no `yaawn/<n>-*` prefix fallback and still matched `yaawn/<n>`
  - added `issueBranchPrefix(issue)` (`yaawn/<n>-`, validates via `assertIssueNumber`) to `yaawn-worktree-names.ts` beside `prototypeBranchPrefix`; the trailing dash pins the number (`yaawn/2-` never matches `yaawn/25-*`) — A05/A01 lookup-confusion mitigation
  - shared private `issueEntryFromPorcelain` does exact-then-prefix (two passes, so an exact match wins over an earlier prefix match regardless of porcelain order)
  - per plan Q2/DD6, the old-style slugless `yaawn/<n>` is no longer matched by prefix/number-only lookup; it is matched only as the exact name when the title has no slug (empty-slug fallback of `branchName`)
- [x] Step 3 — cleanup reads the worktree's actual checked-out branch from porcelain (`checkedOutBranch`) into `RemovalFacts.branch`; `classifyRemoval`/`removeIssueWorktree` use it instead of `branchName(issue)`; removal + verify tests updated
  - red confirmed: yaawn-worktree-removal.test.ts#offers the branch the worktree has checked out, even from an earlier title (+ no-branch, foreign-branch, checkedOutBranch, removeIssueWorktree target-branch tests) failed with Received branch "yaawn/25" / removable / null — removal still computed `branchName(issue)` and never read the checked-out branch
  - `removeIssueWorktree` now takes the full `RemovableWorktree` (path, branch, mainCopy); verify.ts needed no code change — `remover.remove(issue, worktree)` already passes the eligibility's `RemovableWorktree`
  - security (A01/A05/A10): both `classifyRemoval` and `removeIssueWorktree` fail closed unless the branch is the issue's own (`yaawn/<n>` old-style, `yaawn/<n>-*`, or `prototype/yaawn-<n>-*`) — never `git branch -d` a foreign/`main` branch; a detached worktree (null branch) stays
  - `readRemovalFacts` still calls `checkWorktree(issue)` without labels/title (unchanged): exact `yaawn/<n>` then `yaawn/<n>-*` prefix, so both old-style and slugged worktrees resolve
  - verify.test.ts: `branch` const, `currentBranch` mock and outcome line now use `yaawn/80-verify-executed-plan-works-from-any-worktree`; the real-git outcome test reads `branch` via `checkedOutBranch(worktree)`
  - also updated the stale `ownWorktree` comment in `yaawn-worktree-check.ts` to `yaawn/<issue>-*`
- [x] Step 4 — `pullRequestTitle` delegates to `branchName(issue, [], title)`, so the PR title and its source branch share one name (output unchanged); pull-request tests updated to the slugged branch
  - red confirmed: pull-request.test.ts#refuses an issue number that is not a positive integer failed with "expected [Function] to throw an error" — pullRequestTitle built its own name and never validated the issue number
  - security (A05): delegation adds `assertIssueNumber` to the PR title path (no `yaawn/0-…` titles); the title stays `[a-z0-9-]` via `titleSlug` and reaches `gh` as an argv element, never a shell string
  - no labels are passed: prototypes never open a PR (DD7), so the title is always the `yaawn/<n>-<slug>` form; `titleSlug` import dropped from pull-request.ts
  - createPullRequest/defaultBranchFailure fixtures now use `yaawn/25-verify-executed-plan-works`; `recordPullRequestOutcome` fixtures (`branch: "yaawn/25"`) left as-is — branch there is opaque log data
- [x] Step 5 — remaining hard-coded `yaawn/<n>` test fixtures now use slugged `yaawn/<n>-<slug>` branches (save-plan, settings, parallel, start-point, metrics, metrics-commit, target-run, run-metrics-report, run-metrics harness, metrics/index, metrics/outcomes)
  - fixture-only step, no new behaviour test → no `red confirmed:` line; tests not run per the red-first-only rule
  - slugs match each file's worktree folder where one exists (`yaawn/55-save-plan`, `yaawn/7-other-issue`, `yaawn/25-move-worktree-creation-inside-project`, `yaawn/115-worktree`, `yaawn/106-slug`); settings.test folder renamed to `yaawn-100-pull-request-setting` beside `yaawn/100-pull-request-setting` — save-plan/settings porcelain fixtures needed this since Step 2's number-only lookup no longer matches slugless `yaawn/<n>`
  - start-point.test: branch factored into `const ownBranch` to keep lines short; parallel.test lane branch is `yaawn/${issue}-issue-${issue}` (title `Issue <n>`)
  - `payload.test.ts` had no branch expectation (its only `yaawn/` hit is the `.yaawn/` payload path) — left unchanged; outcomes.test `pr list --head` mock keys renamed together with the branch so gh lookups still match
  - security: test-data only, no production code; metrics.test newline-injection fixture kept (now `yaawn/106-slug\n- injected`)
- [x] Step 6 — ran `npm run sync:self`; `.yaawn/` now mirrors the 17 payload files edited in Steps 1–5 (`findDrift` reports 0 drift)
  - pre-sync `findDrift` listed only this issue's 17 edited files, so the sync overwrote no unrelated `.yaawn/` work; team state (adr/, plans/, …) is protected by the script's `TEAM_STATE` guard
  - no new test → no `red confirmed:` line; `sync-self.test.ts` left to the verify stage per the red-first-only rule
  - Step 7 edits `packages/workflow/agents/yaawn-worktrees.md` and the SKILL.md files — it must re-run `npm run sync:self` afterwards, or the dual copy drifts again
  - security (A08): copy-only step; integrity of the dual copy confirmed byte-for-byte by `findDrift`
- [x] Step 7 — docs describe one shared name `yaawn/<n>-<slug>` / `yaawn-<n>-<slug>`: yaawn-worktrees.md, the five pipeline SKILL.md files, glossary "Issue worktree", ADR git/yaawn-0001 updated in place (date 2026-11-20, accepted); re-ran `npm run sync:self`, dual copies `cmp`-identical
  - docs-only step, no new test → no `red confirmed:` line; security lens: no code, no risk
  - yaawn-worktrees.md gained a "One shared name" bullet (dash vs slash, fixed at creation, exact-then-`yaawn/<issue>-` prefix lookup, old-style slugless branches no longer looked up but still cleaned up) and an empty-slug fallback note; migration step 6 tells old-style branches to be finished by hand
  - verify SKILL.md removal prompt now uses `<branch>` (the checked-out branch verify.ts prints), not a computed `yaawn/<issue>`; document SKILL.md lookup reads `yaawn/<issue>-*`
  - glossary/ADR are team state (`.yaawn/` only); `packages/workflow/yaawn/yaawn-project-glossary.md` is the install template without this entry — left unchanged
- [x] Step 8 — final verification gate: every AC-1..AC-4 is mapped (AC-1..3 to tests, AC-4 manual); all 12 mapped test names exist; dual copy `cmp`-identical for all 23 edited payload files; `npm test` deferred to the run's verify stage
  - no new test → no `red confirmed:` line; per the session's red-first-only rule this session ran no tests — the verify stage runs the full `npm test` (incl. `sync-self.test.ts`) with no time limit
  - remaining slugless `yaawn/<n>` literals are intentional: old-style branch (removal.test), empty-slug fallback (`branchName(25)`, `pullRequestTitle(25, "✨")`), absent branch (`yaawn/99`), and opaque `recordPullRequestOutcome` log data (pull-request.test)
  - security lens: verification-only step, no code changed
- [x] Fix 1 — New branch names break document issue inference — `issueBranchPattern` in save-plan.ts (both copies) now accepts `yaawn/<n>` and `yaawn/<n>-<slug>` (`(?:-.+)?`, anchored, linear — no ReDoS); slugged fixtures kept
- [x] Fix 2 — Number-only lookup rejects newly created empty-slug branches — `anyIssueWorktreeFromPorcelain` prefers `yaawn/<n>-*`/prototype prefixes, then the exact `branchName(issue)` fallback (exact equality, issue validated by `assertIssueNumber`); old "does not match slugless" test replaced by fallback/preference/longer-number tests; yaawn-worktrees.md notes the fallback is indistinguishable from an old-style branch; all mirrored to `.yaawn/`
- [x] Fix 3 — PR-title assertion derives its expected result from the implementation — "shares one name" test (AC-2 mapping kept) now checks both `pullRequestTitle` and `branchName` against the literal `yaawn/25-verify-executed-plan-works`; mirrored to `.yaawn/`
- [x] Fix 4 — Exact-match tests duplicate the same porcelain fixture — one module-level `renamedWorktree` + `porcelainWithRenamedCheckout` fixture now shared by both exact-match precedence tests (names/expectations unchanged); mirrored to `.yaawn/lib/yaawn-porcelain.test.ts` (`cmp`-identical); test-only, no security impact
- [x] Fix 5 — Verification documentation overstates PR-title equality after renames — verify SKILL.md and the `pullRequestTitle` comment now say the PR title comes from the issue's current title and may differ from the branch/worktree, which keep their creation-time name; wording only, PR-title behavior unchanged; mirrored to `.yaawn/` (`cmp`-identical)

## AC → tests

- AC-1 ← packages/workflow/agents/lib/yaawn-worktree-names.test.ts#branchName names the issue branch yaawn/<n>-<slug>; #branchName shares the worktree folder's name, with a slash instead of the first dash
- AC-2 ← packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts#shares one name with the issue's source branch; #opens the pull request from the slugged source branch, titled with the same name and assigned to the current GitHub user; #names the pull request yaawn/<issue>-<slug>
- AC-3 ← packages/workflow/agents/lib/yaawn-porcelain.test.ts#finds a non-prototype issue's worktree on a branch from an earlier title; #returns the actual branch for a renamed non-prototype issue; #finds an issue's worktree and a prototype's without knowing its labels; packages/workflow/agents/lib/yaawn-worktree-removal.test.ts#offers the branch the worktree has checked out, even from an earlier title; #offers an old-style worktree on its slugless branch; #deletes the branch the worktree has checked out, not a computed name; #checkedOutBranch reads the branch the worktree actually has checked out

## Manual checks (for the human, after the run)

- AC-4: read `.yaawn/yaawn-worktrees.md`, the five pipeline SKILL.md files, the "Issue worktree" glossary entry, and ADR `.yaawn/adr/git/yaawn-0001` — each describes the single shared scheme branch `yaawn/<n>-<slug>` / folder `yaawn-<n>-<slug>`
- manual ui test — does not apply: #148 changes branch naming, lookup, and docs; no UI changed. Confirm no UI is affected.

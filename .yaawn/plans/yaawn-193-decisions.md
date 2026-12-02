# Decisions: #193 — Refactor: clear all open CRITICAL/MAJOR SonarCloud findings

## Decisions

- Scope: All 27 open CRITICAL+MAJOR findings, one sprint, one issue — 9 sort findings share one fix pattern; the complexity findings are related refactors (from issue)
- Goal: Clean quality report at critical/major — The maintainer benefits: less triage noise, safer changes to the workflow code (from issue)
- Why now: Scan noise buries new findings — Every scan re-reports the same findings; the maintainer pays the cost (from issue)
- Done means: Zero open CRITICAL/MAJOR on SonarCloud + green suite + tests define behavior — Verifiable on the SonarCloud project page and CI without reading any code (from issue)
- Value type: Future — Pays down quality debt so every scan stays a trustworthy signal and future changes land safely (from issue)
- Loop finding: Investigate within this refactor — Re-route to a bug report if the fix changes behavior (from issue)
- Fix vs triage: Fix all findings in code — No SonarCloud accepts, false positives, or exclusions (from issue)
- Copy rule: Source-of-truth payload only; never the generated copy — Accepted ADR yaawn-0001; the generated copy is never linted or edited (from issue)
- Rollout flag: flag: no — Pure refactor; existing tests pin behavior; nothing to roll back (from issue)

## Questions

- Does fixing the loop whose stop condition does not match its incrementer change runtime behavior (verify against the existing tests)? — owner: /yaawn-grill-design (from issue)
- One shared locale-compare comparator helper for all sort call sites, or a comparator per call site? — owner: /yaawn-grill-design (from issue)
- How to cut cognitive complexity in the five flagged functions — extract helpers or early returns? — owner: /yaawn-grill-design (from issue)
- How to restructure the website's inline script (extract to an external file vs fix inline)? — owner: /yaawn-grill-design (from issue)
## Facts: Domain
- Layout: repo root has index.html (website, 4052 lines) + scripts/ (sync-self.mjs, run by plain node, syncs packages/workflow/agents payload into .yaawn/); packages/workflow is one npm package (@yaawn/workflow) with agents/ (payload: lib/ + skills/*/scripts/), cli/ (src/ + own tsconfig, rootDir=src, ships as dist/), yaawn/, config/, github/.
- S2871 sort-without-comparator (9): all are `.sort()` on string arrays of git paths / flags / keys / labels — sync-self.mjs:110 (drift list), agents/lib/yaawn-main-merge.ts:613 (changed-file list), implement scripts issue-worktree.ts:110 (CLI flags), repair-guard.ts:454+612 (changed index/tree paths), unguarded-files.ts:278+282 (putBack/notPutBack lists), cli strict-json.ts:124 (Object.keys) and metrics/aggregates.ts:159 (value-class labels). cli/src/metrics/failures.ts already uses inline `a.x.localeCompare(b.x)` comparators — precedent for per-callsite comparators.
- S1994 projects.ts:178 (findProjectsLine): `for (let index = 0; lineStart < content.length; index++)` — condition reads lineStart/content.length, incrementer bumps index, but the body ends with `lineStart = next`, so the loop does terminate when lineStart reaches content.length; the mismatch is cosmetic (index is only used for fence-position checks), fix is restructuring (e.g. while loop), no behavior change expected — tests pin it.
- S3776 complexity (5): repair-loop.ts:114 runRepairLoop (budget loop), sessions.ts:257 runSession (retry loop with CauseWaiter), step-usage.ts:421 vibeSessionDirs (BFS over session dirs), yaawn-verify/scripts/verify.ts:834 main() (11-way command dispatch), cli sync/projects.ts:278 unquoteDouble (escape-decoding loop).
- S7059 sessions.ts:347: SessionTimeout constructor fires `void waitUnlessAborted(timeoutMs, ...)` which calls this.expire() on timeout — an async timer kicked off in the constructor; fix = explicit start()/factory, disarm()/stopped() already exist.
- S7727 function-ref-to-map/reduce (8): named helpers passed bare — yaawn-review-perspectives.ts:86 (checkedEntry), yaawn-tokens.ts:48 (addTokens), review-report.ts:326 (parsePartFinding), cli metrics issue-details.ts:399 (addSplits), issue-picker.ts:112 (sessionSplit), perspectives.ts:134 (sessionSplit), report.ts:393+416 (sessionSplit / agentSplit).
- index.html: single inline <script> at 3482–4050, no external .js loaded (only styles.css); CSP meta allows script-src 'self' 'unsafe-inline', so extraction to an external .js is CSP-legal. Script = reveal-on-scroll, copy chips, flow modal, scroll-spy nav, owl mascot blink/flap/react animations. S2004 at ~3921 = scheduleBlink/scheduleFlap nested >5 deep (IIFE→forEach→addEventListener→setTimeout→setTimeout…); S7761 = getAttribute("data-copy")/getAttribute("data-flow") etc. → .dataset.
- Shared sort helper: NOT one place. agents skills scripts already import agents/lib via relative paths (one helper there covers agents), but cli production code never imports agents/ (comment in cli/src/metrics/failure-causes.test.ts; cli tsconfig rootDir=src, include src only, published dist is self-contained) — cli needs its own copy in cli/src; scripts/sync-self.mjs is standalone root ESM — inline comparator. So max 2 shared helpers (agents/lib + cli/src) + 1 inline.
- Cross-domain access: website reads no repo data at runtime (static); only scripts/sync-self.mjs crosses domains (agents payload → .yaawn/), and its finding is a read-only drift sort; cli ↔ agents touch only in tests.
- .yaawn/ check: all 27 findings are in index.html, scripts/sync-self.mjs, packages/workflow/{agents,cli} — none under .yaawn/ (tsconfig and vitest both exclude .yaawn/**; the generated copies like .yaawn/skills/yaawn-implement/scripts/sessions.ts exist but are not flagged and must not be edited per ADR yaawn-0001).
<!-- end Domain -->
## Decisions
- Rollout strategy: ship directly (no flag) — recorded Rollout flag row is `flag: no`: pure refactor, existing tests pin behavior, nothing to roll back (from issue)
- Seam exploration: n/a — ship directly uses no flag
- Copy rule: edit the payload only in `packages/workflow/agents/`; never the generated `.yaawn/` copy — all 27 findings confirmed outside `.yaawn/` — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
- Website: no concept changes in this refactor; `index.html` is touched only for its flagged inline-script findings, no website doc sync needed — settled by yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md (from ADR)
## Decisions
- Loop finding (S1994, projects.ts:178): restructure to a while loop on lineStart — SonarCloud rule S1994's compliant solution is to test the counter that is incremented; the mismatch is cosmetic (body advances lineStart, loop terminates), no behavior change, existing tests pin it — answer to issue question 1: the fix does not change runtime behavior
- Sort findings (S2871 x9): per-domain comparator helper + one inline — one `compareStrings` helper in `packages/workflow/agents/lib/` covering the 6 agents-side sites (yaawn-main-merge, issue-worktree, repair-guard x2, unguarded-files x2), one copy in `packages/workflow/cli/src/` covering strict-json.ts and metrics/aggregates.ts, inline `(a, b) => a.localeCompare(b)` in `scripts/sync-self.mjs` (standalone root ESM) — no single shared home exists (cli cannot import agents/) — answer to issue question 2
- Cognitive complexity (S3776 x5): extract named helpers per branch group in each of the five functions (repair-loop.ts:114, sessions.ts:257, step-usage.ts:421, verify.ts:834, projects.ts:278) — answer to issue question 3
- Website inline script: fix inline — flatten the >5-deep nesting (S2004) into named functions and switch getAttribute("data-...") to .dataset (S7761 x2) inside the existing inline <script>; no extraction, CSP meta untouched — answer to issue question 4
- Domain boundaries: confirmed — website = index.html, root script = scripts/sync-self.mjs, agent payload = packages/workflow/agents/** (source of truth), CLI = packages/workflow/cli/**; no cross-domain imports in the fixes
- Scope: all 27 findings fixed in code — no accepts, no exclusions (from issue)
- Data flow and interfaces: no interface or signature changes; all fixes are internal to the flagged functions/files
- Rollout migration: n/a — pure refactor, no data migration
- Verification: SonarCloud re-scan via the connected MCP must show zero open CRITICAL/MAJOR on markusfalk_yaawn, plus the existing suite (npm test, lint, build) green unchanged — existing tests define behavior; no new tests unless the loop fix needs one
- Security (A02/A05): website fix stays inline with CSP meta unchanged; `.dataset` reads are equivalent to `getAttribute("data-...")`; no new injection surface introduced by any fix
## Decisions
- S7059 (sessions.ts:347 SessionTimeout): move the async timer kickoff out of the constructor into an explicit `start()` the caller invokes after construction; disarm()/stopped() unchanged
- S7727 (8 sites): wrap the function reference in an arrow at each call site (`(x) => addSplits(x)` etc.) — no helper signature changes, behavior identical
- Grill frontier empty: all issue questions answered, domain boundaries confirmed, rollout ship directly, checklist branches (scope, approach, interfaces, failure, migration, verification) logged
## Decisions
- Sort helper locations (concrete): new `packages/workflow/agents/lib/yaawn-sort.ts` exporting `compareStrings` (`(a, b) => a.localeCompare(b)`), imported by the 6 agents-side sites; new `packages/workflow/cli/src/compare-strings.ts` with the same export for the 2 cli sites (existing cli compareNames uses ordinal `<`, not localeCompare, so it does not satisfy S2871; failures.ts:72/194 is the localeCompare precedent); inline comparator in `scripts/sync-self.mjs:110`
## Decisions
- Plan review (step 4) passed: self-check against this log clean; one correction applied — every path in the `### LLM Plan` steps now written as a full repo-relative path matching `### Files to Change`; seam caller check skipped (rollout is ship directly, not branch by abstraction)

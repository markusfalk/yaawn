# Decisions: #163 — Start every workflow step from the latest main branch

## Decisions

- Persona: Developer — The role that runs the workflow and felt the pain; the Product Owner benefits along the way (from issue)
- Goal: Every workflow step (refine, design, document, implement, verify) starts from the latest shared main branch without a manual pull — "Plan steps" meant the five workflow steps (from issue)
- Benefit: Plans and new issue worktrees are never built on old code — Evidenced by plans built on old code and worktrees branched from an old main (from issue)
- Solution: The step brings the main copy up to date automatically at its start, before any other work — A warning would still rely on the Developer remembering (from issue)
- Scope: Main copy only; an existing issue worktree is not brought up to date — Keeps the story small; updating a worktree is its own story (from issue)
- Unsafe update: Behind with uncommitted changes, diverged, no shared branch, or unreachable remote stops the step before any work with the main copy unchanged and says what to fix — Matches the parallel /yaawn-implement launch; nothing runs on stale code (from issue)
- Off branch: A main copy on a branch other than the default stops the step and asks to switch back — A worktree never branches from the wrong base (from issue)
- Concurrent steps: A step started while another step updates the main copy waits, then goes on — No manual restart needed (from issue)
- Feedback: Silent whenever the update succeeds or nothing is to pull; only a stop explains itself — Users are not interested in yaawn's inner workings (from issue)
- Value type: Customer — Makes yaawn less error-prone for the Developers who use it (from issue)
- Rollout flag: flag: no — Small and fails closed — it only adds a safe update at the start of each step, and any unsafe case stops the step without changing anything (from issue)
- Rollout strategy: ship directly — Rollout flag is `flag: no`: small and fails closed; any unsafe case stops the step without changing anything

## Questions

- Should a step also bring an existing issue worktree up to date with the latest main? — owner: Product Owner (separate story) (from issue)
- How does the parallel /yaawn-implement launch, which already updates the main copy, avoid doing it twice? — owner: /yaawn-grill-design (from issue)
- How long does a waiting step wait for another step's update, and what happens if that update never finishes? — owner: /yaawn-grill-design (from issue)

## Decisions

- Main copy layout: the main copy to bring up to date is the checkout at `<project>/main` in the bare-repo layout; issue worktrees branch from its HEAD — settled by yaawn-0001-issue-worktrees-live-inside-the-project.adr.md (from ADR)
- Git writes: the workflow's automatic git acts never push the main copy or the default branch; the start-of-step update only fast-forwards the main copy from its upstream and never commits, pushes, or rebases it — settled by yaawn-0002-green-steps-push-the-issue-branch-automatically.adr.md (from ADR)
- Payload edits: every skill, script, and shared doc change is made in `packages/workflow/agents/` and copied with `npm run sync:self`; `npm test` fails while the copies differ — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)

## Facts: Domain

- Sync lib: packages/workflow/agents/lib/yaawn-main-copy-sync.ts. Exports: `parseAheadBehind(out)`, `classifyMainCopyState({ahead,behind})` -> MainCopyState `up-to-date|ahead|behind|diverged`, `commits(n)`, `describeMainCopyState(state)`, `hasUpstream()`, `fetchMainCopy(): Promise<MainCopyCheck>` (fetch+compare, never changes), `blockedUpdateReason(behind)`, `syncMainCopy(): Promise<MainCopySync>` = `{ok:true,state,updated:boolean} | {ok:false,reason}`.
- syncMainCopy detects: no upstream ("main copy's branch has no upstream — set one with `git branch --set-upstream-to`"), fetch failure ("could not fetch ... — remote unreachable: <redacted stderr>"), compare failure, diverged ("main copy has diverged (A ahead, B behind) — reconcile it by hand before launching"), behind+dirty ("main copy is N commits behind and uncommitted changes block the update — commit or stash them first"), ff failure. Ahead/up-to-date -> ok, updated:false. Fails closed.
- Gaps vs #163: NO off-default-branch check; messages say "launch"/"launching" (implement wording); runs git in process cwd (no `-C <mainCopy>`) — every step would need `process.chdir(mainCopy())` like skills/yaawn-implement/scripts/issue-worktree.ts `ensureIssueWorktree` does; fetch uses `gitAsync` (GIT_TERMINAL_PROMPT=0 only, no timeout/BatchMode) not `gitFetchUnattended` (lib/yaawn-git.ts, 120 s timeout, BatchMode ssh).
- Dirty check = `uncommittedChanges()` in lib/yaawn-worktrees.ts: `git status --short -- . :!.yaawn/plans` in cwd (plans ignored; step markers under .yaawn/metrics/step-markers are git-ignored).
- Main copy path: `mainCopy()` in lib/yaawn-worktrees.ts = `mainCopyFromPorcelain(listPorcelain(), defaultBranches())` (lib/yaawn-porcelain.ts): the checkout on a default branch (bare HEAD, then main/master), else `<root>/main`. So an off-branch main copy is found only via the `<root>/main` fallback; off-branch detection must compare its branch to `defaultBranches()`.
- Callers: skills/yaawn-implement/scripts/parallel.ts `runMany()` (line ~418) calls `syncMainCopy()` once after `readStageAgents()` + `checkedLanes()` (pre-flight) and before any lane worktree; on !ok prints FAIL and returns false. skills/yaawn-implement/scripts/preflight.ts uses `fetchMainCopy`/`describeMainCopyState`/`blockedUpdateReason` report-only (in `parallelChecks`); lib/yaawn-worktree-removal.ts imports `commits` only.
- No lock/mutex anywhere in lib/ or skill scripts (only git worktree "locked" parsing, "wx"/O_NOFOLLOW file writes). packages/workflow/package.json deps: only `@clack/prompts`; no proper-lockfile. Concurrency AC needs a new lock (e.g. mkdir/O_EXCL in main copy git-ignored dir or the bare repo's common dir).
- Step starts: yaawn-refine/design/document/verify SKILL.md each have "**First action — start the usage meter.**" `npx tsx .yaawn/skills/yaawn-implement/scripts/step-usage.ts start <step>` "Before Step 0 and any other work" (Step 0 = persona read). Refine also re-runs `start refine` on "Continue after a split" (SKILL.md ~line 119).
- yaawn-implement SKILL.md has NO step-usage start; Step 0 = Developer persona, then 1 `overnight.ts questions <args>`, 2 writes answers to the issue (gh issue edit), 3 `overnight.ts preflight` + `state-label.ts <t> back implement` + assign (changes issue), 4 `overnight.ts run` -> runMany -> syncMainCopy. So today the implement sync happens AFTER the issue is changed in steps 2-3.
- Single issue `/yaawn-implement <n>` also goes `overnight.ts run <n>` -> `runMany` (parallel.ts); `overnight.ts lane <n>` is the internal per-worktree command (no sync).
- yaawn-extract-learnings: no first action / no step-usage; Step 0 = PO persona, then validate `<issue>`. Prototype path otherwise uses the same refine/design/document/implement skills.
- step-usage.ts (skills/yaawn-implement/scripts/step-usage.ts): `recordedSteps` = refine, design, document, verify (no implement). `start` -> `startStep()` writes `<mainCopy>/.yaawn/metrics/step-markers/<agent>-<sessionId>-<step>.json` (O_NOFOLLOW). Main copy via `mainCopy()` in `liveContext()`. `runStepUsage` catches all errors, prints `step-usage: not recorded (...)` to stderr, never sets a non-zero exit — "never blocks", so it cannot carry a blocking sync without changing that contract.
- Tests: vitest 5.0.3; root package.json `test` = `vitest run packages/workflow/agents packages/workflow/cli packages/workflow/issue-templates scripts/sync-self`. Lib tests sit beside sources: lib/yaawn-main-copy-sync.test.ts (pure fns only: parseAheadBehind, classifyMainCopyState, describeMainCopyState, blockedUpdateReason; no syncMainCopy test). Real-git fixture: skills/yaawn-implement/scripts/temp-git.fixture.ts (`gitIn`, isolated repos; used by step-usage/parallel/metrics-commit/step-push tests). preflight.test.ts vi.mocks fetchMainCopy.
- Docs: packages/workflow/agents/yaawn-worktrees.md ("Main copy" bullet ~l.18, Workflow step 1 ~l.24) — no per-step main-copy sync text. yaawn-implement SKILL.md l.25 + l.131 describe launch sync/behind FAIL. No other yaawn-*.md mentions main copy sync or first actions.
- Website /index.html (repo root, not in payload): mentions main copy only in layout/pre-flight/worktrees cards (~l.938-941, 1850-1861); no per-step start behaviour or usage-meter text.
<!-- end Domain -->

## Decisions

- Hook point: a new `skills/yaawn-implement/scripts/main-copy-sync.ts` runs as each step skill's first action, before the usage meter; silent on success, prints `FAIL <reason>` and the skill stops; a stopped update records no usage line — keeps the meter's never-block contract and keeps git out of metrics code
- Concurrent wait: one lock file in the main copy's git folder (outside the working tree), created atomically with node's fs, holding the holder's pid and start time; every caller of the sync takes it, the parallel launch too; a waiter re-checks about every 0.5 s for up to 3 minutes; a lock whose holder process is gone or that is older than 3 minutes is taken over; after 3 minutes the step stops with "another step is still updating the main copy — try again" — payload scripts run dependency-free (packages/workflow depends only on @clack/prompts), so no npm lock package fits

## Decisions

- Website: the change alters a workflow concept (every step now starts from the latest main), so `index.html` joins the plan's Files to Change — settled by yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md (from ADR)
- Implement double sync: /yaawn-implement gets the same first-action sync (before its questions, issue writes, and label move); the launch keeps its own `syncMainCopy()` in parallel.ts `runMany()` — covers the time between skill start and launch and a hand-started `overnight.ts run`; the second sync is a quick no-op under the same lock (answers issue question 2)
- Domain ownership: lib/yaawn-main-copy-sync.ts owns the whole update for every caller (off-branch check, step-neutral stop reasons, bounded fetch, taking the lock); the lock lives in a new lib/yaawn-main-copy-lock.ts; the new skills/yaawn-implement/scripts/main-copy-sync.ts only calls `syncMainCopy` and prints `FAIL <reason>`; each step SKILL.md owns only its first-action line — the launch gets the lock and the off-branch check too
- Fetch bound: the sync fetches with the existing unattended fetch in lib/yaawn-git.ts (no terminal, askpass, credential-manager or ssh prompt; killed after 120 s), for the launch too; a failure stops as "remote unreachable" — a hung prompt can never hold the lock; fits inside the 3-minute lock wait
- Layout: a project without the bare-repo layout stops with the existing pre-flight layout message (set it up as in .yaawn/yaawn-worktrees.md) — matches ADR git/0001 and installer/0003; off-branch detection relies on the layout
- Running step: a step already running in the main copy may see its files move forward when another step starts and fast-forwards; accepted — steps write only in issue worktrees, and a whole-step lock would block other steps for hours
- Pushback check: user reviewed the six round-1/2 decisions and keeps them all as logged
- Extract learnings: /yaawn-extract-learnings gets no sync — outside the five workflow steps the story names (bulk)
- Split continue: refine's "continue after a split" does not run the sync again — the session already started from the latest main (bulk)
- Script contract: `main-copy-sync.ts` takes no arguments; prints nothing and exits 0 on success; prints `FAIL <reason>` and exits 1 on any stop (issue-worktree.ts convention); a lock wait is silent too (bulk)
- Main copy resolution: `syncMainCopy()` resolves the main copy itself with `mainCopy()` and runs every git command there (`-C`), whatever folder the session runs in; an optional path argument serves tests (bulk)
- Stop reasons: step-neutral — diverged → "reconcile it by hand first"; behind+dirty → "commit or stash them first"; off-branch → "main copy is on <branch>, not <default> — switch back to <default> first"; lock timeout → "another step is still updating the main copy — try again"; pre-flight's report-only behind/ahead lines keep their launch wording (bulk)
- Default branch: the bare repo's HEAD branch (first of `defaultBranches()`); a detached HEAD counts as off the default branch (bulk)
- Lock path: `git -C <main copy> rev-parse --git-path yaawn-main-copy-sync.lock` — the main copy's own folder in the bare repo; created with exclusive-create, never following a symlink (bulk)
- Lock create failure: a lock that cannot be created (permissions, missing folder) stops the step with the reason — fails closed (bulk)
- Stale takeover race: a waiter re-reads the lock right before removing a stale one, so it never removes a fresh lock; a lost race at worst runs two syncs at once, where git's own locks make one stop closed (bulk)
- Glossary: "Main copy sync" widened to the start of every workflow step and the launch, one at a time — user chose to widen the existing entry
- Rollout migration: n/a — no data or file format changes; rollback is a revert
- Seam exploration: n/a — ship directly uses no flag
- Verification: real-git tests with skills/yaawn-implement/scripts/temp-git.fixture.ts in lib/yaawn-main-copy-sync.test.ts for every acceptance-criterion state (behind+clean fast-forwards; up to date and ahead stay unchanged; behind+dirty, diverged, off-branch, detached, no upstream, unreachable remote, non-bare layout stop unchanged); lib/yaawn-main-copy-lock.test.ts for take/release, a waiter that proceeds after release, dead-pid and age takeover, and timeout with an injected short wait; skills/yaawn-implement/scripts/main-copy-sync.test.ts for the silent-success and `FAIL`+exit-1 output contract — no precedent for testing SKILL.md text, so the first-action lines are checked in review
- ADR: no new ADR — the start-of-step sync is cheap to reverse (drop the first-action lines), so it fails the hard-to-reverse gate
- Fetch under the lock: the lock covers every fetch of the main copy — `syncMainCopy` and pre-flight's report-only `fetchMainCopy` (through one unlocked internal helper, so the sync never takes the lock twice) — follows from "Concurrent wait": two fetches at once can fail on git's ref locks
- Layout message reuse: the bare-layout stop reason moves into lib next to `usesBareLayout()` and pre-flight imports it — one message for both callers
- Review correction — ADR rows: the plan gets `Git writes` (ADR git/0002) and `Payload edits` (ADR package/0001) rows in Design Decisions, so every (from ADR) decision is reflected
- Review correction — unchanged files: LLM Plan steps name unchanged files by symbol only (`ensureIssueWorktree`, `gitIn`, `gitFetchUnattended`, `runMany()`), so every path in the steps is a file to change
- Review correction — lock mechanics: exclusive-create with node's `wx` flag; the holder counts as gone when `process.kill(pid, 0)` throws `ESRCH`
- Review correction — files to change: `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.test.ts`, `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, `packages/workflow/agents/lib/yaawn-main-copy-sync.test.ts`, `packages/workflow/agents/lib/yaawn-main-copy-lock.ts`, `packages/workflow/agents/lib/yaawn-main-copy-lock.test.ts`, `packages/workflow/agents/lib/yaawn-worktrees.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts`, `packages/workflow/agents/skills/yaawn-refine/SKILL.md`, `packages/workflow/agents/skills/yaawn-design/SKILL.md`, `packages/workflow/agents/skills/yaawn-document/SKILL.md`, `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, `packages/workflow/agents/skills/yaawn-verify/SKILL.md`, `packages/workflow/agents/yaawn-worktrees.md`, `index.html`, plus the `.yaawn/` copy of each payload file (`.yaawn/lib/…`, `.yaawn/skills/…`, `.yaawn/yaawn-worktrees.md`) that `npm run sync:self` writes

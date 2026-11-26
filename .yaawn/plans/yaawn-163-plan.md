### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Should a step also bring an existing issue worktree up to date with the latest main? | Product Owner (separate story) | Out of scope for #163 |
| 2   | How does the parallel /yaawn-implement launch, which already updates the main copy, avoid doing it twice? | /yaawn-grill-design | It does not avoid it: the skill's first action syncs and the launch keeps its own sync, which covers the minutes between skill start and launch and a hand-started `overnight.ts run`; the second sync is a quick no-op under the shared lock |
| 3   | How long does a waiting step wait for another step's update, and what happens if that update never finishes? | /yaawn-grill-design | Up to 3 minutes, re-checking about every 0.5 s; a lock whose holder process is gone, or that is older than 3 minutes, is taken over; after 3 minutes the step stops with "another step is still updating the main copy — try again" |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | `flag: no` from /yaawn-refine: small and fails closed — it only adds a safe update at the start of each step, and any unsafe case stops the step without changing anything; rollback is a revert |
| 2   | Domain access | `lib/yaawn-main-copy-sync.ts` public API `syncMainCopy()` for the new step script and the launch; `lib/yaawn-main-copy-lock.ts` used only by it | lib owns the whole update for every caller — off-branch check, step-neutral reasons, bounded fetch, and the lock — so the launch gets the lock and the off-branch check too |
| 3   | Hook point | New `skills/yaawn-implement/scripts/main-copy-sync.ts` runs as each step skill's first action, before the usage meter | Keeps the meter's never-block contract and keeps git out of metrics code; a stopped update records no usage line because no work was done |
| 4   | Script contract | No arguments; prints nothing and exits 0 on success; prints `FAIL <reason>` and exits 1 on any stop; a lock wait is silent | The `issue-worktree.ts` convention; the story wants silence unless the step stops |
| 5   | Concurrent wait | One lock file at `git -C <main copy> rev-parse --git-path yaawn-main-copy-sync.lock`, created with exclusive-create (never following a symlink), holding pid and start time; taken by every fetch of the main copy, the launch and pre-flight too | Payload scripts run dependency-free in consumer projects (`packages/workflow` depends only on `@clack/prompts`), so no npm lock package fits; outside the working tree, so never an uncommitted change |
| 6   | Lock timing | Re-check about every 0.5 s for up to 3 minutes; take over a lock whose holder pid is gone or that is older than 3 minutes, re-reading it right before removing it; a lock that cannot be created stops the step with the reason | A crashed holder never blocks for good; a lost takeover race at worst runs two syncs at once, where git's own locks make one stop closed |
| 7   | Fetch bound | The sync fetches with `gitFetchUnattended` from `lib/yaawn-git.ts` (no terminal, askpass, credential-manager or ssh prompt; killed after 120 s), for the launch too | A hung prompt can never hold the lock; fits inside the 3-minute wait; a failure stops as "remote unreachable" |
| 8   | Main copy resolution | `syncMainCopy()` resolves the main copy with `mainCopy()` and runs every git command there (`-C`), whatever folder the session runs in; an optional path argument serves tests | The update must never touch an issue worktree's branch |
| 9   | Default branch | The bare repo's HEAD branch (first of `defaultBranches()`); a detached HEAD counts as off the default branch | Issue worktrees branch from the main copy's HEAD, so it must be the default branch |
| 10  | Layout | A project without the bare-repo layout stops with the existing pre-flight layout message, moved into lib and shared with pre-flight | ADR git/0001 and installer/0003; off-branch detection relies on the layout |
| 11  | Stop reasons | Step-neutral: diverged → "reconcile it by hand first"; behind with changes → "commit or stash them first"; off-branch → "main copy is on `<branch>`, not `<default>` — switch back to `<default>` first"; lock timeout → "another step is still updating the main copy — try again"; pre-flight's report-only behind/ahead lines keep their launch wording | The same reasons now stop refine, design, document, implement, and verify |
| 12  | Implement double sync | /yaawn-implement gets the first-action sync before its questions, issue writes, and label move; `runMany()` in `parallel.ts` keeps its own sync | Covers the time between skill start and launch and a hand-started `overnight.ts run`; the second sync is a no-op under the same lock |
| 13  | Running step | A step already running may see the main copy move forward when another step starts | Steps write only in issue worktrees; a whole-step lock would block other steps for hours |
| 14  | Out of scope | `/yaawn-extract-learnings` gets no sync; refine's "continue after a split" does not sync again | Outside the five workflow steps; the session already started from the latest main |
| 15  | Website | `index.html` describes that every step starts from the latest main | The change alters a workflow concept — ADR website/0002 |
| 16  | Git writes | The sync only fetches and fast-forwards the main copy; it never commits, pushes, or rebases it | ADR git/0002: the workflow's automatic git acts never push the main copy or the default branch |
| 17  | Payload edits | Every skill, script, and shared doc change is made in `packages/workflow/agents/` and copied with `npm run sync:self` | ADR package/0001: `npm test` fails while the two copies differ |
| 18  | Solution | The step brings the main copy up to date automatically at its start, before any other work | A warning would still rely on the Developer remembering |
| 19  | Scope | Main copy only; an existing issue worktree is not brought up to date | Keeps the story small; updating a worktree is its own story |
| 20  | Unsafe update | Behind with uncommitted changes, diverged, no shared branch, or unreachable remote stops the step before any work with the main copy unchanged and says what to fix | Matches the parallel /yaawn-implement launch; nothing runs on stale code |
| 21  | Off branch | A main copy on a branch other than the default stops the step and asks to switch back | A worktree never branches from the wrong base |
| 22  | Concurrent steps | A step started while another step updates the main copy waits, then goes on | No manual restart needed |
| 23  | Feedback | Silent whenever the update succeeds or nothing is to pull; only a stop explains itself | Users are not interested in yaawn's inner workings |
| 24  | Value type | Customer | Makes yaawn less error-prone for the Developers who use it |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.ts`
- `.yaawn/skills/yaawn-implement/scripts/main-copy-sync.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.test.ts`
- `.yaawn/skills/yaawn-implement/scripts/main-copy-sync.test.ts`
- `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`
- `.yaawn/lib/yaawn-main-copy-sync.ts`
- `packages/workflow/agents/lib/yaawn-main-copy-sync.test.ts`
- `.yaawn/lib/yaawn-main-copy-sync.test.ts`
- `packages/workflow/agents/lib/yaawn-main-copy-lock.ts`
- `.yaawn/lib/yaawn-main-copy-lock.ts`
- `packages/workflow/agents/lib/yaawn-main-copy-lock.test.ts`
- `.yaawn/lib/yaawn-main-copy-lock.test.ts`
- `packages/workflow/agents/lib/yaawn-worktrees.ts`
- `.yaawn/lib/yaawn-worktrees.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts`
- `.yaawn/skills/yaawn-implement/scripts/preflight.ts`
- `packages/workflow/agents/skills/yaawn-refine/SKILL.md`
- `.yaawn/skills/yaawn-refine/SKILL.md`
- `packages/workflow/agents/skills/yaawn-design/SKILL.md`
- `.yaawn/skills/yaawn-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-document/SKILL.md`
- `.yaawn/skills/yaawn-document/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `.yaawn/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
- `.yaawn/skills/yaawn-verify/SKILL.md`
- `packages/workflow/agents/yaawn-worktrees.md`
- `.yaawn/yaawn-worktrees.md`
- `index.html`

### LLM Plan

1. **[step scripts + lib]** Vertical slice: a main copy that is behind and clean is fast-forwarded silently by the new step script. Add `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.ts` modelled on the `ensureIssueWorktree` CLI: an exported run function plus a CLI entry that calls `syncMainCopy()` and prints nothing on success (exit 0). Make `syncMainCopy()` in `packages/workflow/agents/lib/yaawn-main-copy-sync.ts` take an optional main copy path, defaulting to `mainCopy()`, and run every git command of the sync there (`-C <path>`); give `uncommittedChanges()` in `packages/workflow/agents/lib/yaawn-worktrees.ts` an optional folder argument so the dirty check runs in the main copy too. Prove it with one real-git test in `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.test.ts` using the real-git temp fixture (`gitIn`): a bare-layout project (bare `.git`, main copy at `<project>/main`, upstream remote) whose main copy is one commit behind and clean — the run fast-forwards the main copy to the upstream and prints nothing. Green before any further test.
2. **[lib]** Stop cases in `syncMainCopy()` (`packages/workflow/agents/lib/yaawn-main-copy-sync.ts`), each leaving the main copy unchanged and returning `{ ok: false, reason }`:
   - Layout: move the bare-layout stop reason from `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.ts` into `packages/workflow/agents/lib/yaawn-worktrees.ts` next to `usesBareLayout()`, import it in pre-flight, and stop the sync with it when the project does not use the bare-repo layout.
   - Off branch: compare the main copy's current branch with the first of `defaultBranches()`; another branch stops with "main copy is on `<branch>`, not `<default>` — switch back to `<default>` first"; a detached HEAD stops the same way.
   - Fetch: replace the `gitAsync` fetch with `gitFetchUnattended(<main copy>, ["--quiet"])` (unchanged, already exported by the git helpers); keep the "remote unreachable" reason with the redacted git error.
   - Reasons: make the diverged reason step-neutral ("… — reconcile it by hand first") in `describeMainCopyState()`; keep `blockedUpdateReason()`'s "commit or stash them first"; leave the report-only behind/ahead lines as they are.
   - Tests in `packages/workflow/agents/lib/yaawn-main-copy-sync.test.ts` with the real-git fixture: up to date and ahead stay unchanged with `updated: false`; behind with uncommitted (also untracked) changes, diverged, off branch, detached HEAD, no upstream, unreachable remote, and a non-bare layout each stop with their reason and leave HEAD and the working tree unchanged. Update the existing diverged-text assertion.
3. **[lib]** The lock — new `packages/workflow/agents/lib/yaawn-main-copy-lock.ts`, node built-ins only: a function that runs a callback while holding the lock file at `git -C <main copy> rev-parse --git-path yaawn-main-copy-sync.lock`. Create the file with exclusive-create (`wx`, never following a symlink) and write the holder's pid and start time. While it exists, re-check about every 0.5 s for up to 3 minutes; take it over when its pid is no longer alive (`process.kill(pid, 0)` throws `ESRCH`) or it is older than 3 minutes, re-reading it right before removing it so a fresh lock is never removed. Stop with "another step is still updating the main copy — try again" after 3 minutes, and with the reason when the file cannot be created. Always release it in `finally`. Inject the wait time and clock for tests. In `packages/workflow/agents/lib/yaawn-main-copy-sync.ts`, split the fetch-and-compare into an unlocked internal helper and run both `syncMainCopy()` and `fetchMainCopy()` under the lock, so the sync never takes it twice. Tests in `packages/workflow/agents/lib/yaawn-main-copy-lock.test.ts`: take and release; a second caller waits until the first releases, then runs; a dead-pid lock and an old lock are taken over; a live lock past the wait stops with the timeout reason; an uncreatable lock stops with its reason. Add one test in `packages/workflow/agents/lib/yaawn-main-copy-sync.test.ts`: two syncs started together on a behind main copy both succeed, one fast-forwards, the other then finds it up to date.
4. **[step scripts]** Stop contract of `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.ts`: any `{ ok: false }` result prints `FAIL <reason>` and exits 1; an unexpected error prints `FAIL <message>` and exits 1, as the `ensureIssueWorktree` CLI does. Test in `packages/workflow/agents/skills/yaawn-implement/scripts/main-copy-sync.test.ts`: a behind main copy with uncommitted changes prints `FAIL` with the "commit or stash them first" reason, exits 1, and leaves the main copy unchanged.
5. **[step skills]** New first action in `packages/workflow/agents/skills/yaawn-refine/SKILL.md`, `packages/workflow/agents/skills/yaawn-design/SKILL.md`, `packages/workflow/agents/skills/yaawn-document/SKILL.md`, and `packages/workflow/agents/skills/yaawn-verify/SKILL.md`, placed before the usage meter: "First action — bring the main copy up to date": run `npx tsx .yaawn/skills/yaawn-implement/scripts/main-copy-sync.ts` before anything else. It prints nothing when the main copy is up to date or was brought up to date — go on and never mention it. If it prints `FAIL <reason>`, stop the step: show the reason, start no usage meter, record no usage, change no issue, and open no worktree. Turn the meter's heading into the second action and change its "Before Step 0 and any other work" wording to "right after the main copy sync". Leave refine's "continue after a split" meter call unchanged (no second sync).
6. **[implement skill]** Same first action in `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, before Step 0 and before its questions, issue writes, and label move. Keep the launch's sync in `runMany()` unchanged, and update the skill's text on the launch sync (around its lines 25 and 131) to say the step already synced at its start, the launch syncs again under the same lock, and an off-branch main copy now stops the launch as well.
7. **[docs]** In `packages/workflow/agents/yaawn-worktrees.md`, describe the main copy sync at the start of every workflow step: what it fast-forwards, when it stops and what each stop asks for, that it is silent otherwise, and that a second step waits up to 3 minutes for a running sync. In `index.html`, add to the main copy / worktrees content that every workflow step starts from the latest shared main and stops with a clear reason when the main copy cannot be updated safely.
8. **[payload]** Run `npm run sync:self` so the `.yaawn/` copies of every changed payload file match `packages/workflow/agents/`.

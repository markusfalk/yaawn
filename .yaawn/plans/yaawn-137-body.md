<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want yaawn to commit its own metrics changes to the repository at the end of each workflow step, so that usage metrics are reliably preserved in git history, recognizable as yaawn's, without me having to remember to commit by hand.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a yaawn step has written new metrics data in an issue worktree
  - [ ] **When** the step ends
    - [ ] **then** the metrics changes appear as a commit on that issue's branch without the maintainer committing anything by hand
- [ ] **Given** a yaawn step has written new metrics data
  - [ ] **When** yaawn commits at the end of the step
    - [ ] **then** the commit contains only metrics-folder changes and nothing else
- [ ] **Given** a yaawn step produced no metrics changes
  - [ ] **When** the step ends
    - [ ] **then** no commit is created
- [ ] **Given** metrics changes exist only in the main copy
  - [ ] **When** the step ends
    - [ ] **then** yaawn does not commit there, so projects with a protected main branch stay safe
- [ ] **Given** yaawn committed metrics changes
  - [ ] **When** the maintainer browses the repository history
    - [ ] **then** the commit is recognizable as yaawn's: a commitlint-style message with scope yaawn that references the issue, with the reference omitted when the run has no issue
- [ ] **Given** the auto-commit cannot happen cleanly (for example the commit fails or two runs race)
  - [ ] **When** the step ends
    - [ ] **then** yaawn prints a warning and the step still completes successfully

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Today, when a yaawn workflow step ends, it writes a usage-metrics line into the metrics folder and leaves the commit to the maintainer. This change makes yaawn commit those metrics changes by itself at the end of every step.

#### What changes

A new helper, `metrics-commit.ts`, commits pending changes in `.yaawn/metrics` on the copy where the step ran — the issue's worktree — with the message `chore(yaawn): record <step> usage for #<issue>` and a `refs #<issue>` footer. When the run has no issue, both references are left out. The helper is called from two spots: `finishStep` in `step-usage.ts`, the function that ends the prepare, create, save, and verify steps, and `runMany` in `parallel.ts`, which runs the implement step.

#### How a step end becomes a commit

```mermaid
flowchart TD
    A["A yaawn step ends"] --> B["The recorder appends the usage line to .yaawn/metrics"]
    B --> C{"Main copy, or no pending metrics changes?"}
    C -- "yes" --> S["Stop without committing"]
    C -- "no" --> D["Stage only .yaawn/metrics and commit"]
    D --> E{"Commit succeeds?"}
    E -- "yes" --> F["Metrics-only commit lands on the issue branch"]
    E -- "no" --> G["Print one warning; the step still succeeds"]
```

#### The guarantees

The commit only ever contains metrics-folder files; anything else in the worktree stays unstaged. A failed or racing commit never fails the step — yaawn prints one short warning line and moves on. And the main copy is never committed to, so projects with a protected main branch stay safe. All edits are made in `packages/workflow/agents/...` and mirrored into `.yaawn/...` with `npm run sync:self`, keeping the two copies identical.

#### How we prove it

New tests drive real temporary git repositories through the scripts' public functions: `metrics-commit.test.ts` covers the quiet and failure cases, `step-usage.test.ts` proves the end-to-end path from `finishStep` to a metrics-only commit, and `parallel.test.ts` covers the implement hook. A `diff -r` between the two script copies proves the mirror stayed in sync.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How does yaawn detect the end of a workflow step and scope the commit to metrics-folder changes only? | /yaawn-grill-design | The hook lives in the recorder itself: `finishStep` in `step-usage.ts` right after `appendIssueRunMetric` (prepare/create/save/verify), and `runMany` in `parallel.ts` after `runPool` (implement). Scoping is `git status --porcelain -- .yaawn/metrics` → `git add -- .yaawn/metrics` → `git diff --cached --quiet` → `git commit`, so only metrics-folder changes are staged and no empty commit is created |
| 2   | How does a consumer project allow the `yaawn` commitlint scope, and should the installer set that up? | /yaawn-grill-design | No installer change in this story: the consumer allows the `yaawn` scope in their own commitlint config — a rejecting hook fails the commit and yaawn warns and continues. Installer support is a separate follow-up owned by the product owner |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | `flag: no` recorded in /yaawn-prepare-plan: reverting the change restores the never-commit rule, so it ships directly; rollback is a revert |
| 2   | Domain access | The yaawn-implement-plan scripts own the auto-commit: new `metrics-commit.ts` next to `metrics.ts`, hooks in `step-usage.ts` `finishStep` and `parallel.ts` `runMany`; reuses `git()`/`gitUnattended()` from `lib/yaawn-git.ts` and `mainCopy()` from `lib/yaawn-worktrees.ts` | One testable code point per step kind; no new bounded context, no cross-domain API extension |
| 3   | Goal | yaawn commits its own metrics changes at the end of each workflow step | (from issue) The step end is when the metrics write is complete and nothing is mid-flight |
| 4   | Scope of the exception | Every yaawn project, all agents; issue worktrees including prototype worktrees; never the main copy | (from issue), plus grill: a prototype worktree is still the copy where the change was made — only `mainCopy()` is excluded |
| 5   | Commit target | The copy where the change was made; skip when the resolved worktree equals `mainCopy()` (git worktree porcelain) | (from issue) plus grill: protected main branches stay safe |
| 6   | Commit content | All pending `.yaawn/metrics` changes via pathspec; gitignored step markers stay out; no empty commit (porcelain pre-check + staged pre-check) | (from issue) plus grill: the commit contains only metrics-folder changes and nothing else |
| 7   | Commit identity | Subject `chore(yaawn): record <step> usage for #<issue>` with footer `refs #<issue>`; both references omitted when the run has no issue; consumer's own git identity; consumer hooks run (no `--no-verify`); commit only, never push | (from issue) plus grill: recognizable in history, commitlint-style with scope `yaawn` |
| 8   | Failure behavior | Warn and continue — one redacted stderr line `metrics-commit: auto-commit skipped (<reason>)`, exit 0, never an empty commit; races (index lock, nothing staged) fall out of the pre-checks | (from issue) plus grill: a failed or racing metrics commit never fails the run |
| 9   | Hook points | `finishStep` after `appendIssueRunMetric` (prepare/create/save/verify); `runMany` after `runPool` for each finished run's worktree, plus the stop path before `process.exit` (implement); never on `start`; finish without `--issue` or worktree records nothing and commits nothing | Grill: all five workflow steps covered, one commit per step end |
| 10  | Dual copy | Edit `packages/workflow/agents/…` (source of truth), then `npm run sync:self` mirrors to `.yaawn/…`; verify with `diff -r` | ADR package/yaawn-0001 |
| 11  | Test seams | New `metrics-commit.test.ts` plus `step-usage.test.ts` and `parallel.test.ts`, driving real temp git repos as fake worktrees at the scripts' public APIs | Grill: each acceptance criterion proven at unit level |
| 12  | Security | git only via `execFileSync` argument arrays in `yaawn-git.ts` (no shell interpolation); issue number regex-validated before it enters the message; failures print one redacted line, never stack traces or log content; the metrics pathspec means no non-metrics file can be swept into the commit | OWASP A05/A09/A10 baked in |

### Files to Change

- `.yaawn/skills/yaawn-implement-plan/scripts/metrics-commit.ts`
- `.yaawn/skills/yaawn-implement-plan/scripts/metrics-commit.test.ts`
- `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.ts`
- `.yaawn/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
- `.yaawn/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.yaawn/skills/yaawn-implement-plan/scripts/parallel.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.test.ts`

### LLM Plan

All script changes are made in the mirror `packages/workflow/agents/skills/yaawn-implement-plan/scripts/` (where Vitest and tsc run) and copied to `.yaawn/skills/yaawn-implement-plan/scripts/` via `npm run sync:self`; check with `diff -r` after each step (ADR package/0001).

1. **[implement-plan workflow]** Vertical slice: create `metrics-commit.ts` exporting `commitMetricsChanges(worktree, step, issue?)`. It skips when `worktree` equals `mainCopy()`; runs `git status --porcelain -- .yaawn/metrics` and returns when empty; runs `git add -- .yaawn/metrics`; runs `git diff --cached --quiet` and returns when nothing is staged; commits unattended with `git commit -m "chore(yaawn): record <step> usage for #<issue>" -m "refs #<issue>"` (both references omitted without an issue). Any failure prints one redacted stderr line and never throws. Wire it into `finishStep` in `step-usage.ts` right after `appendIssueRunMetric(worktree, issue, record)`. Prove end to end with one test in `step-usage.test.ts`: `finishStep` against a temp git repo as the issue worktree appends the run line and creates a metrics-only commit with the exact message — green before any further test is written — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.test.ts`
2. **[implement-plan workflow]** Full helper coverage in new `metrics-commit.test.ts` with real temp git repos: no metrics changes → no commit; main-copy path → skipped; git failure (unset user identity, or a rejecting commit-msg hook) → warning printed, no throw, no commit; no issue → message without references; gitignored step markers never staged; pre-existing non-metrics changes stay unstaged — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics-commit.test.ts`
3. **[implement-plan workflow]** Implement step: call `commitMetricsChanges(run.worktree, "implement", run.lane.issue)` from `runMany` in `parallel.ts` after `runPool` for each finished run, and in the `stopLanesOnSignal` path before `process.exit`; tests in `parallel.test.ts` — `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`, `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.test.ts`
4. **[implement-plan workflow]** Sync check: run `npm run sync:self` to mirror the changed scripts into `.yaawn/skills/yaawn-implement-plan/scripts/`, then `diff -r packages/workflow/agents/skills/yaawn-implement-plan/scripts .yaawn/skills/yaawn-implement-plan/scripts` to prove the two copies are identical (ADR package/0001)

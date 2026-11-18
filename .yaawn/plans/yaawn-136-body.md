<!-- Who and Why. Talk about this during Refinement. -->

As a Developer using the yaawn workflow, I want the metrics report to show what each issue's AI-assisted runs actually produced — and where the work waited — next to what they cost, so that I can tell whether AI-assisted work actually shortens delivery and lands as business value, and steer the backlog toward high-value work.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue that completed the workflow
  - [ ] **When** I open its entry in the metrics report
    - [ ] **then** I also see its linked pull request: how large the change was, how many review rounds and comments it drew, and whether the recorded verification passed
- [ ] **Given** a pull request that is still open
  - [ ] **When** I view the issue's metrics
    - [ ] **then** I see how long it has been waiting for review and merge
- [ ] **Given** an issue with recorded workflow runs
  - [ ] **When** I view the report
    - [ ] **then** I see the end-to-end timeline — issue created, each workflow step, PR opened/merged, issue closed — with each stage's duration
- [ ] **Given** a pull request that was merged and deployed (e.g. by a GitHub Actions deploy workflow)
  - [ ] **When** I view the issue's metrics
    - [ ] **then** the merge counts as the issue's outcome and the deployment as the production outcome, with their times shown
- [ ] **Given** a story whose value type was decided in refinement
  - [ ] **When** the plan is saved
    - [ ] **then** the issue carries a value-class label
- [ ] **Given** issues carrying value-class labels
  - [ ] **When** I view the report
    - [ ] **then** I see aggregated views: token cost per resolved issue, cycle time by value type, and the share of open backlog and of AI effort per value class
- [ ] **Given** issues of different work-item types
  - [ ] **When** I view aggregated metrics
    - [ ] **then** I see outcomes grouped by type
- [ ] **Given** an issue that is a spike (no PR), a prototype (never merged), or had failed/stopped runs
  - [ ] **When** I view its metrics
    - [ ] **then** the outcome shows as "no PR" / "not merged" / alongside the failed run — never a crash or a false number

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today `yaawn metrics` shows what AI-assisted work cost: the runs and tokens logged per issue. After this change it also shows what each run produced — the linked pull request with its size, review rounds, comments, and verification result; whether and when it was merged and deployed; a timeline from issue creation to close; and the issue's value class. The report stays the only surface: no new commands, no CI export.

#### How the pieces fit together

The workflow steps and the report meet in one place: the issue's existing run log. The verify step appends a "PR opened" outcome line when it opens a pull request, and the save step appends a "value class" outcome line when it saves a plan. The report reads the merged logs, and when it is online it also asks GitHub for the latest PR state, merge time, size, review rounds, comments, and deployments, then writes what it learned back into the same log as outcome lines — so the report works offline too, from the log alone.

```mermaid
flowchart LR
  subgraph steps["Workflow steps"]
    verify["Verify step records the PR outcome"]
    save["Save step records the value class"]
  end
  log[("Run log: outcome lines per issue")]
  subgraph report["Metrics report"]
    read["Reads the merged logs"]
    gh["Polls GitHub when online"]
    cache["Caches results into the log"]
    render["PR panel, timeline, aggregates"]
  end
  verify --> log
  save --> log
  read --> log
  read --> gh
  gh --> cache
  cache --> log
  read --> render
```

#### From today to the new state

Today the log only holds step-run lines, so the report can only talk about cost. After this change, outcome lines fold into the same log in order, and an absent outcome simply reads as "none recorded" — old logs keep working unchanged and no migration is needed.

#### Lifecycle timeline and waiting time

The issue view gains a timeline built from the timestamps of the log lines and the PR outcome lines: issue created, each workflow step, PR opened, PR merged, deployed, issue closed — each stage with its duration. A PR that is still open stays in the "opened" stage, and its waiting time is counted from the recorded open time.

```mermaid
stateDiagram-v2
  [*] --> IssueCreated: issue outcome line
  IssueCreated --> StepsRun: each workflow step logs a line
  StepsRun --> PrOpened: PR outcome line at verify
  PrOpened --> PrMerged: merged, polled and cached from GitHub
  PrMerged --> Deployed: deploy outcome line
  Deployed --> IssueClosed: issue outcome line
  IssueClosed --> [*]
```

#### Aggregated views

On top of the per-issue view, the report aggregates: token cost per resolved issue, cycle time by value class, the share of the open backlog and of AI effort per value class, and outcomes grouped by work-item type. Offline, these aggregates cover only the logged issues and say so.

#### Edge cases

Outcomes render from absence, never from a guess: no PR line plus a spike label shows "no PR", a prototype that never merged shows "not merged", and failed or stopped runs render alongside. A malformed log line is skipped — never a crash, never a false number.

#### Verification

The first slice is vertical — parse outcome lines and render the PR panel — proven by a single green test before any other test is written. Then the writer, aggregation, and rendering get their tests in the existing test files, and a final sync check keeps the packaged skills and their mirror copies identical.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does the report learn that a PR was merged and deployed, and how are those joined to the issue? | /yaawn-grill-design | Outcome lines in the run log: the verify step records PR-open data (number, branch, openedAt, verification result); the report polls gh when online and caches mergedAt, size, review rounds, comments, and deployments as outcome lines |
| 2 | How do run logs join to issues and PRs, and where are gh results cached so the report also works offline? | /yaawn-grill-design | Every log line carries `issue`; pr outcome lines carry the PR number and branch; gh results are cached as outcome lines in the same committed log; the report reads only merged logs under the main copy's `.yaawn/metrics/runs/` |
| 3 | What are the exact value-label names for the five value types and their lifecycle? | /yaawn-grill-design | `Yaawn: Value: Commercial`, `Yaawn: Value: Efficiency`, `Yaawn: Value: Market`, `Yaawn: Value: Customer`, `Yaawn: Value: Future`; created if missing via ensureLabel, applied by save-plan from the issue's `value type` row |
| 4 | Feature-flag activation after merge has no generic tracking mechanism — revisit when a convention exists? | Product Owner | Accepted limitation — merged PR counts as resolved, deployments tracked where GitHub records them; flag activation is untrackable generically, revisit only if a convention emerges |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | Low-risk, revertable — a revert restores old behavior (Rollout flag: flag: no recorded by /yaawn-prepare-plan) |
| 2 | Domain access | CLI report (`packages/workflow/cli/src/metrics/`) owns reading, aggregating, rendering outcomes; agents side owns recording through public APIs (`appendIssueRunMetric`, `yaawn-gh`, `ensureLabel`) | Missing public APIs (outcome record type, backward-compatible log-reader parse) are extended as explicit plan steps; no business rules in shared code |
| 3 | Outcome storage | `outcome` event lines appended to the issue's existing JSONL run log (`.yaawn/metrics/runs/yaawn-<n>.jsonl`) | One log per issue keeps a single join key and the settled backward-compatible-read rule |
| 4 | Outcome line shape | `{type:"outcome", timestamp, issue, kind}` with kind `pr` (number, branch, state, openedAt, mergedAt, additions, deletions, reviewRounds, comments, verifyResult), `deploy` (deployedAt, environment, source), `value-class` (label), `issue` (createdAt, closedAt) | Event lines fold in log order; matches the append-only JSONL and backward-compatible reads |
| 5 | Merge/deploy learning | Verify step records PR-open data; the report polls gh when online (PR merged state, size, review rounds, comments; deployments of the merge commit) and caches them as outcome lines; offline reads the log only | No workflow step runs after merge; keeps the report working offline |
| 6 | Join keys | `issue` field on every line; PR number + branch on pr lines; gh results cached in the same log | The report runs in the main copy and reads only merged logs |
| 7 | Value-class labels | `Yaawn: Value: <Type>` for the five value types, created if missing | Matches the `Yaawn:` label convention; structured and queryable (from issue) |
| 8 | Lifecycle timeline | Issue createdAt/closedAt cached as `issue` outcome lines by the report; timeline stages from log-line timestamps + pr outcome lines | Consistent with report-caches-gh; no step runs after the issue closes |
| 9 | Backlog aggregation | Open issues + labels queried via gh at report time and cached into the logs; offline aggregates over logged issues and says so | The aggregated views need the whole open backlog, not only worked issues |
| 10 | Edge cases | Absence-driven rendering: no pr line → "no PR" (spike) / "not merged" (prototype); failed/stopped runs render alongside; malformed lines skipped | Never a crash or a false number (from issue: spikes, prototypes, failed/stopped runs in scope) |
| 11 | Migration | None — an absent outcome reads as "none recorded" | Backward-compatible reads are settled; ship-directly is reversed by a revert |
| 12 | Security | Outcome lines parsed bounded, validated, fail-closed (O_NOFOLLOW, size caps); agents-side appends reuse `appendRunMetric` / `appendIssueRunMetric`, report-side caching appends via its own hardened writer in `outcomes.ts` (the CLI does not import agents code); gh output validated before caching; no secrets in logs | A05/A09/A10 baked in like the existing log handling |
| 13 | Verification | Vertical slice at the `cli/src/metrics` boundary first, then writer, aggregation, and render tests in the existing `*.test.ts` files | One happy-path behavior end to end, proven by a single green test before any further test |
| 14 | Outcome unit | Merged PR counts as resolved; deployments tracked additionally where GitHub records them | Feature-flag activation is untrackable generically — accepted limitation (from issue) |
| 15 | Surface | Interactive `yaawn metrics` report only | No pipe/CI export; the report stays TTY-only (from issue) |
| 16 | Data timing | Outcomes captured during the workflow steps and committed with the run log; the report caches gh results into the log | The report also works offline; workflow steps call gh and need auth (from issue) |
| 17 | Value class source | Value label applied at save time, created if missing | Structured and queryable, unlike parsing the issue body (from issue) |
| 18 | Permanent costs | Run-log schema evolves with backward-compatible reads; save step writes a label; TTY-only report; gh calls in workflow | Constraints the implementation must respect (from issue) |

### Files to Change

- `packages/workflow/cli/src/metrics/log-reader.ts`
- `packages/workflow/cli/src/metrics/report.ts`
- `packages/workflow/cli/src/metrics/issue-details.ts`
- `packages/workflow/cli/src/metrics/issue-details-render.ts`
- `packages/workflow/cli/src/metrics/render.ts`
- `packages/workflow/cli/src/metrics/issue-picker.ts`
- `packages/workflow/cli/src/metrics/names.ts`
- `packages/workflow/cli/src/metrics/index.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `packages/workflow/cli/src/metrics/outcomes.ts`
- `packages/workflow/cli/src/metrics/outcomes.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts`
- `.yaawn/skills/yaawn-implement-plan/scripts/metrics.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.test.ts`
- `.yaawn/skills/yaawn-implement-plan/scripts/metrics.test.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`
- `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.ts`
- `.yaawn/skills/yaawn-verify-executed-plan/scripts/verify.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.test.ts`
- `.yaawn/skills/yaawn-verify-executed-plan/scripts/pull-request.test.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`
- `.yaawn/skills/yaawn-verify-executed-plan/scripts/verify.test.ts`
- `packages/workflow/agents/skills/yaawn-save-plan/scripts/save-plan.ts`
- `.yaawn/skills/yaawn-save-plan/scripts/save-plan.ts`
- `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.ts`
- `.yaawn/skills/yaawn-save-plan/scripts/plan-body.ts`
- `packages/workflow/agents/skills/yaawn-save-plan/scripts/save-plan.test.ts`
- `.yaawn/skills/yaawn-save-plan/scripts/save-plan.test.ts`
- `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.test.ts`
- `.yaawn/skills/yaawn-save-plan/scripts/plan-body.test.ts`
- `packages/workflow/agents/lib/yaawn-labels.ts`
- `.yaawn/lib/yaawn-labels.ts`
- `packages/workflow/agents/lib/yaawn-labels.test.ts`
- `.yaawn/lib/yaawn-labels.test.ts`
- `packages/workflow/yaawn/metrics/README.md`

### LLM Plan

1. **[cli-metrics]** Vertical slice: extend `packages/workflow/cli/src/metrics/log-reader.ts` to parse `outcome` lines (kinds `pr`, `deploy`, `value-class`, `issue`) with the same bounded, fail-closed, backward-compatible rules as existing lines (absent outcome = none recorded; malformed line skipped), fold them into `MetricsLog`, and extend `report.ts`, `issue-details.ts`, and `issue-details-render.ts` so picking an issue shows its PR panel (number, state, openedAt, mergedAt, additions/deletions, review rounds, comments, verification result). Prove with one green test in `packages/workflow/cli/src/metrics/index.test.ts` at the log-reader/report boundary before any further test is written.
2. **[cli-metrics]** gh enrichment and caching: new module `packages/workflow/cli/src/metrics/outcomes.ts`, called from `index.ts` (`runMetrics`) — when gh is available, poll the PR by branch (state, mergedAt, size, review rounds, comments), deployments of the merge commit, the issue's createdAt/closedAt, and open issues with labels for the backlog views; validate the responses and append them as outcome lines to the issue logs through outcomes.ts's own hardened append (O_NOFOLLOW, single write, bounded — the CLI does not import agents code); when gh fails, render from the log only and say so. Tests in `outcomes.test.ts`.
3. **[cli-metrics]** Lifecycle timeline and wait time in `issue-details.ts` / `issue-details-render.ts`: timeline stages (issue created, each workflow step from log-line timestamps, PR opened/merged, issue closed) with per-stage durations; an open PR shows how long it has been waiting for review and merge, computed from its recorded openedAt.
4. **[cli-metrics]** Aggregated views in `report.ts` / `render.ts` (with `issue-picker.ts` / `names.ts` as needed): token cost per resolved issue, cycle time by value class, share of open backlog and of AI effort per value class, and outcomes grouped by work-item type; offline these aggregate over logged issues only, marked as such.
5. **[agents-metrics]** Outcome record types in `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.ts` and the mirror `.yaawn/skills/yaawn-implement-plan/scripts/metrics.ts`: the `OutcomeMetric` union with per-kind field validation in the existing O_NOFOLLOW / bounded / fail-closed style, plus an exported append helper; tests in `metrics.test.ts` and its mirror.
6. **[verify]** Record the PR outcome at PR open: `packages/workflow/agents/skills/yaawn-verify-executed-plan/scripts/pull-request.ts` and `verify.ts` (and mirrors) append a `pr` outcome line (number, branch, openedAt, verifyResult from `readVerifyResult`) to the issue log via `appendIssueRunMetric`; tests in `pull-request.test.ts` and `verify.test.ts` and their mirrors.
7. **[save-plan]** Value-class label at save: `packages/workflow/agents/skills/yaawn-save-plan/scripts/plan-body.ts` and `save-plan.ts` (and mirrors) read the `value type` row from the issue's Design Decisions table, map it to `Yaawn: Value: <Type>`, create the label if missing and add it via the `yaawn-labels.ts` helpers (label constants live there, and in the `.yaawn/lib/` mirror), and append a `value-class` outcome line to the issue log; tests in `save-plan.test.ts`, `plan-body.test.ts`, `yaawn-labels.test.ts`, and their mirrors.
8. **[cli-metrics]** Edge-case rendering: absence-driven outcomes — no `pr` line plus the issue's type label renders "no PR" (spike) or "not merged" (prototype), failed/stopped runs render alongside from the existing run lines, and a malformed outcome line never crashes the report or shows a false number; tests in `index.test.ts`.
9. **[docs]** Document the outcome line kinds and the report's gh-caching behavior in `packages/workflow/yaawn/metrics/README.md`.
10. **[sync]** Two-copy sync check per ADR yaawn-0001 (package): run `diff -r packages/workflow/agents .yaawn` and fix any drift in the mirrored files listed above.

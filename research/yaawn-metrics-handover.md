# Metrics handover across machines

Result of a grilling session on 2026-11-09 on the question: how can prepare (and other step) metrics be measured when a product owner prepares a plan on their own machine and hands the issue to developers on other machines?

## Problem

Run metrics live in `.yaawn/metrics/runs/yaawn-<issue>.jsonl` inside the issue's worktree, meant to be committed on `yaawn/<issue>` and seen by `yaawn metrics` once that branch merges into the main copy. The main copy sits on the protected default branch and can never be pushed directly. A step's metric line is only appended at `step-usage.ts finish <step> --issue <n>` (which creates the worktree if missing); until a human commits and pushes `yaawn/<issue>`, the line exists only on the machine where the step ran. Across a machine handover (PO laptop -> developer laptop) only the git remote is shared, so an unpushed line is lost and never reaches the merge-based report.

## Facts established from the code

- `step-usage.ts finish` with `--issue` calls `ensureIssueWorktree` (all steps except verify, which only reuses an existing worktree) and appends the line there; without `--issue` nothing is recorded. The main copy is never written — only the git-ignored step markers live there (`packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts:620-660`).
- `ensureWorktree` already tracks a remote `yaawn/<issue>` when it exists instead of starting a divergent branch (`packages/workflow/agents/lib/yaawn-worktrees.ts:154-163`, `resolveStartPoint` "track"), so pushing the issue branch early from the PO's machine is safe: developers' machines pick it up automatically and never create a conflicting worktree.
- `yaawn metrics` reads only `.yaawn/metrics/runs` from the main copy, i.e. sees a run only after the issue branch merges (`cli/src/metrics/log-reader.ts`, `.yaawn/metrics/README.md`).
- Repo rule: agents never commit or push; humans do (AGENTS.md).

## Decisions (grilled, confirmed)

1. **Topology:** handover is across machines; only the remote is shared.
2. **Storage:** unchanged — the line goes to the issue's own log in the issue's worktree on `yaawn/<issue>`.
3. **Scope:** all five steps (prepare, create, save, implement, verify) get the same treatment.
4. **Handover mechanism:** after every recorded finish, the skill prints the exact commands for the human to run in the issue's worktree: `git add .yaawn/metrics && git commit -m 'chore(metrics): ...' && git push -u origin yaawn/<issue>`. Yaawn itself never commits or pushes.
5. **Failure handling:** worktree-creation or any recording failure prints one error line and never blocks the step; the line stays local/unrecorded.
6. **Skipped push:** if the human never pushes, the next workflow step on that issue (on any machine) prints a one-line reminder that the worktree holds unpushed metrics.
7. **Visibility:** `yaawn metrics` stays merge-based — prepare lines appear only after `yaawn/<issue>` merges into the main copy.
8. **No-issue sessions:** a prepare that ends without saving an issue still records nothing.

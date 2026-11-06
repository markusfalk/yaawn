<!-- Who and Why. Talk about this during Refinement. -->

As a Developer using the yaawn workflow, I want to save an issue's plan to the issue without first finding out where the plan file lives, so that I never have to remember which worktree I created the plan in.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I created the plan for an issue in the main copy of my project
  - [ ] **When** I run the save plan step for that issue from any worktree of the project
    - [ ] **then** the step finds the plan file and saves the plan to the issue, without me opening or naming the worktree that holds it
- [ ] **Given** I created the plan for an issue in the issue's own worktree
  - [ ] **When** I run the save plan step for that issue from any other worktree or from the main copy
    - [ ] **then** the step finds the plan file in the issue's own worktree and saves the plan from there
- [ ] **Given** several worktrees hold a plan file for the issue and I am standing in one of them
  - [ ] **When** I run the save plan step
    - [ ] **then** it uses the plan file in the worktree I am in
- [ ] **Given** several worktrees hold a plan file for the issue and I am in none of them
  - [ ] **When** I run the save plan step
    - [ ] **then** it stops and names the worktrees that hold a plan file, instead of silently saving one of them
- [ ] **Given** no worktree of my project holds the plan file for the issue
  - [ ] **When** I run the save plan step
    - [ ] **then** it stops with a clear message telling me to create the plan first, and it never rebuilds a plan from a conversation
- [ ] **Given** the step finds the plan file in a worktree other than the one I am in
  - [ ] **When** I write the plain-language summary the step asks for
    - [ ] **then** the step stores the summary with the plan file, and the plan it saves to the issue includes the summary

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of the save-plan script as a mail carrier that used to only look in one mailbox — the one you're standing next to. Now it knows how to walk to the right mailbox on its own.

## What changes

The script (`save-plan.ts`) learns a new trick: before it looks for a plan file, it asks git "which worktrees exist?" — like asking the post office for a list of all the offices. Then it checks three places, in order:

1. **The worktree you're standing in** — if the plan is here, it uses it. No walking needed.
2. **The issue's own worktree** — the one on the branch named `yaawn/<issue>`. This is the worktree named after the issue, like `yaawn-55-save-plan-finds-the...`.
3. **The main copy** — the default checkout at `<project>/main`.

This order matters. If you're standing in a worktree that has the plan, that one wins. If not, the script walks to the issue's own worktree or the main copy — whichever has it.

## What happens when things go sideways

- **Several worktrees have the plan, and you're in none of them** — the script stops and lists the worktrees, so you can pick one. It never silently picks.
- **No worktree has the plan** — the script stops and tells you to run `/yaawn-create-plan` first. It never makes up a plan from a conversation.
- **Git doesn't answer** (not a worktree project, git missing) — the script falls back to the old behavior: look only where you're standing. Nothing breaks for projects that haven't switched to the worktree layout.

## Where files land

- **Plan file and its plain-language summary** — they stay together. If the plan lives in another worktree, the summary is written next to it, in that worktree's `.yaawn/plans/` folder.
- **Temporary files** (the before/after snapshots of the issue body) — they stay in the worktree you're standing in. They're scratch paper, not keepsakes.

## How it's built

```mermaid
flowchart TD
    A[Run save-plan] --> B{Is the plan in the current worktree?}
    B -- yes --> F[Use it]
    B -- no --> C{Is the plan in the issue's own worktree<br/>branch yaawn/&lt;issue&gt;?}
    C -- yes --> F
    C -- no --> D{Is the plan in the main copy?}
    D -- yes --> F
    D -- no --> E[Git worktree list failed?]
    E -- yes --> G[Fall back: check only current directory]
    E -- no --> H[Stop: no plan found — run /yaawn-create-plan first]
    F --> I{Several worktrees have it<br/>and current is not one of them?}
    I -- yes --> J[Stop: name the worktrees]
    I -- no --> K[Read plan + write summary next to it<br/>Temp files stay in current worktree<br/>Save to GitHub issue]
```

## The moving parts

- **`worktrees.ts`** (shared helper, lives in the implement-plan skill) — one function goes from private to public: `currentToplevel()`. It answers "which worktree am I standing in?"
- **`save-plan.ts`** — learns the three-stop search. The old functions that built file paths from the current directory (`planPath`, `humanReadablePath`) now ask the search where the plan lives first.
- **`SKILL.md`** — the instructions are rewritten to describe the new search, so the user knows the script handles it.
- **Tests** — a new `save-plan.test.ts` covers every path the search can take: found here, found there, found nowhere, found in two places, git is grumpy.
- **Package mirror** — every changed file is copied identically to `packages/agent-skills/agents/skills/` so the published npm package stays in sync.
- **Website** — the `/yaawn-save-plan` card and the Save stage bullets mention the worktree search.

## Shipping

No feature flag, no gradual rollout. The script is a tool you run by hand — you get the new behavior the next time you run it. If something's wrong, reverting the commit puts the old behavior back.

### Open Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision         | Choice                                                                                                                               | Rationale                                                                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy | Ship directly (no flag)                                                                                                              | CLI tooling change; the project has no feature-flag mechanism; new behavior is strictly better with a fallback to the old behavior when git fails; rollback is a revert |
| 2   | Domain access    | `save-plan.ts` owns plan-file resolution; imports worktree helpers (`registeredWorktrees`, `mainCopyFromPorcelain`, `branchWorktreeFromPorcelain`, `git`, `currentToplevel`) from `yaawn-implement-plan/scripts/worktrees.ts` | save-plan is the skill that reads plan files; worktrees.ts is the existing shared worktree utility already imported by verify-executed-plan                      |
| 3   | Search algorithm | Current worktree → issue's own worktree (branch `yaawn/<issue>`) → main copy                                                        | The worktree name matches the issue; usually exactly one holds the plan; no blind traversal of all worktrees needed                                               |
| 4   | Summary location | Next to the plan file in the same worktree                                                                                           | AC 6: "the step stores the summary with the plan file"                                                                                                             |
| 5   | Temp files       | Current worktree's `.yaawn/plans/`                                                                                                   | Working artifacts of the save operation, not plan artifacts                                                                                                        |
| 6   | Git failure      | Fall back to current-directory-only behavior                                                                                         | Today's behavior; no regression for projects that haven't converted to the bare-repo layout                                                                       |
| 7   | Issue inference  | Worktree-aware scan of candidate worktrees for `yaawn-*-plan.md`                                                                    | Same candidates as the plan-file search; one match uses it, several asks, none asks for the number                                                               |
| 8   | Tests            | Unit tests for path resolution + manual end-to-end from a different worktree                                                         | vitest pattern from `worktrees.test.ts`; end-to-end proves the AC behavior                                                                                        |

### Files to Change

- `.agents/skills/yaawn-save-plan/scripts/save-plan.ts`
- `.agents/skills/yaawn-save-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `.agents/skills/yaawn-save-plan/scripts/save-plan.test.ts`
- `packages/agent-skills/agents/skills/yaawn-save-plan/scripts/save-plan.ts`
- `packages/agent-skills/agents/skills/yaawn-save-plan/SKILL.md`
- `packages/agent-skills/agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `packages/agent-skills/agents/skills/yaawn-save-plan/scripts/save-plan.test.ts`
- `index.html`
- `styles.css`

### LLM Plan

1. **[save-plan]** Export `currentToplevel()` from `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts` — make the private function public so save-plan.ts can import it.
2. **[save-plan]** In `.agents/skills/yaawn-save-plan/scripts/save-plan.ts`, add worktree-aware plan-file resolution: import `registeredWorktrees`, `mainCopyFromPorcelain`, `branchWorktreeFromPorcelain`, `git`, and `currentToplevel` from `../../yaawn-implement-plan/scripts/worktrees.js`; add a `resolvePlanDir(issue)` function that checks the current worktree, the issue's own worktree (branch `yaawn/<issue>`), and the main copy in order; update `planPath()` and `humanReadablePath()` to use the resolved directory; keep `currentBodyPath()` and `newBodyPath()` relative to the current worktree.
3. **[save-plan]** In save-plan.ts, handle the edge cases: multiple candidate worktrees hold the plan and the user is in none of them → stop and name the worktree paths (AC 4); no candidate has the plan → stop with a clear message telling the user to run `/yaawn-create-plan` first, never rebuild a plan from a conversation (AC 5); `git worktree list` fails → fall back to current-directory-only behavior.
4. **[save-plan]** In save-plan.ts, make issue inference worktree-aware: when no issue number is given, scan the same candidate worktrees (current, issue's own per branch, main copy) for `yaawn-*-plan.md` files — one match uses it, several asks which one, none asks for the issue number.
5. **[save-plan]** Update `.agents/skills/yaawn-save-plan/SKILL.md` — step 1 describes the worktree search (current → issue's own → main copy, fallback, multiple/none cases); step 2 says the summary is written next to the plan file in the same worktree.
6. **[save-plan]** Add unit tests in `.agents/skills/yaawn-save-plan/scripts/save-plan.test.ts` — cover path resolution for all cases: plan found in current worktree, plan found in issue's own worktree, plan found in main copy, no plan anywhere, multiple candidates, git failure fallback. Follow the vitest pattern from `worktrees.test.ts`.
7. **[save-plan]** Mirror all changed and new files to `packages/agent-skills/agents/skills/` — identical copies of `save-plan.ts`, `SKILL.md`, `worktrees.ts`, and the new `save-plan.test.ts`.
8. **[save-plan]** Update `index.html` — add the worktree-search behavior to the `/yaawn-save-plan` skill card description and the Save stage's bullet list.

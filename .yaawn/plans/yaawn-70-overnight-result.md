--- summary

#70 done
# Summary: #70 — Add prototype work item type

## What happened

Think of yaawn as a factory line for work orders. It used to accept five kinds of orders: stories, refactors, spikes, bug reports, and other changes. Now it accepts a sixth: **prototypes**. A prototype is like a cardboard model of a house. You build just enough to show customers, you learn from what they say, and then you throw it away.

All 14 steps of the plan are done.

## What was built

- **A new issue form.** `.github/ISSUE_TEMPLATE/yaawn-prototype.md` asks for two things. The first is the goal: what you want to learn, your guess (the hypothesis), how much time you will spend, and what counts as success. The second is what you will build to test that guess.
- **Three new skills.** A skill is a set of instructions that an agent follows.
  - `/yaawn-write-prototype` helps you fill in the form in plain words.
  - `/yaawn-grill-prototype` asks hard questions about the experiment. For example: can the guess be proven wrong? Is the timebox fixed?
  - `/yaawn-extract-learnings` reads the finished prototype and sums up what you learned. Then it offers to turn those learnings into a real story. It refuses to run on issues that are not prototypes, on missing branches, and on branches with no changes.
- **Existing skills now spot the `Yaawn: Prototype` label** (the tag on the issue) and change how they work:
  - `/yaawn-prepare-plan` shows "Prototype" as a sixth choice.
  - `/yaawn-create-plan` leaves tests and code-quality steps out of prototype plans, because prototype code never ships.
  - `/yaawn-implement-plan` puts the work on a branch named `prototype/yaawn-<issue>-<slug>`, in a folder under `prototype/`. A branch is a separate line of work in git. When the run ends, it points you to `/yaawn-extract-learnings` instead of verification. The branch is never merged, and no pull request is opened.
  - `/yaawn-verify-executed-plan` stops right away on prototypes. It also stops if it cannot read the labels, so it never runs by mistake.
- **Docs.** The glossary, the product-owner persona, the project glossary, and the website (`index.html`) all mention prototypes now.
- **The published package.** Every change was copied into `packages/workflow/`, and a folder comparison confirms the two copies match.

## Safety

The issue title becomes part of the branch name and the folder path. That means a strange title could try to sneak in tricks like `..` or `/`. The title is cleaned so that only lowercase letters, digits, and dashes remain. If nothing is left after cleaning, it falls back to `prototype`. New tests check titles that try to escape the folder. The label must match `Yaawn: Prototype` exactly.

## Beyond the plan

The plan's file list did not include three files that had to change so the labels could reach the code that names branches: `targets.ts`, `overnight.ts`, and `groups.test.ts`. Each change was copied into the package too.

## Manual checks for you

- **manual ui test** (Definition of Done): open `index.html` and look at the new prototype entries, the three new skill cards, and the labels table.
- The `/yaawn-extract-learnings` card uses a new "Learning" tag, and `styles.css` was not changed. Check that the tag looks right.
- Run `/yaawn-verify-executed-plan`. No tests, builds, or lint ran tonight, by design. That includes the new tests in `worktrees.test.ts`.
- `yaawn-save-plan` still looks for the branch `yaawn/<issue>`, even for prototypes. This file was not in the plan. Decide whether it needs a follow-up.
- Review the extra changes in `targets.ts`, `overnight.ts`, and `groups.test.ts`.
### Review

# Review: #70

## Verdict

blocking: 1

The prototype workflow changes are largely aligned with the implementation plan, including new skills/templates and mirror updates, but there is one blocking branch-resolution defect in the lane runner. Everything in the working-tree diff outside `.yaawn/plans/` was reviewed, including untracked files.

## Findings

### 1. Prototype relaunch can report and use the wrong branch after issue-title changes

- **Severity:** blocking
- **Location:** `.agents/skills/yaawn-implement-plan/scripts/parallel.ts:229`
- **What is wrong:** The new prototype flow correctly reuses an existing worktree even when the issue title (and slug) changed (`issueWorktreeFromPorcelain`), but `laneBranch` is still recomputed from the current title. This can make lane output/reporting reference a different branch name than the branch actually checked out in the reused worktree, violating the relaunch-resume intent in the plan and risking incorrect follow-up actions by the developer.
- **Suggested change:** In `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`, stop deriving the lane branch purely from current title+labels; instead resolve and carry the actual existing branch when a worktree is reused (for example via a helper in `worktrees.ts` that returns both path and branch), then use that resolved branch consistently in `describeLane`, `laneReport`, and `ensureWorktree` (and mirror the same fix under `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`).

run result: all 1 targets done

worktree: /Users/markusfalk/projects/yaawn/yaawn-70-add-prototype-work-item-type-to-the-prep

branch: yaawn/70

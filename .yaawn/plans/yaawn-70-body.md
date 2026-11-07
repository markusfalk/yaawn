<!-- Who and Why. Talk about this during Refinement. -->

As a Product Owner, I want to create prototype work items that let me experiment and test feature ideas with customers before committing to a full implementation, so that I can validate ideas cheaply, learn what works, and turn those learnings into real stories.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** I am preparing a new work item
  - [ ] **When** I choose the prototype type
    - [ ] **then** I can define the experiment's goal, hypothesis, timebox, and success criteria
    - [ ] **then** the issue is saved with its own type label, separate from stories, refactors, spikes, bugs, and other changes
    - [ ] **then** the prototype is grilled on what it teaches, not on how it is built
- [ ] **Given** a prototype issue has a saved plan
  - [ ] **When** the plan is created
    - [ ] **then** the plan includes no test steps — no tests are planned or written
    - [ ] **then** the plan carries no code-quality requirements, because the code never goes to production
- [ ] **Given** a prototype issue is ready for implementation
  - [ ] **When** the overnight implementation runs
    - [ ] **then** all changes are made on a branch whose name starts with `prototype/`
    - [ ] **then** the branch is never merged to the main branch and no pull request is opened for it
- [ ] **Given** a prototype experiment is finished
  - [ ] **When** I want to capture what I learned
    - [ ] **then** I can extract learnings from the prototype issue and its branch
    - [ ] **then** I can turn those learnings into a story that implements what the experiment discovered

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of yaawn as a factory assembly line that turns ideas into finished work. Today the line accepts five kinds of work orders: stories, refactors, spikes, bug reports, and other changes. This plan adds a sixth kind: **prototypes** — throwaway experiments you build to test a feature idea with real customers before committing to the full build.

#### What changes

A prototype is like a cardboard mock-up of a house: you build just enough to walk customers through it, learn what works, and then throw it away. The prototype never ships. Its code lives on a branch that starts with `prototype/` and is never merged.

The plan adds four new pieces and updates six existing ones:

- **New issue template** — when you create a prototype issue, it asks for two things: the experiment's goal (what you want to learn, your hypothesis, how long you'll spend, and what success looks like) and what you'll actually build to test it.
- **New writer skill** (`/yaawn-write-prototype`) — helps you write those two fields in plain words, checks them for clarity, and saves the issue with a `Yaawn: Prototype` label.
- **New grill skill** (`/yaawn-grill-prototype`) — asks sharp questions about what the experiment teaches: is the goal a real learning goal, can the hypothesis be proven wrong, is the timebox fixed, are the success criteria measurable.
- **New learnings skill** (`/yaawn-extract-learnings`) — after the overnight build finishes, this reads the prototype's branch, summarizes what was learned, and offers to turn those learnings into a real story.

#### How the pipeline treats prototypes differently

Every skill in the pipeline reads the issue's `Yaawn: Prototype` label and adjusts:

- **Prepare-plan** shows "Prototype" as a sixth option in the type picker and routes it to the new writer and grill.
- **Create-plan** writes a plan with no test steps and no code-quality requirements — prototype code never goes to production, so testing it would be wasted effort.
- **Implement-plan** puts the work on a `prototype/yaawn-<issue>-<slug>` branch in a `prototype/` worktree directory, and its final message points to `/yaawn-extract-learnings` instead of `/yaawn-verify-executed-plan`.
- **Verify-executed-plan** refuses to run on prototypes — it stops with a clear message: prototypes are never verified or merged.

#### Rollout

Ships directly with no feature flag. The prototype type is brand new — no existing issues carry the label — so nothing changes until someone creates their first prototype. If something goes wrong, a revert undoes it.

#### Files

30 files across the working copy and the published package mirror: 1 new template, 3 new skills (writer, grill, learnings), 6 edited skills, 3 script files (branch naming + tests + call sites), 2 glossaries, 1 persona, 1 project glossary, and the website.

### Open Questions

| #   | Questions                                                       | Owner      | Answer |
| --- | --------------------------------------------------------------- | ---------- | ------ |
| 1   | Has the `Yaawn: Prototype` label been created in the repository? | @markusfalk | Yes — created |

### Design Decisions

| #   | Decision            | Choice                                                              | Rationale                                                                                                                                                             |
| --- | ------------------- | ------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy    | Ship directly (no flag)                                             | The prototype type is new; no existing issues carry the `Yaawn: Prototype` label, so the branch-naming and verify-skip changes affect nothing until someone creates a prototype; rollback means a revert |
| 2   | Domain access       | `Yaawn: Prototype` label on the issue                               | Every skill reads the issue's labels and branches on it — same mechanism as existing type labels; no new public API needed                                            |
| 3   | Learnings extraction | `/yaawn-extract-learnings <issue>` after `/yaawn-implement-plan`    | Replaces verify-executed-plan in the prototype pipeline; reads the issue and branch diff, summarizes learnings, offers to create a story                              |

### Files to Change

- `.github/ISSUE_TEMPLATE/yaawn-prototype.md`
- `.agents/skills/yaawn-write-prototype/SKILL.md`
- `.agents/skills/yaawn-grill-prototype/SKILL.md`
- `.agents/skills/yaawn-grill-prototype/references/prototype-checklist.md`
- `.agents/skills/yaawn-extract-learnings/SKILL.md`
- `.agents/skills/yaawn-prepare-plan/SKILL.md`
- `.agents/skills/yaawn-create-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/SKILL.md`
- `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `.agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `.agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `.agents/yaawn-glossary.md`
- `.agents/personas/yaawn-product-owner.md`
- `.yaawn/yaawn-project-glossary.md`
- `index.html`
- `packages/workflow/github/ISSUE_TEMPLATE/yaawn-prototype.md`
- `packages/workflow/agents/skills/yaawn-write-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-prototype/SKILL.md`
- `packages/workflow/agents/skills/yaawn-grill-prototype/references/prototype-checklist.md`
- `packages/workflow/agents/skills/yaawn-extract-learnings/SKILL.md`
- `packages/workflow/agents/skills/yaawn-prepare-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-create-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/parallel.ts`
- `packages/workflow/agents/skills/yaawn-verify-executed-plan/SKILL.md`
- `packages/workflow/agents/yaawn-glossary.md`
- `packages/workflow/agents/personas/yaawn-product-owner.md`

### LLM Plan

1. **[Issue templates]** Create `.github/ISSUE_TEMPLATE/yaawn-prototype.md` — frontmatter `labels: ["Yaawn: Prototype", "Yaawn: To Be Refined"]`, body with `## Goal` (the experiment's goal, hypothesis, timebox, and success criteria) and `## What Will Be Built` (the experiment description) sections, plus the standard `## Implementation Plan` section matching the other templates' structure.
2. **[Writer skills]** Create `.agents/skills/yaawn-write-prototype/SKILL.md` — uniform writer shape following the existing `yaawn-write-*` pattern: "Hard Rule: No Code, Ever"; draft the two fields (`## Goal` and `## What Will Be Built`); light grill; quality check (goal is a single experiment in plain words, what-will-be-built describes the experiment not the implementation, zero code, small enough for a timebox, the work is a prototype not a spike); approve and save with the prototype template via `--body-file`.
3. **[Grill skills]** Create `.agents/skills/yaawn-grill-prototype/SKILL.md` and `references/prototype-checklist.md` — product-owner persona; light grill on the two template fields only: is the goal a real learning goal, is the hypothesis falsifiable, is the timebox fixed, are the success criteria measurable, does what-will-be-built actually test the hypothesis; never asks about code, files, or technical approach; re-routes to prepare-plan's picker when the type is wrong.
4. **[Plan skills]** Create `.agents/skills/yaawn-extract-learnings/SKILL.md` — invoked as `/yaawn-extract-learnings <issue>` after `/yaawn-implement-plan` finishes; reads the prototype issue and its `prototype/` branch diff; summarizes what was learned; offers to create a story issue from the learnings; refuses with clear messages on non-prototype issues ("this issue is not a prototype"), missing branches ("no prototype branch found, run /yaawn-implement-plan first"), and empty diffs ("the branch has no changes, nothing to learn from").
5. **[Prepare-plan]** Update `.agents/skills/yaawn-prepare-plan/SKILL.md` — add a prototype row to the "Work item types" routing table (`Yaawn: Prototype` label, `/yaawn-write-prototype` writer, `/yaawn-grill-prototype` grill, handoff `/yaawn-create-plan`); add the picker option "Prototype — build a throwaway version of a feature idea to test with customers and learn what works"; update the "Not sure / none of these" guidance to mention prototypes; update the "five types" count to six.
6. **[Create-plan]** Update `.agents/skills/yaawn-create-plan/SKILL.md` — detect the `Yaawn: Prototype` label on the issue; for prototypes, the grill-design session skips the verification and clean-code branches; the plan uses the same template but the LLM Plan steps never include test steps or code-quality requirements; add a Design Decisions row noting that learnings will be extracted after implementation via `/yaawn-extract-learnings <issue>` and that verify-executed-plan is skipped for prototypes.
7. **[Implement-plan]** Update `.agents/skills/yaawn-implement-plan/scripts/worktrees.ts` — extend `branchName(issue)` to `branchName(issue, labels, title)`: when labels include `Yaawn: Prototype`, return `prototype/yaawn-<issue>-<slug>`; otherwise return `yaawn/<issue>` as today; apply the same label-based prefix to the worktree path function so prototype worktrees land under a `prototype/` subdirectory of the project root; update both call sites (worktrees.ts:225, :289).
8. **[Implement-plan]** Update `.agents/skills/yaawn-implement-plan/scripts/worktrees.test.ts` — add tests for the prototype branch name (`prototype/yaawn-<issue>-<slug>`) and the prototype worktree path; keep existing tests passing with the default `yaawn/<issue>` behavior.
9. **[Implement-plan]** Update `.agents/skills/yaawn-implement-plan/scripts/parallel.ts` — pass the issue's labels and title to `branchName` at both call sites; use the `prototype/` worktree path for prototype issues; the lane result and summary note that the branch is never merged.
10. **[Implement-plan]** Update `.agents/skills/yaawn-implement-plan/SKILL.md` — in step 6 (Final result), for issues labelled `Yaawn: Prototype`, print "run `/yaawn-extract-learnings <issue>`" instead of "run `/yaawn-verify-executed-plan <issue>`" and note that the branch is never merged to main and no pull request is opened.
11. **[Verify]** Update `.agents/skills/yaawn-verify-executed-plan/SKILL.md` — at pre-flight, detect the `Yaawn: Prototype` label and stop with a clear message: prototypes are never verified or merged — extract learnings with `/yaawn-extract-learnings` instead; fail closed, never open a pull request.
12. **[Shared docs]** Update `.agents/yaawn-glossary.md` — add the Prototype term (`- **Prototype** — a time-boxed, throwaway build of a feature idea to test with customers and learn what works, before committing to a full implementation. Runs on a \`prototype/\` branch that is never merged; learnings are extracted into a story.`); update the "Work item type" entry (five → six types, add prototype); update the "Conceptual grilling" entry (add `/yaawn-grill-prototype`). Update `.agents/personas/yaawn-product-owner.md` — add prototype to the type list ("stories, refactors, spikes, bug reports, prototypes, and other changes") and add a line about prototype fields (goal, what-to-be-built). Update `.yaawn/yaawn-project-glossary.md` — add the Prototype term in alphabetical order.
13. **[Website]** Update `index.html` — add prototype to the stage 01 types list (~line 192); add prototype to the `/yaawn-prepare-plan` skill cell (~line 442); add `Yaawn: Prototype` to the Required Labels table (~line 1204) with description "Throwaway experiments to test feature ideas with customers"; add three new skill cells for `/yaawn-write-prototype`, `/yaawn-grill-prototype`, and `/yaawn-extract-learnings` in the skills grid; reword "none of the four types" to "none of the other types".
14. **[Package mirror]** Mirror every change in `packages/workflow/` per AGENTS.md's dual-copy rule — new template at `packages/workflow/github/ISSUE_TEMPLATE/yaawn-prototype.md`; three new skills under `packages/workflow/agents/skills/`; edited skills, glossary, and persona under `packages/workflow/agents/`; verify the trees are in sync with `diff -r .agents/skills packages/workflow/agents/skills`, `diff -r .agents/personas packages/workflow/agents/personas`, and `diff .agents/yaawn-glossary.md packages/workflow/agents/yaawn-glossary.md`.

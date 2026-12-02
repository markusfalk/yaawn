<!-- Who and Why. Talk about this during Refinement. -->

As a Developer, I want the pull requests the yaawn pipeline opens in my repository to be titled like conventional commits — a type prefix mapped from the issue's type, a scope naming the domains the change touches, and the issue's full title as the subject — and labeled with the issue's type label, so that my pull request list reads like a changelog and I can see at a glance what each pull request changes.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an issue of a type that opens a pull request (story, bug report, refactor, other change)
  - [ ] **When** the pipeline opens the pull request
    - [ ] **then** the title is a conventional commit: a type prefix mapped from the issue's type (story issues get the feature type, bug issues the fix type, refactor issues the refactor type, other changes the chore type), a scope listing every domain the change touches derived from the files the pull request changes, and the issue's full title verbatim as the subject
    - [ ] **then** the pull request carries the issue's own type label
- [ ] **Given** that branch and worktree names are built from the issue number and the issue title's slug
  - [ ] **When** the pull request title and labels are set
    - [ ] **then** branch and worktree naming is unchanged — the slug keeps working as the identifier everywhere it is used today
- [ ] **Given** a pull request for the issue's branch already exists
  - [ ] **When** the pipeline runs again
    - [ ] **then** the existing pull request's title and labels are left as they are — the new format applies only when the pull request is created

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How is the changed domain derived from the files a pull request changes in an arbitrary consumer repo (path grouping, ordering)? | /yaawn-grill-design |        |
| 2   | What is the exact title layout when several domains are listed (separator, order)? | /yaawn-grill-design |        |
| 3   | Must the website and docs document the new pull request title format? | /yaawn-design |        |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Persona | Developer | The Developer runs yaawn in their repo and triages the pull requests the pipeline opens |
| 2   | Type prefix mapping | story → feature type, bug → fix type, refactor → refactor type, other → chore type | The natural conventional-commit type for each issue type; spikes and prototypes never open a PR |
| 3   | Scope in the title | Derived from the files the PR changes; multi-domain PRs list all changed domains | Names the changed area in any consumer repo, not only yaawn's own domains |
| 4   | Subject | The issue's full title verbatim, no truncation | The issue title is the canonical subject; cutting it loses information |
| 5   | PR label | The issue's own type label (e.g. Yaawn: Story) | Same vocabulary on PR and issue; no new label set to maintain |
| 6   | Re-run behavior | The format applies only at PR creation; existing PRs are left untouched | Re-titling an open PR mid-review would confuse reviewers |
| 7   | Slug as identifier | Branch and worktree naming stay exactly as they are | Nothing looks PRs up by title today — the branch is resolved by issue number — so only the PR title changes |
| 8   | Issue without a type label at PR-open | Out of scope for this story | The pipeline only opens PRs for typed issues; spikes and prototypes never reach this step |
| 9   | Value type | Efficiency | Faster PR triage: change type and area are visible without opening each PR |
| 10  | Rollout flag | flag: no | Small additive metadata change — PR title and labels only, no code path to protect |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

<!-- Who and Why. Talk about this during Refinement. -->

As a Maintainer, I want every new issue's branch to carry the same name as its worktree folder and its pull request, so that one name — the issue number plus its title slug — identifies the branch, the worktree, and the PR's source branch end-to-end, and I never have to translate between a bare issue-number branch and a slugged folder.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** a new issue is refined or planned
  - [ ] **When** its worktree is created
    - [ ] **then** the branch shares the worktree folder's name, built from the issue number and the same title slug: branch yaawn/<number>-<slug>, folder yaawn-<number>-<slug>
- [ ] **Given** an issue worktree exists on that branch
  - [ ] **When** the branch is pushed and the pull request is opened
    - [ ] **then** the pull request's source branch shows that same name, and the PR title is unchanged
- [ ] **Given** a yaawn step resumes, verifies, or cleans up an issue
  - [ ] **When** it looks up or prints the issue's branch and worktree
    - [ ] **then** one shared name resolves both
- [ ] **Given** the workflow documentation describes issue branches and worktrees
  - [ ] **When** a maintainer reads the naming convention
    - [ ] **then** it describes the single shared naming scheme

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does lookup resolve an issue's branch and worktree by the single shared name? | /yaawn-grill-design | |
| 2 | How do verify and cleanup treat old-style yaawn/<n> branches that may break? | /yaawn-grill-design | |
| 3 | Which docs and glossary entries must describe the single naming scheme? | /yaawn-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Persona | Maintainer | Role file maintainer.role.md; the story serves improving the yaawn workflow project |
| 2 | Branch naming [ADR] | Branch keeps the yaawn/ prefix plus slug (yaawn/<n>-<slug>); folder stays flat (yaawn-<n>-<slug>) | The folder cannot carry the slash; the slug carries the readability value |
| 3 | Name lifecycle | Name fixed at worktree creation | A later rename would break pushed branches and open PRs |
| 4 | Prototypes | Unchanged | prototype/ branches already carry the slug and are never merged |
| 5 | PR title | Unchanged | The PR is identified by its source branch |
| 6 | Legacy branches | Old-style yaawn/<n> branches may break; no backwards compatibility | Pre-1.0, consistent with installer ADR yaawn-0003; in-flight branches are finished |
| 7 | Consumers | Naming ships to all consumer projects | It is part of the @yaawn/workflow package |
| 8 | Value type | Efficiency | Removes the mental translation between a bare issue-number branch and a slugged folder |
| 9 | Rollout flag | flag: no | Pre-1.0, no compat needed |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

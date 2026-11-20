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

#### What changes

Today, a new issue's branch is named `yaawn/<number>` while its worktree folder is `yaawn-<number>-<slug>` — two different names for the same thing. The plan changes the branch to `yaawn/<number>-<slug>`, so one shared name — the issue number plus a short slug of the title — identifies the branch, the worktree folder, and the pull request's source branch. The folder keeps its flat form because a folder name cannot contain a slash.

#### How the pieces fit together

One naming library inside `@yaawn/workflow` becomes the single place that builds the shared name, and every skill script reads from it instead of building names itself. Lookup finds a worktree by the exact slugged branch and, when that is missing, falls back to any branch starting with `yaawn/<number>-`. Cleanup reads the branch the worktree actually has checked out, instead of recomputing a name that may have changed. The pull request step reuses the same naming, so the PR is tied to its source branch by the one name. Because the agent payload lives in two copies, the edited payload is mirrored into `.yaawn/` with `npm run sync:self`.

```mermaid
flowchart LR
    Issue["Issue: number + title slug"] --> Name["One shared name"]
    Name --> Branch["Branch yaawn/&lt;n&gt;-&lt;slug&gt;"]
    Name --> Folder["Worktree folder yaawn-&lt;n&gt;-&lt;slug&gt;"]
    Name --> PR["PR source branch"]
```

```mermaid
flowchart TD
    Lookup["Lookup an issue by name"] --> Exact{"Exact slugged branch found?"}
    Exact -- "yes" --> Use["Use that worktree and branch"]
    Exact -- "no" --> Prefix["Fall back to any yaawn/&lt;n&gt;-* prefix"]
    Prefix --> Use
```

#### From today to the new state

New worktrees get the slugged branch from creation, and the name is fixed at creation because renaming later would break pushed branches and open PRs. Old-style `yaawn/<number>` branches are no longer matched — accepted before the 1.0 release, with in-flight branches finished first — but old worktrees still clean up, because cleanup reads the actual checked-out branch. Number-only lookup still works through the prefix fallback. Prototype branches already carry a slug and stay unchanged.

#### Verification

The whole test suite (`npm test`) proves the change at the library's public API and the skill-script boundaries: new worktrees branch as `yaawn/<number>-<slug>` matching their folder, the PR's source branch shows that name with the title unchanged, one name resolves both branch and worktree, and the docs describe the single scheme.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | How does lookup resolve an issue's branch and worktree by the single shared name? | /yaawn-grill-design | Exact slugged branch match when title+labels are known, with a `yaawn/<n>-*` prefix fallback on rename; number-only lookup (`anyIssueWorktreeFromPorcelain`) matches any `yaawn/<n>-*` prefix |
| 2 | How do verify and cleanup treat old-style yaawn/<n> branches that may break? | /yaawn-grill-design | Cleanup reads the worktree's actual checked-out branch from porcelain, so an old-style worktree still removes cleanly; lookup no longer matches the slugless `yaawn/<n>` — the accepted pre-1.0 break |
| 3 | Which docs and glossary entries must describe the single naming scheme? | /yaawn-design | `.yaawn/yaawn-worktrees.md`, the five pipeline SKILL.md files, `.yaawn/adr/git/yaawn-0001`, and the "Issue worktree" glossary entry, mirrored into `packages/workflow` per the dual-copy ADR |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Rollout strategy | Ship directly (no flag) | Pre-1.0, no compat needed (flag: no recorded in /yaawn-refine) |
| 2 | Domain access | Shared naming lib public API (`branchName`/`worktreeName` in `packages/workflow/agents/lib/yaawn-worktree-names.ts`) for all changes | The 10 skill scripts consume the existing API — no cross-domain calls, no API extension needed |
| 3 | Branch naming [ADR] | Branch `yaawn/<n>-<slug>`, folder `yaawn-<n>-<slug>` | The folder cannot carry the slash; the slug carries the readability value (from issue); recorded by updating `.yaawn/adr/git/yaawn-0001` in place |
| 4 | Lookup | Exact slugged match; `yaawn/<n>-*` prefix fallback on rename and for number-only lookup | One shared name resolves worktree and branch; the prefix pins the issue number exactly |
| 5 | Cleanup | Actual checked-out branch read from the porcelain entry in `classifyRemoval`/`removeIssueWorktree` | The computed `branchName(issue)` would be wrong after the change; old-style worktrees still remove cleanly |
| 6 | Legacy branches | Old-style `yaawn/<n>` branches may break; no backwards compatibility | Pre-1.0, consistent with installer ADR yaawn-0003; in-flight branches are finished (from issue) |
| 7 | Prototypes | Unchanged | `prototype/` branches already carry the slug and are never merged (from issue) |
| 8 | PR title | Unchanged; `pullRequestTitle` delegates to the lib naming | The PR is identified by its source branch (from issue) |
| 9 | Name lifecycle | Name fixed at worktree creation | A later rename would break pushed branches and open PRs (from issue) |
| 10 | Consumers | Naming ships in `@yaawn/workflow`: edit `packages/workflow/agents/`, mirror with `npm run sync:self` | It is part of the @yaawn/workflow package (from issue) |

### Files to Change

- `packages/workflow/agents/lib/yaawn-worktree-names.ts`
- `packages/workflow/agents/lib/yaawn-worktree-names.test.ts`
- `packages/workflow/agents/lib/yaawn-porcelain.ts`
- `packages/workflow/agents/lib/yaawn-porcelain.test.ts`
- `packages/workflow/agents/lib/yaawn-worktree-removal.ts`
- `packages/workflow/agents/lib/yaawn-worktree-removal.test.ts`
- `packages/workflow/agents/lib/yaawn-worktree-check.ts`
- `packages/workflow/agents/lib/yaawn-start-point.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/settings.test.ts`
- `packages/workflow/agents/skills/yaawn-document/scripts/save-plan.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/metrics-commit.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/target-run.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/cli/src/cli/run-metrics-report.test.ts`
- `packages/workflow/cli/src/cli/run-metrics.test-harness.ts`
- `packages/workflow/cli/src/metrics/index.test.ts`
- `packages/workflow/cli/src/metrics/outcomes.test.ts`
- `packages/workflow/cli/src/sync/payload.test.ts`
- `packages/workflow/agents/yaawn-worktrees.md`
- `packages/workflow/agents/skills/yaawn-design/SKILL.md`
- `packages/workflow/agents/skills/yaawn-document/SKILL.md`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/agents/skills/yaawn-refine/SKILL.md`
- `packages/workflow/agents/skills/yaawn-verify/SKILL.md`
- `.yaawn/adr/git/yaawn-0001-issue-worktrees-live-inside-the-project.adr.md`
- `.yaawn/yaawn-project-glossary.md`

### LLM Plan

1. **[naming lib]** Vertical slice: change `branchName()` in `packages/workflow/agents/lib/yaawn-worktree-names.ts` to return `yaawn/<n>-<slug>` for non-prototypes (fallback `yaawn/<n>` on an empty slug, matching `worktreeName`), and update `packages/workflow/agents/lib/yaawn-worktree-names.test.ts` so the lib's public API is green with the slugged name before any other change.
2. **[lookup lib]** In `packages/workflow/agents/lib/yaawn-porcelain.ts`, match any `yaawn/<n>-*` prefix in `anyIssueWorktreeFromPorcelain` (number-only lookup), and fall back to any `yaawn/<n>-*` when the exact slugged branch is absent in `issueWorktreeFromPorcelain` and `issueWorktreeAndBranchFromPorcelain` (rename resume, extending the prototype behavior to all issues); update `yaawn-porcelain.test.ts`.
3. **[cleanup]** In `packages/workflow/agents/lib/yaawn-worktree-removal.ts`, take the branch from the worktree's porcelain entry in `classifyRemoval` and `removeIssueWorktree` instead of computing `branchName(issue)`; adjust the `verify.ts` removal caller as the facts flow requires; update `yaawn-worktree-removal.test.ts` and `verify.test.ts`.
4. **[verify]** In `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts`, make `pullRequestTitle` delegate to the lib's `branchName` naming so the PR title and the source branch share one name; update `pull-request.test.ts`.
5. **[tests]** Update the remaining hard-coded `yaawn/<n>` expectations in the skill-script and cli test files listed under Files to Change (`save-plan.test.ts`, `metrics.test.ts`, `metrics-commit.test.ts`, `target-run.test.ts`, `parallel.test.ts`, `settings.test.ts`, `yaawn-start-point.test.ts`, `run-metrics-report.test.ts`, `run-metrics.test-harness.ts`, `metrics/index.test.ts`, `metrics/outcomes.test.ts`, `payload.test.ts`).
6. **[package]** Run `npm run sync:self` to mirror the edited `packages/workflow/agents/` payload into `.yaawn/`; `sync-self.test.ts` must pass, proving the dual copy is identical.
7. **[docs]** Describe the single scheme `yaawn/<n>-<slug>` / `yaawn-<n>-<slug>` in `packages/workflow/agents/yaawn-worktrees.md`, the five pipeline SKILL.md files under `packages/workflow/agents/skills/`, the "Issue worktree" entry in `.yaawn/yaawn-project-glossary.md`, and update `.yaawn/adr/git/yaawn-0001-issue-worktrees-live-inside-the-project.adr.md` in place (fresh date, accepted status) to record the slugged branch naming.
8. **[verification]** Run `npm test` for the whole suite — every acceptance criterion is proven at the lib public API and the skill-script boundaries: new worktrees branch as `yaawn/<n>-<slug>` matching their folder, the PR source branch shows that name with the title unchanged, number-only lookup resolves both, and the docs describe the one scheme.

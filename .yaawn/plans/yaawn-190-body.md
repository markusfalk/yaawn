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

Today, when the pipeline opens a pull request, it gets a plain title and no label. After this change, every pull request the pipeline opens is titled like a conventional commit — a type prefix, a scope naming the changed areas, and the issue's full title as the subject — and it carries the issue's own type label. Branch and worktree naming stay exactly as they are; only the pull request's title and labels change.

#### How the pieces fit together

Three pieces work together at the moment a pull request is created. The work-item types gain a commit type for each issue type: story becomes `feat`, bug becomes `fix`, refactor stays `refactor`, and other changes become `chore`. A new helper reads the files the pull request changes (from `git diff` against the base branch) and turns each file's first path segment into a domain name, skipping generic container folders like `packages`, `src`, and `apps` in favor of the segment below; the domains are slugified, deduplicated, and sorted alphabetically, and root-level files add no scope. The pull-request script then joins the parts into one title — `<type>(<domain1>,<domain2>): <issue title>` — and passes the issue's type label to `gh pr create --label`.

#### When something is missing

The new format applies only when a pull request is created: if a pull request for the issue's branch already exists, it is found and left untouched. If the diff fails or lists no files, the pipeline logs a warning and opens the pull request without a scope (`type: title`). If the issue has no type, it falls back to the `chore` prefix, opens without a label, and logs a warning — a defensive path, because the pipeline only opens pull requests for typed issues.

#### Keeping it safe

The title and the label reach `gh pr create` only as separate array arguments through the `execFileAsync` helper — never inside a shell string. An issue title therefore cannot inject commands into the shell.

#### How we know it worked

A happy-path test asserts the exact `gh pr create` argument array for a story pull request that changes `packages/workflow` files. Further tests cover the fallbacks above, and the work-item-type tests assert the commit-type mapping for every issue type.

#### The flow at a glance

```mermaid
flowchart TD
    A["Pipeline opens a pull request for an issue"] --> B["Map the issue type to a commit prefix"]
    B --> C["Derive the changed domains from the diff against the base branch"]
    C --> D["Build the title: prefix, scopes, issue title verbatim"]
    D --> E["gh pr create with the title and the issue's type label"]
    B -. "untyped issue: chore prefix, no label, warning" .-> D
    C -. "diff failed or empty: warn, open without scope" .-> D
```

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | How is the changed domain derived from the files a pull request changes in an arbitrary consumer repo (path grouping, ordering)? | /yaawn-grill-design | First path segment per changed file; generic containers (`packages`, `src`, `apps`) are skipped for the segment below; slugified, deduped, sorted alphabetically; root-level files add no scope |
| 2   | What is the exact title layout when several domains are listed (separator, order)? | /yaawn-grill-design | `<type>(<domain1>,<domain2>): <issue title>` — comma without space, alphabetical; single domain `type(domain): title`; no domains `type: title` with the scope omitted |
| 3   | Must the website and docs document the new pull request title format? | /yaawn-design | No — the PR title format is pipeline metadata, not a website concept; ADR yaawn-0002 stands unreversed and `index.html` stays out of the files |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | Small additive metadata change — PR title and labels only, no code path to protect (`flag: no` recorded in /yaawn-refine) |
| 2   | Domain access | Workflow domain only; the public API stays the `lib/yaawn-*.ts` payload | No change crosses a domain boundary, so no API extension is needed |
| 3   | Type prefix mapping | A `commitType` field on each `WorkItemType`: story → `feat`, bug → `fix`, refactor → `refactor`, other → `chore` | The mapping lives in the single source of work-item types; spikes and prototypes never open a PR |
| 4   | Scope derivation | First path segment of each changed file, skipping containers `packages`/`src`/`apps` for the segment below; slugified, deduped, alphabetical; root-level files add none | Changed files come from `git diff <base> --name-only` (the pattern review-diff.ts already uses); works in any consumer repo without config, and yaawn's own payload PRs read `workflow` |
| 5   | Title layout | `<type>(<domain1>,<domain2>): <issue title verbatim>` | Multiple domains comma-separated without space in one scope token, alphabetical; single domain `type(domain): title`; no domains `type: title` |
| 6   | Scope slug rule | Lowercase; each run of non-`[a-z0-9]` becomes a single `-`; leading/trailing dashes trimmed | Same style as `titleSlug` in `lib/yaawn-worktree-names.ts` |
| 7   | Subject | The issue's full title verbatim, no truncation | The issue title is the canonical subject; cutting it loses information |
| 8   | PR label | The issue's own type label, passed as `gh pr create --label` | `labels ∩ workItemTypes[].typeLabel`; same vocabulary on PR and issue, no new label set |
| 9   | Re-run behavior | The format applies only at PR creation | An existing PR is found by branch (`openPullRequestUrl`) and left untouched |
| 10  | Untyped issue at PR open | Fall back to prefix `chore`, open without `--label`, log a warning | Defensive path only — the pipeline opens PRs for typed issues; it must not crash verify |
| 11 | Diff failure or empty diff | Log a warning and open scopeless (`type: <title>`) | Metadata degrades; the already verified PR still opens |
| 12  | Branch and worktree naming | Unchanged — `yaawn/<n>-<slug>` stays the identifier | PRs are resolved by issue number through the branch (ADR yaawn-0001); only the PR title changes |
| 13  | Security (A05) | Title and label reach `gh pr create` only as array arguments via `execFileAsync` in `lib/yaawn-gh.ts` | Never interpolated into a shell string, so an issue title cannot inject commands |

### Files to Change

- `packages/workflow/agents/lib/yaawn-work-item-types.ts`
- `packages/workflow/agents/lib/yaawn-work-item-types.test.ts`
- `packages/workflow/agents/lib/yaawn-changed-domains.ts`
- `packages/workflow/agents/lib/yaawn-changed-domains.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/pull-request.test.ts`

### LLM Plan

1. **[workflow]** Vertical slice — conventional PR title and label at creation: add `commitType` to each entry of `workItemTypes` in `lib/yaawn-work-item-types.ts`; add `lib/yaawn-changed-domains.ts` (path segment → slug with the container skip list, and scope building from `git diff <base> --name-only`); rework `pullRequestTitle`/`createPullRequest` in `skills/yaawn-verify/scripts/pull-request.ts` to build `<type>(<scopes>): <issue title>` and pass `--label <type label>`. One happy-path test in `pull-request.test.ts` asserts the exact `gh pr create` argument array for a story PR changing `packages/workflow` files — green before any further test.
2. **[workflow]** Edge cases in `pull-request.ts` and `yaawn-changed-domains.ts`: no changed domains → `type: title`; untyped issue → `chore`, no `--label`, warning; diff failure or empty diff → warn and open scopeless; slug rule lowercase/dashes. Covered by tests in `pull-request.test.ts` and `yaawn-changed-domains.test.ts`.
3. **[workflow]** Assert the `commitType` mapping for every work-item type in `lib/yaawn-work-item-types.test.ts`, alongside the existing type-list checks.

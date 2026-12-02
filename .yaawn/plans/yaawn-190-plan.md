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

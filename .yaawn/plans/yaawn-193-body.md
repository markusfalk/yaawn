## Goal

Bring the yaawn project's SonarCloud report to zero open CRITICAL and MAJOR findings (27 today) by restructuring the flagged source code, with no change to user-visible behavior.

**Why now:** Every SonarCloud scan re-reports the same 27 findings, so genuinely new critical/major findings get buried in the noise; the maintainer pays the triage cost on every scan.

**Done means:** SonarCloud (checked via the connected MCP) reports zero open CRITICAL and MAJOR issues for the project; the existing test/lint/build suite passes unchanged; the existing tests define behavior — any user-facing output change is out of scope and moves to a bug report.

**Value type:** Future — pays down quality debt so every scan stays a trustworthy signal and future changes land safely.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today the code-quality scanner (SonarCloud) reports 27 open findings of its two most severe kinds (CRITICAL and MAJOR) in the yaawn code. This change rewrites the flagged code so every one of those findings disappears. What the code does for users stays exactly the same — the existing tests already describe that behavior, so if they still pass, nothing user-visible changed.

#### How the fixes fit together

The 27 findings fall into a handful of repeated patterns, and each pattern gets one fix that is applied everywhere it appears:

- Sorting without a comparator: every `sort()` call gets a small shared helper that compares strings with `localeCompare` (compares the way the reader's language expects). The helper lives once in the agent payload and once in the cli, because the cli is not allowed to import from the agent payload; the root sync script uses the comparison inline.
- A loop whose stop condition and counter disagree: rewritten as a `while` loop, so the counter being tested is the one the loop body advances. This is cosmetic — the behavior is unchanged.
- Function references passed straight into iterator methods like `map` or `filter`: wrapped in small arrow functions so the binding stays explicit.
- Five functions too tangled to read at a glance: each is split into named helper functions, one per group of branches, so every function reads as a short list of steps.
- One timer that starts inside its own constructor: moved into an explicit `start()` step called right after construction.
- The website's inline script: the deeply nested callbacks around the owl animation are flattened into named functions, and attribute reads switch to `.dataset`. The script stays inline.

#### From today to the new state

Today every scan re-reports the same 27 findings, so genuinely new ones get buried. After this change the same scan reports zero open CRITICAL and MAJOR findings. The generated `.yaawn/` copy is never edited — fixes land only in the source-of-truth files, and the sync script copies them over from there.

#### How we check it

Re-run the SonarCloud scan through the connected MCP and confirm zero open CRITICAL and MAJOR issues remain, then run the existing test, lint, and build suite unchanged. That pair is the done-ness check for this issue.

#### The shape of the change

```mermaid
flowchart LR
    F["27 open CRITICAL/MAJOR findings"] --> P["One fix per repeated pattern"]
    P --> W["website inline script"]
    P --> R["root sync script"]
    P --> A["agent payload"]
    P --> C["cli"]
    W --> V["SonarCloud rescan + existing suite: zero open CRITICAL/MAJOR"]
    R --> V
    A --> V
    C --> V
```

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1   | Does fixing the loop whose stop condition does not match its incrementer change runtime behavior (verify against the existing tests)? | /yaawn-grill-design | No — the mismatch is cosmetic (the body advances the tested `lineStart`, so the loop terminates); the while-loop restructure changes no behavior and the existing tests pin it |
| 2   | One shared locale-compare comparator helper for all sort call sites, or a comparator per call site? | /yaawn-grill-design | Per-domain helpers: `compareStrings` in `packages/workflow/agents/lib/yaawn-sort.ts` (6 agents-side sites) and in `packages/workflow/cli/src/compare-strings.ts` (2 cli sites), plus an inline comparator in `scripts/sync-self.mjs` — no single shared home exists because cli cannot import `agents/` |
| 3   | How to cut cognitive complexity in the five flagged functions — extract helpers or early returns? | /yaawn-grill-design | Extract named helpers per branch group in each of the five functions |
| 4   | How to restructure the website's inline script (extract to an external file vs fix inline)? | /yaawn-grill-design | Fix inline — flatten the >5-deep nesting into named functions and switch to `.dataset`; no extraction, CSP meta untouched |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Rollout strategy | Ship directly (no flag) | Pure refactor; existing tests pin behavior; nothing to roll back (`flag: no` recorded in /yaawn-refine) |
| 2   | Domain access | Each cluster fixed in its own bounded context; comparators as per-domain helpers (`agents/lib` + `cli/src`) plus inline in `sync-self.mjs` | cli cannot import `agents/` (tsconfig rootDir=src, published dist self-contained); the fixes make no cross-domain calls |
| 3   | No tests | Pure refactor — the existing suite pins behavior, no new tests | Done is zero open CRITICAL/MAJOR on SonarCloud plus a green existing suite; tests define behavior |
| 4   | Scope | All 27 open CRITICAL+MAJOR findings, one issue | 9 sort findings share one fix pattern; the complexity findings are related refactors |
| 5   | Fix vs triage | Fix all findings in code | No SonarCloud accepts, false positives, or exclusions |
| 6   | Copy rule | Source-of-truth payload only; never the generated `.yaawn/` copy | ADR yaawn-0001 (package domain); verified no finding sits under `.yaawn/` |
| 7   | Loop finding | Restructure to a while loop — no behavior change | S1994's compliant fix tests the counter that advances; existing tests pin behavior |
| 8   | Website sync | `index.html` touched only for its flagged inline-script findings; no concept change | ADR yaawn-0002 (website domain) — the website doc sync applies only to concept changes |

### Files to Change

- `index.html`
- `scripts/sync-self.mjs`
- `packages/workflow/agents/lib/yaawn-sort.ts`
- `packages/workflow/agents/lib/yaawn-main-merge.ts`
- `packages/workflow/agents/lib/yaawn-review-perspectives.ts`
- `packages/workflow/agents/lib/yaawn-tokens.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/unguarded-files.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts`
- `packages/workflow/cli/src/compare-strings.ts`
- `packages/workflow/cli/src/config/strict-json.ts`
- `packages/workflow/cli/src/metrics/aggregates.ts`
- `packages/workflow/cli/src/metrics/issue-details.ts`
- `packages/workflow/cli/src/metrics/issue-picker.ts`
- `packages/workflow/cli/src/metrics/perspectives.ts`
- `packages/workflow/cli/src/metrics/report.ts`
- `packages/workflow/cli/src/sync/projects.ts`

### LLM Plan

1. **[website]** `index.html` — flatten the more-than-5-deep nested callbacks around the owl animation timers (S2004 at :3921) into named functions inside the existing inline `<script>`, and switch `getAttribute("data-…")` to `.dataset` at :3477 and :3952 (S7761 x2). No extraction; the CSP meta tag stays untouched.
2. **[root script]** `scripts/sync-self.mjs` (line 110) — `drift.sort()` becomes `drift.sort((a, b) => a.localeCompare(b))` (S2871).
3. **[agent payload]** Add `packages/workflow/agents/lib/yaawn-sort.ts` exporting `compareStrings` (`(a, b) => a.localeCompare(b)`) and use it at the six agents-side sort sites: `packages/workflow/agents/lib/yaawn-main-merge.ts` (line 613), `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.ts` (line 110), `packages/workflow/agents/skills/yaawn-implement/scripts/repair-guard.ts` (lines 454 and 612), `packages/workflow/agents/skills/yaawn-implement/scripts/unguarded-files.ts` (lines 278 and 282) (S2871 x6).
4. **[cli]** Add `packages/workflow/cli/src/compare-strings.ts` exporting the same `compareStrings` (cli cannot import `agents/`) and use it at `packages/workflow/cli/src/config/strict-json.ts` (line 124) and `packages/workflow/cli/src/metrics/aggregates.ts` (line 159) (S2871 x2).
5. **[cli]** `packages/workflow/cli/src/sync/projects.ts` — restructure the loop at line 178 into a `while (lineStart < content.length)` loop so the tested counter is the one the body advances (S1994; no behavior change, existing tests pin it), and extract named helpers in `unquoteDouble` (line 278) to bring its cognitive complexity under 15 (S3776).
6. **[agent payload]** Wrap the function references passed to iterator methods in arrows at `packages/workflow/agents/lib/yaawn-review-perspectives.ts` (line 86), `packages/workflow/agents/lib/yaawn-tokens.ts` (line 48) and `packages/workflow/agents/skills/yaawn-implement/scripts/review-report.ts` (line 326) (S7727 x3).
7. **[cli]** Same arrow wrappers at `packages/workflow/cli/src/metrics/issue-details.ts` (line 399), `packages/workflow/cli/src/metrics/issue-picker.ts` (line 112), `packages/workflow/cli/src/metrics/perspectives.ts` (line 134), `packages/workflow/cli/src/metrics/report.ts` (lines 393 and 416) (S7727 x5).
8. **[agent payload]** Extract named helpers per branch group to cut cognitive complexity under 15 (S3776) in `packages/workflow/agents/skills/yaawn-implement/scripts/repair-loop.ts` (line 114), `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts` (line 257), `packages/workflow/agents/skills/yaawn-implement/scripts/step-usage.ts` (line 421) and `packages/workflow/agents/skills/yaawn-verify/scripts/verify.ts` (line 834; the 11-way command dispatch becomes one handler per command).
9. **[agent payload]** `packages/workflow/agents/skills/yaawn-implement/scripts/sessions.ts` (line 347) — move the `waitUnlessAborted` timer kickoff out of the `SessionTimeout` constructor into an explicit `start()` invoked after construction, and update the callers (S7059).
10. **[all]** Re-scan SonarCloud through the connected MCP (project `markusfalk_yaawn`) and confirm zero open CRITICAL/MAJOR issues remain — this issue's done-ness check, alongside the standard Definition of Done suite.

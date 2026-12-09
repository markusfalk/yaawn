# Plan review

The two checks of `/yaawn-design` step 4. Read it right after the plan file is written. Both run in the main session — no exploration subagent.

**Self-check** — a property of the text, checked against the decision log the plan was built from:

- [ ] Every open question is phrased as a question
- [ ] Every `(from ADR)` decision in the log is reflected in the plan: as a `### Design Decisions` row, and — where the ADR requires a file to change — in `### Files to Change` and a `### LLM Plan` step
- [ ] Every path mentioned in the `### LLM Plan` steps is listed in `### Files to Change`, and every entry there is repo-relative (no `..`, no absolute path)
- [ ] No `### Files to Change` entry is an installed yaawn file — a path matching a pattern of `installedPayloadPaths` in `.yaawn/lib/yaawn-paths.ts` (`*` also matches `/`; a pattern also covers everything below it). An overnight run never changes one and blocks the step that asks it to; the next `yaawn update` would overwrite the change anyway. Plan the change in the payload source instead — in the yaawn repo, `packages/workflow/agents/` — or drop it. The team's own files under `.yaawn/` (plans, metrics, ADRs, roles, settings, definition of done, project glossary) are not on the list
- [ ] The `Rollout strategy` row comes first and matches the decision log; for ship directly, it records a reason
- [ ] The `Rollout strategy` row follows the recorded flag decision: `flag: yes` → branch by abstraction + feature flag or feature flag only; `flag: no` or no `Rollout flag` row → ship directly; a decision the codebase contradicts has an open question owned by the product owner
- [ ] Only for strategies with a flag: the same flag key appears in the `Feature flag` row, the flag open question, and the follow-up line; for every other strategy, none of the three is present
- [ ] Every path, symbol, call site, and flag key named in the plan appears verbatim in the decision log (a `## Facts` brief or `## Decisions`) — catches transcription drift; the claims themselves were verified against the codebase when logged
- [ ] The `No tests` row is present if and only if no `### LLM Plan` step writes a test (always for a prototype, reading `prototype`)
- [ ] Only when there is no `No tests` row: `### LLM Plan` step 1 is the vertical slice — one happy-path behavior end to end, proven by a single test at an existing public boundary, green before any further test; with a `No tests` row, no step is labelled a vertical slice
- [ ] Only for a prototype: the `Learnings` row is present, and no `### LLM Plan` step adds tests or code-quality requirements; for every other type, the `Learnings` row is absent
- [ ] Briefs are optional: every exploration that did not run has an `n/a` entry in the decision log (`Domain exploration` or `Seam exploration`); the seam exploration ran if and only if the rollout strategy uses a flag

**Seam caller check** — only for branch by abstraction; skip it for every other strategy. The one claim worth re-checking in the codebase: the seam's "no other callers". A caller the plan misses would silently keep the old behaviour — it would neither block the executor nor fail a suite. Search the seam symbol named in `### LLM Plan` step 1 across all tracked files and compare the hits with the call sites named in the plan:

```bash
git grep -n -w '<symbol>'
```

The defining file and pure re-exports (barrel or module index files) are not callers — ignore them. Every remaining hit must be a call site named in the plan.

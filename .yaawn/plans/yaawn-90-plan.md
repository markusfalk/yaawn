### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision                | Choice                                                      | Rationale                                                                                           |
| --- | ----------------------- | ----------------------------------------------------------- | --------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy        | Ship directly (no flag)                                     | Internal workflow tooling; rollback means git revert; the behavior change is the point of the issue  |
| 2   | Domain access           | yaawn-implement-plan overnight run owns all changes         | Review report format is internal to this flow; verify-executed-plan does not read the review report |
| 3   | Verdict format          | Add `findings: N` line alongside `blocking: N`              | Simple, explicit, parseable; lets the orchestrator detect any findings without parsing the Findings section |
| 4   | Fix order               | Blocking findings first, then non-blocking in a second pass | Blocking fixes are the priority; if the session is interrupted, nits are the ones left undone       |
| 5   | Annotation              | Every finding gets `- **Action:** fixed/unresolved`         | Matches AC 3: every finding — blocking or not — is annotated with what was done about it             |
| 6   | Verification            | Unit tests for `findings: N` verdict parsing                | Prompt changes are markdown, verified by reading; orchestrator parsing is code, verified by tests    |
| 7   | Nits-only reviews       | Fix step runs even with zero blocking findings              | "ALL issues" includes a review with only non-blocking findings (from issue)                          |
| 8   | Wrong/out-of-scope findings | Annotated "not applied" with reason; finding stays for the human | Same handling blocking findings get today (from issue)                                          |

### Files to Change

- `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `.agents/skills/yaawn-implement-plan/assets/review-prompt.md`
- `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
- `.agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.ts`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/review-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`
- `index.html`

### LLM Plan

1. **[overnight-run]** Add `findingsCount()` function to parse `findings: N` from the review verdict, mirroring `blockingCount()` — fails closed on missing or invalid lines — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
2. **[overnight-run]** Change `reviewTarget()` to return both blocking and findings counts (e.g. `{ blocking, findings }`); update `runTarget()` to run the fix step when `findings > 0` instead of `blocking > 0` — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
3. **[overnight-run]** Update tail messages to report both counts (e.g. `review: 2 blocking, 5 total findings`) — `.agents/skills/yaawn-implement-plan/scripts/overnight.ts`
4. **[review-prompt]** Add `findings: N` to the verdict format example and add a rule that `findings: N` must equal the total number of findings (blocking + non-blocking) — `.agents/skills/yaawn-implement-plan/assets/review-prompt.md`
5. **[review-prompt]** Update section 4: change "a separate fix session works the blocking findings" to "a separate fix session works the findings" — `.agents/skills/yaawn-implement-plan/assets/review-prompt.md`
6. **[fix-prompt]** Update intro: change "Fix the blocking review findings" to "Fix the review findings" — `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
7. **[fix-prompt]** Update section 1: collect ALL findings (blocking and non-blocking), not just blocking; append fix-steps for all findings with blocking ones first — `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
8. **[fix-prompt]** Update section 2: work fix-steps in two passes — blocking findings first, then non-blocking findings; same subagent grouping, sanity-checking, and untrusted-data contract for both — `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
9. **[fix-prompt]** Update section 3: annotate ALL findings (not just blocking) with `- **Action:** fixed — <what changed>` or `- **Action:** unresolved — <reason>` — `.agents/skills/yaawn-implement-plan/assets/fix-prompt.md`
10. **[tests]** Create `overnight.test.ts` with unit tests for `findingsCount()` — valid counts, missing `findings:` line (throws), non-integer count (throws), exactly one line required — `.agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`
11. **[dual-copy]** Mirror all changes to `packages/workflow/agents/skills/yaawn-implement-plan/` — copy `overnight.ts`, `review-prompt.md`, `fix-prompt.md`, and `overnight.test.ts` with identical content per AGENTS.md dual-copy rule — `packages/workflow/agents/skills/yaawn-implement-plan/`
12. **[website]** Update `index.html` Execute stage (stage 04): add a bullet "Review the code and fix every finding — blocking and non-blocking alike" and update "What you get" to "working code on its own branch, all review feedback worked through, summarized in the morning" — `index.html`

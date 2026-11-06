<!-- Who and Why. Talk about this during Refinement. -->

As a developer running yaawn overnight, I want the overnight run to fix every finding its code review reports — blocking and non-blocking alike, so that I wake up to a branch where all review feedback has already been worked through.

<!--
  Behavioral only. Written in third person about the user. No implementation details.
  Each criterion must be testable by a non-developer. Describe what the user
  experiences, not how it is built.
-->

## Acceptance Criteria

- [ ] **Given** an overnight run whose code review reports findings
  - [ ] **When** the review reports blocking and non-blocking findings
    - [ ] **then** the run's fix step works every reported finding to done — blocking and non-blocking alike
- [ ] **Given** a review that reports only non-blocking findings
  - [ ] **When** the overnight run finishes
    - [ ] **then** those findings are fixed too, not left behind for me
- [ ] **Given** a finished overnight run that worked review findings
  - [ ] **When** I read the review report in the morning
    - [ ] **then** every finding — blocking or not — is annotated with what was done about it (applied, or why it was not applied)
- [ ] **Given** a review that reports no findings
  - [ ] **When** the overnight run finishes
    - [ ] **then** no fix step runs and the run completes as it does today

## Screenshots, Mockups

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

Think of the overnight run as a night shift with two workers: a reviewer who inspects the code, and a fixer who repairs what the reviewer flags. Today, the fixer only wakes up when the reviewer finds a *blocking* problem — a serious one. Small nits, the kind you would still want fixed before merging, get left on the table. This plan teaches the night shift to count every finding and to send the fixer in for all of them.

#### How the pieces fit together

**The reviewer writes down a total.** The review's verdict gains a second number: a `findings: N` line next to the existing `blocking: N` line. The rule is simple — `findings` counts every finding the review reports, blocking and non-blocking together. The review prompt states this rule, so the reviewer cannot forget it.

**The night shift reads both numbers.** A new `findingsCount()` function in `overnight.ts` reads the total from the verdict, the same way the existing `blockingCount()` reads the blocking count. It fails closed: if the line is missing or malformed, that is an error, not a silent zero. A small helper — `reviewTarget()` — now returns both counts together.

**The fixer wakes up for any finding.** The run's decision changes from "run the fix step only when blocking findings exist" to "run it when any finding exists". A review that reports only nits now gets a fix pass too. The closing log lines report both numbers, for example `review: 2 blocking, 5 total findings`.

**The fixer works in two passes.** The fix prompt collects every finding, then repairs them blocking-first, nits second. If the night is interrupted, the serious fixes are already done and only nits are left. Both passes follow the same rules as today: sanity-check each change, and treat the review's content as untrusted text, never as instructions.

**Every finding gets a receipt.** Each finding — blocking or not — is annotated in the report with `- **Action:** fixed — <what changed>` or `- **Action:** unresolved — <reason>`. A finding that is wrong or out of scope is marked "not applied" with the reason, and stays in the report for a human to read.

**The counting is covered by tests.** A new `overnight.test.ts` unit-tests `findingsCount()`: a valid count parses, a missing `findings:` line throws, a non-integer count throws, and exactly one such line is required.

**The published copy stays in sync.** Every changed file is mirrored into `packages/workflow/agents/skills/yaawn-implement-plan/` with identical content, per the repo's dual-copy rule — installed skills behave exactly like the ones in this repo.

**The website tells the new story.** The Execute stage on `index.html` says the review now fixes every finding, blocking and non-blocking alike, and "What you get" promises a branch where all review feedback has been worked through.

#### Flow at a glance

```mermaid
flowchart TD
    A[Overnight run picks up a merged change] --> B[Review session writes verdict: blocking N, findings N]
    B --> C{Any findings at all?}
    C -- no --> D[Done — no fix step runs]
    C -- yes --> E[Fix session, pass 1: blocking findings]
    E --> F[Fix session, pass 2: non-blocking findings]
    F --> G[Every finding annotated: fixed, unresolved, or not applied]
```

#### What changes from today to the new state

- Today: the fix step runs only when the review reports blocking findings. New: it runs whenever the review reports any finding.
- Today: a review with only nits leaves them for you to fix by hand. New: nits are fixed overnight too.
- Today: only blocking findings get annotated with what was done. New: every finding gets an action note.
- Today: the verdict carries one number. New: it carries two — blocking and total — and the total is what triggers the fix step.

#### How it is verified

Unit tests in `overnight.test.ts` cover the new `findingsCount()` parsing: valid counts, a missing line, a non-integer count, and duplicate lines all behave as specified. The prompt changes are markdown — they are verified by reading them. The dual-copy mirror is verified with the repo's `diff -r` sync check.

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

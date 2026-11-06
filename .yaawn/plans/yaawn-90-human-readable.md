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

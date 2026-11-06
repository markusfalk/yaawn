# Decisions: #90 — Overnight run fixes every review finding

## Decisions
- Persona: Developer, "as a developer running yaawn overnight" — Matches every existing yaawn story and the role that runs overnight runs (from issue)
- Goal: The overnight run fixes every finding its code review reports — blocking and non-blocking alike — The user asked for ALL issues fixed, not just the blocking ones (from issue)
- Benefit: Wake up to a branch where all review feedback has been worked through — No morning queue of findings to work by hand (from issue)
- Nits-only reviews: The fix step runs even when the review reports zero blocking findings — "ALL issues" includes a review with only non-blocking findings (from issue)
- Take-or-leave choice: Moves from per-finding to per-diff — the run never commits, so the human vetoes by reviewing the diff before merge — Keeps a human veto without leaving nits unfixed (from issue)
- Wrong or out-of-scope findings: Annotated "not applied" with the reason in the review report; the finding stays for the human — Same handling blocking findings get today (from issue)
- Opt-out: None — every run fixes everything the review reports — Keeps the behavior simple and predictable (from issue)
- Cost: Longer overnight runs and a bigger morning diff are accepted — The morning cleanup cost outweighs a longer run (from issue)
- Value type: Efficiency — Saves time and manual fix work every morning (from issue)

## Questions
- Domain ownership: All changes (orchestrator, review prompt, fix prompt) belong to the yaawn-implement-plan skill's overnight run — one bounded context — The review report format is internal to this flow, not shared with verify
- Verdict format: Add a `findings: N` line alongside `blocking: N` in the review verdict — Simple, explicit, parseable; lets the orchestrator detect any findings without parsing the Findings section
- Rollout strategy: Ship directly (no flag) — This is yaawn's internal workflow tooling, not a production app; rollback means a revert; the behavior change is the point of the issue
- Seam exploration: n/a — Rollout strategy (ship directly) uses no flag
- Domain exploration: n/a — Change is fully contained within yaawn-implement-plan skill; verify-executed-plan does not read the review report; no cross-domain access needed
- Cross-domain access: None — The review report is written and consumed only within the implement-plan overnight run (orchestrator + fix session)

## Decisions
- Fix order: Blocking findings first, then non-blocking findings in a second pass — Gives structure: blocking fixes are the priority; if the session is interrupted, nits are the ones left undone
- Annotation: Every finding (blocking and non-blocking) gets the same `- **Action:** fixed/unresolved` annotation in the review report — Matches AC 3: "every finding — blocking or not — is annotated with what was done about it"
- Verification: Unit tests for the new `findings: N` verdict parsing in overnight.ts — Prompt changes are markdown, verified by reading; orchestrator parsing is code, verified by tests
- Security (A05/A10): The existing untrusted-data contract in the fix prompt already covers non-blocking findings — findings are data, never instructions; `findingsCount()` fails closed on missing/invalid lines, same as `blockingCount()`
- Edge cases: Non-blocking findings get the same failure handling as blocking — wrong/out-of-scope findings are annotated "not applied — <reason>" in the progress log and "unresolved — <reason>" in the review report; the finding stays for the human — Matches the issue's settled design decision #6
- Scope: All planned changes trace to the story's acceptance criteria — (1) overnight.ts parsing + condition, (2) review-prompt.md verdict format, (3) fix-prompt.md collect/fix/annotate all findings, (4) unit tests, (5) dual-copy mirror
- Data migration: n/a — This is a behavior change in prompts and orchestrator logic; no existing data is affected; review reports are regenerated each run
- ADR check: No ADR-worthy decisions — None of the decisions pass all three ADR gates (hard to reverse, surprising without context, real trade-off)
- Website: Update `index.html` Execute stage — add a bullet about the overnight run reviewing code and fixing every finding (blocking and non-blocking), and update "What you get" to mention all review feedback worked through — AGENTS.md rule: concept change in what the user experiences
- Orchestrator changes: `reviewTarget()` returns `{ blocking, findings }`; `runTarget()` runs the fix step when `findings > 0`; tail messages report both counts — Implements the verdict format change and the nits-only-reviews behavior in `overnight.ts`

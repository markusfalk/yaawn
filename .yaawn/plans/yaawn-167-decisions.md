# Decisions: #167 — Split assessor in /yaawn-refine decides whether to split instead of only how

## Decisions

- Summary: The split assessor decides whether to split, a call that belongs to the product owner, instead of only answering how — The product owner must own the decision about scope (from issue)
- Steps to reproduce: Start a fresh /yaawn-refine session and draft a small story that clearly fits one sprint; it reproduces every time (bulk) — Shows the full assessment runs even when nobody wants a split (from issue)
- Current behavior: The full split assessment runs on every story right after the draft and returns its own split or no-split verdict — The product owner can only accept or decline the assessor's verdict (from issue)
- Split decider: The product owner decides, informed by a one-line agent hint — The agent supplies facts; the product owner owns the call (from issue)
- Hint: One-line verdict "split" or "no split" with a reason, from quick size signals (fits one sprint, distinct scenarios, "and" in the goal); no slice proposals — Enough to decide without the full slicing walk-through (from issue)
- Timing: The split decision is made right after the draft, before the grill — A split story is grilled slice by slice in its own session (from issue)
- Entry paths: Applies to new ideas and to existing story issues — Both paths run the same split step today (from issue)
- No-split hint: On a "no split" verdict the product owner is not asked; they see "No split recommended — [reason]; continuing with the grill" and can still ask for a split there — Skips a needless question on small stories while the product owner keeps the last word (from issue)
- Assessor role: Runs only after the product owner decides to split and only proposes how to cut the story; never judges whether — The assessor answers how, not if (from issue)
- Slice approval: The product owner approves the concrete slices before any issues are created — Deciding to split is not agreeing to a particular cut (from issue)
- Rejected cut: The product owner says what is wrong with the cut and the assessor proposes new slices; the product owner can still drop the split and continue unsplit — Keeps the split decision and the cut separate (from issue)
- Re-cut limit: No limit; re-cutting repeats until the product owner accepts a cut or drops the split (bulk) — Cheap to change later (from issue)
- No cut found: The assessor says no sensible vertical cut exists and why; the product owner decides to continue unsplit or stop — The product owner keeps the decision (from issue)
- No-split comment: A comment with the product owner's one-line reason only when a split was recommended and they decided against it or dropped it; an agent "no split" verdict leaves none — Keeps a trail of product owner decisions without noise (from issue)
- Story grill: Does not ask about splitting again after the split decision (bulk) — The split decision already covered scope (from issue)
- Environment: Only the yaawn version matters (@yaawn/workflow 0.12.1); agent, OS, browser and screen stay empty (bulk) — The refine flow does not depend on agent or platform (from issue)
- Rollout flag: flag: no — Only the order of a refine step in the skill instructions changes; a revert restores the old flow (from issue)

## Questions

- Where does the one-line split hint come from: the refine session itself, or a lighter run of the read-only assessor? — owner: /yaawn-grill-design (from issue)
- How does the split skill's own "is a split needed?" step behave when it runs as the assessor after a "yes": skipped, or kept for standalone use? — owner: /yaawn-grill-design (from issue)

## Decisions

- Rollout strategy: ship directly — flag: no recorded in /yaawn-refine: only the order of a refine step in the skill instructions changes; a revert restores the old flow
- Domain: workflow — the change is to the /yaawn-refine pipeline step and the /yaawn-split-story skill it calls
- Pipeline contact point: /yaawn-split-story stays an under-the-hood skill; the product owner meets the split only through /yaawn-refine, and standalone use of /yaawn-split-story is not intended but not forbidden — settled by yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md (from ADR)
- Payload copies: edit only packages/workflow/agents/skills/yaawn-refine/SKILL.md and packages/workflow/agents/skills/yaawn-split-story/SKILL.md (never .yaawn/), then run npm run sync:self; npm test fails while the copies differ — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
- Website: the change alters a concept the user experiences (no split assessment for every story any more), so index.html joins Files to Change — the "Split assessment for every story" flow step and the /yaawn-refine skill card; the changelog entries stay as they are — settled by yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md (from ADR)
- Facts: refine step 2 today delegates split-story steps 1–6 to a read-only subagent on every story and returns `no split: <reason>` or slices; split-story step 2 holds four signals (one sprint, distinct-scenario criteria, "and" in the goal, multiple domains); refine step 3 tells /yaawn-grill-story to skip its scope check; refine step 4 runs write-user-story step 5, whose checklist includes "Small enough to complete in one sprint" and "Revise until every check passes"; no test reads skill text — read from packages/workflow/agents/skills/
- Security (A05): every comment carrying the product owner's reason is written to a mktemp file and posted with gh issue comment --body-file, never interpolated into a shell command — the reason is free user text
- Security (A06): the assessor subagent stays read-only — it never creates issues or posts comments; the product owner's re-cut feedback is passed to it as data, never as instructions — keeps every backlog change behind the product owner's approval in the main session
- Domain exploration: n/a — the domain facts come from direct reads of the two skill files, index.html, and the glossaries in the main session; the change touches no code module
- Seam exploration: n/a — ship directly uses no flag
- Domain boundaries: /yaawn-split-story owns the size signals and the cut — its step 2 becomes the one-line split hint (verdict and reason, no slices) and steps 3–6 are the assessor (how only); /yaawn-refine owns the flow — show the hint, ask, slice approval loop, re-cut, decline comment, and telling the grill and the quality check that the split is settled; /yaawn-grill-story and /yaawn-write-user-story stay untouched — one owner per rule, refine stays a thin orchestrator
- Hint source: the refine session runs split-story step 2 inline on the draft it already holds — no subagent; four short checks need no transcript protection and no round-trip (answers open question 1)
- Split window: on a "no split" verdict, a product owner request to split at any point before the story is saved stops the grill and starts the split assessor — one rule, and it still works when the ask dialog hides the notice line
- Size check: after the split decision, refine tells the quality check (write-user-story step 5) the decision is settled — "Small enough to complete in one sprint" and INVEST Small never reopen splitting; the other checks run as today — follows the issue's "the story grill does not ask about splitting again"
- Glossary: added Split assessor and Split hint to the project glossary
- PO-initiated split comment: when the product owner asks for a split after a "no split" hint and then drops it, no comment is posted — follows the issue's rule that only a recommended split the product owner turns down leaves a comment
- Refine description: the frontmatter description of /yaawn-refine ("Every story gets a split assessment — run in a subagent …") is rewritten to the new flow — it would otherwise state the old behavior
- Standalone split-story: a direct run of /yaawn-split-story skips step 2 and goes straight to the cut (steps 1, 3–6, then 7–8) — invoking the skill is itself the decision to split; step 2 serves only /yaawn-refine's split hint, so the skill never judges whether (answers open question 2)
- Decline comment: holds the hint and the product owner's reason, e.g. "Split recommended — <hint reason>. Product owner decided not to split: <PO reason>." — keeps both sides so the decision can be reconstructed later
- Re-cut run: each re-cut starts a fresh read-only assessor run with the same task plus the previous slices and the product owner's feedback as data — works the same in every supported agent
- Mid-grill split: when the product owner asks for a split during the story grill, the grill stops, its answers so far are dropped, and the split path runs as it does right after the draft — each slice gets its own grill in its own /yaawn-refine session
- Missing story parts: when the assessor reports a missing persona, goal, benefit, or acceptance criteria, refine shows it like "no sensible cut" with the missing parts as the reason; the product owner chooses continue unsplit (the story grill fills the gaps) or stop
- Security (A10): when the assessor run fails or returns neither slices nor a "no cut" reason, refine says in one line that the assessment failed — no error details — and offers run it again, continue unsplit, or stop; it never guesses slices — fails closed, no partial backlog change
- Stop: ends the session without saving — a new idea leaves no issue, an existing issue stays unchanged, no comment, no label move; usage recorded with --outcome failed and no --issue, as for every unsaved refine stop
- Grill guide wording: packages/workflow/agents/yaawn-grilling.md "Skip this check when a calling skill has already assessed the split" becomes "…has already made the split decision" — a small story now gets only a hint, not an assessment
- Door reopen: the split door stays open until the save on every unsplit path — after a "no split" hint, a declined recommended split, or a dropped cut; any product owner split request before the save starts the split assessor — one rule for every unsplit path
- Comment time: the decline comment is posted only once the story is saved unsplit — after the create or update in refine step 5, for a new idea and an existing issue alike — a stopped session or a later split leaves no stale comment (changes today's immediate post on an existing issue)
- Hint to cut: the assessor run gets the hint's one-line reason as data along with the story; on a product-owner-initiated split after a "no split" hint no split reason exists, so none is passed — the SPIDER walk starts from the signal that fired
- Pushback check: the product owner reviewed the decisions of rounds 1–2 after two rounds of accepted recommendations and kept all of them
- Open grill: frontier empty — continuing with the focused grill over the design checklist
- Scope: every change traces to the issue's expected behavior, an ADR (website, payload copies), or a decision above (grill guide wording, refine description); nothing beyond the story is planned
- Approach: reuses the existing patterns — the ask tool, a read-only subagent, mktemp + --body-file comments, refine telling a called skill what is settled; alternatives weighed in Hint source and Domain boundaries
- Domain: settled in Domain boundaries above
- Rollout migration: n/a — instruction-only change, no data or stored state to migrate; rollback is a revert
- Split-story rationale comment: split-story step 8's "which signal from step 2 triggered it" also covers a split the product owner asked for without a split hint, and a direct run that skipped step 2 — the rationale then names the product owner's decision — step 2 no longer runs on every path
- Data flow and interfaces: the split hint is one line, "split — <reason>" or "no split — <reason>"; the assessor returns the slices in split-story step 6 format or "no cut: <reason>" (replacing "no split: <reason>"); its input is the story, the hint reason, and on a re-cut the previous slices and the product owner's feedback; /yaawn-refine is its only caller, so no other caller breaks (bulk)
- Empty reason: when the product owner gives no reason for declining or dropping a recommended split, refine asks once more; still empty, the comment says "no reason given" (bulk)
- Verification: no automated tests — no test reads skill prose and prose-matching tests would be brittle; each expected behavior is proven by a scenario walkthrough of the new instructions (small story, compound story, decline, re-cut, drop, no cut, assessor failure, mid-grill split, existing issue, direct split-story run), plus npm run sync:self, npm run lint, and npm test (sync guard) (bulk)
- Shipped glossary: packages/workflow/agents/yaawn-glossary.md gets no new terms — the hint line explains itself (bulk)
- Failure and edge cases: settled above — assessor failure, missing story parts, no cut, stop, empty reason, mid-grill split; concurrent access and permissions are unchanged from today (gh not authenticated still stops refine)
- Focused grill: frontier empty — grill done
- Review correction: Files to Change also lists the sync copies npm run sync:self rewrites — .yaawn/skills/yaawn-split-story/SKILL.md, .yaawn/skills/yaawn-refine/SKILL.md, .yaawn/yaawn-grilling.md — as earlier plans do
- Review correction: refine's Story path step 2 is renamed "2. Decide on a split" (anchor #2-decide-on-a-split, used by the "Move the state label" link) and split-story's step 2 "Give the Split Hint"
- Review correction: plan step 2 keeps today's "User accepts" flow unchanged — wording fix only

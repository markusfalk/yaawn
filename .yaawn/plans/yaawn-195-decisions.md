# Decisions: #195 — /yaawn-implement start message can be posted only after the run has ended

## Decisions

- Package payload: edit only `packages/workflow/agents/`; the `.yaawn/` copy is generated and never edited by hand — sync runs once at the end of `/yaawn-verify` (`npm run sync:self`), never during a run — settled by yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md (from ADR)
- Pipeline contact point: users enter yaawn only through the pipeline; the fix rewords step 5 of the under-the-hood `/yaawn-implement` skill, which stays under the hood — settled by yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md (from ADR)
- Rollout strategy: ship directly — no feature flag decision recorded in /yaawn-refine (skill-doc change, no runtime switch-off; rollback is a revert)
- Seam exploration: n/a — rollout strategy ships directly and uses no flag

## Questions
- Fix scope: reword step 5 of `packages/workflow/agents/skills/yaawn-implement/SKILL.md` and align the `**Done**` line in "Inside a lane" so both define "posted" the same way — the "What this produces" intro stays as is
- Ordering: the filled-in start message must be the visible reply text of the banner-reading turn, emitted before any wait call or turn end — a narration line plus `wait` does not count
- Domain ownership: the change stays in the workflow payload domain, one file: `packages/workflow/agents/skills/yaawn-implement/SKILL.md` — no orchestrator script or shared-lib change; the `.yaawn/` copy is generated, never edited (per ADR)
- Regression guard: wording only, no new test — the existing shipped-surfaces tests must stay green; a test pinning prose is brittle
- Wait timing: after the filled-in start message is emitted as the banner-reading turn's reply text, the agent may still wait or end the turn in that same turn — the defect was the message never being emitted, not the wait
- Done line: drop the start-message clause — `**Done**` = the launch terminal shows the walk-away banner and the first `#<issue> started` line only; the message requirement lives solely in step 5
- Edge case: step 5 gets one explicit sentence that it applies only once the banner and first `#<issue> started` line have printed; a pre-banner exit follows step 4 (relay output and stop) and owes no start message
- Verification: wording review only — no new test and no extra commands in the plan; the diff is reviewed by eye in the pull request, `/yaawn-verify` runs its standard checks
- Security (A06): n/a — documentation-only change to agent instructions; no trust boundary, input, data flow, or code path introduced
- Domain exploration: n/a — facts (step 5 location, Done line, shipped-surfaces tests, package scripts) gathered by direct reads in the main session; no subagent needed
- Data flow and interfaces: n/a — prose-only change, no interface touched, no caller affected
- Migration: n/a — no data, no migration; rollback is a git revert (ship directly)
- Final wording: accepted as drafted — step 5 close becomes "Your reply in this turn must be the filled-in start message itself — emit it now as your message; a narration line is not the start message. Only once it is emitted may you wait or end your turn (waiting in this same turn is fine). Do not poll the terminal or the result file — the harness notifies you when the background process ends.", plus the sentence "This step applies only once the walk-away banner and the first `#<issue> started` line have printed; if the process exits before the banner, step 4 applies — relay its output and stop — and no start message is owed."; the `**Done**` line drops the start-message clause and reads "**Done** = the launch terminal shows the walk-away banner and the first `#<issue> started` line. Step 6 follows when the run ends or the human asks about it."
- Grill frontier: empty — scope, approach, domain, edge cases, rollout, verification all resolved; plan file is the confirmation

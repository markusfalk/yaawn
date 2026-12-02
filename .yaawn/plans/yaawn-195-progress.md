# Progress: #195 — /yaawn-implement start message can be posted only after the run has ended

## Steps

- [x] Step 1 — replaced "Then end your turn and wait." in SKILL.md step 5 with: the filled-in message is the banner-reading turn's visible reply, emitted before waiting/ending; narration + wait is not it; waiting after is fine; do-not-poll sentence kept; new paragraph scopes step 5 to post-banner runs (pre-banner exit → step 4, no start message)
  - Done inline (one-paragraph edit; no subagent needed). No test pins the old sentence (grep over `packages/`). Security lens: prose-only change, no routing-table match.
- [x] Step 2 — `**Done**` line in "Inside a lane" now reads: launch terminal shows the walk-away banner and the first `#<issue> started` line; step 6 follows when the run ends or the human asks about it (start-message clause dropped)
  - Done inline (single-line edit). Security lens: prose-only change, no routing-table match.
- [x] Step 3 — re-read step 5 and the `**Done**` line end to end; `git diff` shows only the two intended hunks — template block and "Keep this message minimal" paragraph unchanged; wording consistent with step 4 (pre-banner exit → relay and stop) and step 6 (final result as a separate reply when the run ends or the human asks)
  - No edit needed. Edge case noted, left as is: step 4's "every lane failed right away → relay the `--- summary` and stop" stays the more specific rule even if the banner printed; step 5's new scope sentence only names the pre-banner exit, which does not contradict it.
  - Security lens: prose-only review, no routing-table match.

## AC → tests

- n/a — Skill-doc wording change — no `### LLM Plan` step writes a test; wording-only fix reviewed by eye in the pull request; `/yaawn-verify` runs the standard checks; a test pinning prose would be brittle (the plan file also has no `## Acceptance Criteria` section)

## Manual checks (for the human, after the run)

- manual ui test — does not apply: no UI changed (skill-doc wording change in `packages/workflow/agents/skills/yaawn-implement/SKILL.md` only); confirm.
- Read the reworded step 5 and the `**Done**` line of `packages/workflow/agents/skills/yaawn-implement/SKILL.md` and confirm the start message must be the visible reply of the banner-reading turn, posted before waiting or ending the turn.

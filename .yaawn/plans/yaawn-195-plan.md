### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |

### Design Decisions

| #   | Decision         | Choice                                                                          | Rationale                                                                                                                                                                                          |
| --- | ---------------- | ------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy | Ship directly (no flag)                                                         | No feature flag decision recorded in /yaawn-refine; skill-doc change with no runtime switch-off — rollback is a git revert                                                                          |
| 2   | Domain access    | Workflow payload: `packages/workflow/agents/skills/yaawn-implement/SKILL.md` only | The defect is the step 5 wording and the harness side is fine; the fix stays in the under-the-hood skill (ADR yaawn-0001, workflow), and the `.yaawn/` copy is generated, never edited (ADR yaawn-0001, package) — synced by /yaawn-verify |
| 3   | Message ordering | The start message is the visible reply of the banner-reading turn, emitted before waiting or ending the turn | A narration line plus a wait call must not satisfy "post"; waiting in the same turn after the message is emitted is fine; the template block itself is unchanged                              |
| 4   | Done definition  | Terminal-only: walk-away banner + first `#<issue> started` line                 | The message requirement lives solely in step 5; the `**Done**` line in "Inside a lane" drops the start-message clause                                                                              |
| 5   | No tests         | Skill-doc wording change — no `### LLM Plan` step writes a test                 | Wording-only fix reviewed by eye in the pull request; `/yaawn-verify` runs the standard checks; a test pinning prose would be brittle                                                                |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`

### LLM Plan

1. **[workflow payload]** Reword the close of step 5 in `packages/workflow/agents/skills/yaawn-implement/SKILL.md` — the reply in the banner-reading turn must be the filled-in start message itself (a narration line is not the start message), emitted before the agent waits or ends its turn; waiting in the same turn is fine. Keep the do-not-poll sentence. Add one sentence: step 5 applies only once the walk-away banner and the first `#<issue> started` line have printed; a pre-banner exit follows step 4 (relay the output and stop) and owes no start message.
2. **[workflow payload]** Align the `**Done**` line in "Inside a lane" of the same file — drop the start-message clause so Done reads: the launch terminal shows the walk-away banner and the first `#<issue> started` line; step 6 follows when the run ends or the human asks about it.
3. **[workflow payload]** Re-read both edited sections end to end in the same file — confirm the start-message template block and the "Keep this message minimal" paragraph are unchanged, and that the new wording is consistent with step 4 and step 6.

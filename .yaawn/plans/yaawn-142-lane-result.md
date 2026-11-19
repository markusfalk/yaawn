--- summary

#142 done
# Summary: #142 — Choose agent, model, and effort per overnight stage in setup

Each overnight stage can now run its own agent, model, and effort, picked in setup, instead of one agent for the whole run.

## Failures

- The progress log has no verify-stage result, so I cannot confirm that the verify stage ran or passed.
- The type check (`tsc`) was not run because TypeScript is not installed. Tests were run in the red-then-green way, but the type check is still open.
- The sync-self test was not run by hand. The verify stage should cover it.
- Step metrics (refine, design, and similar) do not record which agent ran each session. Their sessions show as unknown. This was out of scope.
- A run without saved stage choices stops on purpose and shows the re-run-setup hint. There is no fallback to a default agent.

## Manual checks

- Manual UI test (Definition of Done).
- Re-run the setup (`yaawn` installer) in the main copy. Its settings file still holds only the old single agent, so every run on the new scripts stops with the re-run-setup hint until you do this.
- Smoke check: save a different agent for review than for implement. Run one single-step lane with `npx tsx .yaawn/skills/yaawn-implement/scripts/overnight.ts lane <issue>`. Confirm each stage starts with its saved agent, model, and effort, and that the metrics log records each session's agent.
review: 11 blocking, 15 finding(s)
verification: 5/5 passed

run result: all 1 targets done

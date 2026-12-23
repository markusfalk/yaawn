### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision               | Choice                                    | Rationale                                                                                          |
| --- | ---------------------- | ----------------------------------------- | -------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy       | Ship directly (no flag)                   | `flag: no` recorded in /yaawn-refine — low risk; rollback means a revert                            |
| 2   | Domain access          | workflow agent payload owns the change    | `packages/workflow/agents/lib/` is the bounded context; wizard and overnight run read the same file — no cross-domain call |
| 3   | Scope                  | All five stages                           | All five Vibe stages (implement, summarize, review, fix, verify) default to mistral-5-0-flash (from issue) |
| 4   | Model ID               | `mistral-5-0-flash`                       | Use the versioned model ID as the default (from issue)                                              |
| 5   | Other agents           | Only Vibe                                 | Other coding agents have their own correct defaults (from issue)                                    |
| 6   | Wizard/fallback sync   | Keep in sync                              | Both the setup wizard's suggestion and the overnight run's fallback read from the same defaults file (from issue) |
| 7   | Backward compatibility | Keep existing settings                    | Existing projects with saved model settings keep their settings; only new setups and unset stages get the new default (from issue) |
| 8   | Verification           | Update breaking tests only                | Fix the two assertions in `agent.test.ts` that read the real defaults file; no new tests — wizard and config tests auto-adapt |

### Files to Change

- `packages/workflow/agents/lib/yaawn-model-defaults.json`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `index.html`

### LLM Plan

1. **[workflow]** Update the `vibe` section of `packages/workflow/agents/lib/yaawn-model-defaults.json` — set all five stages (`implement`, `summarize`, `review`, `fix`, `verify`) from `mistral-large-latest` to `mistral-5-0-flash` — and update the two breaking assertions in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts` (line 446: `agentTag('vibe', 'review')` now expects `[vibe / mistral-5-0-flash / max]`; line 454: `agentTag('vibe', 'fix')` now expects `[vibe / mistral-5-0-flash / medium]`). Vertical slice: the test suite is green, proving the new default end to end at the `agentTag` public boundary.
2. **[workflow]** Update the two stale test fixtures in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts` (lines 193 and 451) — swap the per-model effort key from `mistral-large-latest` to `mistral-5-0-flash` for consistency.
3. **[workflow]** Update the defaults table in `packages/workflow/agents/skills/yaawn-implement/SKILL.md` (lines 195-199) — swap the five Vibe default cells from `mistral-large-latest` to `mistral-5-0-flash`.
4. **[website]** Update `index.html` line 998 — swap the Vibe default mention from `mistral-large-latest` to `mistral-5-0-flash`.

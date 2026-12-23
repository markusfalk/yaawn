## Summary

Every Vibe stage's default model is `mistral-large-latest` — in the setup wizard's model prompt and in the overnight run when no model is saved — although Mistral 5 Flash (`mistral-5-0-flash`) is the current Mistral model. Found while verifying #209; filed as a follow-up so it does not block #209.

## Steps to reproduce

1. Run the yaawn setup wizard in a project (`npx @yaawn/workflow`, full-screen mode).
2. In the overnight-stages step, set a stage's agent to Vibe — e.g. review or verify.
3. Read the model the prompt suggests for that stage.

## What is the current behavior?

The model prompt suggests `mistral-large-latest` for a Vibe stage. All five stages default to it in `packages/workflow/agents/lib/yaawn-model-defaults.json` (implement, summarize, review, fix, verify), and the overnight run falls back to the same defaults when no model is saved.

## What is the expected behavior?

Vibe stages default to Mistral 5 Flash (`mistral-5-0-flash`) across all five stages; the wizard's suggestion and the overnight run's fallback should match.

## Relevant logs and/or screenshots

## Environment

- System: CLI setup wizard (npx @yaawn/workflow), full-screen mode
- App-Version: @yaawn/workflow 1.0.2
- OS: macOS
- Browser: n/a
- Browser-Version: n/a
- Screen Resolution:

## Implementation Plan

### Human Readable

#### Today vs. new state

The workflow payload keeps one small defaults file, `yaawn-model-defaults.json`, that names the model each Vibe stage uses when a project has no saved setting. Today all five stages — implement, summarize, review, fix, verify — default to `mistral-large-latest`. After this change they all default to `mistral-5-0-flash`. Projects that already saved a model setting keep it; only new setups and unset stages pick up the new default.

#### How the pieces fit together

The defaults file is the single source of truth: the setup wizard's suggestion and the overnight run's fallback both read it, so one edit moves every consumer at once. The work then updates each place that quotes the old value — two test assertions and two test fixtures in `agent.test.ts`, the defaults table in the implement skill's `SKILL.md`, and the model mention on the website's `index.html`.

#### Verification

Two test assertions read the real defaults file and check the model tag each stage produces. Updated to expect `mistral-5-0-flash`, a green test run proves the new default end to end; no new tests are needed because the wizard and config tests read the same file and adapt on their own.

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

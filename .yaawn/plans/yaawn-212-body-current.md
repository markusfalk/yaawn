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

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1   | Type     | Bug — outdated default | The defaults were always meant to track the current Mistral model; they just weren't updated when Mistral 5 Flash was released |
| 2   | Scope    | All five stages | All five Vibe stages (implement, summarize, review, fix, verify) should default to mistral-5-0-flash |
| 3   | Wizard/fallback sync | Keep in sync | Both the setup wizard's suggestion and the overnight run's fallback read from the same defaults file |
| 4   | Other agents | Only Vibe | Other coding agents have their own correct defaults |
| 5   | Model ID | mistral-5-0-flash | Use the versioned model ID as the default |
| 6   | Backward compatibility | Keep existing settings | Existing projects with saved model settings keep their settings; only new setups and unset stages get the new default |
| 7   | Reproducibility | Every time | The wrong default appears every time the wizard is run |
| 8   | Rollout flag | flag: no | Low risk |

### Files to Change

### LLM Plan

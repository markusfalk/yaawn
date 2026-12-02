## Summary

In the setup wizard's overnight-stages step, once OpenAI Codex is chosen as a stage's agent, the model prompt for that stage suggests `opus` — a Claude model — instead of Codex's own default model for the stage, so a developer can keep a model Codex does not support.

## Steps to reproduce

1. Set up yaawn in a project once and save a mix of coding agents for the five overnight stages (implement, summarize, review, fix, verify), including at least one non-Codex agent.
2. Run the yaawn setup again in that project with the latest version from npm, in the full-screen wizard.
3. Check OpenAI Codex among the coding agents, alongside the other agents.
4. In the overnight-stages step, set the agent of each of the five stages to Codex.
5. Read the model prompt shown for each stage.

## What is the current behavior?

For each stage whose agent is Codex, the model prompt suggests `opus` — a Claude model — as the model to keep. In the reported run, pressing enter on the empty field kept the suggestion, no custom model was saved, and the overnight Codex session ran on Codex's actual default model; the wrong suggestion is what the developer sees and can keep.

## What is the expected behavior?

When Codex is a stage's agent, the model prompt suggests Codex's own default model for that stage — `gpt-6.1-sol` for implement, fix and verify, `gpt-6-luna` for summarize, `gpt-6.1-terra` for review — the same models the overnight run uses when no custom model is saved. On a fresh project without saved stage agents, the wizard already suggests these.

## Relevant logs and/or screenshots

## Environment

- System: CLI setup wizard (npx @yaawn/workflow), full-screen mode
- App-Version: @yaawn/workflow 1.0.0 (latest from npm)
- OS: macOS
- Browser: n/a
- Browser-Version: n/a
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
| 1 | Why does the shown model suggestion follow the previously saved agent (opus) after the stage's agent is switched to codex, while the saved result and the overnight run resolve the codex default? | /yaawn-grill-design | |
| 2 | Does the wrong suggestion also appear when codex is the only checked agent in the setup? | /yaawn-grill-design | |
| 3 | If the shown opus suggestion is submitted as typed text, is it saved as the codex stage's model and rejected by the codex CLI at session start? | /yaawn-grill-design | |

### Design Decisions

<!-- Document decisions here that were made during planning or a grilling session. -->

| #   | Decision | Choice | Rationale |
| --- | -------- | ------ | --------- |
| 1 | Summary | Codex stage shows opus as the suggested model instead of codex's own default | One problem, plain words, no solution — wording approved as is |
| 2 | Steps to reproduce | Project with saved stage agents, several agents checked, codex picked per stage, full-screen wizard | Deterministic — happens every time in that project; a fresh project shows the correct defaults |
| 3 | Current behavior | Model prompt suggests opus for every codex stage; keeping it saved nothing and the run used the codex default | As reported by the developer |
| 4 | Expected behavior | Codex per-stage default models suggested (sol/luna/terra) | Matches the documented agent-default behavior and the fresh-project behavior |
| 5 | Environment | @yaawn/workflow 1.0.0 from npm, macOS, full-screen setup wizard | What the reported run used |
| 6 | Rollout flag | flag: no | The fix is a corrected suggestion in the setup wizard; no old path stays behind a flag |

### Files to Change

<!-- Bullet list of repo-relative paths of every file the implementation will change. -->

### LLM Plan

<!-- The plan is written here by /yaawn-document. The Definition of Done lives in `.yaawn/yaawn-definition-of-done.md`. -->

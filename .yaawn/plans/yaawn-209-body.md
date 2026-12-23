## Summary

A thinking effort configured for a Vibe stage of an overnight run is ignored: the developer running the overnight run gets Vibe sessions that launch with the selected model but without the requested reasoning level, while other agents apply their configured effort.

## Steps to reproduce

1. Configure an implementation stage to use Vibe and assign it a thinking effort.
2. Start an implementation run with a Vibe version that supports thinking levels.
3. Inspect the stage's session launch command.
4. Observe that the launch command names the selected model but no thinking effort.

## What is the current behavior?

The Vibe session's launch command names the selected model but not the configured thinking effort — the effort is not passed on, while other agents' launch commands carry theirs.

## What is the expected behavior?

Each Vibe session's launch command carries the thinking effort resolved for its stage and model, resolved with the same defaults as the other agents — never silently dropped — and the stage reporting shows that effort.

## Relevant logs and/or screenshots

## Environment

- System: Mistral Vibe with the yaawn implementation runner
- App-Version: Vibe 3.1.5; yaawn version: latest
- OS: macOS
- Browser:
- Browser-Version:
- Screen Resolution:

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

Today a Vibe session starts with its model but without the thinking effort configured for its stage — the effort is silently dropped, while every other agent's launch command carries its own. After this change Vibe behaves like the other agents: the launch command passes the resolved effort as the `--thinking <effort>` flag, and the live progress line shows it as `[vibe / model / effort]`.

#### How the pieces fit together

Two parts of the codebase change in lockstep. The agent payload (the files the agents run with) gains a `vibe` entry in its effort-defaults data and teaches the launch-command builder to pass `--thinking <effort>` for Vibe sessions. The installer (the CLI that reads that data) starts treating Vibe as an effort agent, so its decoder accepts the new entry and the setup wizard asks a Vibe stage's thinking effort. Neither side works without the other: the decoder rejects unknown keys, so the data entry and the installer change land together.

```mermaid
flowchart LR
    subgraph Payload["Agent payload"]
        Defaults["effort-defaults.json<br/>vibe entry"]
        Launch["launch command builder<br/>--thinking flag"]
    end
    subgraph Installer["Installer CLI"]
        Decoder["config decoder"]
        Wizard["setup wizard"]
    end
    Defaults --> Decoder
    Decoder --> Wizard
    Defaults --> Launch
```

#### How the effort is resolved

Users save their preference in one place: the setup wizard asks one thinking effort per stage. At session start the session uses that saved effort when one exists, and otherwise the built-in default from the defaults file. The resolved value is checked to be a plain word before it goes on the command line, so a settings value can never be read as another flag. An older Vibe that does not know the flag fails with its own error at session start — the effort is never silently dropped.

One legacy detail: settings files written by an older wizard may still carry a per-model effort entry. Resolution honors that entry first and the wizard keeps it for other models, but the wizard no longer asks for one — new preferences are always saved as the stage's single effort.

```mermaid
flowchart TD
    A["Session starts for a Vibe stage"] --> B{"Effort saved for the stage?"}
    B -- yes --> E["Use the saved effort"]
    B -- no --> D["Use the built-in default:<br/>implement high, summarize medium,<br/>review max, fix high, verify max"]
    D --> E
    E --> F{"Plain word?"}
    F -- yes --> G["Launch: vibe --thinking <effort>"]
    F -- no --> H["Error: invalid effort name"]
```

#### Verification

Tests pin the new behavior at every layer: the launch command carries `--thinking` with the resolved effort, the stage tag shows it, the resolution order and the plain-word guard hold, a mid-run settings change reaches new sessions only, and the wizard shows and saves a Vibe stage's effort. One existing test that asserted Vibe ignores configured efforts is rewritten — it enshrined the bug. The user-facing docs (skill file, README, website blurb) are updated to describe the flag and the new defaults.

### Questions

| #   | Questions                                                                                                                                        | Owner              | Answer                                                                                     |
| --- | ------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------ | ------------------------------------------------------------------------------------------ |
| 1   | Is the fix a bug fix whose scope is the full parity chain — Vibe gets effort support end to end like the other agents — rather than new functionality beyond that? | /yaawn-grill-design | Yes — bug fix, full parity chain: defaults JSON, decoder, wizard, settings, launch command, stage tag, docs, tests (design grill) |
| 2   | For Vibe versions without thinking-effort support, does the settled decision win — always pass the resolved effort, with no version gate and no error or fallback branch? | /yaawn-grill-design | Yes — settled decision wins; an old Vibe that rejects the flag fails with its own error, like an old version of any other agent (design grill) |
| 3   | Which exact yaawn version reproduces the bug ("latest" is not pinned)?                                                                             | product owner      | v1.0.2 |

### Design Decisions

| #   | Decision              | Choice                                                                                                | Rationale                                                                                                                                                          |
| --- | --------------------- | ----------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 1   | Rollout strategy      | Ship directly (no flag)                                                                               | flag: no recorded in /yaawn-refine: the ignored setting is simply wrong behavior; no legitimate old behavior to keep switchable; rollback means a revert          |
| 2   | Domain access         | Payload JSON file plus contract tests as the cross-domain contract                                    | Payload domain (packages/workflow/agents/) owns resolution, launch command, stage tag, defaults data; installer domain (packages/workflow/cli/) owns decoder, wizard, settings; no new cross-domain call or API extension |
| 3   | Fix scope             | Full parity chain, overnight runs only, Vibe-specific                                                 | Bug fix: Vibe gets effort support end to end like the other agents — defaults JSON, decoder, wizard, settings, launch command, stage tag, docs, tests; a launch-command-only fix would pass an effort no user can configure |
| 4   | Approach              | `--thinking <effort>` flag in `vibeArgs`                                                              | Documented Vibe CLI flag, verified in the installed Vibe; mirrors how every other agent receives its effort via a flag; Vibe documents no thinking env var          |
| 5   | Vibe default efforts  | implement `high`, summarize `medium`, review `max`, fix `high`, verify `max`                          | Product owner's values from the design grill; valid Vibe levels; apply only when no effort setting is saved for the stage                                          |
| 6   | Stage reporting       | Live progress-line tag `[vibe / model / effort]` only                                                 | Automatic once `takesEffort(vibe)` is true via the JSON entry; the lane-result stage overview Agent cell stays plain names — a metrics-format change would exceed the issue's evidence |
| 7   | Unsupported Vibe versions | Resolved effort always passed; no version gate, no fallback                                        | Product owner decision (from issue): never silently dropped; an unsupported value fails with the agent CLI's own error at session start                            |
| 8   | Effort value guard    | Plain-word validation of the resolved effort before `--thinking`                                      | Security (A05): a settings value can never be read as another flag; mirrors the codex `plainWordPattern` and antigravity `agyValuePattern` guards                   |
| 9   | Migration             | None                                                                                                  | Settings format unchanged (effort is per stage and per model, agent-agnostic); existing saved efforts simply start applying to Vibe sessions; rollback is a plain revert |
| 10  | Payload edit rule     | Edit only in `packages/workflow/agents/`; sync once the change is complete                            | Settled by ADR yaawn-0001-agent-payload-is-maintained-in-two-copies (from ADR); in a pipeline run the sync happens only at the end of /yaawn-verify                 |
| 11  | Strict decoding       | The JSON `vibe` key and `EFFORT_AGENTS` change in lockstep                                            | The decoder rejects unknown keys and requires every effort agent x stage; settled by ADR yaawn-0002-installer-config-is-json-read-at-runtime (from ADR)            |
| 12  | Expected behavior     | Launch command carries the resolved effort with the same defaults as other agents; stage reporting shows that effort | (from issue)                                                                                                                                                       |
| 13  | Value type            | Efficiency                                                                                            | Product owner decision, supplied after the document save                                                                                          |

### Files to Change

- `packages/workflow/agents/lib/yaawn-effort-defaults.json`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/SKILL.md`
- `packages/workflow/cli/src/config/effort-defaults.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/wizard/screen-prompts.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/README.md`
- `index.html`

### LLM Plan

1. **Vertical slice — [payload + installer]** Add the `vibe` entry (implement `high`, summarize `medium`, review `max`, fix `high`, verify `max`) to `packages/workflow/agents/lib/yaawn-effort-defaults.json` and `AGENT_VIBE` to `EFFORT_AGENTS` in `packages/workflow/cli/src/config/effort-defaults.ts` in the same step — strict decoding requires every effort agent, and `packages/workflow/cli/src/wizard/screen-prompts.test.ts` decodes the real payload JSON, so one without the other breaks the suite; update the effort-defaults fixtures in `packages/workflow/cli/src/config/config.test.ts`, `packages/workflow/cli/src/wizard/section.test.ts`, `packages/workflow/cli/src/wizard/screen-prompts.test.ts` and `packages/workflow/cli/src/wizard/wizard.test.ts` with the `vibe` entry so strict decoding stays green. In `vibeArgs` (`packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`), pass the resolved effort as `--thinking <effort>` via `sessionEffort('vibe', session.kind)`, validated by a plain-word pattern (letters, digits, `-`, `_`) that throws a naming error on any other value, mirroring `codexEffort`. Prove the slice with one test at the `agentCli` boundary in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`: a Vibe session's command carries `--thinking` with the effort resolved from the defaults file. Green before any further test is written.
2. **[payload]** Stage tag and resolution coverage in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`: `agentTag` now emits `[vibe / model / effort]` automatically (takesEffort reads the JSON entry) — pin it with a test; rewrite the existing test at `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts:198-209` that asserts Vibe ignores configured efforts (it enshrines the bug); add tests for the resolution precedence (per-model settings override, then stage default, then defaults JSON), for the plain-word guard throwing on a flag-like value, and for a mid-run settings change reaching new sessions only; update the stale code comments in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` ("Vibe has no entry: it takes no thinking effort per session") and in `packages/workflow/cli/src/config/effort-defaults.ts` ("Vibe has no per-session mechanism yet").
3. **[installer]** Wizard coverage: with `isEffortAgent` now true for Vibe, a stage run by Vibe asks its thinking effort in the setup — the `asksEffort` gate needs no code change, only its behavior is pinned by tests; extend `packages/workflow/cli/src/wizard/section.test.ts`, `packages/workflow/cli/src/wizard/screen-prompts.test.ts` and `packages/workflow/cli/src/wizard/wizard.test.ts` so a Vibe stage's effort question shows the default from the new `vibe` entry and saves a differing effort as `effort` in the settings.
4. **[payload]** Document the Vibe effort flag in `packages/workflow/agents/skills/yaawn-implement/SKILL.md` next to the other agents' effort flags (the section that names `--effort` for claude, `-c model_reasoning_effort=` for codex and `--effort` for antigravity), including the plain-word guard and the resolution precedence.
5. **[website]** Update the Vibe blurb in `index.html` — it currently reads "Vibe takes no thinking effort" — to describe the `--thinking` flag, the new per-stage defaults, and the setup now asking a Vibe stage's effort; leave the changelog history untouched.
6. **[package]** Update the effort paragraph in `packages/workflow/README.md`: remove "Mistral Vibe takes no thinking effort per session yet, so a stage run by Vibe skips its effort questions, and Vibe sessions start exactly as before", document Vibe's `--thinking <level>` flag with its plain-word guard, and add the Vibe defaults to the per-agent defaults list.

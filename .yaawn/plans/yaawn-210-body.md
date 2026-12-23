## Goal

A stage's thinking effort has exactly one shape in the settings: one saved effort per stage. The per-model effort entries that only the setup wizard of v0.11.0–v0.11.1 could write are removed — from the settings format, from effort resolution, and from what the setup wizard preserves across saves.

**Why now:** #209 touches the same effort-resolution logic; landing this cleanup right after it, while that logic is fresh and already being changed, keeps the resolution path simple. Waiting only leaves dead code and a settings shape nothing produces anymore.

**Done means:** Every settings file a current release can write behaves exactly as before — same setup questions, same saved efforts, same launch commands; no behavior change for users. Per-model effort entries left behind in v0.11.x settings files are no longer honored, which is intended (product owner decision: no backwards compatibility needed).

**Value type:** Efficiency — one settings shape and a shorter resolution path to maintain and test.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### What changes

yaawn saves a thinking effort — how hard a model thinks before it answers — per stage of a run. Older versions (v0.11.x) could also save one effort per model inside a stage. This cleanup removes those per-model entries everywhere: from the settings format, from the resolution that picks the effort at launch, and from the setup wizard that re-saves the file. A stage's saved effort keeps its current shape; only the `models` key inside it disappears. Settings files a current release writes behave exactly as before.

#### Today vs. new state

Today a launch picks the effort saved for the exact model first, then the stage's saved effort, then the defaults file (yaawn's factory settings). Afterwards the per-model step is gone.

```mermaid
flowchart LR
    subgraph today [Today]
        A[launch] --> B{"effort saved for this model?"}
        B -- yes --> C[use it]
        B -- no --> D{"effort saved for the stage?"}
        D -- yes --> E[use it]
        D -- no --> F[defaults file]
    end
    subgraph after [After this cleanup]
        G[launch] --> H{"effort saved for the stage?"}
        H -- yes --> I[use it]
        H -- no --> J[defaults file]
    end
```

A leftover per-model entry in an old settings file is ignored when read and dropped on the next wizard save. A stage that has only per-model entries counts as having no saved effort and falls back to the defaults file.

#### How the pieces fit together

Three modules share the settings file, each in its own domain, and the steps land in an order that keeps every intermediate state working: first the payload scripts (the agent code yaawn installs) stop resolving per-model efforts, then the wizard stops re-saving them, then the format drops the key so no code can reach it. The README sentences that describe the old behavior are rewritten last.

```mermaid
flowchart LR
    S[("yaawn-settings.json")]
    subgraph payload [Payload scripts]
        A[effort resolution at launch]
    end
    subgraph cli [CLI]
        W[setup wizard save]
        F[settings format read and write]
    end
    A -->|reads effort| S
    W -->|reads and re-saves| S
    F -->|reads and writes| S
```

#### Verification

Tests at each module's public boundary prove the new behavior: a settings file holding a stage `default` plus a leftover per-model entry resolves to the stage `default`; a leftover `models` key is ignored on read and dropped on the next save; a stage with only `models` reads as absent; malformed shapes still read as absent. Existing tests that pinned the per-model precedence are rewritten.

### Questions

| #   | Questions                                                                                                                                                              | Owner               | Answer                                                                                                                               |
| --- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------- | -------------------------------------------------------------------------------------------- |
| 1   | Does this cleanup land before or after #209? #209's saved plan pins the per-model resolution precedence in its tests, so landing first means a small plan update there. | product owner       | After #209 — #209's plan stays as is and reflects what the code does today; this cleanup lands separately afterwards (product owner decision) |
| 2   | What shape does a stage's saved thinking effort have in yaawn-settings.json after this cleanup?                                                                         | /yaawn-grill-design | Keep the `effort.<stage>.default` object shape; only the `models` key is removed — flattening to a plain string would need a permanent dual-shape reader or break Done means |
| 3   | Do you confirm the ownership map for the three changes (domain boundaries)?                                                                                             | /yaawn-grill-design | Confirmed — settings format → CLI config module, effort resolution → payload scripts, wizard save-preservation → CLI wizard module; atomic edits in this one issue, no new shared API |
| 4   | Should the README sentences that document per-model effort behavior be updated in this issue?                                                                           | /yaawn-grill-design | Yes — updated in this issue; wizard.json prompt texts and index.html need no change          |

### Design Decisions

| #   | Decision                 | Choice                                                                                                                                                                                                        | Rationale                                                                                                                                          |
| --- | ------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy         | Ship directly (no flag)                                                                                                                                                                                       | flag: no recorded in /yaawn-refine: pure internal cleanup with no user-visible behavior change; a flag would have nothing to toggle, rollback is a revert                                |
| 2   | Domain access            | No new shared API — settings format owned by the CLI config module (`cli/src/config/agents.ts`), effort resolution by the payload scripts (`agents/skills/yaawn-implement/scripts/agent.ts`), wizard save-preservation by the CLI wizard module (`cli/src/wizard/section.ts`); the edits land atomically in this one issue | The payload ships standalone and reads the settings file raw by design; domain logic stays in its domain (design grill)                            |
| 3   | Settings shape           | A stage's effort keeps the `effort.<stage>.default` object shape; only the `models` key is removed from format, resolution, and wizard saves                                                                 | Files a current release writes keep working byte-for-byte; flattening to a plain string would need a permanent dual-shape reader or break Done means (design grill)                       |
| 4   | Backwards compatibility  | No backwards compatibility for per-model entries in v0.11.x settings files; leftover `models` keys read as unknown — ignored on read, dropped on the next save                                                 | No current release can write them; honoring them would keep the dead branch alive; older files are treated as unknown — ADRs `.yaawn/adr/installer/yaawn-0003-no-backwards-compatibility-or-migration-until-1-0-0.adr.md` and `.yaawn/adr/installer/yaawn-0005-no-backwards-compatibility-for-per-model-effort-entries.adr.md` (from issue) |
| 5   | Goal                     | One saved effort per stage; per-model entries removed from settings format, effort resolution, and wizard save-preservation                                                                                   | One outcome, not three bundled refactors (from issue)                                                                                              |
| 6   | Done means               | Settings files a current release can write behave exactly as before — same setup questions, same saved efforts, same launch commands; per-model entries in leftover v0.11.x files are no longer honored        | Verifiable without the code plan; no behavior change for users (from issue)                                                                        |
| 7   | Expected behavior        | A v0.11.x stage with `default` + `models` keeps its `default`; a stage with only `models` falls back to the defaults file; the next wizard save drops leftover `models` keys; a corrupt settings file behaves as today | Derived from the settled allow-list semantics and the no-compat decision                                                                            |
| 8   | Docs                     | The three README sentences documenting per-model effort behavior are updated in this issue; wizard.json prompt texts and index.html need no change                                                            | Docs must not describe removed behavior (design grill)                                                                                             |
| 9   | Payload edit rule        | Edit the payload only in `packages/workflow/agents/`; sync once the change is complete — in a pipeline run at the end of /yaawn-verify                                                                      | Settled by ADR yaawn-0001-agent-payload-is-maintained-in-two-copies (from ADR)                                                                     |
| 10  | Settings reading         | Allow-list based read stays; unknown keys are dropped, never merged into prototypes or executed; no new input path                                                                                              | Security (A02/A05): the removal shrinks the parsed input surface                                                                                   |
| 11  | Value type               | Efficiency                                                                                                                                                                                                     | One settings shape and a shorter resolution path to maintain and test (from issue)                                                                 |

### Files to Change

- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.test.ts`
- `packages/workflow/cli/src/wizard/section.ts`
- `packages/workflow/cli/src/wizard/section.test.ts`
- `packages/workflow/cli/src/wizard/wizard.test.ts`
- `packages/workflow/cli/src/wizard/prompts.test.ts`
- `packages/workflow/cli/src/wizard/screen-prompts.test.ts`
- `packages/workflow/cli/src/cli/run-install.test.ts`
- `packages/workflow/cli/src/cli/run.test-harness.ts`
- `packages/workflow/README.md`

### LLM Plan

1. **Vertical slice — [payload]** Remove the per-model lookup from effort resolution in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`: `configuredEffortIn` reads only `effort.<stage>.default`, and `effortFrom`, `sessionEffort`, `tagEffort` and the exported `configuredEffort` lose their model keying, with the callers in `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts` updated in the same step (edit only in `packages/workflow/agents/`; the installed copy is synced at `/yaawn-verify` per the payload edit rule). Prove the slice with one test at the payload module's public boundary in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`: a settings file holding a stage `default` plus a leftover per-model entry for the resolved model resolves to the stage `default`. Green before any further test is written; rewrite the existing per-model precedence cases in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.test.ts`, and update `packages/workflow/agents/skills/yaawn-implement/scripts/preflight.test.ts` and `packages/workflow/agents/skills/yaawn-implement/scripts/parallel.test.ts` where they pin per-model effort in warnings or stage tags.
2. **[installer — wizard save-preservation]** Stop reading and re-saving per-model entries in the setup wizard in `packages/workflow/cli/src/wizard/section.ts`: `currentEffort` drops the saved-models lookup, `chosenStageEffort` no longer merges `otherModelEfforts` (deleted), so a save writes only stage efforts and drops leftover `models` keys; update `packages/workflow/cli/src/wizard/section.test.ts` and the wizard/install fixtures that pin per-model display or re-save (`packages/workflow/cli/src/wizard/wizard.test.ts`, `packages/workflow/cli/src/wizard/prompts.test.ts`, `packages/workflow/cli/src/wizard/screen-prompts.test.ts`, `packages/workflow/cli/src/cli/run-install.test.ts`, `packages/workflow/cli/src/cli/run.test-harness.ts`) — same setup questions, same saved stage efforts. Lands before the format step so no code accesses `StageEffort.models` after the type drops it.
3. **[installer — settings format]** Remove `models` from the settings format in `packages/workflow/cli/src/config/agents.ts`: `StageEffort` keeps only `default`, `allowListedStageEffort` no longer reads `models`, `allowListedModelEfforts` is deleted, and the write path (`assertStageEffortShape`, `writeEffortSetting`) no longer asserts or writes it; tests in `packages/workflow/cli/src/config/config.test.ts`: the `{ default }` round-trip is unchanged, a leftover `models` key is ignored on read and dropped on the next save, a stage with only `models` reads as absent, malformed shapes still read as absent.
4. **[package — docs]** Rewrite the three sentences in `packages/workflow/README.md` that document per-model effort behavior — the shown current effort ("the one saved for the stage's model, else the one saved for the stage"), the save preservation ("efforts saved for other models are kept"), and the session resolution precedence ("the effort saved for its model in its stage, else the stage's effort") — to one saved effort per stage; leave the changelog history and the website untouched.

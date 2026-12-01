## Goal

The overnight run, verification and the usage meter read the project's yaawn settings through one shared reader, so every setting means the same thing wherever it is read.

**Why now:** The workflow review of 2026-11-25 found five separate readers of the settings that had drifted apart: an empty model name was "not set" for the setup but a real model for the overnight run, one reader looked for a setting nobody writes any more, and only some readers refuse an oversized file. The first two were patched in the review. The cause remains: every new setting has to be taught to several readers, and nothing checks that they agree.

**Done means:**

- The overnight run, verification and the usage meter get their settings from the same reader, with the same limits on what it accepts.
- What each step does with a missing or unusable settings file stays as documented today.
- A test fails when the setup and the workflow steps no longer know the same setting names.
- No behavior change for users.

**Value type:** Future — each later setting is added once instead of several times, and the readers cannot drift apart again.

Source: workflow review of 2026-11-25, finding 14.

## Implementation Plan

<!-- How? Talk about this during planning part 3 or during work. -->

### Human Readable

#### From today to the new state

Today each step that needs the project's yaawn settings opens and parses the settings file on its own, each with its own rules — that is how the readers drifted apart. After this change there is one shared reader: it opens the file, checks it, and parses it, and every step asks that reader instead of reading the file itself. What each step then does with the answer stays exactly as documented today. Only the reading becomes shared.

#### How the pieces fit together

The shared reader lives in the agent payload's library, `packages/workflow/agents/lib/yaawn-settings.ts`, because that is the one place all workflow skills run from. The verification step and the implement stage agent (which covers the overnight run) call it directly. The CLI runs compiled from `dist/` and cannot import that source file at runtime, so it keeps a compiled twin in `cli/src/config/agents.ts`, used by setup and by the usage meter. A contract test imports the shared key list and size cap from the payload and asserts the CLI twin knows the same ones, so the two sides cannot drift apart silently.

```mermaid
flowchart LR
    subgraph payload["Payload — workflow agents"]
        reader["Shared reader"]
        verify["Verification step"]
        implement["Implement stage agent<br/>(overnight run)"]
        reader --> verify
        reader --> implement
    end
    subgraph cli["CLI — compiled twin"]
        twin["Twin reader"]
        setup["Setup"]
        metrics["Usage meter"]
        twin --> setup
        twin --> metrics
    end
    contract["Contract test:<br/>same setting keys, same size cap"] -. "must match" .-> reader
    contract -. "must match" .-> twin
```

#### One read, with the same limits everywhere

One function, `readSettingsFile(file)`, does the reading. It opens the file without following symlinks, accepts only a regular file, reads at most 64 KiB, and parses the JSON. It returns a result that says exactly what happened — `missing`, `unreadable`, `oversized`, `not-json`, or `ok` with the raw document. A second function, `parseProjectSettings(document)`, turns the raw document into the typed `ProjectSettings` using one exported allow-list of the nine setting names, `SETTINGS_KEYS`.

```mermaid
flowchart TD
    open["Open the file safely:<br/>no symlinks, regular file only, 64 KiB cap"] --> check{"Readable and within the cap?"}
    check -- "no" --> bad["missing / unreadable / oversized"]
    check -- "yes" --> json{"Valid JSON?"}
    json -- "no" --> notjson["not-json"]
    json -- "yes" --> ok["ok: raw document"]
    ok --> parse["parseProjectSettings:<br/>one allow-list of the nine keys"]
```

#### What each step does with the result

Each consumer maps the reader's result to the behavior it has today. Verification fails closed: anything but an explicit `true` reads as `false`. The usage meter falls back to the 120,000 default when the file is missing and exits with an error when the file is unusable or holds a bad value. The overnight run treats a missing file as "no settings" and fails at the stage-agent read with the rerun-setup hint when the file is unusable. Setup treats an unusable file as empty. The per-key warnings (invalid timeout, `reviewCycles` above 5, unknown perspective id, non-boolean switch) stay where they are and read the raw values from the ok-result.

#### How it is verified

Unit tests at the existing public boundaries: a new test for the shared reader covering the happy path and every failure variant, updated tests for each consumer proving its missing/unusable behavior is unchanged, and the contract test that fails when setup and the workflow steps no longer know the same setting names.

### Questions

| #   | Questions | Owner | Answer |
| --- | --------- | ----- | ------ |
|     |           |       |        |

### Design Decisions

| #   | Decision             | Choice                                                                                                                                                              | Rationale                                                                                                                                                                                                                              |
| --- | -------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 1   | Rollout strategy     | Ship directly (no flag)                                                                                                                                             | No feature flag decision recorded in /yaawn-refine; a refactor with no runtime switch-off — rollback means a revert                                                                                                                   |
| 2   | Shared reader        | `packages/workflow/agents/lib/yaawn-settings.ts` in the payload lib                                                                                                | ADR package/yaawn-0001: the payload is edited only in `packages/workflow/agents/`; the CLI runs compiled from `dist/` on Node >=20.17 and cannot import payload TS at runtime                                                        |
| 3   | CLI side             | Compiled twin in `cli/src/config/agents.ts` + a contract test in the CLI config tests importing `../../../agents/lib/yaawn-settings.js`                            | The only way one reader spec serves both sides; the test fails when the setup and the workflow steps no longer know the same setting names (done-means #3); same pattern as the existing agent-registry contract in `config.test.ts` |
| 4   | Reader shape         | `readSettingsFile(file)` returning a discriminated result (missing / unreadable / oversized / not-json / ok with raw document), plus `parseProjectSettings(document)` into the typed allow-listed `ProjectSettings`, plus one exported `SETTINGS_KEYS` | Each consumer maps the result to its own documented failure semantics (done-means #2); one key list and one parse rule end the drift                                                                                                  |
| 5   | Accept limits        | 64 KiB cap and symlink-safe open (O_NOFOLLOW\|O_NONBLOCK, fstat regular-file check) on every read, both sides                                                      | "Same limits on what it accepts" (done-means #1); OWASP A02/A08/A10 — a symlinked or oversized gitignored settings file counts as unusable for every consumer instead of being followed/unbounded in the payload readers today       |
| 6   | Consumer mapping     | Verify: anything but explicit `true` → false. Metrics: missing → 120_000 default, unusable → LoadError → stderr + exit 1, bad value → ValidationError + exit 1. Overnight: missing file = undefined settings, unreadable/not-json fails at the stage-agent read with the rerun-setup hint. Setup: unusable → empty | What each step does with a missing or unusable settings file stays as documented today (done-means #2); the only delta is a symlinked file now counts as unusable everywhere                                                          |
| 7   | Overnight warnings   | Per-key warnings (invalid timeout, reviewCycles > 5, unknown perspective id, non-boolean switch) stay in `agent.ts`, reading raw values from the shared read's ok-result | No behavior change for users (done-means #4)                                                                                                                                                                                           |
| 8   | Domain access        | Payload scripts read the main copy via `mainCopy()` + `settingsPath` (`agents/lib/yaawn-paths.ts`); the CLI computes its own path via `contain()`; no cross-domain calls at runtime, only the test-only contract import crosses | Domain boundaries settled against the domain brief; each change stays in its owning context (payload lib / installer CLI)                                                                                                            |
| 9   | Writers              | Out of scope — the atomic read-modify-write writers stay in `cli/src/config/agents.ts`, their allow-listed keys parity-tested against `SETTINGS_KEYS`                  | The issue names readers only; writers already share one key list on the CLI side                                                                                                                                                        |
| 10  | Verification         | Unit tests at existing public boundaries: new `agents/lib/yaawn-settings.test.ts`, updated consumer tests (verify `settings.test.ts`, implement `agent.test.ts`, CLI config + metrics tests), and the key-list contract block in `cli/src/config/config.test.ts` | Proves done-means #1–#4: reader behavior, preserved per-step semantics, the parity test, and no behavior change                                                                                                                        |

### Files to Change

- `packages/workflow/agents/lib/yaawn-settings.ts`
- `packages/workflow/agents/lib/yaawn-settings.test.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/settings.ts`
- `packages/workflow/agents/skills/yaawn-verify/scripts/settings.test.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`
- `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`
- `packages/workflow/cli/src/config/agents.ts`
- `packages/workflow/cli/src/config/config.test.ts`

### LLM Plan

1. **[agent payload lib — vertical slice]** Create `packages/workflow/agents/lib/yaawn-settings.ts`: `readSettingsFile(file)` opens the settings file `O_RDONLY|O_NOFOLLOW|O_NONBLOCK`, fstat-checks a regular file, reads at most 64 KiB + 1, and returns a discriminated result (`missing` / `unreadable` / `oversized` / `not-json` / `ok` with the raw parsed document); export `SETTINGS_KEYS` (the 9 setting names) and `parseProjectSettings(document)` applying the one allow-list parse into the typed `ProjectSettings`. Switch `packages/workflow/agents/skills/yaawn-verify/scripts/settings.ts` onto it, keeping `verificationOpensPullRequest()` fail-closed: anything but an explicit boolean `true` — including missing, oversized, symlinked or unparsable file — reads as `false`. Prove the slice end to end with the updated `yaawn-verify/scripts/settings.test.ts` and the new `agents/lib/yaawn-settings.test.ts` (happy path plus every failure variant) green.
2. **[yaawn-implement]** Switch `readSettings()` in `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts` to the shared reader, mapping the result to today's semantics: missing file → undefined settings (lane defaults), unreadable/not-json → failure at the stage-agent read with the rerun-setup hint; keep every per-key warning (invalid timeout → default + warning, `reviewCycles` > 5 → obey + warning, unknown perspective id / non-boolean switch → warning) reading raw values from the ok-result. Update `agent.test.ts`.
3. **[cli config twin]** In `packages/workflow/cli/src/config/agents.ts`, align the twin with the shared spec: make the lenient `readBoundedText` (setup path) symlink-safe like `readStrictText` (same `O_NOFOLLOW` open, regular-file check, 64 KiB cap) so an unusable file reads as empty there too, while `readContextLimitSetting` keeps its fail-closed LoadError/ValidationError contract for the metrics usage meter. Exported signatures stay identical.
4. **[contract test]** Add a settings contract block in `packages/workflow/cli/src/config/config.test.ts` (next to the registry format contract) importing `SETTINGS_KEYS` and the byte cap from `../../../agents/lib/yaawn-settings.js`, asserting the CLI's 9 `SETTING_*` keys and `MAX_SETTINGS_SIZE` equal them — the test that fails when setup and workflow steps drift apart (done-means #3).
5. **[full verification]** Run the affected suites — `packages/workflow/agents/lib/yaawn-settings.test.ts`, `packages/workflow/agents/skills/yaawn-verify/scripts/settings.test.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/agent.test.ts`, `packages/workflow/cli/src/config/config.test.ts` — green, confirming no behavior change for users (done-means #4) and the preserved per-step missing/unusable behavior (done-means #2).

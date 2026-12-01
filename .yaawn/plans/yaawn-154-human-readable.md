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

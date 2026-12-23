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

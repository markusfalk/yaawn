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

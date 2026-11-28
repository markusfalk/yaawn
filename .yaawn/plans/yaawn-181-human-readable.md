#### What changes

Today yaawn's setup, linker, and overnight runner know four coding agents. This plan adds Google Antigravity (registry name `antigravity`, CLI binary `agy`) as a fifth, labeled experimental in the docs. Anyone who does not pick it sees no difference at all.

#### How the pieces fit together

The whole change hangs on one new entry in `yaawn-agents.json`, the registry file that lists every agent yaawn supports. Three consumers read that registry and each adds its own piece: the setup wizard offers Antigravity in its agent pickers with model and effort choices, the linker installs yaawn's instructions and skills for Antigravity into the user's repo (an `AGENTS.md` bridge file plus `.agents/skills` symlinks), and the overnight runner learns how to start, check, and track `agy` sessions. Contract tests at each public boundary (config validation, link layout, agent tables) go green only when every per-agent table has its entry, so the wiring is proven before the deeper steps build on it.

```mermaid
flowchart LR
    registry["yaawn-agents.json — one new antigravity entry"]
    registry --> wizard["Setup wizard — Antigravity in the agent pickers, with model and effort choices"]
    registry --> linker["Linker — AGENTS.md bridge file plus .agents/skills symlinks"]
    registry --> runner["Overnight runner — agy command line, preflight checks, resume, metrics"]
```

#### What an overnight run looks like

Before a lane (one parallel workstream, each with its own workspace) starts, a preflight check — a quick check that runs first — makes sure the `agy` binary is on the PATH and that authentication works, so a headless server fails fast with a clear message instead of hanging. The lane then runs `agy` with the prompt and `--output-format stream-json`, a live feed that carries the transcript and the token usage in one stream. If a run is interrupted, yaawn resumes it later with the saved conversation ID instead of starting over. When the run ends, the token counts land in yaawn's metrics report like any other agent.

```mermaid
sequenceDiagram
    participant lane as yaawn lane
    participant agy as agy CLI
    lane->>agy: preflight — binary present, auth works
    lane->>agy: start session with prompt, stream-json output
    agy-->>lane: transcript and token usage, streamed
    Note over lane: interrupted — resume later with the conversation ID
    lane->>lane: usage recorded in the metrics report
```

#### Verification

Each step ships with unit tests at the boundary it touches: the `agy` command-line builder, the stream-json usage parser, the preflight probe, the linker layout, and a guard test that keeps the website and README wording at experimental.

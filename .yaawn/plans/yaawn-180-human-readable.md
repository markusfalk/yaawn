#### What changes

Today yaawn can install itself into GitHub Copilot, offers Copilot in its setup wizard, remembers it as a default choice, and carries Copilot-only code for sign-in, sessions, and token counting. After this change, Copilot is simply gone. The supported agents are Claude, Vibe, and Codex, and nothing in the shipped product mentions Copilot.

#### One list everything reads

All agent lists come from one new file, `yaawn-agents.json`, which holds claude, vibe, and codex. The CLI reads that same file when it runs, and the workflow payload re-exports from it, so both sides always agree on the same list. Any other value passed with `--agent` — including copilot — is rejected with an error that names the three supported agents.

```mermaid
flowchart LR
    J["yaawn-agents.json — the one agent list: claude, vibe, codex"]
    CLI["CLI reads it at runtime: wizard, links, --agent check"]
    P["Workflow payload re-exports it: defaults, tokens, run scripts"]
    G["New guard test: fails on any copilot mention in shipped files"]
    J --> CLI
    J --> P
    CLI --> G
    P --> G
```

#### The setup wizard

The wizard no longer offers Copilot and no longer falls back to it. When no agent is detected and nothing was saved yet, the setup asks instead of assuming, and the help text says so.

#### Copilot-only machinery goes away

Sign-in handling, Copilot sessions, token counting, and the Copilot link group are removed entirely. Saved settings that still name Copilot are dropped on read, with an error that names the supported agents. Old metrics logs that mention Copilot still display fine, because the log format itself does not change.

#### Where the mentions go

Docs, help text, skill files, package metadata, and the website stop mentioning Copilot. History — the changelog, decision records, and research notes — keeps its mentions, so the past stays readable.

#### How we know it worked

A new test scans every shipped file and fails if the word "copilot" appears anywhere outside the allowed history. The existing tests are updated to match: `--agent copilot` exits with the unknown-agent error, `--help` lists no Copilot, and the contract test that guards the agent-name list stays green.

# AGENTS.md

Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.

## Delegate comma- or semicolon-separated tasks to subagents

When a prompt contains multiple tasks separated by commas or semicolons, delegate each task to a newly spawned subagent instead of handling them in the main session. Subagents keep the main transcript small, which saves tokens — the main agent only collects their short results.

## Edit the agent payload only in `packages/workflow/agents/`

Skills, instructions, output styles, personas, `lib/`, and the shared `yaawn-*.md` docs are edited only in `packages/workflow/agents/`. Never edit their copies in `.yaawn/` — the next sync overwrites them. After every payload change, run `npm run sync:self`; `npm test` fails while the two copies differ.

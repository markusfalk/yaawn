# AGENTS.md

Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.

## Never commit, push, or rebase

Agents must never run `git commit`, `git push`, `git rebase`, or any other command that changes git history or the remote. Committing, pushing, and rebasing are always done manually by the developer. Make your changes in the working tree and stop there.

Exception: when cutting a release with the `publish` skill (`.agents/skills/publish/SKILL.md`), the agent may run `git add index.html`, `git commit -m "chore(website): changelog for vX.Y.Z"`, and `git push origin main`, so the changelog reaches `main` before the publish workflow is dispatched. No other agent-initiated commit, push, or rebase is permitted.

## Delegate comma- or semicolon-separated tasks to subagents

When a prompt contains multiple tasks separated by commas or semicolons, delegate each task to a newly spawned subagent instead of handling them in the main session. Subagents keep the main transcript small, which saves tokens — the main agent only collects their short results.

## Edit the agent payload only in `packages/workflow/agents/`

Skills, instructions, output styles, personas, `lib/`, and the shared `yaawn-*.md` docs are edited only in `packages/workflow/agents/`. Never edit their copies in `.yaawn/` — the next sync overwrites them. After every payload change, run `npm run sync:self`; `npm test` fails while the two copies differ.

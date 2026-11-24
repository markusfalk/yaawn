# AGENTS.md

Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` and follow it.

## Never commit, push, or rebase

Agents must never run `git commit`, `git push`, `git rebase`, or any other command that changes git history or the remote. Committing, pushing, and rebasing are always done manually by the developer. Make your changes in the working tree and stop there.

Exception: when cutting a release with the `publish` skill (`.agents/skills/publish/SKILL.md`), the agent may run `git add index.html`, `git commit -m "chore(website): changelog for vX.Y.Z"`, and `git push origin main`, so the changelog reaches `main` before the publish workflow is dispatched. No other agent-initiated commit, push, or rebase is permitted.

## Delegate comma- or semicolon-separated tasks to subagents

When a prompt contains multiple tasks separated by commas or semicolons, delegate each task to a newly spawned subagent instead of handling them in the main session. Subagents keep the main transcript small, which saves tokens — the main agent only collects their short results.

## Architecture decisions

Settled architecture decisions are recorded as ADRs in `.yaawn/adr/<domain>/` — format, gates, and workflow in [`.yaawn/yaawn-adr.md`](.yaawn/yaawn-adr.md). Migrated out of this file:

- [The agent payload is maintained in two copies](.yaawn/adr/package/yaawn-0001-agent-payload-is-maintained-in-two-copies.adr.md)
- [Create-plan keeps the website in sync](.yaawn/adr/website/yaawn-0002-create-plan-keeps-the-website-in-sync.adr.md)
- [The plan skill is the only contact point](.yaawn/adr/workflow/yaawn-0001-the-plan-skill-is-the-only-contact-point.adr.md)
- [All owl art lives in owl.md](.yaawn/adr/owl/yaawn-0001-all-owl-art-lives-in-owl-md.adr.md)

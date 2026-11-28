# Review: #180 — Accessibility, part 1 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The user-facing changes in this part only remove Copilot markup, rows, columns and messages; the remaining markup (tab button and its `h2`, `aria-controls`, copy buttons, the model list), the README tables, and the new terminal fallback text stay well-formed and readable. Good enough to ship from this perspective.

## Findings

No findings.

## Digest

- Removes GitHub Copilot from the agent registry: the agent list moves into `packages/workflow/agents/lib/yaawn-agents.json` (`["claude","vibe","codex"]`), loaded and validated by `checkedAgentNames` in `yaawn-agents.ts`; `AgentName` becomes a plain string.
- Drops Copilot entries from the model and effort defaults, token parsing (`yaawn-tokens.ts`), peak measurement (`peak.ts`), session specs, and the agent CLI table in `agent.ts`; per-agent lookups now throw or return a plain message for an unknown agent.
- `failure-causes.ts` gains a generic expired-login line for an agent without a known login command.
- User-facing docs: `index.html` drops the Copilot feature text, prerequisite copy buttons, model list item, `.github` links in the tree, and the roadmap item; `packages/workflow/README.md` drops the Copilot column, links, limitations, and the `copilot` default for `--agent` (now "you are asked"); `yaawn-implement/SKILL.md` and the Codex instruction description drop Copilot.
- Tests in this part are updated to the three-agent list; registry contract tests run every name through each per-agent table.
- Offers the rest of the change: the shared JSON agent list, which the installer (`cli/src/config/agents.ts`, part 2) is expected to read too.
- Expects from the rest: the wizard and installer (parts 2–3) ask for agents with no Copilot preselection and no Copilot links, matching the README; the setup prompts stay as accessible as before.

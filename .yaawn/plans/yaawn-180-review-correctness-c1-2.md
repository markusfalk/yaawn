# Review: #180 — Correctness & robustness, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Part 2 is good enough to ship from a correctness view: the registry decoder and the no-default picker work correctly, and the Copilot-only code is gone without breaking the Claude, Vibe or Codex paths. Every Copilot test fixture was switched to a supported agent, and AC-1 to AC-5 have tests that cover their behaviour.

## Findings

No findings.

## Digest

- CLI `config/agents.ts` no longer has its own agent list. It reads `agents/lib/yaawn-agents.json` at runtime: from `dist/config/` once built, or from `cli/src/config/` in the repo. It checks the file strictly with `decodeAgentNames` (non-empty, unique, plain lower-case names) and reads it only once. `Agent` is now `string`, and `isAgent`/`agents()` follow the registry.
- `AGENT_COPILOT`, `DEFAULT_AGENT`, `Config.agentDefault()` and `agentsMultiselectSection` are removed. `AGENT_LIB_DIR` moved into `agents.ts`, and `AGENTS_FILE`/`decodeAgentNames` are exported.
- The agents-multiselect section is now a no-default kind, so a `"default"` on it fails wizard validation. With no requested or linked agent, `install.ts` falls back to `[]`. The required checkbox then makes the user pick one (AC-2).
- `EFFORT_AGENTS` is now claude and codex only.
- Payload `step-usage.ts`/`usage.ts`: the Copilot window usage, peak, usage reader and home are removed. `readSessionUsage` now throws for an agent with no usage reader (fails closed).
- `yaawn-instructions/SKILL.md` and `yaawn-grilling.md` no longer mention Copilot (AC-6).
- Tests: the CLI tests cover `--agent copilot` being rejected with the list of supported agents (AC-3), `--help` listing no copilot (AC-4), no preselected agent on a first install or after stale saved settings (AC-2), and that the CLI and payload agent lists match. The payload tests switched their fixtures to claude, vibe or codex.
- Expects from part 1: `yaawn-agents.json` holding `["claude","vibe","codex"]`, `yaawn-agents.ts` re-exporting it, `StepContext` without `copilotHome`, `copilotTokens`/`copilotWindowPeak` removed, and the Claude step-usage and peak readers that the rewritten step-usage tests now rely on.
- Expects from part 3: `wizard.json` without the copilot options and without `"default": "copilot"`, the help text that `run.test.ts` matches, the linker without the Copilot layout, the shipped-surfaces guard allowing exactly the three rejection tests here, and `package.json` `files` shipping `agents/lib/yaawn-agents.json`.

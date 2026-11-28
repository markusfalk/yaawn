# Review: #181 — API & contract design, part 1 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The contracts in this part are consistent and additive: registry entry, agentBinary mapping, antigravityTokens shape, defaults files, and the agy argument checks. The one gap: SKILL.md's documented per-agent CLI contract leaves out the agy command line. Good enough to ship.

## Findings

### 1. SKILL.md's "Agent command lines" contract leaves out Antigravity's command line, resume, and login fix

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/SKILL.md:217`
- **What is wrong:** SKILL.md documents for Claude, Vibe, and Codex the exact command line, transcript extension, usage source, and expired-login fix, and the Models paragraph (line 195) says how each agent gets its model. Antigravity is a fifth stage agent but appears in none of these: not the `agy -p … --output-format stream-json --dangerously-skip-permissions --model <slug> [--effort <level>] --print-timeout <n>m [--conversation <id>]` line built by `antigravityArgs` in `agent.ts`, the `.jsonl` transcript, usage from the `result` event, nor the login fix from `failure-causes.ts:81`. The gotchas "exit code (claude, vibe or codex)" (line 226) and "Do not use `--continue`/`--resume`" (line 229) still read as a closed list of three agents, and the latter now sits beside an automatic `--conversation` resume it never mentions. A session working from SKILL.md cannot tell how an Antigravity lane is invoked or resumed.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/SKILL.md`, add an "Antigravity (experimental) sessions run as …" paragraph after the Codex one in "Agent command lines" with the agy command line from `antigravityArgs`, the `.jsonl` transcript, usage from the stream-json `result` event, the automatic `--conversation <id>` resume of an interrupted conversation (and why there is no `--continue`), and the login fix. Add "Antigravity as `--model <name>`" to the Models paragraph, and name antigravity in the exit-code gotcha.

## Digest

- Adds `antigravity` to the agent registry (`yaawn-agents.json`), with `agentBinary()` and `agentOfRenamedBinary` (antigravity runs as `agy`).
- Adds per-stage model and effort defaults; default slugs carry their effort suffix, and `--effort` goes only to a slug without one.
- `antigravityArgs` in `agent.ts` builds the lane command line; model, effort, and conversation id must be plain words.
- Sign-in check: `~/.gemini/antigravity-cli` or `AGY_ADC_AUTH`, confirmed by an `agy models` smoke probe.
- New exports: `antigravityEffortWarnings(stages)`, `antigravityWarnings()` (quota and version), `firstVersion`, `isVersionBelow`, `interruptedConversation(path)`, `isSuccessResult`, `conversationIdPattern`.
- `antigravityTokens(usage)` maps agy `result` usage to `TokenCount`: input includes cache reads, thinking tokens are added to output.
- Leftover-process detection maps the `agy` comm to antigravity and ignores a bare `antigravity` process.
- `failure-causes.ts` gains the antigravity login fix.
- New bridge `yaawn-antigravity.instructions.md` serves Codex and Antigravity as the AGENTS.md link target while Antigravity is checked; the Codex bridge skips it.
- README, index.html, and glossary label Antigravity experimental.
- Expects from the rest: preflight calls both warning helpers; the session runner passes `resumeConversation` from `interruptedConversation`; usage and step-usage read the `result` event via `antigravityTokens`; session-retry classifies with `isSuccessResult`; linker and wizard handle the bridge choice and shared `.agents/skills` links.

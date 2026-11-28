# Review: #181 — Performance & scalability, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Good enough to ship from a performance view. The new Antigravity paths reuse the bounded, mtime-filtered, chunked readers the other agents already use. The new preflight check and resume lookup run once per launch or session. The stdout result-event check stays a cheap regex test before JSON.parse.

## Findings

No findings.

## Digest

- Part 2 wires Antigravity (agy) into the overnight lane's session runtime and into the CLI installer.
- `preflight.ts`: makes the warning print async and adds the agy warnings (shared quota, version check, effort-versus-model-slug) for the stages that use antigravity.
- `sessions.ts`: watches agy's stdout for a stream-json result event, like Claude's. Before the transcript is truncated, it reads the earlier transcript to resume an interrupted agy conversation (`interruptedConversation`, from part 1).
- `session-retry.ts`: classifies an agy failure from the error fields of a non-success result event. It widens the login and usage-limit patterns (`unauthenticated`, `resource exhausted`).
- `usage.ts` / `session-usage.ts`: read agy's usage from the result event as one `allAgents` total. agy records no peak context (null is allowed, not a failure). The result marker becomes a whitespace-tolerant regex.
- `step-session.ts` / `step-usage.ts`: find agy conversations under `~/.gemini/antigravity-cli/brain/<uuid>/`, search their files (depth 1) for the step's start id, and sum the usage lines of `transcript.jsonl` that fall in the window. The peak stays "no data".
- CLI: adds the `AGENT_ANTIGRAVITY` constant and makes antigravity an effort agent. The installer passes the saved stage agents into `linkedAgents`, passes `selected` to `link`/`unlink` so links can be shared (AGENTS.md, .agents/skills), and reports `LINK_SUPERSEDED` with readers and outdated target.
- Expects from part 1: `antigravity-resume.ts` (`isSuccessResult`, `interruptedConversation`), `antigravity-warnings.ts`, `antigravityEffortWarnings` in `agent.ts`, `antigravityTokens` in `yaawn-tokens.ts`, and the agy CLI command with its `resumeConversation` option.
- Expects from part 3: `linker.link/unlink(agent, selected)`, `linkedAgents(root, prefix, stageAgents)`, the `LINK_SUPERSEDED` type and result fields (`readers`, `outdated`), and the `linkSuperseded` message in the wizard config.

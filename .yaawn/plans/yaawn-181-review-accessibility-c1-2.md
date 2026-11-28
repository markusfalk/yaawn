# Review: #181 — Accessibility, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

This part's user-facing output is plain terminal text: pre-flight WARN/FAIL lines, the login fix hint, the lane-log line for a resumed conversation, and the install report's kept/superseded lines. Each one keeps the existing text-prefix style, relies on no color or symbol alone, and names the fix. From the accessibility side it is good enough to ship.

## Findings

No findings.

## Digest

- `preflight.ts`: `printAgentWarnings` (now async) prints Codex quota warnings plus, when a stage uses Antigravity, part 1's `antigravityWarnings()` and `antigravityEffortWarnings(stages)` as `WARN …` lines. They never block. The pre-flight agent check now runs the auth smoke (`agentToolFailure(agent, { authSmoke: true })`).
- `target-run.ts`: stage-start re-checks stay local-only (comment only).
- `failure-causes.ts`: the Antigravity login hint "run `agy` and sign in again".
- `session-retry.ts`: wider expired-login and usage-limit patterns (unauthenticated, resource exhausted, exhausted quota). It reads error lines from agy's non-success stdout result event, using `isSuccessResult` from part 1.
- `sessions.ts`: reads agy's stdout result event the same way as Claude's. Before the transcript gets truncated, it resumes an interrupted agy conversation (`interruptedConversation` from part 1) and logs that in the lane tail.
- `usage.ts` / `session-usage.ts`: `antigravityUsage` (allAgents total from the result event, via `antigravityTokens` from part 1) and a whitespace-tolerant result marker. An Antigravity session records no peak context (null).
- `step-session.ts` / `step-usage.ts`: find Antigravity sessions under `~/.gemini/antigravity-cli/brain/<uuid>/`, match them by start id, and sum transcript.jsonl usage within the step window. No peak.
- CLI: `AGENT_ANTIGRAVITY` is exported and added to `EFFORT_AGENTS`. The new message key `linkSuperseded` is added. The install report fills `{readers}` and `{outdated}` for referenced/kept/superseded links.
- CLI link: `linkAgents` passes the selected agents to the linker's `link`/`unlink`, and `linkedAgents` gets the saved stage agents, so links two agents share (AGENTS.md, .agents/skills) are handled once.
- Expects part 3 (`linker.ts`, `types.ts`, `wizard.json`) to supply `readers`/`outdated` on results, the `LINK_SUPERSEDED` status, the shared-link handling, and the plain-text message wording.

# Review: #181 — Security & privacy, part 2 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

The part handles untrusted agent output carefully. Session transcripts and brain folders are read without following symlinks, without blocking, and within size bounds. A resumed conversation id is checked against a pattern before it becomes an argument, the agy home is fixed, and stage agents from saved config are filtered through the registry. Security-wise it is good enough to ship.

## Findings

No findings.

## Digest

- `preflight.ts` makes the agent warnings async: for stages run by Antigravity it adds `antigravityWarnings()` (quota, version) and `antigravityEffortWarnings()`. These are advisory only and never block the launch.
- `session-retry.ts` classifies agy failures. It reads error lines from a non-success result event (`error`, `error.message`, `message`, `result`) plus stderr, and it adds patterns for agy sign-in and quota messages. These lines feed only the classification and are never published.
- `sessions.ts` resumes an interrupted agy conversation from the lane's own transcript through `interruptedConversation`, and reads agy's stdout result event the way it reads Claude's.
- `session-usage.ts` and `usage.ts` record agy usage from the stdout result event via `antigravityTokens`. agy reports no peak context (`null`). The result marker now allows whitespace around the colon.
- `step-session.ts` and `step-usage.ts` find agy sessions at `~/.gemini/antigravity-cli/brain/<uuid>/`. Only real folders with UUID names count, and the scan goes one folder deep. Window usage comes from `transcript.jsonl` via `forEachSafeLine` (`O_NOFOLLOW`, regular files only).
- On the CLI side: the constant `AGENT_ANTIGRAVITY`, the effort agent, the `linkSuperseded` message and the `LINK_SUPERSEDED` status. `linkAgents`, `link` and `unlink` now receive the selected agents. `linkedAgents` counts saved stage agents, filtered by `isAgent`.
- This part expects from the others:
  - `agent.ts`: re-check the conversation id against `conversationIdPattern` before it builds `--conversation`.
  - `antigravity-resume.ts`: read the transcript safely.
  - `antigravity-warnings.ts`: bound the `agy` version probe.
  - `yaawn-tokens.ts`: provide `antigravityTokens`.
  - `linker.ts`: implement shared and superseded links (part 3).
  - `wizard.json` (part 3): provide the `linkSuperseded` text.

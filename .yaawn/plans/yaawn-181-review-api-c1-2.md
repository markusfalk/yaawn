# Review: #181 — API & contract design, part 2 of 3

## Verdict

blocking: 0
findings: 1
judged: yes
reviewed: all

The contracts in this part are additive and consistent: AGENT_ANTIGRAVITY and EFFORT_AGENTS, the AntigravitySession union member, the shared result-event reader, the null peak (which maps onto the existing "no data"), and the new linkSuperseded message key. The one gap is that the link messages now need `{readers}`, while LinkResult leaves it optional. Good enough to ship.

## Findings

### 1. linkKept and linkSuperseded need `{readers}`, but the report fills a missing `readers` with an empty string and prints a broken bridge line

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/cli/install-report.ts:124`
- **What is wrong:** `linkKept` used to name "Codex" in its own text. It now reads `So that {readers} can load … add this line to it:\n  {readers} only: read \`{target}\` …`, and the new `linkSuperseded` message uses the same line. The message contract therefore needs a reader name, but `LinkResult.readers` stays optional and `link()` fills it with `result.readers ?? ""`. Today both AGENTS.md groups set `readers`, so the output is correct. But the type does not enforce it. Suppose a future registry agent gets a file-link group without `readers`. The installer then tells the user to paste ` only: read \`.yaawn/instructions/…\` and follow it.`, a line no agent recognises as its own. Nothing fails loudly.
- **Suggested change:** In `packages/workflow/cli/src/cli/install-report.ts`, stop defaulting `readers` to `""` for `LINK_KEPT` and `LINK_SUPERSEDED`. Either fall through to `linkFailed` with a clear error when `result.readers` is missing, or make `readers` required for those two statuses, e.g. a discriminated `LinkResult` variant in `packages/workflow/cli/src/link/types.ts`, so the compiler enforces it.

## Digest

- Pre-flight: `printAgentWarnings` (async) prints Codex quota warnings, and for stages on Antigravity it prints `antigravityWarnings()` and `antigravityEffortWarnings(stages)`. All are advisory; none blocks the launch.
- Sessions: agy's stdout is watched for a stream-json `result` event, just like Claude's. The marker regex tolerates whitespace around the colon. An interrupted conversation in the same transcript path is resumed through `resumeConversation`, which is read before the transcript is truncated.
- session-retry: for antigravity, a result event whose status is not success adds its error, message, or result text ahead of stderr. New auth patterns: `authentication required`, `unauthenticated`. New quota patterns: `exhausted your … quota`, `resource exhausted`.
- Usage: `antigravityUsage(resultEvent)` returns `{ allAgents }` through `antigravityTokens`. An Antigravity session records no peak (null, which means no data).
- Step usage: `SessionHomes.antigravityHome` defaults to `~/.gemini/antigravity-cli`. `antigravitySessions` lists `brain/<uuid>` folders that are real directories. `antigravityWindowUsage` sums the `usage` of transcript lines whose top-level timestamp falls in the window, and peakContext stays null.
- CLI config: adds `AGENT_ANTIGRAVITY` (exported from the config index) and adds antigravity to `EFFORT_AGENTS`, so the effort defaults file must hold an antigravity entry.
- Install: `linkedAgents` gets the saved stage agents as claimed agents. `linkAgents` passes the selection to `linker.link` and `linker.unlink`. The report renders the new `LINK_SUPERSEDED` status with `{readers}` and `{outdated}`.
- Expects from the rest:
  - part 1 provides `antigravityTokens`, `isSuccessResult`, `interruptedConversation`, and the warnings helpers;
  - part 3 provides `LINK_SUPERSEDED`, `LinkResult.readers` and `outdated`, `linker.link` and `unlink(agent, selected)`, `linkedAgents(…, claimed)`, and the `linkSuperseded` text in `wizard.json`.

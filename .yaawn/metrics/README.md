# Run metrics

`yaawn-runs.jsonl` is the long-term record of `/yaawn-implement-plan` runs. Unlike `.yaawn/plans/` (gitignored, deletable at any time), this file is meant to be committed, so token usage and failures can be observed over time.

One JSON object per line, appended by the main copy when a lane ends (`done`, `failed`, or `stopped`):

```json
{"timestamp":"2026-11-06T08:12:44.123Z","issue":106,"state":"done","agent":"copilot","debug":false,"prototype":false,"worktree":"/path/yaawn-106-slug","branch":"yaawn/106","sessions":[{"session":"overnight-session-1","usage":{"mainAgent":{"inputTokens":54763,"cachedTokens":44642,"outputTokens":155},"subagents":{"inputTokens":4529,"cachedTokens":0,"outputTokens":5}},"peakContext":{"tokens":31200,"kind":"peak"}},{"session":"review-1","usage":null,"peakContext":null}]}
```

- `state` is `done`, `failed`, or `stopped`; a stopped lane also carries `stage`, the stage it was stopped in.
- `sessions` has one entry per session in run order (`overnight-session-<i>`, `summarize`, `review-<i>`, `fix-session-blocking`, `fix-session-non-blocking`); `usage` is `null` when the session reported none. `usage` is either `{ "mainAgent": …, "subagents": … }` (Copilot, Claude) or `{ "allAgents": … }` (Vibe), each a `{ "inputTokens", "cachedTokens", "outputTokens" }` count.
- `peakContext` is the session's **peak context**: `{ "tokens", "kind" }` or `null`. It sits next to `usage` in every session entry.
  - **Peak vs totals** — `usage` sums tokens over all turns of the session; `peakContext.tokens` is the size of the **largest single model call** (cached input included, main agent or subagent, no attribution to either side) — how full the context window got at its fullest moment. Never compare one with the other.
  - `kind` `"peak"` — a true per-call peak (Copilot: largest `inputTokens` of the session's `events.jsonl` usage records; Claude: largest `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` of the stdout `assistant` events).
  - `kind` `"lastTurn"` — Vibe exposes no per-call data, so this is the **last turn's** prompt size (largest of the main agent's and the subagents' `last_turn_prompt_tokens`), **not a peak**: an earlier call may have been larger.
  - `null` means **not recorded** — the per-call data was missing or unreadable. The session total is never used in its place. A missing `peakContext` key means the line was logged before peaks were recorded; older lines stay unchanged.
- A `stopped` lane lists its sessions too, including the one still running when it was stopped: its `usage` is `null` and its `peakContext` covers the calls made until then (or is `null`).
- Token usage is recorded on every run, not only `--debug` runs.

There is no built-in report command — the log is plain JSONL, read it with any tool, e.g.:

```sh
jq -r '[.timestamp, .issue, .state, .sessions[].usage] | @tsv' .yaawn/metrics/yaawn-runs.jsonl
```

Peaks per session:

```sh
jq -r '.issue as $i | .sessions[] | [$i, .session, .peakContext.tokens, .peakContext.kind] | @tsv' .yaawn/metrics/yaawn-runs.jsonl
```

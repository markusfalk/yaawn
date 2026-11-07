# Run metrics

`yaawn-runs.jsonl` is the long-term record of `/yaawn-implement-plan` runs. Unlike `.yaawn/plans/` (gitignored, deletable at any time), this file is meant to be committed, so token usage and failures can be observed over time.

One JSON object per line, appended by the main copy when a lane ends (`done`, `failed`, or `stopped`):

```json
{"timestamp":"2026-11-06T08:12:44.123Z","issue":106,"state":"done","agent":"copilot","debug":false,"prototype":false,"worktree":"/path/yaawn-106-slug","branch":"yaawn/106","durationMs":1503000,"sessions":[{"session":"overnight-session-1","durationMs":742000,"usage":{"mainAgent":{"inputTokens":54763,"cachedTokens":44642,"outputTokens":155},"subagents":{"inputTokens":4529,"cachedTokens":0,"outputTokens":5}},"peakContext":{"tokens":31200,"kind":"peak"}},{"session":"review-1","durationMs":95000,"usage":null,"peakContext":null}]}
```

- `state` is `done`, `failed`, or `stopped`; a stopped lane also carries `stage`, the stage it was stopped in.
- `durationMs` is the wall-clock time in whole milliseconds — on the run line from the lane's start to its end, on each session entry from the session's start to its exit. Every state gets one: a `stopped` lane's run and its running session measure until the stop. It is optional: a lane stopped before it started has none, and a missing key means the line was logged before durations were recorded. The report treats anything but a non-negative whole number as no duration.
- `sessions` has one entry per session in run order (`overnight-session-<i>`, `summarize`, `review-<i>`, `fix-session-blocking`, `fix-session-non-blocking`); `usage` is `null` when the session reported none. `usage` is either `{ "mainAgent": …, "subagents": … }` (Copilot, Claude) or `{ "allAgents": … }` (Vibe), each a `{ "inputTokens", "cachedTokens", "outputTokens" }` count.
- `peakContext` is the session's **peak context**: `{ "tokens", "kind" }` or `null`. It sits next to `usage` in every session entry.
  - **Peak vs totals** — `usage` sums tokens over all turns of the session; `peakContext.tokens` is the size of the **largest single model call** (cached input included, main agent or subagent, no attribution to either side) — how full the context window got at its fullest moment. Never compare one with the other.
  - `kind` `"peak"` — a true per-call peak (Copilot: largest `inputTokens` of the session's `events.jsonl` usage records; Claude: largest `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` of the stdout `assistant` events).
  - `kind` `"lastTurn"` — Vibe exposes no per-call data, so this is the **last turn's** prompt size (largest of the main agent's and the subagents' `last_turn_prompt_tokens`), **not a peak**: an earlier call may have been larger.
  - `null` means **not recorded** — the per-call data was missing or unreadable. The session total is never used in its place. A missing `peakContext` key means the line was logged before peaks were recorded; older lines stay unchanged.
- A `stopped` lane lists its sessions too, including the one still running when it was stopped: its `usage` is `null` and its `peakContext` covers the calls made until then (or is `null`).
- Token usage is recorded on every run, not only `--debug` runs.

## Metrics report

Run the report from the project root:

```sh
npx @yaawn/workflow metrics
```

It reads `./.yaawn/metrics/yaawn-runs.jsonl`, prints the report, then shows the issue picker. It takes no arguments — any extra argument stops it with a how-to-run hint (exit 1).

The metrics report is interactive and needs a terminal: it no longer runs in pipes, scripts or CI. Without a terminal it prints a hint to read the raw log with `jq` (see below) and exits with code 1, before it reads the settings or the log.

- **Run statistics** — the runs by state (done, failed, stopped), the runs with token data, the runs with peaks, and the line numbers of unreadable lines (up to 10, then "and N more"). Unreadable lines are skipped, never fatal. Below them, "Every run, newest first" lists every run — every state, no cap — with its local date and time (`YYYY-MM-DD HH:MM`), issue (or "no issue"), state and duration.
- **Token trend** — the issues with a `done` run in time order, one row per issue (date of its latest run and issue) that merges every run of the issue on its branch — resumed, failed and stopped runs included — with a stacked bar of fresh (`inputTokens − cachedTokens`), cached and output tokens, the total, and the duration at the end — the sum of `durationMs` over every run of the issue (every state). Two lines: **total per run**, and **total per plan step** (issue total ÷ number of distinct `overnight-session-<i>` sessions, so a retried step counts once; issues without them are left out of this line only; the duration is divided by the same count). Each line ends with a verdict for the latest row against the average of all earlier rows: `▲ up` or `▼ down` beyond ±10 %, else `→ flat`, with the change in %; a line with one row says "nothing to compare yet". A row with sessions without `usage` is marked "partial".
- **Peak context vs. limit** — only the sessions whose recorded `peakContext` is at or above 90 % of the limit or over it, from runs of every state (`done`, `failed` and `stopped`), newest run first and each run's sessions in their order. Each line stands on its own: `#<issue>` (or "no issue"), the local date and time of the run (`YYYY-MM-DD HH:MM`), the session name as in the issue details (e.g. "plan step 6", "review 1"), the peak as a bar with a tick at the limit, the peak, and the markers "over limit" or "≥ 90 %", plus "last turn, not peak" for `kind` `"lastTurn"`. On a narrow terminal the name is cut, never the issue or the date. Sessions below 90 % and sessions without a recorded peak (`null`, malformed or missing) are left out; when none is left, one line says "All sessions stayed below 90 % of the limit.", or "No run has recorded peaks yet." when no run has any. Session totals never stand in for a peak; runs logged before peaks were recorded are left out and counted.

The limit is 120,000 tokens unless `contextLimitTokens` in `.yaawn/yaawn-settings.json` sets another positive whole number, e.g. `{ "contextLimitTokens": 200000 }`. A bad value or an unreadable settings file stops the report with an error (exit 1). A missing log, or a log without token data, prints a hint to run `/yaawn-implement-plan` first (exit 0).

### Issue picker

Below the report, a picker lists every logged issue once — runs of every state, runs without an issue as one "no issue" entry — newest latest run first. Each row reads `<mark> #<issue>  <YYYY-MM-DD HH:MM>  <runs by state>  <total>  <duration>`: a mark when a session of any of the issue's runs has a recorded peak near or over the limit — a red `●` over it, an orange `●` at or above 90 % (the worse wins), `!` and `~` without colours, a blank otherwise — the local date and time of the issue's latest run, its runs per state (e.g. `2 done, 1 failed`, zero counts left out), and its total tokens (fresh + cached + output of every session with usage in every run, "no data" when none has usage), and its total duration (the sum of `durationMs` over all its runs). The list shows 10 rows at a time and scrolls with the arrow keys. "Quit" is the last option. Picking an issue clears the screen — the report and any earlier details — and prints only its issue details, then shows the picker again, with the cursor on the issue just picked. Quit, Escape and Ctrl+C end the report with exit 0.

### Issue details

The issue details add up every run of the picked issue — done, failed and stopped:

- **Header** — the issue ("no issue" for the entry without one), the local date of its first and latest run, its runs by state, the agents used in first-seen order ("unknown" for runs without one), and the bar legend.
- **Table** — columns stage / session, fresh, cached, output, total, share and duration. Sessions are merged by their label over all runs (one row per label, usage added up) and sorted into stages, in this order, empty stages left out: implement (`overnight-session-<i>` → "plan step <i>"), summarize (`summarize` → "summary"), review (`review-<i>` → "review <i>"), fix (`fix-session-blocking` → "fix blocking findings", `fix-session-non-blocking` → "fix non-blocking findings") and other (any other label, sanitized, or "unnamed"). Each stage row shows its subtotal, with its sessions indented below.
- **Bars** — like the report's trend, each stage and session row with usage gets a stacked bar of fresh `█`, cached `▓` and output `░` tokens between its name and its numbers, scaled so the largest row fills the bar. Rows with "no data" and the totals row get no bar.
- **Share** — the whole percent of the issue total. The last row holds the issue totals, without a share.
- **Duration** — the session's `durationMs` summed over all runs; a stage row sums its sessions and the totals row every session. Rows with "no data" keep their duration.
- **"no data"** — a session no run has usage for; it keeps its row but adds nothing. An issue without any usage shows "no data" totals.
- **"partial"** — a session only some runs have usage for: its row is the sum of the runs with usage. Subtotals and totals sum only rows with usage, partial rows included.

Counts are compact (e.g. `1.2M`), durations too (`42s`, `0s` under a second, `12m`, `1h 05m`, `26h 05m` past a day, `-` where no run has one, so runs logged before durations were recorded show `-`), and long names are cut with "…" so every row fits the terminal width. When the terminal is too narrow for all numbers next to a readable bar, the fresh, cached and output columns give way and total, share and duration stay.

Bars and tables fit the terminal width (80 columns when unknown). Colour is used only on a colour terminal without `NO_COLOR`; the text markers carry the meaning without it, and the picker's dots turn into `!` and `~`. Bars of a single session — the peak context bars and the session rows of the issue details — are coloured by their peak context against the context limit: red over the limit, orange at or above 90 % of it, the brand colour below. A session row of the issue details takes the highest peak recorded for that session over all runs, never its summed tokens, since cached input is counted again on every turn; a session without a recorded peak stays in the brand colour. Bars of totals — the trend and the stage rows of the issue details — always stay in the brand colour, since a sum of sessions exceeds the limit as a matter of course. Stacked bars keep their fresh `█`, cached `▓` and output `░` glyphs. Every string from the log is sanitized before it is printed.

The log is plain JSONL, so any tool reads it too — also without a terminal, in pipes, scripts and CI — e.g.:

```sh
jq -r '[.timestamp, .issue, .state, .sessions[].usage] | @tsv' .yaawn/metrics/yaawn-runs.jsonl
```

Durations per run, in minutes (empty for runs logged before durations were recorded):

```sh
jq -r '[.timestamp, .issue, .state, (if .durationMs then (.durationMs / 60000 | floor) else "" end)] | @tsv' .yaawn/metrics/yaawn-runs.jsonl
```

Peaks per session:

```sh
jq -r '.issue as $i | .sessions[] | [$i, .session, .peakContext.tokens, .peakContext.kind] | @tsv' .yaawn/metrics/yaawn-runs.jsonl
```

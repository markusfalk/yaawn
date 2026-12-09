# Run metrics

The run logs are the long-term record of the token usage of all five steps of the yaawn pipeline — `/yaawn-refine`, `/yaawn-design`, `/yaawn-document`, `/yaawn-implement` and `/yaawn-verify`. Unlike the working files in `.yaawn/plans/`, which a project may keep out of git and delete at any time, they are meant to be committed, so token usage and failures can be observed over time.

Each issue has its own log, `runs/yaawn-<issue>.jsonl`, written by the yaawn pipeline steps in the issue's worktree — never in the main copy — and committed with the issue's branch. A step that ends green (`finish --outcome done`, or an overnight lane that ends `done`) commits all changes in the worktree, the log included, as `chore(yaawn): <step> step for #<issue>` and pushes the branch — `push -u` to the main copy's upstream remote when it has no upstream yet — and prints one `step-push:` line; a failed push keeps the commit locally, and the next green push sends it. A step that fails (`--outcome failed`, missing or unknown, or a failed or stopped lane) commits the log only, in a metrics-only commit, and pushes the branch to its upstream (never `push -u`); its other changes stay uncommitted, a failed commit or push only warns, and the next finish retries it. A step's finish creates the worktree when it is missing (verify only uses an existing one); a step finished without an issue records nothing. The one exception is the [metrics report](#metrics-report): it caches what it learns from GitHub as outcome lines in the main copy's logs (see [GitHub caching](#github-caching)).

One JSON object per line. There are three kinds of lines: [outcome lines](#outcome-lines) carry `"type":"outcome"`; the others are run lines, told apart by `step`.

### Implement lines

Appended by `/yaawn-implement` when a lane ends (`done`, `failed`, or `stopped`), stamped `"step":"implement"`:

```json
{"timestamp":"2026-11-06T08:12:44.123Z","issue":106,"step":"implement","state":"done","agent":"claude","debug":false,"prototype":false,"worktree":"/path/yaawn-106-slug","branch":"yaawn/106","durationMs":1503000,"sessions":[{"session":"overnight-session-1","agent":"claude","startedAt":"2026-11-06T07:47:41.000Z","endedAt":"2026-11-06T08:00:03.000Z","durationMs":742000,"usage":{"mainAgent":{"inputTokens":54763,"cachedTokens":44642,"outputTokens":155},"subagents":{"inputTokens":4529,"cachedTokens":0,"outputTokens":5}},"peakContext":{"tokens":31200,"kind":"peak"}},{"session":"review-correctness-c1-1","durationMs":95000,"usage":null,"peakContext":null}],"review":{"cycles":1,"cyclesRun":1,"ending":"clean","parts":1,"switchedOff":["security","api","performance","accessibility","maintainability"],"turns":[{"cycle":1,"perspective":"correctness","state":"reviewed","blocking":0,"nonBlocking":0,"applied":0,"rejected":0}]}}
```

- `state` is `done`, `failed`, or `stopped`; a stopped lane also carries `stage`, the stage it was stopped in.
- A **failed** lane also carries why it failed, e.g. `"state":"failed","cause":"agent-login","stage":"review","stageAgent":"claude"`:
  - `cause` — the id of the cause its last "To unblock:" line names (see the table below), or `unknown` when the run cannot name one (a stage that failed for another reason, or a lane that ended without a result). Every failed line written since causes are recorded has the key; a failed line without it was logged before and reads as "cause not recorded". Only the id is recorded — never error output, agent text or a tool name.
  - `stage` — the stage the lane failed in (`implement`, `summarize`, `review`, `fix` or `verify`); left out when the lane failed before a stage started.
  - `stageAgent` — the agent the settings assign to that stage (`claude`, `vibe` or `codex`), read when the line is recorded, so it is there even when the stage ran no session; left out when there is no stage or the settings name no agent.
  - The lane writes the three into its metrics file; the launcher checks them before it appends the line: a cause that is not a listed id becomes `unknown`, and an unknown stage or agent is left out. When the launcher itself names the cause — the lane ended without a result, or failed after it — its cause wins; a lane that wrote nothing gets the launcher's cause (or `unknown`), its last stage and that stage's agent from the settings. `done` and `stopped` lines never carry a `cause` or `stageAgent`.

  | `cause` | Report name | Side | Counts against the stage's agent |
  | --- | --- | --- | --- |
  | `agent-login` | expired agent login | outside | yes |
  | `gh-login` | expired gh login | outside | no |
  | `undeclared-tool` | undeclared tool | outside | no |
  | `disk-full` | full disk | outside | no |
  | `agent-outage` | agent service outage | outside | yes |
  | `github-outage` | GitHub outage | outside | no |
  | `yaawn-defect` | yaawn defect | outside | no |
  | `agent-not-ready` | agent not ready | outside | yes |
  | `main-conflict` | unresolvable conflict with main | inside | yes |
  | `weakened-test` | weakened test | inside | yes |
  | `blocked-step` | blocked step | inside | yes |
  | `gave-up` | gave up | inside | yes |
  | `unknown` | cause unknown | - | no |

  Usage limits and short outages are waited out and never become a cause. A new cause needs an id in the workflow's list and a row in the report's table; a test fails while the two differ.
- `durationMs` is the wall-clock time in whole milliseconds — on the run line from the lane's start to its end, on each session entry from the session's start to its exit. Every state gets one: a `stopped` lane's run and its running session measure until the stop. It is optional: a lane stopped before it started has none, and a missing key means the line was logged before durations were recorded. The report treats anything but a non-negative whole number as no duration.
- `startedAt` and `endedAt` on a session entry are the session's wall-clock start and end as UTC ISO timestamps in the exact `Date#toISOString` form (`2026-11-06T02:14:05.000Z`, milliseconds and `Z` required), recorded by every agent. Both are optional: a line logged before they were recorded has neither, and any other value — even another valid ISO 8601 form such as `2026-11-06T02:14:05Z` or `2026-11-06T03:14:05.000+01:00` — is dropped on its own. The run result's Time cells read them.
- `sessions` has one entry per session in run order (`overnight-session-<i>`, `summarize`, `review-<id>-c<cycle>-<part>`, `review-<id>-c<cycle>-whole`, `fix-<id>-c<cycle>-blocking`, `fix-<id>-c<cycle>-non-blocking`, `fix-<id>-c<cycle>-repair-review`, `verify-fix-<i>`, `<stage>-conflict-<i>`, `verify-repair-review`); `usage` is `null` when the session reported none. `usage` is either `{ "mainAgent": …, "subagents": … }` (Claude) or `{ "allAgents": … }` (Vibe, Codex), each a `{ "inputTokens", "cachedTokens", "outputTokens" }` count.
  - A **repair session** keeps its stage's label with ` retry <n>` appended (`overnight-session-3 retry 1`, `review-security-c1-2 retry 1`, `fix-security-c1-blocking retry 1`); the verify stage's repair sessions are its `verify-fix-<i>` sessions. A rerun after a usage limit or an outage gets the next ` retry <n>` as well.
  - **Review and fix sessions** of the overnight review are named by their review perspective and cycle, so every session's tokens and time belong to one perspective. `<id>` is the perspective's id from the shipped list — `correctness`, `security`, `api`, `performance`, `accessibility` or `maintainability` — and `<cycle>` the review cycle, from 1. **`review-<id>-c<cycle>-<part>`** reviews one part of the change (`1` when the change fits one session), **`review-<id>-c<cycle>-whole`** is the whole-change pass after a review in parts, and **`fix-<id>-c<cycle>-blocking`** and **`fix-<id>-c<cycle>-non-blocking`** fix that perspective's findings of the turn. Lines logged before review perspectives existed carry the old labels `review-<i>`, `fix-session-blocking` and `fix-session-non-blocking`; the report still reads them.
  - **`<stage>-conflict-<i>`** (`implement-conflict-1`, `fix-conflict-1`, `verify-conflict-2`) resolves a conflict while the run merges main into the issue branch; `<i>` counts that stage's conflict sessions. It belongs to its stage and counts as one of its repair sessions.
  - **`fix-<id>-c<cycle>-repair-review`** and **`verify-repair-review`** are the read-only sessions that check the saved repair diffs of a perspective's fix turn, or of the verify stage, for weakened tests; the rerun of an unreadable report adds ` retry <n>`. Each belongs to its stage (fix or verify). Older lines carry `fix-repair-review`, the repair review of the whole fix stage.
- `review` is the review work of this lane run, built from its stored review position — present once the run stored a position of its own, left out otherwise (a prototype, a lane that failed before the review, a relaunch that only verified, or a line logged before review perspectives existed). A relaunch that continues a stored review records only the turns it finished and the ending only when it reached it; the turns an earlier run finished are on that run's line. So each turn is on exactly one line, and the lines of one issue add up without counting a turn twice. Tokens and time are not in it; they come from the session labels above.
  - `cycles` — the configured number of review cycles (`reviewCycles`, 1 or more); `cyclesRun` — the cycles that ran (0 or more); `parts` — the most parts one turn was reviewed in (0 when no turn finished, 1 for a change that fit one session).
  - `ending` — why the review ended: `clean` (a cycle raised no finding), `configured` (the configured cycles ran), `unchanged` (nothing changed since every perspective last reviewed; the rejected findings are in the turns), `nothing to review` (no changed file) or `switched off` (every perspective switched off). Left out while the review has not ended, so a lane that fails mid-review still records its finished turns.
  - `switchedOff` — the ids of the perspectives the settings switched off when the line was written, in review order.
  - `turns` — one entry per finished perspective turn, in run order: `cycle`, `perspective` (its id), `state` (`reviewed`, `nothing to judge` or `sat out`), the findings it raised as `blocking` and `nonBlocking`, and of them the ones its fix `applied` (`Action: fixed`) and `rejected` (`unresolved`, or no `Action:` line). A turn that started but did not finish is left out.
  - The lane validates the object before it writes it and the launcher keeps only turns with a known id; the report reads it leniently — a missing or malformed `review` means no perspective numbers for that run, and a malformed turn is dropped on its own.
- `peakContext` is the session's **peak context**: `{ "tokens", "kind" }` or `null`. It sits next to `usage` in every session entry.
  - **Peak vs totals** — `usage` sums tokens over all turns of the session; `peakContext.tokens` is the size of the **largest single model call** (cached input included, main agent or subagent, no attribution to either side) — how full the context window got at its fullest moment. Never compare one with the other.
  - `kind` `"peak"` — a true per-call peak (Claude: largest `input_tokens + cache_read_input_tokens + cache_creation_input_tokens` of the stdout `assistant` events; Vibe step lines: largest `input_tokens` of the unified session's journal calls in the step's window, see [Step lines](#step-lines)).
  - `kind` `"lastTurn"` — Vibe's `export.json` (implement sessions) and legacy Vibe sessions expose no per-call data, so this is the **last turn's** prompt size (largest of the main agent's and the subagents' `last_turn_prompt_tokens`), **not a peak**: an earlier call may have been larger.
  - `null` means **not recorded** — the per-call data was missing or unreadable. The session total is never used in its place. A missing `peakContext` key means the line was logged before peaks were recorded; older lines stay unchanged.
- A `stopped` lane lists its sessions too, including the one still running when it was stopped: its `usage` is `null` and its `peakContext` covers the calls made until then (or is `null`).
- Token usage is recorded on every run.
- `debug` is always `false` on lines written now: the launch has no debug option any more, and every done or failed result reports the agent, time, and tokens per stage and review perspective. The field stays so older lines keep the value they were logged with.
- `step` is `"implement"`. A run line without a known `step` is unreadable.

### Step lines

The refine, design, document and verify skills record their own token usage with the step recorder. Each skill calls it as its first action:

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/step-usage.ts start <step>
```

and again at every deliberate end of its job — the issue is saved, split or the step stops without saving (refine), the plan is written and reviewed (design), the plan is saved (document), the verification has finished or stopped (verify):

```sh
npx tsx .yaawn/skills/yaawn-implement/scripts/step-usage.ts finish <step> [--issue <n>] --outcome done|failed
```

`--outcome done` only on the step's green end; every other end passes `failed`. A missing or unknown value counts as failed and prints `step-usage: --outcome missing — treated as failed`.

`start` writes a **step marker** to `.yaawn/metrics/step-markers/<step>-<first 16 characters of the start id>.json` with the current time, a random **start id**, and the session ids the command's environment names (`CLAUDE_CODE_SESSION_ID`, `CODEX_THREAD_ID`; Vibe names none). It prints `step-usage: started the <step> step (start id <id>)`, so the agent writes the id to its own session log. The folder is git-ignored, and markers older than 12 hours are deleted at the next `start`. `finish` takes this step's markers that were started with the same session ids as itself, the newest one counting. It adds up the token usage of the one session whose log holds that start id, written since the start; when several logs hold it, the session id picks one. It then appends one step line to the issue's log in its worktree and deletes the markers. The markers stay in the main copy. So:

- tokens of chatting on after the step finished its job are not counted;
- a session closed before the step finished logs nothing, and a second `finish` without a new `start` logs nothing either;
- a step started more than once in one session counts from its newest start; another session's marker for the same step is left alone, and a `finish` that finds only another session's marker prints `step-usage: not recorded (…)`.

```json
{"timestamp":"2026-11-07T09:30:12.004Z","issue":115,"step":"design","state":"done","agent":"claude","durationMs":512000,"sessions":[{"session":"design","usage":{"allAgents":{"inputTokens":81200,"cachedTokens":64000,"outputTokens":3100}},"peakContext":{"tokens":42800,"kind":"peak"},"durationMs":512000}]}
```

- `step` is `refine`, `design`, `document` or `verify`; `state` is always `done`. There is no `worktree`, `branch`, `debug` or `prototype`.
- `issue` is the issue number. It is missing when refine stops without saving an issue; such lines show up under "no issue". A refine session that splits a story is logged on the original story's issue.
- `agent` is the owner of the session whose log holds the start id (`claude`, `vibe` or `codex`), else `unknown`. Lines recorded by an earlier yaawn version may name an agent it no longer supports; the report shows them as recorded.
- `unassigned` is `true` when the session that ran the step cannot be named with certainty: no session log holds the start id, several do and no session id picks one, or several sessions without a session id started the same step. `usage` and `peakContext` are then `null` and `agent` is `unknown`; in the last case `durationMs` is left out too. The recorder prints `step-usage: usage not assigned (<why>); recorded as not assigned`. The issue details show such a run as `unassigned` instead of `no data`.
- `durationMs` — on the line and on its one session — is the time from `start` to `finish`.
- `sessions` holds one entry named after the step. `usage` adds the main agent and its subagents together as `{ "allAgents": … }`: Claude sums every message's usage (each message once) of the session's transcript and its subagent transcripts, Vibe every model call (`core_input` record, each `action_id` once) of the `journal/*.jsonl` files of its unified session (`logs/session/unified/<uuid>/`) and of its child sessions linked via `parent_session_id`/`child_sessions`. Its `peakContext` is the largest single call in the window (`kind` `"peak"`, cached input included, child sessions too) — like Claude. A legacy Vibe session (without a unified session folder) has no per-call records: its `usage` stays `null` and its `peakContext` is the session's last turn (`kind` `"lastTurn"`) when it can be read. Only folders with a real `meta.json` count as Vibe sessions.
- `usage` and `peakContext` are `null` when the window holds no usable record or the session log cannot be read. The recorder never blocks a skill: any failure prints one line and exits 0. It writes only counts, the issue, the step, the time, the agent and the duration — never message content.

### Outcome lines

Outcome lines record what an issue's work produced — its pull request, the deployment, its lifecycle and its value class — next to its run lines in the same log. Each is `{"type":"outcome","timestamp","issue","kind", …}`, `issue` being the issue number on every line; `kind` says which fields follow:

```json
{"type":"outcome","timestamp":"2026-11-08T10:02:11.000Z","issue":136,"kind":"pr","number":142,"branch":"yaawn/136","state":"open","openedAt":"2026-11-08T10:01:57Z","verifyResult":"passed"}
{"type":"outcome","timestamp":"2026-11-09T07:30:00.000Z","issue":136,"kind":"pr","number":142,"state":"merged","mergedAt":"2026-11-08T16:40:12Z","additions":812,"deletions":95,"reviewRounds":2,"comments":5}
{"type":"outcome","timestamp":"2026-11-09T07:30:00.000Z","issue":136,"kind":"deploy","deployedAt":"2026-11-08T17:05:40Z","environment":"production","source":"github-deployments"}
{"type":"outcome","timestamp":"2026-11-07T11:15:03.000Z","issue":136,"kind":"value-class","label":"Yaawn: Value: Efficiency"}
{"type":"outcome","timestamp":"2026-11-09T07:30:00.000Z","issue":136,"kind":"issue","createdAt":"2026-11-05T09:12:00Z","closedAt":"2026-11-08T16:40:13Z","labels":["Yaawn: Story","Yaawn: Value: Efficiency"]}
```

- **`pr`** — `number` (required, positive) and any of `branch`, `state` (`open`, `merged` or `closed` — closed without merge), `openedAt`, `mergedAt`, `additions`, `deletions`, `reviewRounds` (reviews submitted, pending ones left out), `comments` and `verifyResult` (`passed`, `failed`, or `missing` when no verification result was found).
- **`deploy`** — `deployedAt` (required), `environment` and `source` (`github-deployments` for what the report learned from GitHub).
- **`value-class`** — `label`, the full value label: `Yaawn: Value: Commercial`, `Efficiency`, `Market`, `Customer` or `Future`.
- **`issue`** — any of `createdAt`, `closedAt` and `labels` (only the issue's `Yaawn: ` labels, which give its work-item type and value class). `closedAt` `null` records the issue as open — e.g. reopened — and clears an earlier close; a missing `closedAt` records nothing.

Who writes them:

- **`/yaawn-verify`** — `finish` appends a `pr` line (`number`, `branch`, `state` `open`, `openedAt` and `verifyResult`) once the pull request is opened or found, unless a `pr` line of that number is already logged. `finish` then commits and pushes the line — also when it was already logged, so a line an earlier `finish` left behind is pushed now — and the same run offers the worktree removal. A failure to record, commit, or push it only warns, keeps the removal offer blocked, and `finish` goes on; the next `finish` first commits the pending metrics and pushes the branch when its unpushed commits touch the metrics folder only, then records again.
- **`/yaawn-document`** — `save` appends a `value-class` line for the `Value type` row of the plan's Design Decisions, after labelling the issue with that value label (created if missing, any other value label removed), then commits and pushes the line. A failure to commit or push it only warns, and `save` goes on. Without a readable `Value type` row it prints `no value class: …` and records nothing.
- **The metrics report** — appends `pr`, `deploy`, `issue` and `value-class` lines with what it learns from GitHub (see [GitHub caching](#github-caching)).

Lines fold per issue in log order, later recorded fields winning, so a line carries only the fields it knows: the pull request is the one of the issue's last `pr` line, with every `pr` line of that number folded together; the value class folds the `value-class` lines and the `issue` lines that record `labels` in log order — a `value-class` line sets it, an `issue` line sets it to the value label among its labels or clears it when they carry none; the first deployment is the earliest `deployedAt`. Every field is optional except those marked required: a missing field reads as not recorded (`-`), never as a guess. Logs written before outcome lines existed read as "none recorded" — no migration. Writers validate every field and write only their kind's own fields (text without control characters, `branch` up to 255 characters, `environment`, `source` and each label up to 100, at most 20 labels, counts whole numbers from 0), never secrets or message content. The report reads an outcome line without a valid `timestamp`, a positive `issue`, a known `kind`, or the kind's required field as unreadable and skips it; any other invalid field reads as not recorded.

## Metrics report

Run the report from the project root:

```sh
npx @yaawn/workflow metrics
```

It reads every `./.yaawn/metrics/runs/yaawn-<issue>.jsonl`, asks GitHub for the issues' outcomes (see [GitHub caching](#github-caching)), prints the report, then shows the issue picker. It takes no arguments — any extra argument stops it with a how-to-run hint (exit 1).

The metrics report is interactive and needs a terminal: it no longer runs in pipes, scripts or CI. Without a terminal it prints a hint to read the raw log with `jq` (see below) and exits with code 1, before it reads the settings or the log.

- **Run statistics** — the runs by state (done, failed, stopped), the runs with token data, the runs with peaks, and the unreadable lines — `yaawn-<issue>.jsonl:<line>` in an issue's log (up to 10, then "and N more"). Unreadable lines are skipped, never fatal. Below them, the **lane failures** of the overnight lanes (failed implement lines only — failed refine, design, document or verify steps stay out):
  - **"Failed lanes: N"** — one row per cause: its name, the number of lanes that failed with it, the local date of its latest failure (`YYYY-MM-DD`) and whether it lies `inside` or `outside` the project (`-` for "cause unknown" and "cause not recorded"). Most failed lanes first, ties by the latest failure, then by the cause's name. Under each row, an indented line counts its failures per stage agent, e.g. `claude 2 · codex 1`, wrapping onto further indented lines when the next agent would not fit — none when no line names an agent. A failed line without a `cause` counts as "cause not recorded" (logged before causes were recorded); `unknown`, an id the report does not know, or a bad value counts as "cause unknown" — the report prints only its own names, never the id from the log. The counts add up to the failed lanes.
  - **"Agent comparison (failed/ran stages)"** — one row per agent that ran a counted stage: the failures counted against it, the stages it ran, and the share as a whole percent, highest share first, then by name. A stage counts once per run for an agent when at least one of its sessions (retries included) names that agent — over done, failed and stopped runs; the stage comes from the session label, conflict sessions (`<stage>-conflict-<i>`) and repair reviews (`fix-<id>-c<cycle>-repair-review`, `verify-repair-review`) and the perspectives' review and fix sessions included, and a label of no stage counts for none. A failed lane's failed stage counts for its `stageAgent` only when no session of that stage names an agent; a failed line without a known stage counts for no stage. Sessions of runs logged before sessions named their agent count for no agent. A failure counts against the lane's `stageAgent` only when its cause lies inside the project or is the agent's own (`agent-login`, `agent-outage`, `agent-not-ready`), and only when that agent ran the failed stage in the lane, so an agent never fails more stages than it ran; "cause unknown" and "cause not recorded" count against no agent.
  - With no failed lane, both give way to one muted line: "No lane has failed."
  - Every row fits 40 columns: the cause or agent name is shortened first, never the counts, date, mark or share.

  "Every run, newest first" lists every run — every state, no cap — with its local date and time (`YYYY-MM-DD HH:MM`), issue (or "no issue"), state and duration.
- **Review perspectives** — right after the run statistics; the title counts the implement lines that carry a [`review`](#implement-lines) object. One block per perspective, in review order, named from the shipped perspective list:
  - the tokens processed (input, cached ones included, plus output) and the duration of its review sessions (`review-<id>-c<cycle>-…`) and of its fix sessions (`fix-<id>-c<cycle>-blocking`, `-non-blocking` and `-repair-review`), retries included, from the sessions of every line by their label alone — a line without a `review` object still counts its sessions. The tokens add up only the sessions with `usage`, as in the issue details: marked "(partial)" when some of them have none, and `-` when none has any or the perspective ran no session — a missing `usage` never counts as 0;
  - the blocking and non-blocking findings it raised, and how many of them its fixes applied and rejected, from the lines with a `review` object;
  - for the on-demand perspectives (API & contract design, Performance & scalability, Accessibility), in how many of the turns it ran it had nothing to judge, as `nothing to judge in n of m turns` — `m` counts its `reviewed` and `nothing to judge` turns; a `sat out` turn never ran it.

  Below them, "Findings raised per cycle" — one line per cycle number with the blocking and non-blocking findings raised in it, over all lines with a `review` object. A turn or session whose id is not on the list counts for no perspective. Runs logged before review perspectives existed carry neither a `review` object nor perspective labels and show no perspective numbers; with no `review` object and no perspective's session at all, the view is one muted line: "No run has review perspective numbers yet."
- **Tokens processed per finished run** — the issues with a `done` implement run in time order, one row per issue (date of its latest run and issue) that merges every run of the issue on its branch — resumed, failed and stopped runs included, and the issue's refine, design, document and verify lines, so the row shows the total over all five steps — with a stacked bar of input (`inputTokens`, cached ones included) `█` and output `░` tokens under the legend `█ input  ░ output`, the tokens processed, and the duration at the end — the sum of `durationMs` over every run of the issue (every state). Two lines: **total per run**, and **total per plan step** (the issue's implement total ÷ number of distinct `overnight-session-<i>` sessions — the other four steps are left out of this line — so a retried step counts once; issues without them are left out of this line only; the duration is divided by the same count). Each line ends with a verdict for the latest row against the average of all earlier rows: `▲ up` or `▼ down` beyond ±10 %, else `→ flat`, with the change in %; a line with one row says "nothing to compare yet". A row with sessions without `usage` is marked "partial".
- **Peak context vs. limit** — only the sessions whose recorded `peakContext` is at or above 90 % of the limit or over it, from runs of every state (`done`, `failed` and `stopped`), newest run first and each run's sessions in their order. Each line stands on its own: `#<issue>` (or "no issue"), the local date and time of the run (`YYYY-MM-DD HH:MM`), the session name as in the issue details (e.g. "plan step 6", "Security & privacy review, cycle 1, part 1"; a retry such as `review-security-c1-1 retry 1` is named as the session it ran again), the peak as a bar with a tick at the limit, the peak, and the markers "over limit" or "≥ 90 %", plus "last turn, not peak" for `kind` `"lastTurn"`. On a narrow terminal the name is cut, never the issue or the date. Sessions below 90 % and sessions without a recorded peak (`null`, malformed or missing) are left out; when none is left, one line says "All sessions stayed below 90 % of the limit.", or "No run has recorded peaks yet." when no run has any. Session totals never stand in for a peak; runs logged before peaks were recorded are left out and counted.

- **Outcomes** — at the end of the report, over every issue that has run lines, outcome lines, or is in GitHub's open backlog. The title says which backlog it covers: "open backlog as GitHub lists it", or "logged issues only" when GitHub did not list all of it — then an issue counts as open when its folded `issue` lines record `closedAt` `null`, or a `createdAt` and no `closedAt`. A merged pull request resolves its issue (deployments are shown in addition; a feature flag switched on after the merge cannot be tracked). Tokens are the sum over every run of the issue, every step and state.
  - **Tokens processed per resolved issue** — the tokens processed of the measured resolved issues divided by their count, "-" when none is resolved. An issue is measured when it has sessions and every one logged usage; missing usage is unknown, not zero, so the others are left out and the line is marked "partial: M of N resolved issues with complete usage", or shows "no data" when none is measured.
  - **By value class** — per class (Commercial, Efficiency, Market, Customer, Future, any other recorded class, then "no value class"): the open issues, their share of the open backlog, the tokens, their share of all tokens (AI effort) and the median cycle time — from issue created to PR merged, for issues with both times recorded. A class with no open issue, no tokens and no cycle time is left out.
  - **By work-item type** — per `Yaawn: Story`, `Bug`, `Refactor`, `Spike`, `Prototype`, `Other` label (then "no type"): the issues, how many PRs are merged, deployed, open and closed without merge, the issues without a PR, and the tokens. A PR without a recorded state counts under "unknown", a column shown only when it is not zero.

The limit is 120,000 tokens unless `contextLimitTokens` in `.yaawn/yaawn-settings.json` sets another positive whole number, e.g. `{ "contextLimitTokens": 200000 }`. A bad value or an unreadable settings file stops the report with an error (exit 1). A missing log, or a log with neither token data, a failed lane nor an outcome line, prints a hint to run `/yaawn-implement` first (exit 0); outcome lines alone are enough for the report.

### GitHub caching

The report runs `gh` (no shell, 20 s timeout per call) in the project root before it prints, and appends what the logs do not know yet as outcome lines to the main copy's `.yaawn/metrics/runs/yaawn-<issue>.jsonl` — so the next run, and anyone without `gh`, reads them from the log alone. It asks for:

- the open backlog with its labels (`gh issue list --state open`, up to 500 issues) — an `issue` line with `closedAt` `null`, and a `value-class` line for a new value label; an open issue without a log gets one. With more than 500 open issues the listed ones are still cached, but the outcomes cover the logged issues only, never a part of the backlog taken for all of it;
- the creation and close time and labels of every logged issue that is neither open nor known as closed (`gh issue view`, up to 100 issues);
- the pull request of every worked issue — by the number of its `pr` line, else by the branch of its latest run (`gh pr list --head`) — with its state, open and merge time, size, review rounds and comments — asked again on every report, since a closed pull request can reopen and a merged one gain deployments; at most 100, those not merged first;
- for a merged pull request, the deployments of its merge commit (up to 5) and the time of each one's earliest valid `success` status, read from up to 3 pages of 100 statuses — a `deploy` line with `source` `github-deployments`; a deployment with more statuses than that is not cached, as its first success may lie beyond them.

A line is appended only when a field differs from the folded log, stamped with the report's time: an issue reopened after a cached close gets an `issue` line with `closedAt` `null`, and a value label removed on GitHub an `issue` line whose `labels` lack it, which clears the cached value class; `verifyResult` is never written by the report. Every answer from GitHub is checked and bounded before it is cached, the logs are appended in one write, never through a symbolic link and only to regular files; a log that cannot be written prints `Could not cache the GitHub outcomes in <log>: <error>` after the report and the report goes on with what it learned.

Offline — `gh` missing, logged out or GitHub unreachable — the first failing call stops the polling, what was learned until then is still cached, and the report prints "GitHub could not be reached via gh: showing the outcomes recorded in the logs only." after the report; the outcomes come from the logs only. The cached lines are changes in the main copy: commit them like the issues' logs.

### Issue picker

Below the report, a picker lists every logged issue once — runs of every state and every step, runs without an issue (e.g. a refine that stopped without saving) as one "no issue" entry — newest latest run first. Each row reads `<mark> #<issue>  <YYYY-MM-DD HH:MM>  <runs by state>  <total>  <duration>`: a mark when a session of any of the issue's runs has a recorded peak near or over the limit — a red `●` over it, an orange `●` at or above 90 % (the worse wins), `!` and `~` without colours, a blank otherwise — the local date and time of the issue's latest run, its runs per state (e.g. `2 done, 1 failed`, zero counts left out), and its tokens processed over all five steps (`<total> tokens processed`: input, cached ones included, plus output of every session with usage in every run, "no data" when none has usage), and its total duration (the sum of `durationMs` over all its runs). The list shows 10 rows at a time and scrolls with the arrow keys. "Quit" is the last option. Picking an issue clears the screen — the report and any earlier details — and prints only its issue details, then shows the picker again, with the cursor on the issue just picked. Quit, Escape and Ctrl+C end the report with exit 0.

### Issue details

The issue details add up every run of the picked issue — all five steps, done, failed and stopped:

- **Header** — the issue ("no issue" for the entry without one), the local date of its first and latest run, its runs by state, the agents used in first-seen order ("unknown" for runs without one), and the bar legend.
- **Failures** — between the runs line and the agents line of the header, one row per failed implement run, oldest first: its local date, the stage it failed in (`-` when none is recorded) and its cause by name — "cause not recorded" for a line logged before causes were recorded, "cause unknown" for `unknown` or an id the report does not know, never the id from the log. Only the cause is shortened on a narrow terminal. An issue without failed implement runs shows no block.
- **Table** — columns step / stage / session, input (cached tokens included), output, tokens processed, share and duration. The totals keep their values: input already counts the cached tokens. The five steps come first, always in the order refine, design, document, implement, verify, each a row with its subtotal:
  - **refine, design, document, verify** — one row per run, indented below the step, labelled `<step> <YYYY-MM-DD HH:MM>` (local date and time, oldest first), so a step that ran more than once lists each run, added to the step's subtotal.
  - **implement** — its stages, indented below the step, with their sessions indented below them, as described next.
  - A step without records — e.g. every step but implement on an issue logged before steps were recorded, or every step but refine on a spike — shows "no data" and adds nothing to the totals and shares.

  In the implement step, sessions are merged by their label over all runs (one row per label, usage added up) and sorted into stages, in this order, empty stages left out: implement (`overnight-session-<i>` → "plan step <i>"), summarize (`summarize` → "summary"), review (`review-<id>-c<cycle>-<part>` → "<perspective> review, cycle <cycle>, part <part>", `review-<id>-c<cycle>-whole` → "<perspective> review, cycle <cycle>, whole-change pass", and the older `review-<i>` → "review <i>"), fix (`fix-<id>-c<cycle>-blocking` → "<perspective> review, cycle <cycle>, blocking fix", `fix-<id>-c<cycle>-non-blocking` → "… non-blocking fix", `fix-<id>-c<cycle>-repair-review` → "… repair review", and the older `fix-session-blocking` → "fix blocking findings", `fix-session-non-blocking` → "fix non-blocking findings"), verify (`verify-fix-<i>` → "verification fix <i>") and other (any other label, sanitized, or "unnamed" — `<stage>-conflict-<i>` and `verify-repair-review` show here under their label). `<perspective>` is the perspective's name from the shipped list, e.g. "Security & privacy"; an id the list does not know is shown as the id. Each stage row shows its subtotal, with its sessions indented below.
- **Bars** — like the report's trend, each step, run, stage and session row with usage gets a stacked bar of input `█` (cached tokens included) and output `░` tokens between its name and its numbers, scaled so the largest row fills the bar. Rows with "no data" and the totals row get no bar.
- **Share** — the whole percent of the issue total over all five steps. The last row holds the issue totals over all five steps, without a share.
- **Duration** — the session's `durationMs` summed over all runs; a run row is the run's duration, a step or stage row sums its sessions and the totals row every session. Rows with "no data" keep their duration.
- **"no data"** — a step without records, a run without usage, or a session no run has usage for; it keeps its row but adds nothing. An issue without any usage shows "no data" totals.
- **"partial"** — a session only some runs have usage for: its row is the sum of the runs with usage. Subtotals and totals sum only rows with usage, partial rows included.
- **Timeline** — below the table, the issue's lifecycle in time order: issue created, each run (named by its step, a failed or stopped run as `<step> (failed)` / `<step> (stopped)`), PR opened, PR merged, first deployment (`deployed to <environment>`) and issue closed, each with its duration since the stage before, then the "end to end" time from the first stage to the last. A stage without a recorded time is left out, never guessed. While the pull request is open and not merged, a line shows how long it has been waiting for review and merge since it was opened.
- **Pull request** — below the timeline, the issue's pull request: its number and state (open, merged, closed without merge, or state not recorded), when it was opened and merged, its size in added and deleted lines, its review rounds and comments, and the verification result (passed, failed, or no result found); `-` for what is not recorded. An issue without a `pr` line shows nothing here, except a spike ("Outcome: no PR (spike)") and a prototype ("Outcome: not merged (prototype)"), told by their `Yaawn: Spike` / `Yaawn: Prototype` label.

Counts are compact (e.g. `1.2M`), durations too (`42s`, `0s` under a second, `12m`, `1h 05m`, `26h 05m` past a day, `-` where no run has one, so runs logged before durations were recorded show `-`), and long names are cut with "…" so every row fits the terminal width. When the terminal is too narrow for all numbers next to a readable bar, the input and output columns give way and tokens processed, share and duration stay; when that is still too narrow, the tokens processed column shrinks to the width of its numbers and its title is cut (`toke…`).

Bars and tables fit the terminal width (80 columns when unknown). Colour is used only on a colour terminal without `NO_COLOR`; the text markers carry the meaning without it, and the picker's dots turn into `!` and `~`. Bars of a single session — the peak context bars and the session rows of the issue details — are coloured by their peak context against the context limit: red over the limit, orange at or above 90 % of it, the brand colour below. A session row of the issue details takes the highest peak recorded for that session over all runs, a run row of a step the highest peak of its sessions, never its summed tokens, since cached input is counted again on every turn; a session without a recorded peak stays in the brand colour. Bars of totals — the trend and the step and stage rows of the issue details — always stay in the brand colour, since a sum of sessions exceeds the limit as a matter of course. Stacked bars keep their input `█` and output `░` glyphs. Every string from the log is sanitized before it is printed.

The report sees an issue's runs once its branch is merged into the main copy. The logs are plain JSONL, so any tool reads them too — also without a terminal, in pipes, scripts and CI. Run lines have no `type`, so filter outcome lines out first, e.g.:

```sh
jq -r 'select(.type != "outcome") | [.timestamp, .issue, (.step // "implement"), .state, .sessions[].usage] | @tsv' .yaawn/metrics/runs/*.jsonl
```

Durations per run, in minutes (empty for runs logged before durations were recorded):

```sh
jq -r 'select(.type != "outcome") | [.timestamp, .issue, .state, (if .durationMs then (.durationMs / 60000 | floor) else "" end)] | @tsv' .yaawn/metrics/runs/*.jsonl
```

Peaks per session:

```sh
jq -r 'select(.type != "outcome") | .issue as $i | .sessions[] | [$i, .session, .peakContext.tokens, .peakContext.kind] | @tsv' .yaawn/metrics/runs/*.jsonl
```

Failed lanes with their cause, stage and stage agent (`null` for lines logged before causes were recorded):

```sh
jq -r 'select(.type != "outcome" and (.step // "implement") == "implement" and .state == "failed") | [.timestamp, .issue, .cause, .stage, .stageAgent] | @tsv' .yaawn/metrics/runs/*.jsonl
```

Outcome lines per issue, in log order:

```sh
jq -c 'select(.type == "outcome") | del(.type)' .yaawn/metrics/runs/*.jsonl
```

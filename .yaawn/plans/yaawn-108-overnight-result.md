--- summary

#108 done
# Summary: #108 — Record peak context per session in implement-plan runs

## The short version

Think of a car trip log. Until now, the log only said "you drove 900 km in total". It could not tell you whether one stretch was too long without a break.

This change adds that missing number. For each agent session, the metrics log now records the **largest single model call**. That is how full the context window got at its fullest moment. The plan calls it the "peak context".

Why? The maintainer suspects quality drops once a session gets past about 120k tokens. Session totals cannot answer that, because they add up every turn. Only a per-call peak can. This change collects the data. It does not answer the question itself.

All 10 plan steps are marked done in the progress log.

## What changed

### A new reader: `peak.ts`

Each agent tool shows its per-call data in a different place. `peak.ts` turns each one into one number per session.

- **Copilot** (`copilotPeak`, `copilotEventsPath`). The lane picks a random session id before it starts. A lane is one worker per issue. It starts Copilot with `--session-id <uuid>`. After the session, the reader opens `$COPILOT_HOME` (or `~/.copilot`) `/session-state/<uuid>/events.jsonl`. It keeps the largest `inputTokens` from `session.usage_record` lines. Sub-agent calls are in the same file. The id must be a real UUID before it is put into a path. That stops a path trick like `..`.
- **Claude Code** (`watchClaudePeak`). Claude already prints per-call usage to its output stream. A small listener watches that stream while the session runs. It keeps a running maximum of `input_tokens + cache_read_input_tokens + cache_creation_input_tokens`. Claude now also gets `--forward-subagent-text`, so subagent calls are counted too.
- **Vibe** (`vibeLastTurn`). Vibe has no per-call data. The reader takes the "last turn" size from the session's own `meta.json` files (main and subagents). It labels the result `lastTurn`, not `peak`, so nobody mistakes it for a true peak.

### Session files are treated as untrusted

Agents run with all tools. A session could plant odd files. So the readers:

- never follow symlinks (`O_NOFOLLOW`) and accept only regular files
- don't hang on a planted named pipe (FIFO) (`O_NONBLOCK`)
- skip lines over 1 MiB, and read each Vibe `meta.json` up to 8 MiB at most
- accept only finite, non-negative numbers
- check subagent folder names against a strict pattern

The Claude listener reads the stream in pieces with a shared line splitter, not `readline`. `readline` would hold a whole giant line in memory before it could skip it.

### Launch flags and a version check: `agent.ts`, `parallel.ts`

- `AgentSession` gets a required `sessionId`. Copilot gets `--session-id`. Claude gets `--forward-subagent-text`. Vibe is unchanged.
- Claude Code older than 2.1.211 does not know that flag. So the pre-flight check now runs `claude --version`, with no shell and a 10 s timeout. It fails if the version is too old or cannot be read. This runs before any worktree is created.

### Collecting the peak: `overnight.ts`

- Every session (implement, summarize, review, fix) gets its own `randomUUID()` session id.
- After each session, the lane asks the right reader for the peak and stores it next to the existing token totals.
- If reading fails, the peak becomes `null` ("not recorded"). The tail output shows "no peak from the <label> session: <reason>". A failed peak never fails a target and never changes the totals.
- The lane metrics file is now written after **every** session, not only at the end.

### Checking and saving: `metrics.ts`

- Each session in `.yaawn/metrics/yaawn-runs.jsonl` gets a new field: `"peakContext": {"tokens": n, "kind": "peak" | "lastTurn"}` or `null`.
- The lane file is checked again as untrusted input. Bad tokens or an unknown kind turn the peak into `null`, and the usage is kept.
- New helper `writeLaneMetric` writes the file and refuses to follow a planted symlink.
- Older log lines are not changed. A missing key means "logged before this change". `null` means "not recorded".

### Stopped lanes keep their data

Before, a lane stopped with Ctrl-C lost its token lists. Now:

- On stop, the lane records the session that was still running. Its usage is `null`, and its peak is whatever was seen so far. Then it writes its file with state `"stopped"`.
- The parent (`parallel.ts`) waits up to 5 s in total for lanes to finish writing. A second Ctrl-C ends the wait at once.
- A new shared "stopping" flag makes sure no waiting lane starts during that wait. It also makes sure a stopped lane is not counted as "failed" or logged twice.

### Docs

- Both copies of the metrics README explain peak vs. totals, `peak` vs. `lastTurn` (the Vibe "last turn, not peak" caveat), `null` vs. a missing key, and stopped lanes. They also add a `jq` example for per-session peaks.
- Both copies of `SKILL.md` list `--session-id <uuid>`, `--forward-subagent-text`, the Claude 2.1.211 minimum, the Vibe `meta.json` source, and the new Run metrics behavior.

### Files

Every script and doc change was made in `packages/workflow/agents/skills/yaawn-implement-plan/` and copied to `.yaawn/skills/yaawn-implement-plan/` (ADR package/0001). The progress log says `diff -r` of `scripts/` is identical after every step. Some older differences in `SKILL.md` table padding and `assets/session-prompt.md` blank lines were already there and were left alone.

- New: `peak.ts`, `peak.test.ts`, `agent.test.ts` (both copies)
- Changed: `agent.ts`, `metrics.ts`, `metrics.test.ts`, `overnight.ts`, `parallel.ts`, `SKILL.md` (both copies), both metrics `README.md` files
- Also changed, not in the plan's file list: `overnight.test.ts` (both copies). Its test fixture was retyped to `LaneSession` with `peakContext: null`, so the code still compiles. There is no behavior change.

## Notes for the morning

- **Most tests were never run.** The overnight sessions ran only each step's first failing ("red") test. The other tests and `tsc` were left for `/yaawn-verify-executed-plan`. Steps 8 and 9 (`overnight.ts` and `parallel.ts`) have no tests of their own.
- The FIFO test uses `mkfifo`, so it needs a POSIX host.
- AC → tests: AC-1 and AC-2 have tests. **AC-3, AC-4 and AC-5 have no linked tests** in the progress log.

## Manual checks

- **Manual UI test.** The condition likely does not apply. This plan changes only CLI scripts, the metrics log and docs, with no UI. Please confirm.
- **Stopped lane.** Start a parallel run and press Ctrl-C in the middle of a session. Check that:
  - the run exits within about 5 s
  - the summary prints once
  - the stopped lane's metrics line lists its sessions, including the in-flight one (usage `null`, peakContext set or `null`)
  - a second Ctrl-C during the wait exits at once
### Review

# Review: #108

## Verdict

blocking: 3
findings: 3

Reviewed in 2 chunk(s), split by diff size.

- Chunk 1 of 2: The chunk implements most planned peak-context work, but it has blocking plan-axis violations: two test files were changed outside the agreed test seams, and the mirrored SKILL copies are not byte-identical as required by the plan.
- Chunk 2 of 2: The reviewed changes in this chunk align with the issue plan steps for peak-context capture, stop-path persistence, and metrics documentation, including the agreed test seam for `peak.ts`. I reviewed all listed chunk files and found no plan, clean-code, or OWASP security violations requiring fixes.

## Findings

### 1. Test seam violation in `.yaawn` overnight test

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/scripts/overnight.test.ts:14`
- **What is wrong:** The plan’s `Test seams` decision allows test changes only in `peak.ts` API tests, `metrics.ts` (`parseLaneSessions` / `readLaneSessions` / `appendRunMetric`), and `agent.ts` (`agentCli` / `agentToolCheck`). This file was changed outside those seams, which is explicitly blocking under the review contract.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/scripts/overnight.test.ts`, remove this issue’s test edits and keep the coverage in the agreed seams (the metrics/agent/peak test files listed in the plan).
- **Action:** unresolved — not applied — the edit only retypes an existing fixture to `LaneSession` (`peakContext: null`) as required by `RunOutcome.usage: Map<number, LaneSession[]>`; removing it breaks tsc and no new test was added outside the seams

### 2. Test seam violation in package mirror overnight test

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts:14`
- **What is wrong:** Same `Test seams` violation as above in the package mirror copy: this changed test file is outside the seams approved in the plan’s design decisions.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement-plan/scripts/overnight.test.ts`, remove this issue’s test edits and keep test changes restricted to the approved seams.
- **Action:** unresolved — not applied — same as finding 1: required type adaptation of an existing fixture; removing it breaks compilation

### 3. SKILL mirror copies are not byte-identical

- **Severity:** blocking
- **Location:** `.yaawn/skills/yaawn-implement-plan/SKILL.md:156`
- **What is wrong:** The plan explicitly requires script and `SKILL.md` changes to be copied byte-identically between `packages/workflow/...` and `.yaawn/...` (ADR package/0001 workflow note at the start of `### LLM Plan`). The two `SKILL.md` copies currently differ (table-row spacing/formatting), violating that plan requirement.
- **Suggested change:** In `.yaawn/skills/yaawn-implement-plan/SKILL.md`, make the content byte-identical to `packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md` (or vice versa) so both copies match exactly.
- **Action:** fixed — synced the flag-table padding (lines 156–165) from the package copy, `.yaawn/skills/yaawn-implement-plan/SKILL.md`; both copies now byte-identical

run result: all 1 targets done

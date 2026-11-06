--- summary

#108 done

# Summary: #108 — Record peak context per session in implement-plan runs

## The idea in one picture

Think of a car trip log. Until now, the log only said "you drove 900 km in total". It could not tell you whether one stretch was too long without a break.

This change adds that missing number. For each agent session, the metrics log now records the **largest single model call**. That is how full the context window got at its fullest moment. The plan calls it the **peak context**.

Why it matters: a session can have a huge total but small calls, or a modest total with one call that is nearly full. Only the peak tells you if a session got close to the point where answer quality may drop.

## What changed

### A new reader file: `peak.ts`

Each agent tool keeps its per-call numbers in a different place. `peak.ts` knows where to look for each one and turns them into one number per session:

- **Copilot.** The lane (one worker per issue) now picks a random session id before the session starts. It passes it with `--session-id <uuid>`. Afterwards, `copilotPeak` opens `session-state/<uuid>/events.jsonl` in Copilot's home folder (`$COPILOT_HOME` or `~/.copilot`). It keeps the largest `inputTokens` of all `session.usage_record` lines, main agent and sub-agents alike. `copilotEventsPath` refuses anything that is not a real UUID, so nobody can sneak a path like `..` in.
- **Claude Code.** Claude already prints per-call usage on its output stream. `watchClaudePeak` listens to that stream while the session runs. It keeps a running maximum of `input_tokens + cache_read_input_tokens + cache_creation_input_tokens`. The flag `--forward-subagent-text` is added so subagent calls count too.
- **Vibe.** Vibe has no per-call data. `vibeLastTurn` reads the "last turn" size from the session's own `meta.json` files (main and subagents). It labels the result `lastTurn`, not `peak`, so nobody mistakes it for a true peak.

### Treating these files as untrusted

Agents run with all tools, so a session could leave odd files behind. The readers are careful:

- They never follow symlinks and accept only regular files. A planted named pipe cannot make them hang.
- They read in small pieces and skip lines over 1 MiB, so a giant line cannot eat memory. Vibe `meta.json` files are capped at 8 MiB.
- They accept only finite, non-negative numbers.
- Vibe subagent folder names must be plain names (no `.`, `..`, or hidden names).

### Claude Code minimum version

The pre-flight check (the check before any work starts) now runs `claude --version` when the agent is Claude. It refuses anything older than 2.1.211, or a version it cannot read. This happens in both `agentToolCheck` (`agent.ts`) and `agentToolFailure` (`parallel.ts`). It fails closed: when in doubt, it says no.

### Collecting the peaks: `overnight.ts`

After every session — implement, summarize, review, and fix — `overnight.ts` asks the right reader for the peak. It stores it next to the existing token totals.

If reading fails, the peak becomes `null`, which means "not recorded". A short line appears in the tail output: "no peak from the <label> session: <reason>". A failed peak never fails a target and never changes the totals. The totals are also never copied into the peak, because that would overstate the context many times over.

### Checking and saving: `metrics.ts`

`metrics.ts` checks the lane's file again before the line goes into `.yaawn/metrics/yaawn-runs.jsonl`. Each session gets a new field `peakContext`: either `{tokens, kind}` (kind is `peak` or `lastTurn`) or `null`. Anything malformed becomes `null`, and the session's usage is kept.

Older lines without the field stay exactly as they are. So a **missing** key means "logged before this change", and `null` means "not recorded".

A new helper `writeLaneMetric` writes the lane file and refuses to follow a planted symlink.

### Stopped lanes keep their data

Before, a lane stopped with Ctrl-C lost its token lists. Now:

- The lane writes its metrics file after every finished session.
- On stop, it also records the session that was still running (usage `null`, peak so far or `null`), and marks the lane `stopped`.
- The parent (`parallel.ts`) waits up to 5 seconds in total for lanes to finish writing, then prints the summary once and exits. A second Ctrl-C skips the wait.
- While stopping, no waiting lanes are started, and a stopped lane is not recorded twice as "failed".

### Docs

- The metrics README (both copies) explains peak vs. totals, `peak` vs. `lastTurn` (the Vibe "last turn, not peak" caveat), `null` vs. missing key, and that stopped lanes now list their sessions. It also has a `jq` example for per-session peaks.
- `SKILL.md` (both copies) lists `--session-id <uuid>`, `--forward-subagent-text`, the 2.1.211 minimum, where Vibe's number comes from, and the new Run metrics behavior.

### Tests

New and changed tests live at the agreed seams: `peak.test.ts` (Copilot, Vibe, and Claude readers, plus the hardening cases), the new `agent.test.ts` (launch flags and the Claude version check), and `metrics.test.ts` (peak validation, and older lines left unchanged). `overnight.test.ts` only had a fixture retyped so it still compiles. Every script change was mirrored byte-identically between `packages/workflow/agents/skills/yaawn-implement-plan/` and `.yaawn/skills/yaawn-implement-plan/`.

Per the overnight rules, most tests were not run (only each step's first failing test). `/yaawn-verify-executed-plan` runs them.

## Review fixes

- Fix 1 and Fix 2 (test outside the seams in `overnight.test.ts`, both copies): **not applied**. The change only retypes an existing fixture so it compiles; removing it breaks `tsc`.
- Fix 3 (SKILL.md copies not byte-identical): applied; both copies are now identical.
- Fix 4 (acceptance criteria → tests): AC-2 now maps to the `vibeLastTurn` tests. AC-3 maps to existing seam tests plus a manual check. AC-4 gets a new test, `metrics.test.ts#leaves an older line without peakContext unchanged`. AC-5 is a manual check.

## Files changed in this working tree

`git diff --stat` and `git status` show only the last bits of work (earlier steps are no longer in the uncommitted diff):

- `packages/workflow/agents/skills/yaawn-implement-plan/scripts/metrics.test.ts` and `.yaawn/skills/yaawn-implement-plan/scripts/metrics.test.ts` — the new AC-4 test.
- `.yaawn/plans/` working files: progress log, metrics, session logs; old result, usage, and summary files removed or replaced.

## Manual checks (for you, by hand)

1. **Manual UI test** — likely does not apply: this plan changes only CLI scripts, the metrics log, and docs, no UI. Please confirm.
2. **Stopped lane** — start a parallel run and press Ctrl-C mid-session. The run should exit within about 5 s, print the summary once, and the stopped lane's metrics line should list its sessions, including the in-flight one (usage `null`, `peakContext` set or `null`). A second Ctrl-C during the wait should exit at once.
3. **AC-3** — run a lane where a peak cannot be read (for example a Copilot run with `COPILOT_HOME` pointing to an empty folder). The metrics line should show that session with `"peakContext": null`, its usage totals unchanged (not copied into the peak), the run line still appended, and the tail showing "no peak from the <label> session: <reason>".
4. **AC-5** — read `.yaawn/metrics/README.md` (and `packages/workflow/yaawn/metrics/README.md`, which is identical). It should explain what peak context is (largest single model call, cached included, main or subagent), why it differs from session totals (summed over all turns), and the Vibe "last turn, not peak" caveat (kind `lastTurn`).

### Review

# Review: #108

## Verdict

blocking: 0
findings: 0

Reviewed in 1 chunk(s), split by diff size.

- Chunk 1 of 1: The chunk’s changes are aligned with the plan (including the `metrics.ts` test seam and the “older lines stay unchanged” decision), and I found no clean-code or OWASP security violations in these diffs.

## Findings

No findings.

run result: all 1 targets done

worktree: /Users/markusfalk/Projekte/yaawn/yaawn-108-record-peak-context-per-session-in-imple

branch: yaawn/108

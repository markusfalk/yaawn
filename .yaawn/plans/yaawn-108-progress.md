# Progress: #108 — Record peak context per session in implement-plan runs

## Steps
- [x] Step 1 — peak.ts with PeakContext + copilotPeak (O_RDONLY|O_NOFOLLOW|O_NONBLOCK, regular file only, sync 64 KiB chunks, lines >1 MiB skipped, max of finite non-negative session.usage_record inputTokens, throws on none); one test green; mirrored to .yaawn/skills
  - peak tracked as number with -1 sentinel, not `number | null`, because TS narrows a closure-mutated `let` to null after the callback
  - O_NONBLOCK added (same as usage.ts readUsageFile) so a planted FIFO cannot hang the open
  - diff -r: scripts/ identical; SKILL.md table padding and assets/session-prompt.md blank lines already differed before this run — not touched
  - red confirmed: peak.test.ts#returns the largest inputTokens of main and sub-agent records failed with copilotPeak stub throwing "not implemented" (missing behavior)
- [x] Step 2 — copilotEventsPath (UUID-validated, $COPILOT_HOME or ~/.copilot, empty COPILOT_HOME = unset) + hardening tests for copilotPeak (symlink, directory, FIFO, >1 MiB line, bad inputTokens, missing file, no records); mirrored to .yaawn/skills, diff -r scripts/ identical
  - copilotPeak hardening tests characterize behavior already built in Step 1 (no code change), so they have no red phase and were not run per the no-tests rule; /yaawn-verify-executed-plan runs them
  - UUID regex anchored ^…$ (JS $ does not match before a trailing newline), case-insensitive; rejects "", "..", "/", "\n" — A01 path traversal
  - FIFO test uses execFileSync("mkfifo") — needs a POSIX host
  - red confirmed: peak.test.ts#copilotEventsPath (7 cases) failed with stub throwing "not implemented" / not matching /not a UUID/ (missing behavior)
- [x] Step 3 — vibeLastTurn(outputDir) in peak.ts: root session/meta.json + subagents/<id>/meta.json, max valid stats.last_turn_prompt_tokens as kind "lastTurn"; 11 tests; mirrored to .yaawn/skills, diff -r scripts/ identical
  - session/ and subagents/ must be real dirs (lstat), subagent entries via Dirent.isDirectory() (no symlink follow); id whitelist ^[A-Za-z0-9][A-Za-z0-9_-]*$ (rejects ".", "..", hidden, spaces) — A01
  - meta read via readBoundedRegularFile: O_NOFOLLOW|O_NONBLOCK, regular file, reads at most 8 MiB+1 bytes (no fstat-size TOCTOU like usage.ts), throws "over the …-byte limit"
  - root meta unreadable/missing/oversized throws; root with invalid tokens is allowed if a subagent has a valid one; no valid value anywhere throws "no last turn"
  - only the red test was run; the other 10 tests were not run per the no-tests rule
  - red confirmed: peak.test.ts#returns the largest last turn of the root and subagent metas failed with vibeLastTurn stub throwing "not implemented" (missing behavior)
- [x] Step 4 — watchClaudePeak(stream) in peak.ts: running max of input+cache_read+cache_creation over stdout "assistant" events (main + subagent), kind "peak", null stream / no call → null; 8 tests; mirrored to .yaawn/skills, diff -r scripts/ identical
  - listens on 'data' through a shared boundedLineSplitter (extracted from forEachBoundedLine, which copilotPeak now uses too), not readline: readline buffers a whole giant line before it can be skipped (A10 bounded memory); coexists with watchResultEvent's readline listener on the same stream
  - a missing usage field counts 0, but a present invalid one (negative, string, non-finite/JSON null) drops the whole event so no call is undercounted
  - only the red test was run; the other 7 were not run per the no-tests rule; tsc not run either
  - red confirmed: peak.test.ts#returns the largest call of main and subagent events, cache included failed with watchClaudePeak stub throwing "not implemented" (missing behavior)
- [x] Step 5 — AgentSession.sessionId (required); copilotArgs appends --session-id <id>, claudeArgs appends --forward-subagent-text, vibe unchanged; new agent.test.ts (3 tests at agentCli); mirrored to .yaawn/skills, diff -r scripts/ identical
  - bridge: overnight.ts startSession passes sessionId: randomUUID() so the required field compiles; Step 8 must move the UUID into the SessionSpec (needed again for copilotEventsPath) and drop this inline call
  - security: the id goes in the argv array (no shell); it only ever comes from crypto.randomUUID, and copilotEventsPath re-validates it before any path join (A01/A05)
  - only the 2 red tests were run (vibe case passed at once as the unchanged baseline); tsc not run
  - red confirmed: agent.test.ts#passes the session id to copilot / #forwards subagent text from claude failed with flag missing from args (missing behavior)
- [x] Step 6 — agent.ts claudeVersionFailure (first x.y.z, ≥2.1.211 → null) + agentToolCheck probes `claude --version` via spawnSync (argv, no shell, 10 s timeout) only for installed claude; parallel.ts agentToolFailure does the same via execFileAsync; 4 tests at agentToolCheck; mirrored, diff -r scripts/ identical
  - fail closed (A05): non-zero exit, timeout, non-string stdout or no x.y.z → "unreadable claude version"; only the first 1 KiB of output is parsed; non-safe-integer parts are unreadable
  - claudeVersionArgs / claudeVersionTimeoutMs exported from agent.ts so parallel.ts shares them; agentToolCheck has no callers yet (only the comment in parallel.ts)
  - test mocks node:child_process partially (importOriginal) with execFileSync (targets.ts `succeeds("which")`) and spawnSync
  - only the red test was run; tsc not run
  - red confirmed: agent.test.ts#fails a claude older than 2.1.211 failed with agentToolCheck returning ["claude not installed", true] (no version probe — missing behavior)
- [x] Step 7 — metrics.ts: LaneSession (NamedSessionUsage + peakContext) for RunMetric.sessions, LaneMetric type, peakContextOf in sessionOf (malformed/missing → null, usage kept), writeLaneMetric (O_WRONLY|O_CREAT|O_TRUNC|O_NOFOLLOW, one line); 7 new/changed tests; mirrored, diff -r scripts/ identical
  - tokens must be Number.isSafeInteger ≥ 0; kind matched against ["peak","lastTurn"]; extra peakContext fields are dropped (only {tokens, kind} rebuilt) — A08
  - LaneMetric = {issue, state: RunMetricState, agent, sessions: LaneSession[]} so Step 9 can write a stopped lane; overnight.ts still writes via writeFileSync with NamedSessionUsage — Step 8 switches it to writeLaneMetric
  - existing vibe fixture in "accepts a vibe-style all-agents usage" got a lastTurn peakContext (toEqual now sees peakContext: null otherwise)
  - only the red test was run; tsc not run
  - red confirmed: metrics.test.ts#turns a malformed peak context into null and keeps usage failed with sessionOf dropping peakContext (missing behavior)
- [x] Step 8 — overnight.ts: SessionSpec.sessionId = randomUUID() in all 4 factories (Step 5 inline bridge removed); runSession starts watchClaudePeak (claude only) and sets handle.inFlight {spec, claudePeak} (cleared in settle); recordUsage adds peakContext via readPeakContext (copilot → copilotPeak(copilotEventsPath(id)), claude → getter, vibe → vibeLastTurn(usagePath)), failure → null + tail "no peak from the <label> session: <reason>"; lane file written via writeLaneMetric after every session and in reportLaneMetric; mirrored, diff -r scripts/ identical
  - RunOutcome.usage / SessionHandle.usage are now Map<number, LaneSession[]>; overnight.test.ts runLines fixture retyped to LaneSession with peakContext: null so tsc still compiles (no behavior change)
  - claude getter returning null (no assistant event) is reported as "no model call seen on stdout" → null peak
  - incremental write (writeLaneProgress) uses state "failed" until the final write replaces it; a write failure goes to the tail and never fails the target; the final reportLaneMetric write still throws as before
  - InFlightSession / readPeakContext / writeLaneFile(handle, state) are ready for Step 9's stop path (handle.inFlight, then writeLaneFile(handle, "stopped"))
  - peak read happens before the usage read but in its own try/catch, so usage reading is unchanged
  - no test written in this step (plan names none) → no red line; tsc/tests not run per the no-tests rule
- [x] Step 9 — overnight.ts stop path: recordStoppedLane after stopCurrentSession pushes the in-flight session (usage null, peak via readPeakContext) and writes the lane file with state "stopped" (try/catch, messages to stderr, never blocks exit); parallel.ts stopLanesOnSignal waits for lane `exit` (laneExitWaitMs 5 s total, second signal ends the wait) then stopLane + printSummary + exit 143; mirrored, diff -r scripts/ identical (except node_modules)
  - new Shutdown {stopping} flag shared by runMany/runLane/stopLanesOnSignal: during the wait runPool must not start waiting lanes, and a SIGTERMed lane exiting with 143 must not go through finishLane (it would be recorded "failed" and its run metric appended twice) — stopLane owns every unfinished lane; runMany skips its own summary when stopping
  - in-flight session is pushed under spec.target.number (same as recordUsage); handle.inFlight cleared after so it is never recorded twice
  - no test written (plan names none) → no red line; tsc/tests not run per the no-tests rule
- [x] Step 10 — docs: metrics README (both copies, identical) gets peakContext in the line example + format bullets (peak vs totals, kind peak/lastTurn with the Vibe "last turn, not peak" caveat, null = not recorded vs missing key = pre-change, stopped lanes list sessions incl. in-flight) and a per-session peaks jq example; SKILL.md (both) gets Copilot `--session-id <uuid>` table row, `--forward-subagent-text` in the Claude command with the 2.1.211 pre-flight minimum, the Vibe meta.json source, and the Run metrics bullet (peakContext, written after every session, stopped lanes list sessions, 5 s parent wait)
  - SKILL.md flag-table padding already differed between copies; the new row is padded to the `--usage-output-file` row (identical in both), so diff shows only the pre-existing 10 lines
  - the "a stopped lane has no token lists" sentence in Results was left as is: it is about the --debug result file's `tokens:` lists, which Step 9 did not change; the stopped-lane change is documented in the Run metrics bullet instead
  - docs only, no test → no red line
- [x] Fix 1 — Test seam violation in `.yaawn` overnight test — not applied — the edit only retypes the existing token-reporting fixture to LaneSession (peakContext: null) because RunOutcome.usage is now Map<number, LaneSession[]>; reverting it breaks tsc, and it adds no test outside the seams
- [x] Fix 2 — Test seam violation in package mirror overnight test — not applied — same as Fix 1: required type adaptation of an existing fixture, no new test; removing it breaks compilation
- [x] Fix 3 — SKILL mirror copies are not byte-identical — copied packages/workflow/agents/skills/yaawn-implement-plan/SKILL.md over .yaawn/skills/yaawn-implement-plan/SKILL.md (only the flag-table padding at lines 156–165 differed); cmp confirms identical

## AC → tests
- AC-1 ← peak.test.ts#returns the largest inputTokens of main and sub-agent records, peak.test.ts#returns the largest call of main and subagent events, cache included, agent.test.ts#passes the session id to copilot, agent.test.ts#forwards subagent text from claude, agent.test.ts#fails a claude older than 2.1.211, agent.test.ts#passes claude 2.1.211, metrics.test.ts#writes peakContext into every session of the line, metrics.test.ts#reads what the lane wrote, metrics.test.ts#turns a malformed peak context into null and keeps usage
- AC-2 ← peak.test.ts#returns the largest inputTokens of main and sub-agent records
- AC-3 ← 
- AC-4 ← 
- AC-5 ← 

## Manual checks (for the human, after the run)
- manual ui test — condition likely does not apply: this plan changes CLI scripts, metrics log and docs only, no UI; confirm.
- Stopped lane: start a parallel run, press Ctrl-C mid-session; the run exits within ~5 s, the summary prints once, and the stopped lane's metrics line lists its sessions including the in-flight one (usage null, peakContext set or null); a second Ctrl-C during the wait exits at once.

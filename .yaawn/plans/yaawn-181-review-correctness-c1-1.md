# Review: #181 — Correctness & robustness, part 1 of 2

## Verdict

blocking: 1
findings: 3
judged: yes
reviewed: all

The part wires Antigravity through the registry, lane command line, sign-in/preflight, resume, and failure classification and mostly follows the plan (the dropped `--continue` fallback is a recorded, justified deviation). One resume bug drops a line at the head/tail seam; two smaller robustness gaps remain.

## Findings

### 1. Resume reader loses the line that straddles the 64 KiB head/tail seam, so a finished session can be resumed

- **Severity:** blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-resume.ts:78`
- **What is wrong:** For a transcript between 64 KiB and 64 KiB + 1 MiB, `tailStart` equals `headEnd`, so the head and tail windows are contiguous. `windowLines` drops the head's last partial line (`end < size`) and the tail's first line (`start > 0`) — the two halves of the same line — so the line crossing the 64 KiB boundary is read by neither window. When that line is the final `result` event (the comment notes it may carry the whole final answer; e.g. a 40 KiB result starting at 60 KiB in a 100 KiB file, with or without a trailing newline), `isSuccessResult` never sees it, `interruptedConversation` returns the init event's id, and the next session on the same path resumes a conversation that already finished instead of starting fresh. Fixed paths are reused: `summarizeTranscriptPath(issue, agent)` is one per issue, so a relaunched run's summarize reads the earlier successful one. Breaks AC-7 ("continues … instead of starting over" only for an interrupted run) and the reader's own "success → start fresh" rule; the 3 MiB test misses it because its tail starts past `headEnd`.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-resume.ts`, read the file as one window when `size <= headBytes + tailBytes` (no seam), and only split into head and tail when they are disjoint; add a test in `antigravity-resume.test.ts` with a ~100 KiB transcript whose success `result` line starts before 64 KiB and ends after it, expecting `null`.

### 2. A configured Antigravity effort is silently ignored for every shipped model slug

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts:619`
- **What is wrong:** `antigravityEffortArgs` drops `--effort` whenever the slug ends in `-low|-medium|-high|-xhigh|-max`, and every shipped default (`gemini-4-neon-high`, `gemini-3.8-flash-medium`) does. Setup still asks for an Antigravity effort per stage and saves it, so a user who picks `low` for `review` gets `high` with no warning in the session tail or preflight. Design Decision 7 names `--effort <level>` on the command line; the deviation is recorded in the progress log and SKILL.md, but the run never tells the user their setting had no effect.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/agent.ts`, when the slug names an effort and a configured effort (stage or per-model setting) differs from it, surface one warning (e.g. through the lane's tail or `readLaneTimeouts`-style warnings) naming the slug's effort that wins; cover it with a test in `agent.test.ts`.

### 3. The agy version probe can hang the preflight on a process that ignores SIGTERM

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts:30`
- **What is wrong:** `probedVersion` runs `agy --version`, then `agy --help` — flags the plan (Question 3) calls undocumented — with `execFile`'s default `killSignal` SIGTERM and stdin left as an open pipe. If agy treats the unknown flag as an interactive start and ignores SIGTERM, the promise never settles and the advisory-only warning blocks the whole launch. This part switched every sign-in probe to `killSignal: "SIGKILL"` for exactly this reason ("a probe ignoring SIGTERM never hangs the pre-flight"), but not this probe.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/antigravity-warnings.ts`, pass `killSignal: "SIGKILL"` and an ignored stdin (e.g. spawn with `stdio: ["ignore", "pipe", "ignore"]`, or `input: ""`) to the `execFileAsync` call.

## Digest

- Registry: `yaawn-agents.json` adds `antigravity`; `yaawn-agents.ts` adds `agentBinary()` (antigravity → `agy`) and `agentOfRenamedBinary`; leftover-process detection maps `agy` to antigravity and ignores a bare `antigravity` process.
- Defaults: model slugs `gemini-4-neon-high` / `gemini-3.8-flash-medium`, effort defaults mirroring Codex.
- Lane CLI (`agent.ts`): `agy -p … --output-format stream-json --dangerously-skip-permissions --model … [--effort …] --print-timeout <n>m [--conversation <id>]`, `.jsonl` transcripts, stdin unused; values validated as plain words.
- Sign-in: `~/.gemini/antigravity-cli` folder or `AGY_ADC_AUTH=true`, then an `agy models` smoke (SIGKILL at 10 s); install check via `which agy`.
- `antigravity-resume.ts` exports `interruptedConversation(transcriptPath)` and `conversationIdPattern`; no `--continue` fallback (recorded deviation).
- `antigravity-warnings.ts`: quota warning on every Antigravity launch plus version advisory (pin 1.5.19); preflight's warning printer is now async.
- `yaawn-tokens.ts` exports `antigravityTokens` (input incl. cache, output + thinking).
- Failure handling: `loginCommands.antigravity`; classifier adds `authentication required`, `unauthenticated`, `exhausted your … quota`, `resource exhausted`.
- New bridge `yaawn-antigravity.instructions.md`; Codex bridge skips it. Docs (README, SKILL.md, index.html) mark Antigravity experimental; glossary adds "Experimental agent".
- Expects part 2: `sessions.ts` to pass `resumeConversation` from the transcript before truncating it; usage readers for the stdout `result` event; step-session/usage for `brain/` sessions; linker pointing `AGENTS.md` at the antigravity bridge whenever antigravity is checked; wizard/config entries and the docs wording guard.

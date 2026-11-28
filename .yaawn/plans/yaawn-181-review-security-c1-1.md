# Review: #181 — Security & privacy, part 1 of 3

## Verdict

blocking: 0
findings: 0
judged: yes
reviewed: all

Nothing to fix in this part. agy arguments are spawned without a shell, and settings values and resume ids are checked against strict patterns so none can be read as a flag. The transcript is read with no symlink following and no blocking, within a size cap. Probes discard credential output and SIGKILL at timeout, and sign-in fails closed. Good enough to ship from a security view.

## Findings

No findings.

## Digest

- Registers `antigravity` as the fourth agent in `yaawn-agents.json` and maps it to its renamed binary `agy` (`agentBinary`, `agentOfRenamedBinary`, both prototype-safe via `Object.hasOwn`/Map).
- `agent.ts` builds `agy -p <prompt> --output-format stream-json --dangerously-skip-permissions --model … [--effort …] --print-timeout <n>m [--conversation <id>]`, spawned with an argument array; model/effort pass `agyValuePattern`, the resume id passes `conversationIdPattern` (no leading `-`). No sandbox, same trust model as Claude, as the decision log's A06/A10 entry says.
- Pre-flight: `which agy`, then a sign-in signal (`~/.gemini/antigravity-cli` folder or `AGY_ADC_AUTH=true`) plus an `agy models` smoke probe (stdio ignored, SIGKILL at 10 s); a failing probe blocks, a missing binary is left to the install check.
- `antigravity-resume.ts` reads the untrusted transcript with O_NOFOLLOW|O_NONBLOCK, regular files only, head 64 KiB + tail 1 MiB, and returns the last valid conversation id unless a success result exists; errors start fresh.
- `antigravity-warnings.ts` prints a quota advisory and a version advisory (execFile, stdin closed, SIGKILL timeout); only parsed numbers and checked plain words reach the terminal.
- `yaawn-tokens.ts` adds `antigravityTokens` (input incl. cache reads; output + thinking), validating non-negative counts; `yaawn-processes.ts` recognises `agy` processes as leftover lane sessions, not ones named `antigravity`.
- Adds the Codex/Antigravity bridge instructions file and docs (README, SKILL.md, index.html, glossary) marking Antigravity experimental.
- Expects from parts 2–3: callers pass `resumeConversation` only from `interruptedConversation` of the same lane's transcript; session-usage/step-usage parse agy stream-json via `antigravityTokens`; the linker installs the bridge as root `AGENTS.md` only when Antigravity is checked and ships no `.agents/hooks.json`; preflight wires `antigravityWarnings`/`antigravityEffortWarnings` as advisory only.

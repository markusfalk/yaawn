# Review: #181 — Correctness & robustness, part 2 of 2

## Verdict

blocking: 0
findings: 3
judged: yes
reviewed: all

The session, usage, step-usage and linker wiring for Antigravity is sound: resume is read before the transcript is truncated, shared Codex/Antigravity links survive deselecting either agent, and AGENTS.md follows the selection both ways. Three non-blocking gaps remain around the shared layout and AC-3.

## Findings

### 1. An Antigravity-only install is reported as Codex plus Antigravity, so the next setup pre-checks Codex

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/uninstall.ts:38`
- **What is wrong:** `findInstalledLinks` keeps each shared `.agents/skills/yaawn-*` link only under the first agent in registry order, which is always Codex. For a project that installed Antigravity alone, `linkedAgents` therefore returns `[codex, antigravity]`, and `repoAgentsPreselection` in the wizard pre-checks Codex on the next install/update. A user who accepts the shown answers (enter, or → which keeps shown answers) ends up with Codex checked and offered for every overnight stage, though they never picked it. The disk cannot tell "Antigravity only" from "both" (both leave AGENTS.md → the antigravity file plus the same skill links), and `link.test.ts` ("reports antigravity, next to codex whose links it shares, after installing antigravity only") locks the wrong answer in. The uninstall listing also labels Antigravity's skill links as Codex's.
- **Suggested change:** In `packages/workflow/cli/src/link/uninstall.ts`, have `linkedAgents` attribute the shared `.agents/skills` links to Codex only when the root AGENTS.md links the codex instructions (or no AGENTS.md link exists); when AGENTS.md links the antigravity file, report Antigravity alone (the wizard can still add Codex from the saved stage agents). Change the `antigravity only` case in `packages/workflow/cli/src/link/link.test.ts` to expect `[AGENT_ANTIGRAVITY]`.

### 2. With Codex and Antigravity both checked, every shared skill link is reported twice and a skipped one counts as two failures

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/install.ts:31`
- **What is wrong:** `linkAgents` runs `linker.link` for Codex and then for Antigravity, and both layouts hold the same `AGENTS_SKILLS` group. Each `.agents/skills/yaawn-*` entry is placed twice: the report prints "Created" then "Existed" for every skill. When `.agents/skills` is taken by something yaawn does not own, `recordGroup(LINK_SKIPPED)` runs once per agent, so each entry's warning and `ln -s` command print twice and `countLinkFailures` doubles the number in "{count} agent link(s) could not be set up". No test covers the results of a combined install with a blocked `.agents/skills`.
- **Suggested change:** In `packages/workflow/cli/src/link/install.ts`, place a group shared by two selected agents once — e.g. skip a group in `linker.link` (in `packages/workflow/cli/src/link/linker.ts`) whose path an earlier selected agent already linked in this run, or drop results whose `path` already appeared before returning from `linkAgents`; add a test in `link.test.ts` that a combined install with a foreign `.agents/skills` symlink reports each entry once.

### 3. AC-3: setup still finishes without Antigravity installed or signed in

- **Severity:** non-blocking
- **Location:** `packages/workflow/config/wizard.json:58`
- **What is wrong:** AC-3 says that when Antigravity is picked without the tool or sign-in, "the setup does not finish and tells me exactly what is missing". The installer adds Antigravity to the pickers but runs no readiness check; the check lives only in the overnight pre-flight (`agentToolFailure`). The progress log records this as an open question for the human, and Design Decision 9 places the probe in pre-flight, so this follows the plan — hence non-blocking — but AC-3 as worded is not met by setup itself, and AC-1's "confirms Antigravity is ready" likewise has no setup-side confirmation.
- **Suggested change:** Either have the human confirm in `/yaawn-verify` that the pre-flight check satisfies AC-3 and AC-1, or add a readiness step after the agent pick in the installer (configured from `packages/workflow/config/wizard.json`) that reuses the pre-flight probe for a checked `antigravity` and fails setup naming the missing `agy` binary or sign-in.

## Digest

- Overnight sessions: `sessions.ts` reads the interrupted agy conversation id from the previous transcript before it is truncated and passes it as `resumeConversation` to `agentCli`; agy's stdout `result` event is watched like Claude's.
- Usage: `usage.ts` parses agy's result event into one `allAgents` total via `antigravityTokens`; the result-marker check now allows whitespace around the colon. `session-usage.ts` records no peak for agy (null, no tail line).
- Interactive step usage: `step-session.ts` lists agy sessions as `~/.gemini/antigravity-cli/brain/<uuid>/` folders and finds the start id in their files (depth 1); `step-usage.ts` sums `usage` of timestamped transcript lines in the window, peak null.
- Installer: `AGENT_ANTIGRAVITY` constant, effort agent, wizard options labelled "(experimental)", help text, `readers` placeholder in the kept/referenced AGENTS.md messages.
- Linker: Codex and Antigravity share `.agents/skills` links; AGENTS.md links the antigravity bridge when Antigravity is checked (Codex yields), the codex bridge otherwise; unlink keeps links a still-selected agent shares; uninstall lists each path once.
- Tests: guard that index.html/README name Antigravity only as "Antigravity (experimental)".
- Expects from part 1: `interruptedConversation` (antigravity-resume.ts), `agentCli` honouring `resumeConversation`, `antigravityTokens` in yaawn-tokens.ts, the registry/model/effort defaults entries, the `yaawn-antigravity.instructions.md` payload file, and the pre-flight readiness probe that stands in for AC-1/AC-3.

# Review: #181 — Correctness & robustness, whole-change pass

## Verdict

blocking: 0
findings: 2
judged: yes
reviewed: all

The handoffs between the parts line up: the resume reader and its transcript path, antigravityTokens in usage and step usage, the bridge files and the linker's AGENTS.md handling, and the registry defaults in the wizard. Two non-blocking gaps sit between the parts: failure classification and the own-AGENTS.md pointer.

## Findings

### 1. agy's stdout result event is captured but never classified, so a quota or sign-in error reported only there goes unrecognised

- **Severity:** non-blocking
- **Location:** `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts:260`
- **What is wrong:** Part 2 now watches agy's stdout `result` event in `sessions.ts` (`resultEventAgents`) and passes it on as `output.resultEvent`. Part 1's resume reader expects agy to end a failed session with a non-success `result` event ("an ERROR result resumes too"). But part 1's `sessionEvidence` reads only stderr for antigravity. It reads a result event's error only for Claude (`claudeResultError`). Suppose agy reports `authentication required`, `RESOURCE_EXHAUSTED`, or "exhausted your quota" only in that stream-json result event, the way Claude does in stream-json mode. Then the new patterns never see it. The lane gets no "run `agy` and sign in again" message (AC-10), and a quota hit gets no usage-limit wait and same-path rerun, so the resume that AC-7 relies on inside a run never happens. The tests cover the stderr case only. The agy schema is undocumented and stderr may carry the message too, so this is non-blocking.
- **Suggested change:** In `packages/workflow/agents/skills/yaawn-implement/scripts/session-retry.ts`, add an antigravity branch to `sessionEvidence`. When `output.resultEvent` has a `status` other than `success`, add its error text (its `error`/`message`/`result` string fields) to `lines`, ahead of `errorLines`. Add a case to the `classifySession for antigravity` table in `session-retry.test.ts` with the error only in the result event.

### 2. With Codex and Antigravity both checked, an own AGENTS.md already pointing to the Codex bridge is told to add a second bridge line, so Codex loads every instruction twice

- **Severity:** non-blocking
- **Location:** `packages/workflow/cli/src/link/linker.ts:405`
- **What is wrong:** In part 2, with both agents checked, the Codex `AGENTS.md` group yields. Only the Antigravity group checks the project's own `AGENTS.md`. If that file already holds the Codex line (``Codex only: read `.yaawn/instructions/yaawn-codex.instructions.md` …``, which this repo's own `AGENTS.md` has), the installer reports `linkKept` and tells the user to *add* the "Codex or Antigravity only" line. Part 1's two bridges each skip the other only in their listing step. A Codex session that follows both lines in `AGENTS.md` runs both bridges and reads every instruction file twice. This is the double load both bridges warn against.
- **Suggested change:** In `packages/workflow/cli/src/link/linker.ts`, when the Antigravity group checks an own `AGENTS.md` that already names the Codex bridge, report that the existing Codex line should be *replaced* by the Antigravity line, not joined by it. Use a new message next to `linkKept` in `packages/workflow/config/wizard.json`. Cover the case in `link.test.ts`.

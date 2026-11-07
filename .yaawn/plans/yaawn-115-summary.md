# Summary: #115 — Metrics: record token usage of all five plan workflow steps per issue

## The idea in one picture

Think of a taxi meter. Until now, only `/yaawn-implement-plan` had one: when a run finished, its token usage went into `.yaawn/metrics/yaawn-runs.jsonl`. The other four steps — prepare, create, save, and verify — rode for free, so nobody knew what they cost. This change gives each of them a meter too, and teaches `yaawn metrics` to add up all five per issue.

All 11 plan steps are marked done in the progress log.

## What changed

### 1. The meter: a new recorder script

- New script `packages/workflow/agents/skills/yaawn-implement-plan/scripts/step-usage.ts` (plus its test file).
- `start <step>` drops a **marker** — a small note that says "the meter started now" — into `.yaawn/metrics/step-markers/` in the main copy, even when the skill runs in a worktree.
- `finish <step> [--issue <n>]` finds the agent's newest session file. It adds up only the tokens used between the marker and now, and appends one **step line** to the runs log. Then it deletes the marker.
- What that means in practice:
  - Chat after the finish is not counted.
  - A second finish with no new start records nothing.
  - A session closed mid-step records nothing.
- The line also stores how long the step took (`durationMs`).

### 2. Who counts what

- **Copilot:** every usage event in the window, main agent and subagents together. Logged as `{allAgents: …}`, because the log has no reliable way to split them.
- **Claude:** usage from each message, counted once even when subagent transcripts repeat it (deduplicated by `message.id`).
- **Vibe:** reports no token numbers yet, so usage is `null` ("no data"). Peak context comes from the session's `meta.json` when it can be found.
- **Agent detection:** the owner of the newest session file. If there is none, the `agent` setting is used. If that is missing too, the agent is "unknown".
- **Safety:** session files are treated as untrusted input:
  - Ids must be UUIDs.
  - Reads have a size limit, refuse symlinks, and accept only regular files.
  - Only counts are written, never message content.
  - Any failure becomes "no data", and the script exits cleanly (exit code 0). Recording must never block a step.
- `peak.ts` gained shared safe-reading helpers and peak functions that look at the time window only.

### 3. One log, one new field

- Every line can now carry an optional `step` field. Implement lines are now stamped `step: "implement"` (`parallel.ts`).
- Older lines without the field are read as implement, so no migration is needed.
- `issue` is now optional. A session without an issue appears under "no issue".
- The marker folder is git-ignored in both gitignore copies.

### 4. The skills call the meter

- The prepare, create, save, and verify `SKILL.md` files now call `start` as their first action.
- They call `finish` at every deliberate end of the skill:
  - **Prepare:** when the issue is saved. On a split, the usage goes on the original story's issue. If the skill stops without saving, it records with no issue.
  - **Create:** after the review.
  - **Save:** after the save succeeds.
  - **Verify:** when it finishes or stops early.
- Each skill's "only write these files" rule got an exception for the marker and the log line.

### 5. Reading it back: `yaawn metrics`

- `log-reader.ts` reads the `step` field. An unknown step makes that line count as unreadable. This is on purpose: its tokens are never silently counted as implement.
- `report.ts`:
  - Step lines join their issue's runs on any branch.
  - An issue appears in the trend only when it has a finished implement run.
  - The per-plan-step row counts implement runs only.
- `issue-details.ts`:
  - The details list all five steps in order: prepare, create, save, implement, verify.
  - The other four steps each show a subtotal, plus one row per run labelled `<step> <YYYY-MM-DD HH:MM>`.
  - Implement keeps its old stages → sessions view, just indented one level deeper.
  - A step without records shows "no data" and is left out of totals and shares.
- New step labels were added to `names.ts`, `messages.ts`, and `wizard.json`.
- The issue picker needed no code change. It already totals each issue's runs, so its rows now cover all five steps automatically.

### 6. Docs and copies

- Updated: both metrics READMEs, `packages/workflow/README.md`, `index.html`, and the sentence in ADR package/0001.
- Every changed file under `packages/workflow/agents/` was copied byte-for-byte to its `.yaawn/` twin and checked with `diff`.

## Notes from the run

- Six existing issue-details tests were updated, but only for the new indentation.
- `issue-details.ts` already failed `prettier --check` before this change. Its formatting was left alone.
- `npm install` was run once because `@clack/prompts` was missing. No manifest or lockfile changed.
- Step 3's tests were not run after implementing it. `/yaawn-verify-executed-plan` should confirm the whole suite.

## Manual checks (please verify by hand)

- manual ui test
- AC-6: run /yaawn-prepare-plan on a story that gets split and confirm the step line in `.yaawn/metrics/` carries the original story's issue (behaviour lives in prepare SKILL.md prose, no test seam)
- AC-15: read `.yaawn/metrics/README.md`, `packages/workflow/README.md` (Metrics report) and `index.html` (#metrics) — each explains that all five steps record their token usage and how the issue details show them

--- summary

#134 done
# Summary: #134 — Support OpenAI Codex as a fourth coding agent

yaawn can now run its overnight work with OpenAI Codex as a fourth choice next to copilot, claude, and vibe, while people who never pick Codex see no change.

## Failures

- **The full test suite was never run.** The overnight rules allowed only short "this test must fail first" runs. Steps 7–10 were never shown green. Running `npm test` is the first real check.
- **Codex starts with a different approval setting than the plan said.** The plan asked for `--ask-for-approval on-failure`. Current Codex docs do not list that option for `codex exec`, so it could break every run. The run uses `-c approval_policy="never"` instead. That is stricter: Codex never stops to ask, and anything that needs more rights fails inside its sandbox (the walled-off area it works in).
- **Install now exits with an error in projects that have their own `AGENTS.md`.** yaawn never overwrites that file. It skips it, prints the `ln -s` command to add it by hand, and counts the skip as a failure. This repo has its own `AGENTS.md`, so it hits this too. You need to decide whether to keep it.
- **Two small extra fixes outside the plan:** a link at the top level of a project used to point one folder too high, and stopping a leftover npm-installed Codex process always ended with "still running". Both are fixed.
- **No cost figure:** `yaawn metrics` shows only token counts, for every agent, so Codex "cost" is shown as token usage only.
- **Not checked against a real Codex:** the patterns for rate-limit errors, expired sign-in errors, session files, and quota warnings follow the docs and were never tried against a real Codex.

## Manual checks

- Manual UI test (Definition of Done).
- In a project installed with codex, start Codex by hand. Check that it lists the `yaawn-*` skills from `.agents/skills` and follows the root `AGENTS.md` (`yaawn-codex.instructions.md`).
- Decide about projects that have their own `AGENTS.md`: install skips the codex link and exits 1 on every run, this repo included. Keep that, turn it into a warning, or document "add a line to your `AGENTS.md`".
- Copilot CLI also reads `.agents/skills`. With copilot and codex both checked, make sure the yaawn skills are not listed twice.
- Codex smoke run: check that the pinned `codex exec` accepts `--cd … --sandbox workspace-write -c approval_policy="never" -m … -c model_reasoning_effort=… -` and reads the prompt from stdin.
- Codex's `workspace-write` sandbox turns network access off by default. Check whether overnight sessions that need the network (`npm install`, `gh`) still work, or decide on `-c sandbox_workspace_write.network_access=true`.
- With the pinned codex, cause or capture a usage-limit error and an expired-sign-in error. Check that the error text matches the patterns in `session-retry.ts`: "usage limit", "429 Too Many Requests", "try again at|in …"; "refresh token", "sign in again", "401 Unauthorized".
- With the pinned codex, check that a session writes `$CODEX_HOME/sessions/YYYY/MM/DD/rollout-*.jsonl`. Its first line should be `session_meta` with `payload.cwd` set to the worktree. It should also hold `token_count` events with `info.last_token_usage` and `total_token_usage`.
- `yaawn metrics` shows token usage only and no cost figure for any agent. Decide whether that counts as "usage and cost", or file a follow-up for a cost column.
- With the pinned codex, check that `token_count` events carry `rate_limits.primary/secondary` with `used_percent`, `window_minutes`, and `resets_at` (or `resets_in_seconds`). Check that pre-flight (the check before launch) prints `WARN codex quota` when a window is at least 80% used.
- Run `npm test`, including the payload parity check. Confirm it is fully green and the existing copilot, claude, and vibe tests pass.
- Codex smoke run: run `yaawn` setup with codex picked and check that it says "Codex ready". Then do one overnight run on a test issue in its own worktree. Check that the result summary is posted on the issue and that Codex token usage shows in `yaawn metrics`.
- In that smoke run, check that the work happened in the issue's own worktree and that the result was posted back to the issue like with the other agents.
- Leave an npm-installed codex running in a lane worktree. Check that pre-flight lists it as `codex` and that "stop" ends it.
review: 4 blocking, 4 finding(s) — 3 unresolved
- Codex approval flag deviates from the approved trust/sandbox design — not applied — current `codex exec` has no `--ask-for-approval` flag and accepts only `on-request|never` approvals (on-failure removed), so the planned flag would fail every codex lane; the documented Step 5 deviation `-c approval_policy="never"` is the working, stricter headless default and was kept — human to update the plan's design decision 5
- Codex approval mode deviates from the approved plan command — not applied — current `codex exec` has no `--ask-for-approval` flag and accepts only `on-request|never` approvals (on-failure removed), so the planned flag would fail every codex lane; the documented Step 5 deviation `-c approval_policy="never"` is the working, stricter headless default and was kept — human to update the plan's design decision 5
- Codex approval policy flag deviates from the agreed launch contract — not applied — current `codex exec` has no `--ask-for-approval` flag and accepts only `on-request|never` approvals (on-failure removed), so the planned flag would fail every codex lane; the documented Step 5 deviation `-c approval_policy="never"` is the working, stricter headless default and was kept — human to update the plan's design decision 5
verification: 5/5 passed

run result: all 1 targets done

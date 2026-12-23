# Progress: #209 — Vibe sessions ignore the configured thinking effort

## Steps

- [x] Step 1 — `vibe` entry in yaawn-effort-defaults.json (registry order, after claude), AGENT_VIBE in EFFORT_AGENTS, `--thinking <effort>` appended to vibeArgs via new `vibeEffort` guard; boundary test added
  - red confirmed: agent.test.ts#passes vibe the effort its defaults file names for the session's stage failed with `expected undefined to be 'max'` (no --thinking flag)
  - Guard is `vibeEffortPattern` /^[A-Za-z0-9][A-Za-z0-9_-]*$/ (not codex's `plainWordPattern`): the effort is a separate argv entry, so a leading `-` is refused too — secure default (A05), mirrors agyValuePattern; error text "vibe effort must be a plain word (letters, digits, - or _, not starting with -)".
  - effort-defaults.ts comment on EFFORT_AGENTS already updated here (it sat on the edited line); step 2 only needs agent.ts's stale comment ("Vibe has no entry…", line ~65, and takesEffort's "vibe has none" comment).
  - Fixtures: config.test.ts dropped the now-meaningless 'unsupported agent' effort case (vibe was its only unsupported agent; 'unknown agent' covers it) and added `vibe` to the other effort cases; section.test.ts EFFORT_DEFAULTS gained a vibe entry (high/medium/max/high/max). screen-prompts.test.ts and wizard.test.ts read the real payload JSON — no change needed.
  - Known now-red tests that enshrine the old behaviour, left to their planned steps: agent.test.ts "starts vibe unchanged by configured efforts" and parallel.test.ts "leaves the effort out of a vibe stage's tag" (step 2); section.test.ts "does not ask the effort of a stage whose agent takes none" + the `defaultEffort('review')).toBe('')` vibe assertion, wizard.test.ts ~1673 "skips the effort questions when the stage agent takes no effort" and ~1714 (step 3).
  - Worktree had no node_modules: ran `npm ci --ignore-scripts` (git-ignored) to run the red-first test.
- [x] Step 2 — Vibe tag/precedence/guard/mid-run tests in agent.test.ts (+ `agentTag: vibe` describe), parallel.test.ts vibe tag test rewritten to `[vibe / devstral-2 / low]`, stale agent.ts comments fixed
  - No `red confirmed:` line: this step wrote no production code — step 1 already shipped the behaviour, these tests only pin it (and replace the two tests that enshrined the bug).
  - agent.test.ts: "starts vibe unchanged by configured efforts" rewritten as the per-model-before-stage precedence test; added stage-fallback, defaults-file fallback (summarize → medium), `it.each` guard test (`--trust`, `--agent=auto-approve`, `high\n--trust` → /vibe effort must be a plain word/), and mid-run change test. Tag pinned both in agent.test.ts (agentTag direct: review default → max; per-model saved → medium) and parallel.test.ts (the live progress line).
  - effort-defaults.ts comment had already been fixed in step 1; agent.ts lines "Vibe has no entry…" (effortDefaultsUrl) and takesEffort's "vibe has none…" updated. The "Vibe has no --model flag" comment is about the model and stays.
  - Prettier reports agent.ts/agent.test.ts/parallel.test.ts unformatted, but they were already unformatted at HEAD — left as is (never reformat others' code).
- [x] Step 3 — Wizard tests pin a Vibe stage's effort question: section.test.ts (asks, vibe default, saves differing/keeps default), wizard.test.ts (vibe-every-stage prompts + saved effort, mixed-order test now asks vibe efforts), screen-prompts.test.ts (review prompt shows `› max`)
  - No `red confirmed:` line: no production code — `asksEffort` already turned true via step 1's `isEffortAgent`; these tests replace the ones that enshrined the skip.
  - section.test.ts: "does not ask the effort of a stage whose agent takes none" → "asks the effort of a stage run by vibe"; dropped the `defaultEffort('review')).toBe('')` vibe lines from "shows the stage agent's default effort" (now its own test, `review` → `max`).
  - wizard.test.ts: "skips the effort questions when the stage agent takes no effort" split into "asks each stage's model and effort with vibe's defaults…" (literal vibe efforts, independent of the JSON) and "saves an effort typed for a vibe stage…" (review `low` → `{ review: { default: 'low' } }`); mixed vibe/codex order test renamed "…for a vibe stage too" and gains summarize/fix thinking effort.
  - Screen test uses `review` on purpose: vibe's `max` there is unique among the agents (implement is `high` for all). Keys: Claude stages keep with ENTER×3 each, then DOWN ENTER (Vibe, no preselect → cursor on Claude first), ENTER (model). Not run (implement-phase rule) — if the verify stage finds it red, check key order first.
- [x] Step 4 — yaawn-implement SKILL.md "Thinking effort": Vibe gets `--thinking <level>`, Vibe defaults (implement/fix high, summarize medium, review/verify max), plain-word-not-starting-with-`-` guard; removed "Vibe takes no thinking effort…"; Vibe command line now ends `--thinking <level>`
  - No `red confirmed:` line: docs only, no test.
  - Precedence sentence ("model's effort, else stage `default`, else defaults file") was already agent-agnostic, so it now covers Vibe without a Vibe-specific line.
  - Edited only `packages/workflow/agents/…/SKILL.md`; `.yaawn/` copy is synced at the end of /yaawn-verify, not here.
- [x] Step 5 — index.html Vibe blurb: dropped "Vibe takes no thinking effort", now says the setup asks a Vibe stage's effort, passed as `--thinking`, defaults high (implement/fix), medium (summaries), max (review/verify)
  - No `red confirmed:` line: website copy only, no test (shipped-surfaces/work-item-types tests read index.html but assert nothing about Vibe or effort).
  - Also dropped "when the agent takes one" from the setup paragraph above ("…the model it runs on, and its thinking effort") — every agent now takes one. Changelog entries left untouched as planned.
- [x] Step 6 — README effort paragraph: removed "Mistral Vibe takes no thinking effort per session yet…"; Vibe gets the effort as `--thinking <level>` with the plain-word guard (letters, digits, `-`, `_`, not starting with `-`); Vibe defaults added to the per-agent list (implement/fix high, summarize medium, review/verify max)
  - No `red confirmed:` line: docs only, no test.
  - Last step: the issue has no acceptance criteria, so the AC → tests `n/a` line already covers every AC.
- [x] Fix 1 — No decoder test pins that a defaults file without the `vibe` entry fails closed — config.test.ts: added a `'missing vibe'` fail-closed row (claude/codex/antigravity complete, no vibe) and a test reading vibe's bundled per-stage defaults from the package [correctness c1]
- [x] Fix 2 — SKILL.md still calls Codex "the one exception" to unchecked effort values — yaawn-implement SKILL.md Thinking effort: "Codex is the one exception: it reads" → "Codex, Vibe and Antigravity are the exceptions. Codex reads" [correctness c1]
- [x] Fix 3 — `vibeEffort` is a third near-copy of the plain-word validate-and-throw helper — agent.ts: extracted `plainWordOrThrow(label, value, pattern, allowed)`; `vibeEffort`, `codexEffort` and `agyValue` call it with their own pattern, error texts unchanged [maintainability c1]
- [x] Fix 4 — Vibe wizard test hardcodes the default efforts that sibling tests read from `bundledEffortDefaults` — wizard.test.ts: dropped the `vibeEfforts` literal, the effort prompt now expects `bundledEffortDefaults.vibe[stage]` (config.test.ts keeps pinning the shipped values) [maintainability c1]

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test (Definition of Done) — no UI changes beyond the setup wizard's Vibe effort question and the live progress-line tag; check both by eye

## Verification fixes

- verify-fix-1 — `npm test` — rewrote the run-install test that still enshrined the bug (Vibe skipping effort questions) and made the installed-changes test remove symlinks with `unlinkSync`, since Node 24's `rmSync` throws "Path is a directory" on a link to a directory; changed tests: packages/workflow/cli/src/cli/run-install.test.ts — Vibe now asks each stage's thinking effort, shows the saved review effort `low` and the vibe defaults, and keeps the saved settings; packages/workflow/agents/skills/yaawn-implement/scripts/installed-changes.test.ts — `rmSync(link)` → `unlinkSync(link)` for the three replaced links, same assertions
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/agents/skills/yaawn-implement/scripts/installed-changes.test.ts`, `packages/workflow/cli/src/cli/run-install.test.ts`

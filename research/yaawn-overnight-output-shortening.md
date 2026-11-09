# Shorter overnight session start and summary output: grilling report

Date: 2026-11-09
Method: grilling session (22 decisions) plus a look at the repository (launch output in `preflight.ts`/`parallel.ts`/`keep-awake.ts`, end-of-run summary in `run-result.ts`/`lane-results.ts`, summary file written via `assets/summarize-prompt.md`).
Status: shared understanding reached. Nothing has been built yet. Next step: `/yaawn-prepare-plan`.

## Goal

The output of the overnight session start and the end-of-run summary is too long for a human to read in the morning. Shorten it to the shortest text that lets the human act. No hard line budget.

## Decisions

### Scope

- In scope: launch/pre-flight output, live state lines during the run, the end-of-run console `--- summary`, the summary file `.yaawn/plans/yaawn-<n>-summary.md`, and the summaries of review and fix sessions.
- Out of scope: the walk-away banner stays untouched.
- The same rules apply to single-issue runs and multi-lane runs.

### Summary file (and the console, which prints it)

- The file itself is shortened; console and file stay the same short text.
- Sections: one gist line (what changed, inferable from AC + git diff) + failures + manual checks.
- Failures = progress-log notes worth knowing (failed attempts, workarounds, deviations from the plan). Hard-failed targets are already covered by the run result line.
- No restatement of the issue's acceptance criteria or human-readable section; no technical explanations (no mechanisms, file lists, changed-files lists) anywhere.
- The file keeps its `# Summary: #<n> — <title>` heading.
- When there are no manual checks, the summary says so explicitly ("no manual checks"); silence could read as "forgot" in an unattended run.
- ELI5 output style stays.
- A done target shows in the console as `#123 done` plus this short file.

### No yaawn-owned paths in output

- No log, metric, or plan file paths are printed anywhere; no "details live in …" pointer lines either.
- Verification collapses to one line per target (`verification: 4/4 passed`); on failure the failed command and its state are named, still without paths.
- The `--debug` token/usage report stays opt-in.

### Failures

- A failed target keeps the captured output tail (last 20 lines) — it is the only actionable detail in the morning.

### Launch output

- One line per lane: `#123 — <title>`. Worktree path and branch print only when something fails.
- The uncommitted-changes dump of the main copy is dropped entirely — `git status`/`git log` can answer it. FAIL lines stay when changes block the launch.
- Remaining launch output: the mode line and FAIL lines only. The implementation-groups listing and the main-copy state line are dropped.

### Live state lines

- Format becomes `#123 implement` — stage name kept, ISO timestamp dropped.

### Review and fix sessions

- The review block becomes a one-line verdict plus the unresolved findings only (fixed findings are noise in the morning).
- Fix-session reports use the same short form as the target summary.

# Progress: #189 — Verify stage fails with no record written when the plans directory is gitignored

## Steps

- [x] Step 1 — `workingTreeFingerprint` now stages via `ls-files -z --others --exclude-standard` + JS filter over `fingerprintExclusions` + `update-index --add -z --stdin`; regression test `ignores files under a gitignored .yaawn/plans without throwing` added
  - red confirmed: `ignores files under a gitignored .yaawn/plans without throwing` failed with `git add -A … :(exclude).yaawn/plans` exiting 1 ("The following paths are ignored by one of your .gitignore files: .yaawn/plans")
  - ls-files lists a nested git repo as `sub/`; update-index ignores `sub/` ("Ignoring path sub/") but stages `sub` as a gitlink — trailing slash is stripped; probe confirmed the resulting tree hash equals the old `git add -A` hash
  - execFileSync `maxBuffer` raised to 256 MiB: the file listing can exceed the 1 MiB default in large repos (ENOBUFS)
  - Security (A05/A10): git runs via argument arrays, paths go over stdin NUL-separated (no shell, no pathspec parsing); temp index still removed in `finally`; callers' fail-closed catch unchanged
  - Node deps were missing in the worktree; ran `npm ci` (node_modules is gitignored) to run the red test
- [x] Step 2 — added 3 regression tests to `describe('workingTreeFingerprint')`: gitignored `.yaawn/metrics` ignored without throwing; plans-gitignored repo: src edit changes hash, plans edit does not; five pre-existing cases untouched
  - no red-first line: Step 1 already shipped the fix, so the new tests pass against current code by design (characterization tests); instead a standalone probe confirmed the old `git add -A -- . :(exclude).yaawn/plans :(exclude).yaawn/metrics` exits 1 in a repo gitignoring `.yaawn/metrics/` — the metrics test would have failed on the old code
  - the plans-gitignored tests seed a plans file before the first fingerprint, so the ignored directory exists when the fingerprint runs (the exact crash setup)
  - ran only the 4 `gitignored` tests once (all pass); full suite left to the verify stage
- [x] Fix 1 — Preserve non-UTF-8 filenames when staging — `runGit` in `workingTreeFingerprint` now reads git output as latin1 and writes stdin as `Buffer.from(input, 'latin1')`, so filenames reach update-index byte for byte; regression test with a `f\xff.txt` untracked file, skipped where the filesystem rejects non-UTF-8 names (macOS APFS) [correctness c1]

## AC → tests

- n/a — the issue has no acceptance criteria

## Manual checks (for the human, after the run)

- manual ui test — does not apply: no UI changed (the fix only touches `workingTreeFingerprint` in the workflow library); confirm nothing to eyeball

## Verification fixes

- verify-fix-1 — `npm test` — 7 git- and subprocess-heavy tests timed out at vitest's 5 s default under full-suite parallel load (5–7 s each; all pass in isolation and are unrelated to the issue's code); gave their describe blocks `{ timeout: 30_000 }`, the convention `parallel.test.ts` and `target-run.test.ts` already use; full `npm test` now passes; changed tests: `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.test.ts` — 6 timeouts in the fake-agent suite, siblings near the limit; `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.test.ts` — 1 timeout in `--update --unattended`, `--update` suites near the limit; `packages/workflow/agents/lib/yaawn-worktree-update.test.ts` — suites at 3.6–5 s under load, same flake risk
- verify-fix-1 — changed files (recorded by the run): `packages/workflow/agents/lib/yaawn-worktree-update.test.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/issue-worktree.test.ts`, `packages/workflow/agents/skills/yaawn-implement/scripts/main-update-conflict.test.ts`
